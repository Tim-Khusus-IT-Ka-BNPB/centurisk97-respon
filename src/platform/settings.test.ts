import { describe, expect, test } from "vitest";
import { parseSettings, SettingsError } from "./settings";

const SECRET = "local-sample-hmac-key-at-least-32-bytes-long";
const local = {
  APP_ENV: "local",
  APP_ORIGIN: "http://localhost:5173",
  KEY_HMAC_SECRET: SECRET,
  IDENTITY_ADAPTER: "seeded",
  DATABASE_URL: "postgres://localhost:5432/respon",
  MODEL_MODE: "off",
  MODEL_BASE_URL: "http://localhost:8790",
  MODEL_API_KEY: "",
  MODEL_NAME: "recorded",
  CLOCK_FIXED: "",
  FAULT_SEND: "",
  FAULT_PLACE: "",
  ADDRESS_FALLBACK: "",
  LOG_LEVEL: "info",
};
const staging = {
  ...local,
  APP_ENV: "staging",
  APP_ORIGIN: "https://staging.example.test",
  MODEL_BASE_URL: "",
  MODEL_NAME: "",
  S3_ENDPOINT: "http://garage:3900",
  S3_ACCESS_KEY_ID: "GKstagingaccesskey",
  S3_SECRET_ACCESS_KEY: "staging-sample-secret-key",
};

function refusal(source: Record<string, unknown>) {
  try {
    parseSettings(source);
  } catch (error) {
    if (error instanceof SettingsError) return { message: error.message, problems: error.problems };
    throw error;
  }
  throw new Error("settings were accepted");
}

