import { describe, expect, test } from "vitest";
import type { StaffAccount } from "../../domain/staffClaims";
import type { SignInPort } from "../../ports/signIn";
import { manualClock, query, testDatabase } from "../../testing/api";
import {
  authIdentity,
  forgetStaff,
  OFFICER_LISTED_MS,
  STAFF_CHECK_MS,
  STAFF_SESSION_MS,
  signInStaff,
  signOutStaff,
  staffCookieName,
} from "./auth";

const clock = manualClock("2026-11-28T03:00:00.000Z");
const db = testDatabase();
// What auth answers when it is asked about someone, and who was asked about.
let answer: Awaited<ReturnType<SignInPort["claimsNow"]>> = null;
const asked: string[][] = [];
const identity = authIdentity(db, clock, false, {
  claimsNow: async (...about) => {
    asked.push(about);
    return answer;
  },
});
const TOKENS = { idToken: "an-id-token", accessToken: "an-access-token" };
const asCookie = (token: string) => new Headers({ cookie: `${staffCookieName(false)}=${token}` });

let counter = 0;
const account = (overrides: Partial<StaffAccount> = {}): StaffAccount => {
  counter += 1;
  return {
    id: `auth-subject-${counter}`,
    name: `Petugas Auth ${counter}`,
    position: "Analis",
    agency: "BNPB",
    phone: null,
    role: "deskOfficer",
    scope: { level: "national" },
    ...overrides,
  };
};

describe("staff signed in through auth", () => {
  test("a session names the person as their claims did, with their own profile", async () => {
    const pusdalops = account();
    const token = await signInStaff(db, clock, pusdalops, TOKENS);
    expect(await identity.resolve(asCookie(token))).toEqual({
      kind: "staff",
      staffId: pusdalops.id,
      role: "deskOfficer",
      label: pusdalops.name,
      scope: { level: "national" },
      profile: { id: pusdalops.id, name: pusdalops.name, position: "Analis", agency: "BNPB" },
    });
    const [stored] = await query<{
      token_hash: string;
    }>`select token_hash from staff_session where staff_id = ${pusdalops.id}`;
    expect(stored?.token_hash).not.toBe(token);
  });

  test("signing in again keeps the claims as they are now", async () => {
    const officer = account({ role: "regionalOfficer", scope: { level: "regency", code: "11.08" } });
    await signInStaff(db, clock, officer, TOKENS);
    const moved = { ...officer, name: "Nama Baru", scope: { level: "province", code: "11" } } as const;
    const token = await signInStaff(db, clock, moved, TOKENS);
    expect(await identity.resolve(asCookie(token))).toMatchObject({
      label: "Nama Baru",
      role: "regionalOfficer",
      scope: { level: "province", code: "11" },
    });
  });

  test("a session ends when it expires or on signing out, and ended ones are cleared at the next sign-in", async () => {
    const pusdalops = account();
    const first = await signInStaff(db, clock, pusdalops, TOKENS);
    clock.advance(STAFF_SESSION_MS);
    expect(await identity.resolve(asCookie(first))).toEqual({ kind: "anonymous" });
    const second = await signInStaff(db, clock, pusdalops, { ...TOKENS, idToken: "a-second-id-token" });
    expect(await query`select id_token from staff_session where staff_id = ${pusdalops.id}`).toEqual([
      { id_token: "a-second-id-token" },
    ]);
    expect(await signOutStaff(db, second)).toBe("a-second-id-token");
    expect(await identity.resolve(asCookie(second))).toEqual({ kind: "anonymous" });
    expect(await signOutStaff(db, second)).toBeNull();
  });

  test("an unknown token, or none, leaves the browser to its device key", async () => {
    expect(await identity.resolve(asCookie("not-a-token-we-issued"))).toEqual({ kind: "anonymous" });
    expect(await identity.resolve(new Headers())).toEqual({ kind: "anonymous" });
  });

  test("over HTTPS the cookie carries the __Host- prefix", () => {
    expect(staffCookieName(true)).toBe("__Host-respon_staff");
    expect(staffCookieName(false)).toBe("respon_staff");
  });
});

