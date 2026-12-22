import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { createECDH, createHmac, randomBytes, randomInt, randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import pg from "pg";
import { PRIVACY } from "../src/domain/privacy.ts";
import { exifDateTime, withExif } from "../src/testing/jpegs.ts";

// One respon and one auth, as built, each on two domains: one the project owns and one other sites
// share. Signs in and out, sends a report with a photo and turns warnings on, on both. Needs
// `pnpm build` here, the built auth repo at AUTH_DIR, and a Postgres it may make databases on.
const AUTH_DIR = resolve(process.env.AUTH_DIR ?? "../auth");
const SERVER = process.env.TEST_DATABASE_URL ?? "postgres://localhost:5432/postgres";
const [EDGE, AUTH_PORT, APP_PORT, S3_PORT] = [8443, 3901, 3902, 3903];
const at = (host: string) => `https://${host}.localhost:${EDGE}`;
const OWN = { site: at("respon.own"), auth: at("auth.own") };
const SHARED = { site: at("respon.gov.shared"), auth: at("auth-respon.gov.shared") };
const DOMAINS = [OWN, SHARED];
const UNLISTED = at("unlisted.own");
const SECRET = "two-domains-only-secret-of-more-than-32-bytes";
const EMAIL = "uji@example.test";
// Desa Cot Seumiyong, Aceh Utara, inside its seed outline.
const HERE = { lat: 5.14705, lon: 97.0482, accuracyM: 12 };

const databaseUrl = (name: string) => {
  const url = new URL(SERVER);
  url.pathname = `/${name}`;
  return url.href;
};
async function query(url: string, ...statements: string[]): Promise<void> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  for (const statement of statements) await client.query(statement);
  await client.end();
}