describe("settings read at start", () => {
  test("one process with ten connections, unless told otherwise in whole numbers", () => {
    expect(parseSettings({ ...local, WORKERS: "8", DATABASE_POOL: "20" })).toMatchObject({
      workers: 8,
      databasePool: 20,
    });
    for (const [setting, most] of [
      ["WORKERS", 64],
      ["DATABASE_POOL", 200],
    ] as const) {
      expect(() => parseSettings({ ...local, [setting]: String(most) })).not.toThrow();
      for (const value of ["0", String(most + 1), "1.5", "banyak"])
        expect(refusal({ ...local, [setting]: value }).problems, value).toEqual([{ setting, reason: "invalid" }]);
    }
  });

  test("the local sample starts", () => {
    expect(parseSettings(local)).toEqual({
      appEnv: "local",
      appOrigin: "http://localhost:5173",
      otherSites: [],
      keyHmacSecret: SECRET,
      identityAdapter: "seeded",
      auth: null,
      model: { mode: "off" },
      clockFixedMs: null,
      faultSend: false,
      faultPlace: false,
      addressFallback: null,
      signals: null,
      doubtSinceMs: null,
      push: null,
      apns: null,
      s3: null,
      databaseUrl: "postgres://localhost:5432/respon",
      workers: 1,
      databasePool: 10,
      logLevel: "info",
    });
  });

  test("data-processor is named with a secret long enough, or not at all", () => {
    const named = { ...staging, DATA_URL: "http://data-processor:3000/", DATA_SECRET: "x".repeat(32) };
    expect(parseSettings(named).signals).toEqual({ url: "http://data-processor:3000", secret: "x".repeat(32) });
    expect(refusal({ ...named, DATA_SECRET: "x".repeat(31) }).problems).toEqual([
      { setting: "DATA_SECRET", reason: "missing" },
    ]);
    expect(refusal({ ...named, DATA_URL: "data-processor" }).problems).toEqual([
      { setting: "DATA_URL", reason: "invalid" },
    ]);
  });

  test("Diragukan is off until a named moment it was started at", () => {
    expect(parseSettings({ ...staging, DOUBT_SINCE: "" }).doubtSinceMs).toBeNull();
    expect(parseSettings({ ...staging, DOUBT_SINCE: "2027-01-05T00:00:00Z" }).doubtSinceMs).toBe(
      Date.parse("2027-01-05T00:00:00Z"),
    );
    expect(refusal({ ...local, DOUBT_SINCE: "kemarin" }).problems).toEqual([
      { setting: "DOUBT_SINCE", reason: "invalid" },
    ]);
  });

  test("the three push settings come together, each of its shape, or warnings stay shut", () => {
    const push = {
      PUSH_PUBLIC_KEY: `B${"A".repeat(86)}`,
      PUSH_PRIVATE_KEY: "a".repeat(43),
      PUSH_SUBJECT: "mailto:peringatan@example.test",
    };
    expect(parseSettings({ ...staging, ...push }).push).toEqual({
      publicKey: push.PUSH_PUBLIC_KEY,
      privateKey: push.PUSH_PRIVATE_KEY,
      subject: push.PUSH_SUBJECT,
    });
    expect(parseSettings({ ...local, ...push, PUSH_SUBJECT: "https://example.test" }).push?.subject).toBe(
      "https://example.test",
    );
    expect(refusal({ ...local, PUSH_PUBLIC_KEY: push.PUSH_PUBLIC_KEY }).problems).toEqual([
      { setting: "PUSH_PRIVATE_KEY", reason: "missing" },
      { setting: "PUSH_SUBJECT", reason: "missing" },
    ]);
    expect(refusal({ ...local, ...push, PUSH_PUBLIC_KEY: "" }).problems).toEqual([
      { setting: "PUSH_PUBLIC_KEY", reason: "missing" },
    ]);
    for (const [setting, value] of [
      ["PUSH_PUBLIC_KEY", `A${"A".repeat(86)}`],
      ["PUSH_PUBLIC_KEY", `B${"A".repeat(85)}`],
      ["PUSH_PRIVATE_KEY", "a".repeat(42)],
      ["PUSH_PRIVATE_KEY", `${"a".repeat(42)}=`],
      ["PUSH_SUBJECT", "peringatan@example.test"],
      ["PUSH_SUBJECT", "http://example.test"],
    ] as const)
      expect(refusal({ ...local, ...push, [setting]: value }).problems, value).toEqual([
        { setting, reason: "invalid" },
      ]);
  });

  test("the three Apple push settings come together, each of its shape, or the iOS app is not sent to", () => {
    const apns = { APNS_KEY: `${"Ab+/".repeat(50)}==`, APNS_KEY_ID: "ABC123DEFG", APNS_TEAM_ID: "TEAM12345Z" };
    expect(parseSettings({ ...staging, ...apns }).apns).toEqual({
      key: apns.APNS_KEY,
      keyId: "ABC123DEFG",
      teamId: "TEAM12345Z",
    });
    expect(refusal({ ...local, APNS_KEY_ID: apns.APNS_KEY_ID }).problems).toEqual([
      { setting: "APNS_KEY", reason: "missing" },
      { setting: "APNS_TEAM_ID", reason: "missing" },
    ]);
    expect(refusal({ ...local, ...apns, APNS_KEY: "" }).problems).toEqual([{ setting: "APNS_KEY", reason: "missing" }]);
    for (const [setting, value] of [
      ["APNS_KEY", "Ab+/".repeat(24)],
      ["APNS_KEY", "Ab+/".repeat(101)],
      ["APNS_KEY", `${"Ab+/".repeat(50)}===`],
      ["APNS_KEY", `${"Ab-_".repeat(50)}`],
      ["APNS_KEY_ID", "ABC123DEF"],
      ["APNS_KEY_ID", "abc123defg"],
      ["APNS_TEAM_ID", "TEAM12345ZZ"],
    ] as const)
      expect(refusal({ ...local, ...apns, [setting]: value }).problems, value).toEqual([
        { setting, reason: "invalid" },
      ]);
  });

  test("a missing setting is named and its value never shown", () => {
    const { APP_ORIGIN: _, ...rest } = local;
    const result = refusal({ ...rest, KEY_HMAC_SECRET: "short-secret-value" });
    expect(result.problems).toEqual([
      { setting: "APP_ORIGIN", reason: "missing" },
      { setting: "KEY_HMAC_SECRET", reason: "invalid" },
    ]);
    expect(result.message).toBe("Refusing to start: APP_ORIGIN missing, KEY_HMAC_SECRET invalid");
    expect(result.message).not.toContain("short-secret-value");
  });

  test("the secret needs 32 bytes", () => {
    expect(parseSettings({ ...local, KEY_HMAC_SECRET: "x".repeat(32) }).keyHmacSecret).toHaveLength(32);
    expect(refusal({ ...local, KEY_HMAC_SECRET: "x".repeat(31) }).problems).toEqual([
      { setting: "KEY_HMAC_SECRET", reason: "invalid" },
    ]);
  });

  test("development switches are read in local and test", () => {
    const settings = parseSettings({
      ...local,
      APP_ENV: "test",
      CLOCK_FIXED: "2026-11-23T01:00:00.000Z",
      FAULT_SEND: "on",
      FAULT_PLACE: "on",
      ADDRESS_FALLBACK: "loopback",
      LOG_LEVEL: "debug",
      MODEL_MODE: "recorded",
    });
    expect(settings).toMatchObject({
      appEnv: "test",
      clockFixedMs: Date.UTC(2026, 10, 23, 1),
      faultSend: true,
      faultPlace: true,
      addressFallback: "loopback",
      logLevel: "debug",
      model: { mode: "recorded", baseUrl: "http://localhost:8790", name: "recorded" },
    });
  });

  test("local refuses a remote origin and the address fallback; a live model needs the provider host", () => {
    expect(
      refusal({
        ...local,
        MODEL_MODE: "live",
        MODEL_API_KEY: "sk-test-not-a-real-key",
        APP_ORIGIN: "https://example.test",
        ADDRESS_FALLBACK: "loopback",
      }).problems.map((problem) => problem.setting),
    ).toEqual(["APP_ORIGIN", "MODEL_BASE_URL", "ADDRESS_FALLBACK"]);
  });

  test("a person's own machine may use the live model with its key", () => {
    const live = { ...local, MODEL_MODE: "live", MODEL_BASE_URL: "https://api.anthropic.com", MODEL_API_KEY: "k" };
    expect(parseSettings({ ...live, MODEL_NAME: "claude-sonnet-5-5" }).model).toEqual({
      mode: "live",
      baseUrl: "https://api.anthropic.com",
      apiKey: "k",
      name: "claude-sonnet-5-5",
    });
  });

  test("tests never call the provider and hold no key", () => {
    expect(
      refusal({
        ...local,
        APP_ENV: "test",
        MODEL_MODE: "live",
        MODEL_BASE_URL: "https://api.anthropic.com",
        MODEL_API_KEY: "k",
      }).problems.map((problem) => problem.setting),
    ).toEqual(["MODEL_MODE", "MODEL_API_KEY"]);
  });

  test("a recorded model must be a local stub with a name", () => {
    expect(
      refusal({ ...local, MODEL_MODE: "recorded", MODEL_BASE_URL: "https://api.anthropic.com", MODEL_NAME: "" })
        .problems,
    ).toEqual([
      { setting: "MODEL_BASE_URL", reason: "notAllowedHere" },
      { setting: "MODEL_NAME", reason: "missing" },
    ]);
    expect(refusal({ ...local, MODEL_MODE: "recorded", MODEL_BASE_URL: "not a url" }).problems).toEqual([
      { setting: "MODEL_BASE_URL", reason: "notAllowedHere" },
    ]);
  });

  test("staging refuses development switches, a debug log and the recorded model", () => {
    expect(
      refusal({
        ...staging,
        CLOCK_FIXED: "2026-11-23T01:00:00.000Z",
        FAULT_SEND: "on",
        FAULT_PLACE: "on",
        LOG_LEVEL: "debug",
        MODEL_MODE: "recorded",
        MODEL_BASE_URL: "http://localhost:8790",
        MODEL_NAME: "recorded",
      }).problems,
    ).toEqual([
      { setting: "MODEL_MODE", reason: "notAllowedHere" },
      { setting: "CLOCK_FIXED", reason: "notAllowedHere" },
      { setting: "FAULT_SEND", reason: "notAllowedHere" },
      { setting: "FAULT_PLACE", reason: "notAllowedHere" },
      { setting: "LOG_LEVEL", reason: "notAllowedHere" },
    ]);
  });

  test("staging needs https on its own host", () => {
    expect(refusal({ ...staging, APP_ORIGIN: "http://staging.example.test" }).problems).toEqual([
      { setting: "APP_ORIGIN", reason: "notAllowedHere" },
    ]);
    expect(refusal({ ...staging, APP_ORIGIN: "https://localhost" }).problems.map((p) => p.setting)).toEqual([
      "APP_ORIGIN",
    ]);
  });

  test("a live model needs the provider host and a key", () => {
    expect(refusal({ ...staging, MODEL_MODE: "live", MODEL_BASE_URL: "https://model.example.test" }).problems).toEqual([
      { setting: "MODEL_BASE_URL", reason: "notAllowedHere" },
      { setting: "MODEL_API_KEY", reason: "missing" },
      { setting: "MODEL_NAME", reason: "missing" },
    ]);
  });

  test("production signs staff in through auth", () => {
    expect(refusal({ ...staging, APP_ENV: "production", APP_ORIGIN: "https://example.test" }).problems).toEqual([
      { setting: "IDENTITY_ADAPTER", reason: "notAllowedHere" },
    ]);
    expect(refusal({ ...local, IDENTITY_ADAPTER: "upstream" }).problems.map((p) => p.setting)).toEqual([
      "IDENTITY_ADAPTER",
    ]);
  });

  test("signing in through auth needs auth's address and respon's client", () => {
    expect(refusal({ ...staging, IDENTITY_ADAPTER: "auth" }).problems).toEqual([
      { setting: "AUTH_ISSUER", reason: "missing" },
      { setting: "AUTH_CLIENT_ID", reason: "missing" },
      { setting: "AUTH_CLIENT_SECRET", reason: "missing" },
    ]);
    const signIn = { IDENTITY_ADAPTER: "auth", AUTH_CLIENT_ID: "respon", AUTH_CLIENT_SECRET: SECRET };
    expect(parseSettings({ ...staging, ...signIn, AUTH_ISSUER: "https://auth.example.test" }).auth).toEqual({
      issuer: "https://auth.example.test",
      clientId: "respon",
      clientSecret: SECRET,
    });
    expect(parseSettings(local).auth).toBeNull();
  });

  test("auth over plain http only on one's own machine", () => {
    const signIn = { IDENTITY_ADAPTER: "auth", AUTH_CLIENT_ID: "respon", AUTH_CLIENT_SECRET: SECRET };
    expect(parseSettings({ ...local, ...signIn, AUTH_ISSUER: "http://127.0.0.1:3100" }).auth).toMatchObject({
      issuer: "http://127.0.0.1:3100",
    });
    const plain = { setting: "AUTH_ISSUER", reason: "notAllowedHere" };
    expect(refusal({ ...local, ...signIn, AUTH_ISSUER: "http://auth.example.test" }).problems).toEqual([plain]);
    expect(refusal({ ...staging, ...signIn, AUTH_ISSUER: "http://127.0.0.1:3100" }).problems).toEqual([plain]);
  });

  test("files go to S3 outside one's own machine and the tests, with the bucket's key", () => {
    const { S3_ENDPOINT, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, ...noS3 } = staging;
    expect(refusal(noS3).problems).toEqual([{ setting: "S3_ENDPOINT", reason: "missing" }]);
    expect(refusal({ ...noS3, S3_ENDPOINT }).problems).toEqual([
      { setting: "S3_ACCESS_KEY_ID", reason: "missing" },
      { setting: "S3_SECRET_ACCESS_KEY", reason: "missing" },
    ]);
    expect(parseSettings(staging).s3).toEqual({
      endpoint: "http://garage:3900",
      region: "garage",
      bucket: "respon-files",
      accessKeyId: S3_ACCESS_KEY_ID,
      secretAccessKey: S3_SECRET_ACCESS_KEY,
    });
    expect(parseSettings(local).s3).toBeNull();
    expect(refusal({ ...staging, S3_BUCKET: "Not A Bucket" }).problems).toEqual([
      { setting: "S3_BUCKET", reason: "invalid" },
    ]);
  });

  test("defaults for optional settings", () => {
    const {
      MODEL_BASE_URL,
      MODEL_API_KEY,
      MODEL_NAME,
      CLOCK_FIXED,
      FAULT_SEND,
      FAULT_PLACE,
      ADDRESS_FALLBACK,
      LOG_LEVEL,
      ...required
    } = local;
    expect(parseSettings(required)).toMatchObject({
      logLevel: "info",
      faultSend: false,
      model: { mode: "off" },
    });
  });

  test("a live model starts in staging with its database", () => {
    const live = {
      ...staging,
      MODEL_MODE: "live",
      MODEL_BASE_URL: "https://api.anthropic.com",
      MODEL_API_KEY: "k",
      MODEL_NAME: "m",
    };
    expect(parseSettings(live).model).toEqual({
      mode: "live",
      baseUrl: "https://api.anthropic.com",
      apiKey: "k",
      name: "m",
    });
  });

  test("no environment starts without its database", () => {
    const { DATABASE_URL: _, ...noDatabase } = local;
    expect(refusal(noDatabase).problems).toEqual([{ setting: "DATABASE_URL", reason: "missing" }]);
    expect(refusal({ ...local, DATABASE_URL: "mysql://localhost/respon" }).problems).toEqual([
      { setting: "DATABASE_URL", reason: "invalid" },
    ]);
  });
});