describe("asking auth about a session in use", () => {
  const claimsOf = (id: string, region: string | null) => ({
    claims: {
      sub: id,
      name: "Nama Sekarang",
      phone_number: "+6281200000077",
      memberships: region
        ? [
            {
              organization: { kind: "bpbd", name: "BPBD Sekarang", level: "regency", region },
              role: "officer",
              position: "Kasi",
            },
          ]
        : [],
      claims_version: 1,
    },
  });
  // Signs someone in, and lets the time to ask again go by.
  const signedIn = async () => {
    const officer = account({ role: "regionalOfficer", scope: { level: "regency", code: "11.08" } });
    const token = await signInStaff(db, clock, officer, TOKENS);
    asked.length = 0;
    return { officer, who: () => identity.resolve(asCookie(token)) };
  };

  test("happens once a minute, however many requests come at the same moment", async () => {
    const { officer, who } = await signedIn();
    answer = null;
    clock.advance(STAFF_CHECK_MS - 1);
    await who();
    expect(asked).toEqual([]);
    clock.advance(1);
    const seen = await Promise.all(Array.from({ length: 5 }, who));
    expect(asked).toEqual([[officer.id, "an-access-token"]]);
    // With no answer from auth, everyone stays as they were.
    for (const one of seen) expect(one).toMatchObject({ kind: "staff", label: officer.name });
    clock.advance(STAFF_CHECK_MS);
    await who();
    expect(asked).toHaveLength(2);
  });

  test("signs out who auth no longer lets in", async () => {
    const { officer, who } = await signedIn();
    answer = "over";
    clock.advance(STAFF_CHECK_MS);
    expect(await who()).toEqual({ kind: "anonymous" });
    expect(await query`select 1 from staff_session where staff_id = ${officer.id}`).toEqual([]);
    answer = null;
    expect(await who()).toEqual({ kind: "anonymous" });
  });

  test("forgets who has no desk any more", async () => {
    const { officer, who } = await signedIn();
    answer = claimsOf(officer.id, null);
    clock.advance(STAFF_CHECK_MS);
    expect(await who()).toEqual({ kind: "anonymous" });
    expect(await query`select 1 from staff_member where id = ${officer.id}`).toEqual([]);
  });

  test("claims it cannot read are no answer", async () => {
    const { officer, who } = await signedIn();
    answer = { claims: { sub: officer.id, name: officer.name, claims_version: 2 } };
    clock.advance(STAFF_CHECK_MS);
    expect(await who()).toMatchObject({ kind: "staff", label: officer.name });
  });

  test("gives them the region and the name they have now, and no newer sign-in", async () => {
    const { officer, who } = await signedIn();
    const [before] = await query`select signed_in_at from staff_member where id = ${officer.id}`;
    answer = claimsOf(officer.id, "93.05");
    clock.advance(STAFF_CHECK_MS);
    expect(await who()).toMatchObject({
      label: "Nama Sekarang",
      role: "regionalOfficer",
      scope: { level: "regency", code: "93.05" },
      profile: { position: "Kasi", agency: "BPBD Sekarang" },
    });
    expect((await identity.officers("93.05.01.2001")).map((one) => one.number)).toEqual(["+6281200000077"]);
    expect(await query`select signed_in_at from staff_member where id = ${officer.id}`).toEqual([before]);
  });

  test("leaves a session that kept no access token, or has run out, alone", async () => {
    const { officer, who } = await signedIn();
    answer = "over";
    await query`update staff_session set access_token = null, checked_at = null where staff_id = ${officer.id}`;
    clock.advance(STAFF_CHECK_MS);
    expect(await who()).toMatchObject({ kind: "staff" });
    clock.advance(STAFF_SESSION_MS);
    expect(await who()).toEqual({ kind: "anonymous" });
    expect(asked).toEqual([]);
  });
});

describe("officers to call about a report", () => {
  test("BPBD officers with a phone, of the village's regency first, then of its province", async () => {
    const region = "92.04";
    const regency = account({
      name: "B Kabupaten",
      phone: "+6281200000001",
      role: "regionalOfficer",
      scope: { level: "regency", code: region },
    });
    const province = account({
      name: "A Provinsi",
      phone: "+6281200000002",
      role: "regionalOfficer",
      scope: { level: "province", code: "92" },
    });
    const noPhone = account({ role: "regionalOfficer", scope: { level: "regency", code: region } });
    const elsewhere = account({
      phone: "+6281200000003",
      role: "regionalOfficer",
      scope: { level: "regency", code: "92.05" },
    });
    const desk = account({ phone: "+6281200000004" });
    for (const one of [regency, province, noPhone, elsewhere, desk]) await signInStaff(db, clock, one, TOKENS);
    expect(await identity.officers(`${region}.01.2001`)).toEqual([
      {
        id: regency.id,
        name: "B Kabupaten",
        position: "Analis",
        agency: "BNPB",
        number: "+6281200000001",
        level: "regency",
        signedInAtMs: clock.now(),
      },
      {
        id: province.id,
        name: "A Provinsi",
        position: "Analis",
        agency: "BNPB",
        number: "+6281200000002",
        level: "province",
        signedInAtMs: clock.now(),
      },
    ]);
  });

  test("an officer is listed for 30 days after signing in, and not once forgotten", async () => {
    const region = "93.06";
    const officer = account({
      phone: "+6281200000005",
      role: "regionalOfficer",
      scope: { level: "regency", code: region },
    });
    const token = await signInStaff(db, clock, officer, TOKENS);
    const listed = async () => (await identity.officers(`${region}.01.2001`)).map((one) => one.id);
    const signedIn = clock.now();
    clock.set(signedIn + OFFICER_LISTED_MS - 1);
    expect(await listed()).toEqual([officer.id]);
    clock.set(signedIn + OFFICER_LISTED_MS);
    expect(await listed()).toEqual([]);
    clock.set(signedIn);
    await forgetStaff(db, officer.id);
    expect(await listed()).toEqual([]);
    expect(await identity.resolve(asCookie(token))).toEqual({ kind: "anonymous" });
  });
});