const failures: string[] = [];
function check(name: string, ok: boolean, seen: unknown): void {
  console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : `: ${String(seen).slice(0, 200)}`}`);
  if (!ok) failures.push(name);
}

type Cookie = { name: string; value: string; host: string; path: string; domain: string | undefined };
type Answer = {
  status: number;
  text: string;
  cookies: string[];
  location: string | null;
  url: string;
  robots: string | undefined;
};
type Ask = { method?: string; headers?: Record<string, string>; body?: string | Buffer };

const work = mkdtempSync(join(tmpdir(), "two-domains-"));
const [keyFile, certFile] = [join(work, "key.pem"), join(work, "cert.pem")];
const names = [...DOMAINS.flatMap((one) => [one.site, one.auth]), UNLISTED].map(
  (url) => `DNS:${new URL(url).hostname}`,
);
execFileSync(
  "openssl",
  ["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:P-256", "-nodes", "-days", "2"].concat(
    ["-subj", "/CN=two-domains", "-addext", `subjectAltName=${names.join(",")}`],
    ["-keyout", keyFile, "-out", certFile],
  ),
  { stdio: "ignore" },
);
const ca = readFileSync(certFile);

// A browser's cookies: kept for their host, or for the parent they name.
class Browser {
  cookies: Cookie[] = [];
  trail: string[] = [];

  ask(url: string, { method = "GET", headers = {}, body }: Ask = {}): Promise<Answer> {
    const { hostname, pathname } = new URL(url);
    const sent = this.cookies
      .filter((one) => one.host === hostname || (one.domain && hostname.endsWith(`.${one.domain}`)))
      .filter((one) => pathname.startsWith(one.path))
      .map((one) => `${one.name}=${one.value}`)
      .join("; ");
    return new Promise((done, fail) => {
      const request = https.request(
        url,
        { ca, method, headers: { ...headers, ...(sent && { cookie: sent }) }, lookup: loopback },
        (response) => {
          let text = "";
          response.on("data", (part) => {
            text += part;
          });
          response.on("end", () => {
            const cookies = response.headers["set-cookie"] ?? [];
            for (const line of cookies) this.#keep(line, hostname);
            const to = response.headers.location;
            const location = to === undefined ? null : new URL(to, url).href;
            const robots = response.headers["x-robots-tag"];
            done({ status: response.statusCode ?? 0, text, cookies, location, url, robots: robots?.toString() });
          });
        },
      );
      request.on("error", fail);
      request.end(body);
    });
  }

  async follow(url: string, ask?: Ask): Promise<Answer> {
    this.trail = [url];
    let answer = await this.ask(url, ask);
    while (answer.location !== null && this.trail.length < 12) {
      this.trail.push(answer.location);
      answer = await this.ask(answer.location);
    }
    return answer;
  }

  has = (name: string) => this.cookies.some((one) => one.name === name);

  #keep(line: string, host: string): void {
    const [pair = "", ...rest] = line.split("; ");
    const of = (key: string) => rest.find((one) => one.toLowerCase().startsWith(`${key}=`))?.split("=")[1];
    const name = pair.slice(0, pair.indexOf("="));
    const value = pair.slice(pair.indexOf("=") + 1);
    const path = of("path") ?? "/";
    this.cookies = this.cookies.filter((one) => one.name !== name || one.host !== host || one.path !== path);
    if (value !== "" && of("max-age") !== "0") this.cookies.push({ name, value, host, path, domain: of("domain") });
  }
}

// Every name here is this machine, whatever its resolver makes of *.localhost.
const loopback = ((_host: string, options: { all?: boolean }, done: (...found: unknown[]) => void) =>
  options.all ? done(null, [{ address: "127.0.0.1", family: 4 }]) : done(null, "127.0.0.1", 4)) as never;

const write = (origin: string, method = "POST") => ({
  method,
  headers: { origin, "x-respon-client": "1", "content-type": "application/json" },
});

const form = (fields: Record<string, string>): Ask => {
  const body = new URLSearchParams(fields).toString();
  const headers = { "content-type": "application/x-www-form-urlencoded", "content-length": String(body.length) };
  return { method: "POST", body, headers };
};

// The officer's authenticator app: what auth's page gave it to keep, and the code of the next thirty seconds not used
// yet (RFC 6238), waited for until auth takes it.
const app = { secret: Buffer.alloc(0), step: 0 };
async function nextCode(): Promise<string> {
  const now = () => Math.floor(Date.now() / 30_000);
  app.step = Math.max(app.step + 1, now());
  while (app.step > now() + 1) await new Promise((wait) => setTimeout(wait, 500));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(app.step));
  const mac = createHmac("sha1", app.secret).update(counter).digest();
  const number = mac.readUInt32BE((mac.at(-1) as number) & 15) & 0x7fffffff;
  return String(number % 1_000_000).padStart(6, "0");
}

// Auth may ask for a code after the password: set up the first time, given the next.
async function giveCode(browser: Browser, asked: Answer): Promise<Answer> {
  if (!asked.url.endsWith("/code")) return asked;
  const secret = /secret=([A-Z2-7]+)/.exec(asked.text)?.[1];
  if (secret !== undefined) {
    const bits = [...secret].map((one) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(one).toString(2).padStart(5, "0"));
    app.secret = Buffer.from((bits.join("").match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2)));
  }
  const next = await browser.follow(asked.url, form({ code: await nextCode() }));
  return next.url.endsWith("/new-codes") ? browser.follow(next.url, form({})) : next;
}

async function signIn(site: string, password: string): Promise<{ browser: Browser; page: Answer; end: Answer }> {
  const browser = new Browser();
  const page = await browser.follow(`${site}/api/auth/sign-in?back=/desk`);
  const asked = await browser.follow(`${page.url}/login`, form({ email: EMAIL, password }));
  return { browser, page, end: await giveCode(browser, asked) };
}

async function walk(one: typeof OWN, other: typeof OWN, password: string, files: Map<string, Buffer>): Promise<void> {
  const { site, auth } = one;
  const shared = one === SHARED;
  const told = (name: string, ok: boolean, seen: unknown) => check(`${new URL(site).hostname} ${name}`, ok, seen);

  // Not production: no address is for a search engine to list, and both name the first as the page's own.
  const help = await new Browser().ask(`${site}/help`);
  told("says noindex in the header", help.robots === "noindex", help.robots);
  told("says noindex in the page", help.text.includes('<meta name="robots" content="noindex, nofollow"'), help.status);
  told(
    "names the first address as canonical",
    help.text.includes(`rel="canonical" href="${OWN.site}/help"`),
    help.status,
  );

  const named = JSON.parse((await new Browser().ask(`${auth}/.well-known/openid-configuration`)).text);
  told("auth names itself", named.issuer === auth && named.token_endpoint.startsWith(auth), named.issuer);

  const { browser, page, end } = await signIn(site, password);
  told("sign-in is at its own auth", page.status === 200 && page.url.startsWith(`${auth}/interaction/`), page.url);
  const stayed = browser.trail.every((url) => url.startsWith(`${site}/`) || url.startsWith(`${auth}/`));
  told("lands on its own desk", end.status === 200 && end.url === `${site}/desk` && stayed, browser.trail);
  told("desk session is locked to the host", browser.has("__Host-respon_staff"), end.status);
  told("auth session is locked to the host", browser.has("__Host-auth_session"), end.status);

  const phone = new Browser();
  const agree = (origin: string) =>
    phone.ask(`${site}/api/consent`, {
      ...write(origin),
      body: JSON.stringify({
        role: "citizen",
        name: "Uji Satu",
        number: `0812${randomInt(1e7, 9e7)}`,
        privacyVersion: PRIVACY.version,
        agree: true,
      }),
    });
  const consent = await agree(site);
  told("a reporter starts", consent.status === 201, consent.text);
  told("the phone's cookie fits the domain", phone.has(shared ? "__Host-device_key" : "device_key"), consent.cookies);
  const crossed = await agree(other.site);
  told("refuses a write from the other domain", crossed.status === 403, crossed.status);

  const [clientId, now] = [randomUUID(), Date.now()];
  const taken = now - 60_000;
  const report = await phone.ask(`${site}/api/emergencies`, {
    ...write(site),
    body: JSON.stringify({
      ...HERE,
      hazardType: "flood",
      victims: "no",
      takenAtMs: taken,
      sentAtMs: now,
      clientId,
    }),
  });
  told("a report is sent", report.status === 201, report.text);
  const camera = { make: "Uji", model: "Kamera", dateTime: exifDateTime(taken, 420) };
  const picture = withExif(new Uint8Array(readFileSync("db/synthetic/photo-base.jpg")), camera);
  const fields = new FormData();
  fields.set("photo", new Blob([picture as Uint8Array<ArrayBuffer>], { type: "image/jpeg" }), "photo.jpg");
  fields.set("index", "0");
  const sent = new Request(site, { method: "POST", body: fields });
  const kept = files.size;
  const photo = await phone.ask(`${site}/api/emergencies/${clientId}/photos`, {
    method: "POST",
    headers: { ...write(site).headers, "content-type": sent.headers.get("content-type") as string },
    body: Buffer.from(await sent.arrayBuffer()),
  });
  told("its photo is stored", photo.status === 201 && files.size > kept, photo.text);
  const ticket = report.status === 201 ? JSON.parse(report.text).ticketNumber : "";
  const opened = await browser.ask(`${site}/api/desk/reports/${ticket}`);
  told("the officer opens it", opened.status === 200 && opened.text.includes(ticket), opened.status);

  const warned = await phone.ask(`${site}/api/warnings`, {
    ...write(site, "PUT"),
    body: JSON.stringify({
      endpoint: `https://fcm.googleapis.com/fcm/send/two-domains-${shared}`,
      keys: {
        p256dh: createECDH("prime256v1").generateKeys("base64url"),
        auth: randomBytes(16).toString("base64url"),
      },
      districts: ["11.08.03"],
      hazards: 1,
      threshold: 2,
    }),
  });
  told("warnings turn on", warned.status === 200, warned.text);

  const theme = await phone.ask(`${site}/api/preferences/theme`, { ...write(site), body: '{"theme":"dark"}' });
  const parent = theme.cookies.some((line) => line.includes("Domain="));
  told("the theme leaves the host only under our own parent", theme.status === 204 && parent !== shared, theme.cookies);
  const home = await new Browser().ask(`${site}/`);
  const links = home.text.includes(site) && !home.text.includes(other.site);
  told("its pages name its own address", home.status === 200 && links, home.status);

  const out = await browser.ask(`${site}/api/desk/session`, write(site, "DELETE"));
  const next = out.status === 200 ? (JSON.parse(out.text).next as string) : "";
  told("signs out through its own auth", next.startsWith(`${auth}/`), out.text);
  if (next !== "") {
    const back = new URL(next).searchParams.get("post_logout_redirect_uri");
    const ended = await browser.ask(next);
    told("auth accepts the sign-out", ended.status === 200 && back === `${site}/`, ended.status);
  }
}

