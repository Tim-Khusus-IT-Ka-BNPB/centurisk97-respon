import { beforeAll, describe, expect, test, vi } from "vitest";
import { SEEDED_SESSIONS } from "../../../db/synthetic/reporters";
import { reporterLines } from "../../adapters/postgres/triage";
import type { BlockList, DeskBlocks } from "../../contract/blocks";
import type { DeskReport, DeskSummary } from "../../contract/desk";
import type { DraftBody } from "../../contract/draft";
import { maskNumber } from "../../domain/phoneNumber";
import { DAY_MS, HOUR_MS } from "../../domain/time";
import { AREA_HEADER, NETWORK_HEADER, toHeader } from "../../platform/whereabouts";
import { BLOCKS_PAGE_SIZE } from "../../services/blocks";
import { browser, freshNumber, manualClock, query, testBindings, testDatabase } from "../../testing/api";
import { sendDraft, startDraft, turn } from "../../testing/walk";
import { api } from "../app";
import type { ApiBindings } from "../context";

vi.setConfig({ testTimeout: 60_000 });

// A time of its own, so the strikes on the desk this week are only this file's.
const clock = manualClock("2072-05-12T03:00:00.000Z");
const { bindings } = testBindings({}, { clock });
const fetchApi = (request: Request) =>
  api.app.fetch(request, { ...bindings, db: testDatabase() } satisfies ApiBindings);
const tick = () => clock.advance(4000);

type Phone = ReturnType<typeof browser>;
const signedIn = (index: number): Phone => {
  const phone = browser(fetchApi);
  phone.cookies.set("seeded_session", (SEEDED_SESSIONS[index] as { token: string }).token);
  return phone;
};
const bnpb = () => signedIn(2);
const bpbd = () => signedIn(3);
const BNPB = "Pusdalops BNPB, Petugas Uji";

let village = "";
beforeAll(async () => {
  const [found] = await query<{ code: string }>`
    select v.code from place_village v join place_snapshot s on s.id = v.snapshot_id and s.active
    where v.regency_code = '11.08' order by v.code limit 1`;
  village = found?.code as string;
});

const say = (phone: Phone, draft: DraftBody, text: string) => {
  tick();
  return phone.call("POST", `/drafts/${draft.draftId}/turns`, turn(draft, { kind: "freeText", text }));
};

// A phone that typed this many requests for a poem under a number of its own.
async function struck(times: number, number = freshNumber(), phone = browser(fetchApi)) {
  let draft = await startDraft(phone, number.typed);
  for (let time = 1; time <= times; time += 1) draft = (await say(phone, draft, "buatkan puisi tentang hujan")).draft;
  return { phone, draft, number };
}

const deviceOf = async (draftId: string) => {
  const [found] = await query<{ owner_slot: string }>`select owner_slot from report_draft where id = ${draftId}`;
  return (found as { owner_slot: string }).owner_slot;
};

const blocks = async (list: BlockList = "blocked", page = 1) => {
  const answer = await bnpb().call("GET", `/desk/blocks?list=${list}&page=${page}`);
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  return answer.json as DeskBlocks;
};
const act = (body: Record<string, string>, phone = bnpb()) => phone.call("POST", "/desk/blocks", body);
const report = async (ticket: string) => (await bnpb().call("GET", `/desk/reports/${ticket}`)).json as DeskReport;

