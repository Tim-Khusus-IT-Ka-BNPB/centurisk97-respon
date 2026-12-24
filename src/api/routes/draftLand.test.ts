import { expect, test } from "vitest";
import { SEEDED_SESSIONS } from "../../../db/synthetic/reporters";
import { edgeCache } from "../../adapters/cache/edgeCache";
import type { DraftBody } from "../../contract/draft";
import { LIMITS, windowStart } from "../../domain/limits";
import { addressBucket } from "../../platform/address";
import { run, sql } from "../../platform/database";
import { hmacKey } from "../../platform/keys";
import type { EdgeCache } from "../../ports/edgeCache";
import { browser, freshNumber, manualClock, query, racing, testBindings, testDatabase } from "../../testing/api";
import { startDraft, turn } from "../../testing/walk";
import { api } from "../app";
import type { ApiBindings } from "../context";

const HOUR_MS = 3_600_000;
const START = "2026-11-24T03:00:00.000Z";
const [HERE, THERE] = ["11.08.01.2002", "11.08.03.2031"];
const { bindings } = testBindings({}, { clock: manualClock(START) });

const phoneOf = (given: ApiBindings = bindings) => browser((request) => api.app.fetch(request, given));
type Phone = ReturnType<typeof phoneOf>;
const landOf = (phone: Phone, draftId: string, given: ApiBindings = bindings) => {
  const cookie = [...phone.cookies].map(([name, value]) => `${name}=${value}`).join("; ");
  const headers = { "x-client-address": phone.address, cookie };
  return Promise.resolve(
    api.app.fetch(new Request(`http://localhost/api/drafts/${draftId}/land.svg`, { headers }), given),
  );
};
const placed = async (phone: Phone, draft: DraftBody, villageCode: string) => {
  const answer = await phone.call("POST", `/drafts/${draft.draftId}/turns`, turn(draft, { villageCode }));
  expect(answer.draft?.villageCode, JSON.stringify(answer.json)).toBe(villageCode);
  return answer.draft;
};

test("the land around the village the draft names, once it names one, and another when that changes", async () => {
  const phone = phoneOf();
  const draft = await startDraft(phone, freshNumber().typed);
  expect((await landOf(phone, draft.draftId)).status).toBe(404);
  const here = await placed(phone, draft, HERE);
  const answer = await landOf(phone, draft.draftId);
  expect([answer.status, answer.headers.get("content-type")]).toEqual([200, "image/svg+xml"]);
  const first = await answer.text();
  expect([...first.matchAll(/<symbol id="(\w+)"[^>]*><path [^>]*d="M/g)].map((one) => one[1])).toEqual([
    "land",
    "lines",
    "district",
    "village",
  ]);
  // It says nowhere in words which village it is.
  expect(first).not.toContain(HERE);
  const back = (await phone.call("POST", `/drafts/${draft.draftId}/turns`, turn(here, { kind: "back" }))).draft;
  await placed(phone, back, THERE);
  expect(await (await landOf(phone, draft.draftId)).text()).not.toBe(first);
});

test("only for whom the draft is shown to, while it is: not another phone, an officer or one with no sign-in", async () => {
  const clock = manualClock(START);
  const given = testBindings({}, { clock }).bindings;
  const phone = phoneOf(given);
  const draft = await startDraft(phone, freshNumber().typed);
  await placed(phone, draft, HERE);
  const other = phoneOf(given);
  await startDraft(other, freshNumber().typed);
  const officer = phoneOf(given);
  officer.cookies.set("seeded_session", (SEEDED_SESSIONS[2] as { token: string }).token);
  for (const one of [other, officer, phoneOf(given)]) {
    const [land, read] = [await landOf(one, draft.draftId, given), await one.call("GET", `/drafts/${draft.draftId}`)];
    expect(land.status).toBe(read.status);
    expect(land.status).toBeGreaterThanOrEqual(400);
  }
  // Looking at the land is no act on the draft: its day runs out as it would.
  clock.advance(23 * HOUR_MS);
  expect((await landOf(phone, draft.draftId, given)).status).toBe(200);
  clock.advance(2 * HOUR_MS);
  expect((await landOf(phone, draft.draftId, given)).status).toBe(410);
});

test("none once the report is called off", async () => {
  const phone = phoneOf();
  const draft = await placed(phone, await startDraft(phone, freshNumber().typed), HERE);
  expect((await landOf(phone, draft.draftId)).status).toBe(200);
  const asked = (await phone.call("POST", `/drafts/${draft.draftId}/turns`, turn(draft, { kind: "cancel" }))).draft;
  const ended = await phone.call("POST", `/drafts/${draft.draftId}/turns`, turn(asked, { kind: "confirm" }));
  expect(ended.draft.state).toBe("cancelled");
  expect((await landOf(phone, draft.draftId)).status).toBe(404);
});

test("counts as opening the draft does, to the same limit", async () => {
  const phone = phoneOf();
  const draft = await startDraft(phone, freshNumber().typed);
  await placed(phone, draft, HERE);
  const key = await hmacKey(bindings.settings.keyHmacSecret, "address", addressBucket(phone.address) as string);
  const window = new Date(windowStart("clockHour", bindings.clock.now())).toISOString();
  const counted = async () =>
    (
      await query<{ count: number }>`select count from rate_counter
      where limit_id = 'address.draftReads' and subject_key = ${key}`
    )[0]?.count ?? 0;
  const before = await counted();
  expect((await landOf(phone, draft.draftId)).status).toBe(200);
  expect(await counted()).toBe(before + 1);
  await run(
    testDatabase(),
    sql`update rate_counter set count = ${LIMITS["address.draftReads"].max}
      where limit_id = 'address.draftReads' and subject_key = ${key} and window_start = ${window}`,
  );
  expect((await landOf(phone, draft.draftId)).status).toBe(429);
});

test("many reports from one village draw it once in some minutes, apart from what else is kept", async () => {
  const clock = manualClock(START);
  let drawn = 0;
  const db = racing(
    async () => "pass",
    async (text) => {
      if (text.includes("place_village_shape")) drawn += 1;
    },
  );
  const never: EdgeCache = {
    keep: () => Promise.reject(new Error("kept among the feed's answers")),
    forget: () => {},
  };
  const given = { ...testBindings({}, { clock, edge: never, lands: edgeCache(clock) }).bindings, db };
  const lands: string[] = [];
  const look = async (villageCode: string) => {
    const phone = phoneOf(given);
    const draft = await startDraft(phone, freshNumber().typed);
    await placed(phone, draft, villageCode);
    drawn = 0;
    lands.push(await (await landOf(phone, draft.draftId, given)).text());
    return drawn;
  };
  expect(await look(HERE)).toBeGreaterThan(0);
  expect(await look(HERE)).toBe(0);
  expect(await look(THERE)).toBeGreaterThan(0);
  expect(lands[1]).toBe(lands[0]);
  expect(lands[2]).not.toBe(lands[0]);
  clock.advance(600_000);
  expect(await look(HERE)).toBeGreaterThan(0);
});

test("none where the village has no outline, or there is no place data", async () => {
  const phone = phoneOf();
  const draft = await startDraft(phone, freshNumber().typed);
  await placed(phone, draft, HERE);
  await run(testDatabase(), sql`update place_snapshot set active = false`);
  expect((await landOf(phone, draft.draftId)).status).toBe(404);
  await run(testDatabase(), sql`update place_snapshot set active = true`);
  await run(testDatabase(), sql`delete from place_village_shape where code = ${HERE}`);
  expect((await landOf(phone, draft.draftId)).status).toBe(404);
});