const children: ChildProcess[] = [];
let log = "";
function start(cwd: string, file: string, env: Record<string, string | undefined>): void {
  const child = spawn("node", [file], { cwd, env: env as NodeJS.ProcessEnv });
  for (const stream of [child.stdout, child.stderr])
    stream?.on("data", (part) => {
      log += part;
    });
  children.push(child);
}

async function answers(url: string): Promise<void> {
  for (let tries = 0; tries < 120; tries++) {
    const ok = await fetch(url, { headers: { "x-client-address": "127.0.0.1" } }).then(
      (response) => response.ok,
      () => false,
    );
    if (ok) return;
    await new Promise((wait) => setTimeout(wait, 500));
  }
  throw new Error(`${url} did not answer`);
}

try {
  const [authUrl, appUrl] = [databaseUrl("two_domains_auth"), databaseUrl("two_domains_respon")];
  for (const name of ["two_domains_auth", "two_domains_respon"])
    await query(SERVER, `drop database if exists ${name} with (force)`, `create database ${name}`);
  const seeding = { ...process.env, APP_ENV: "test", DATABASE_URL: appUrl, KEY_HMAC_SECRET: SECRET };
  for (const script of ["scripts/db/migrate.ts", "scripts/db/seed.ts"])
    execFileSync("node_modules/.bin/tsx", [script], { env: seeding, stdio: "ignore" });

  const base = { PATH: process.env.PATH, NODE_ENV: "production", NODE_EXTRA_CA_CERTS: certFile };
  const run = (file: string, args: string[], env: Record<string, string | undefined>) =>
    execFileSync("node", [file, ...args], { cwd: AUTH_DIR, env: env as NodeJS.ProcessEnv, encoding: "utf8" });
  const authEnv = {
    ...base,
    PORT: String(AUTH_PORT),
    ISSUER: OWN.auth,
    OTHER_ISSUERS: SHARED.auth,
    DATABASE_URL: authUrl,
    COOKIE_KEYS: SECRET,
    SIGNING_KEY: run("dist/cli/signingKey.js", [], base).trim(),
    CLIENTS: JSON.stringify([
      {
        client_id: "respon",
        client_secret: SECRET,
        redirect_uris: DOMAINS.map(({ site }) => `${site}/api/auth/callback`),
        post_logout_redirect_uris: DOMAINS.map(({ site }) => `${site}/`),
      },
    ]),
  };
  const made = run("dist/cli/createAdmin.js", ["--name", "Uji Petugas", "--email", EMAIL], authEnv);
  const password = (/once: (.+)/.exec(made)?.[1] ?? "").trim();
  await query(
    authUrl,
    `insert into membership (person_id, organization_id, role, position, created_at)
      select person_id, organization_id, 'pusdalops', 'Petugas', now() from membership`,
  );

  // The file store: what is put can be read back.
  const files = new Map<string, Buffer>();
  http
    .createServer((request, response) => {
      const parts: Buffer[] = [];
      request.on("data", (part) => parts.push(part));
      request.on("end", () => {
        const key = String(request.url).split("?")[0] as string;
        if (request.method === "PUT") files.set(key, Buffer.concat(parts));
        else if (!files.has(key)) response.writeHead(404);
        response.end(request.method === "GET" ? files.get(key) : undefined);
      });
    })
    .listen(S3_PORT, "127.0.0.1");
  // In front, as Caddy is on the server: TLS, and who the visitor is.
  https
    .createServer({ key: readFileSync(keyFile), cert: ca }, (request, response) => {
      const port = String(request.headers.host).startsWith("auth") ? AUTH_PORT : APP_PORT;
      const visitor = "203.0.113.9";
      const headers = {
        ...request.headers,
        "x-client-address": visitor,
        "x-forwarded-for": visitor,
        "x-forwarded-proto": "https",
      };
      const inner = http.request({ port, path: request.url, method: request.method, headers }, (answer) => {
        response.writeHead(answer.statusCode ?? 502, answer.headers);
        answer.pipe(response);
      });
      inner.on("error", () => response.writeHead(502).end());
      request.pipe(inner);
    })
    .listen(EDGE);

  const push = createECDH("prime256v1");
  start(AUTH_DIR, "dist/main.js", authEnv);
  start(".", "build/node/main.js", {
    ...base,
    PORT: String(APP_PORT),
    APP_ENV: "staging",
    APP_ORIGIN: OWN.site,
    OTHER_SITES: JSON.stringify([{ origin: SHARED.site, issuer: SHARED.auth }]),
    KEY_HMAC_SECRET: SECRET,
    IDENTITY_ADAPTER: "auth",
    AUTH_ISSUER: OWN.auth,
    AUTH_CLIENT_ID: "respon",
    AUTH_CLIENT_SECRET: SECRET,
    MODEL_MODE: "off",
    DATABASE_URL: appUrl,
    PUSH_PUBLIC_KEY: push.generateKeys("base64url"),
    PUSH_PRIVATE_KEY: push.getPrivateKey("base64url"),
    PUSH_SUBJECT: "https://example.test",
    S3_ENDPOINT: `http://127.0.0.1:${S3_PORT}`,
    S3_ACCESS_KEY_ID: "two-domains",
    S3_SECRET_ACCESS_KEY: SECRET,
  });
  // The container's own health check names 127.0.0.1, which the main site answers.
  await answers(`http://127.0.0.1:${AUTH_PORT}/health`);
  await answers(`http://127.0.0.1:${APP_PORT}/api/health`);

  await walk(OWN, SHARED, password, files);
  await walk(SHARED, OWN, password, files);

  // Someone auth no longer lets in leaves the desk at the next minute's check.
  const { browser } = await signIn(OWN.site, password);
  const summary = async () => (await browser.ask(`${OWN.site}/api/desk/summary`)).status;
  const minuteLater = () => query(appUrl, "update staff_session set checked_at = checked_at - interval '1 minute'");
  await minuteLater();
  check("an officer auth still knows stays in the desk", (await summary()) === 200, await summary());
  await query(authUrl, "update person set disabled_at = now()");
  check("nobody is asked about twice in a minute", (await summary()) === 200, await summary());
  await minuteLater();
  check("an officer disabled in auth leaves the desk", (await summary()) === 401, await summary());

  const unlisted = await new Browser().ask(`${UNLISTED}/`);
  check("an unlisted host is refused", unlisted.status === 421, unlisted.status);
} catch (error: unknown) {
  failures.push("stopped");
  console.error(error instanceof Error ? error.message : "unknown error");
}
for (const child of children) child.kill();
rmSync(work, { recursive: true, force: true });
if (failures.length > 0) console.error(log.slice(-2000));
process.exit(failures.length > 0 ? 1 : 0);