describe("Obrolan diblokir", () => {
  test("BNPB sees a blocked device with the messages behind it, and lifts it; the reporter types again", async () => {
    const { phone, draft, number } = await struck(4);
    const blockedAt = clock.now();
    const shown = await blocks();
    const masked = maskNumber(number.stored);
    const block = shown.blocks.find((one) => one.number === masked) as DeskBlocks["blocks"][number];
    expect(block).toMatchObject({ subject: "device", blockedBy: null, total: 4, endsAt: { zone: "WIB" } });
    expect(Date.parse(block.endsAt.utc)).toBe(blockedAt + DAY_MS);
    expect(block.strikes).toHaveLength(4);
    expect(block.strikes[0]).toMatchObject({ reason: "offTopic", text: "buatkan puisi tentang hujan" });
    expect(shown).toMatchObject({ list: "blocked", page: 1, flagged: [] });
    // A blocked device is listed once, under its block.
    expect((await blocks("flagged")).flagged.map((one) => one.number)).not.toContain(masked);
    const summary = (await bnpb().call("GET", "/desk/summary")).json as DeskSummary;
    expect(summary).toMatchObject({ mayManageBlocks: true });
    expect(summary.blocksActive).toBeGreaterThanOrEqual(1);
    expect((await say(phone, draft, "banjir di rumah saya")).status).toBe(429);
    expect((await act({ action: "lift", id: block.id })).status).toBe(200);
    expect((await blocks()).blocks.map((one) => one.id)).not.toContain(block.id);
    expect((await phone.call("GET", `/drafts/${draft.draftId}`)).draft.chatClosedUntil).toBeNull();
    expect((await say(phone, draft, "banjir di rumah saya")).status).toBe(200);
    // Lifting one already lifted changes nothing.
    expect((await act({ action: "lift", id: block.id })).status).toBe(200);
    const [stored] = await query<{ lifted_by: string }>`select lifted_by from chat_block where id = ${block.id}`;
    expect(stored?.lifted_by).toBe(BNPB);
  });

  test("a lifted block is no repeat: four more strikes close the chat for a day, not a week", async () => {
    const { phone, draft, number } = await struck(4);
    const masked = maskNumber(number.stored);
    const block = (await blocks()).blocks.find((one) => one.number === masked) as DeskBlocks["blocks"][number];
    expect((await act({ action: "lift", id: block.id })).status).toBe(200);
    clock.advance(HOUR_MS);
    let current = draft;
    for (let time = 1; time <= 4; time += 1) current = (await say(phone, current, "buatkan puisi tentang hujan")).draft;
    const keys = current.notices.map((notice) => notice.copyKey);
    expect(keys).toContain("refusal.blocked.day");
    expect(keys).not.toContain("refusal.blocked.week");
  });

  test("BNPB blocks a flagged device: its typing is refused, another device with the same number is not; twice keeps one block", async () => {
    const { phone, draft, number } = await struck(1);
    const key = await deviceOf(draft.draftId);
    const flagged = (await blocks("flagged")).flagged.find((one) => one.key === key);
    expect(flagged).toMatchObject({ subject: "device", number: maskNumber(number.stored), total: 1 });
    expect((await act({ action: "block", subject: "device", key })).status).toBe(200);
    expect((await blocks()).blocks.find((one) => one.number === maskNumber(number.stored))).toMatchObject({
      subject: "device",
      blockedBy: BNPB,
    });
    expect((await blocks("flagged")).flagged.map((one) => one.key)).not.toContain(key);
    const refused = await say(phone, draft, "banjir di rumah saya");
    expect(refused.status).toBe(429);
    expect(refused.error.error.code).toBe("limit.chat.blocked");
    const other = browser(fetchApi);
    expect((await say(other, await startDraft(other, number.typed), "banjir di rumah saya")).status).toBe(200);
    expect((await act({ action: "block", subject: "device", key })).status).toBe(200);
    const [count] = await query<{ n: number }>`select count(*)::int as n from chat_block where subject_key = ${key}`;
    expect(count?.n).toBe(1);
  });

  test("a stranger typing a reporter's number tags only the stranger's own device, never the reporter", async () => {
    const victim = browser(fetchApi);
    const number = freshNumber();
    const ticket = await sendDraft(victim, await startDraft(victim, number.typed), village, { tick });
    const { draft } = await struck(1, number);
    const stranger = await deviceOf(draft.draftId);
    expect((await report(ticket)).flagged).toBe(false);
    const listed = (await blocks("flagged")).flagged.filter((one) => one.number === maskNumber(number.stored));
    expect(listed).toEqual([expect.objectContaining({ subject: "device", key: stranger })]);
  });

  test("a signed-in account struck is listed as an account, and blocking it blocks its number", async () => {
    const numberKey = `account-${crypto.randomUUID()}`;
    await query`insert into strike (id, subject, subject_key, number_key, reason, text_masked, at)
      values (${crypto.randomUUID()}, 'number', ${numberKey}, ${numberKey}, 'dataRequest', 'minta data', ${new Date(clock.now())})`;
    const flagged = (await blocks("flagged")).flagged.find((one) => one.key === numberKey);
    expect(flagged).toMatchObject({ subject: "number", number: null, strikes: [{ reason: "dataRequest" }] });
    expect((await act({ action: "block", subject: "number", key: numberKey })).status).toBe(200);
    const [stored] = await query<{ subject: string; blocked_by: string }>`
      select subject, blocked_by from chat_block where subject_key = ${numberKey}`;
    expect(stored).toEqual({ subject: "number", blocked_by: BNPB });
  });

  test("a subject's latest ten strikes are shown, with how many there were", async () => {
    const key = `device-${crypto.randomUUID()}`;
    for (let time = 0; time < 12; time += 1)
      await query`insert into strike (id, subject, subject_key, number_key, reason, text_masked, at)
        values (${crypto.randomUUID()}, 'device', ${key}, ${key}, 'offTopic', ${`pesan ${time}`},
          ${new Date(clock.now() - time * 1000)})`;
    const flagged = (await blocks("flagged")).flagged.find((one) => one.key === key) as DeskBlocks["flagged"][number];
    expect(flagged).toMatchObject({ number: null, total: 12 });
    expect(flagged.strikes.map((one) => one.text)).toEqual(Array.from({ length: 10 }, (_, time) => `pesan ${time}`));
  });

  test("a week's block outlives the strikes shown: it is listed with none behind it", async () => {
    const key = `device-${crypto.randomUUID()}`;
    await query`insert into chat_block (id, subject, subject_key, number_key, starts_at, ends_at)
      values (${crypto.randomUUID()}, 'device', ${key}, ${key}, ${new Date(clock.now() - 6.5 * DAY_MS)},
        ${new Date(clock.now() + DAY_MS / 2)})`;
    const listed = (await blocks()).blocks.find((one) => one.number === null && one.total === 0);
    expect(listed).toMatchObject({ subject: "device", blockedBy: null, strikes: [] });
  });

  test("each list is counted and comes a page at a time, the one struck last first", async () => {
    clock.advance(HOUR_MS);
    const keys = Array.from({ length: BLOCKS_PAGE_SIZE + 1 }, () => `device-${crypto.randomUUID()}`);
    for (const [index, key] of keys.entries())
      await query`insert into strike (id, subject, subject_key, number_key, reason, text_masked, at)
        values (${crypto.randomUUID()}, 'device', ${key}, ${key}, 'offTopic', 'puisi', ${new Date(clock.now() - index)})`;
    const first = await blocks("flagged");
    expect(first.flagged.map((one) => one.key)).toEqual(keys.slice(0, BLOCKS_PAGE_SIZE));
    expect(first.counts.flagged).toBeGreaterThan(BLOCKS_PAGE_SIZE);
    expect(first).toMatchObject({ list: "flagged", page: 1, blocks: [] });
    expect(first.pageCount).toBe(Math.ceil(first.counts.flagged / BLOCKS_PAGE_SIZE));
    const second = await blocks("flagged", 2);
    expect(second.flagged[0]?.key).toBe(keys[BLOCKS_PAGE_SIZE]);
    const shown = await blocks();
    expect(shown.counts).toEqual(first.counts);
    expect(shown.pageCount).toBe(Math.ceil(shown.counts.blocked / BLOCKS_PAGE_SIZE));
    // With no list or page asked, the first page of blocks.
    expect((await bnpb().call("GET", "/desk/blocks")).json).toMatchObject({ list: "blocked", page: 1 });
    expect((await bnpb().call("GET", "/desk/blocks?list=other")).status).toBe(400);
  });

  test("the desk is told what the sender's browser named and where the server read its address to be", async () => {
    const phone = browser(fetchApi, undefined, {
      "user-agent":
        "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36",
      "sec-ch-ua-model": '"SM-A155F"',
      "sec-ch-ua-platform-version": '"15.0.0"',
      [AREA_HEADER]: toHeader("Bandung, West Java"),
      [NETWORK_HEADER]: toHeader("PT Telekomunikasi Selular"),
    });
    const { draft } = await struck(1, freshNumber(), phone);
    const key = await deviceOf(draft.draftId);
    const flagged = (await blocks("flagged")).flagged.find((one) => one.key === key) as DeskBlocks["flagged"][number];
    expect(flagged.strikes[0]).toMatchObject({
      device: "Chrome 142, Android 15, SM-A155F",
      area: "Bandung, West Java",
      network: "PT Telekomunikasi Selular",
    });
    // A phone that says nothing of itself is seen as nothing.
    const quiet = await struck(1);
    const quietKey = await deviceOf(quiet.draft.draftId);
    expect((await blocks("flagged")).flagged.find((one) => one.key === quietKey)?.strikes[0]).toMatchObject({
      device: null,
      area: null,
      network: null,
    });
  });

  test("a device or account with no strike this week cannot be blocked", async () => {
    expect((await act({ action: "block", subject: "device", key: "no-such-device" })).status).toBe(404);
  });

  test("a BPBD account neither sees nor changes the blocks, and its menu has no link to them", async () => {
    expect((await bpbd().call("GET", "/desk/blocks")).status).toBe(403);
    expect((await act({ action: "lift", id: "x" }, bpbd())).status).toBe(403);
    expect((await act({ action: "block", subject: "device", key: "x" }, bpbd())).status).toBe(403);
    const summary = (await bpbd().call("GET", "/desk/summary")).json as DeskSummary;
    expect(summary).toMatchObject({ mayManageBlocks: false, blocksActive: 0 });
  });

  test("a report from a struck device carries the tag, and its refused words reach neither the desk nor triage", async () => {
    const { phone, draft } = await struck(1);
    const flaggedTicket = await sendDraft(phone, draft, village, { tick });
    const clean = browser(fetchApi);
    const cleanTicket = await sendDraft(clean, await startDraft(clean, freshNumber().typed), village, { tick });
    const tagged = await report(flaggedTicket);
    expect(tagged.flagged).toBe(true);
    // The misuse is a triage reason; this walk reports someone trapped, so it is an emergency all the same.
    expect(tagged.triage).toMatchObject({ tier: "darurat", reasons: expect.arrayContaining(["lifeAtRisk", "struck"]) });
    expect(tagged.reporterWords.map((one) => one.text)).not.toContain("buatkan puisi tentang hujan");
    // Not even a report that tells no story: what code refused reaches no model.
    expect((await reporterLines(testDatabase(), draft.draftId, false)).words).not.toContain(
      "buatkan puisi tentang hujan",
    );
    const plain = await report(cleanTicket);
    expect(plain.flagged).toBe(false);
    expect(plain.triage.reasons).not.toContain("struck");
  });
});
