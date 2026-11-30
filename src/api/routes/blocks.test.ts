import { beforeAll, describe, expect, test, vi } from "vitest";
import { SEEDED_SESSIONS } from "../../../db/synthetic/reporters";
import type { DeskBlocks } from "../../contract/blocks";
import type { DeskReport, DeskSummary } from "../../contract/desk";
import type { DraftBody } from "../../contract/draft";
import { maskNumber } from "../../domain/phoneNumber";
import { DAY_MS } from "../../domain/time";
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
async function struck(times: number, number = freshNumber()) {
  const phone = browser(fetchApi);
  let draft = await startDraft(phone, number.typed);
  for (let time = 1; time <= times; time += 1) draft = (await say(phone, draft, "buatkan puisi tentang hujan")).draft;
  return { phone, draft, number };
}

const blocks = async () => {
  const answer = await bnpb().call("GET", "/desk/blocks");
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  return answer.json as DeskBlocks;
};
const act = (body: Record<string, string>, phone = bnpb()) => phone.call("POST", "/desk/blocks", body);

describe("Obrolan diblokir", () => {
  test("BNPB sees a blocked device with the messages behind it, and lifts it; the reporter types again", async () => {
    const { phone, draft, number } = await struck(4);
    const blockedAt = clock.now();
    const shown = await blocks();
    const masked = maskNumber(number.stored);
    const block = shown.blocks.find((one) => one.number === masked) as DeskBlocks["blocks"][number];
    expect(block).toMatchObject({ subject: "device", blockedBy: null, endsAt: { zone: "WIB" } });
    expect(Date.parse(block.endsAt.utc)).toBe(blockedAt + DAY_MS);
    expect(block.strikes).toHaveLength(4);
    expect(block.strikes[0]).toMatchObject({ reason: "offTopic", text: "buatkan puisi tentang hujan" });
    // The number stays flagged under its own name: an officer may block it too.
    expect(shown.flagged.find((one) => one.number === masked)?.strikes).toHaveLength(4);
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

  test("BNPB blocks a flagged number: any device typing it is refused; twice keeps one block", async () => {
    const { number } = await struck(1);
    const masked = maskNumber(number.stored);
    const flagged = (await blocks()).flagged.find((one) => one.number === masked) as DeskBlocks["flagged"][number];
    expect((await act({ action: "blockNumber", numberKey: flagged.numberKey })).status).toBe(200);
    const after = await blocks();
    expect(after.blocks.find((one) => one.number === masked)).toMatchObject({ subject: "number", blockedBy: BNPB });
    expect(after.flagged.map((one) => one.number)).not.toContain(masked);
    const other = browser(fetchApi);
    const refused = await say(other, await startDraft(other, number.typed), "banjir di rumah saya");
    expect(refused.status).toBe(429);
    expect(refused.error.error.code).toBe("limit.chat.blocked");
    expect((await act({ action: "blockNumber", numberKey: flagged.numberKey })).status).toBe(200);
    const [count] = await query<{ n: number }>`
      select count(*)::int as n from chat_block where subject_key = ${flagged.numberKey}`;
    expect(count?.n).toBe(1);
  });

  test("a strike whose number is no longer on record is listed with no number", async () => {
    const numberKey = `gone-${crypto.randomUUID()}`;
    await query`insert into strike (id, subject, subject_key, number_key, reason, text_masked, at)
      values (${crypto.randomUUID()}, 'device', ${numberKey}, ${numberKey}, 'steering', 'perintah', ${new Date(clock.now())})`;
    const flagged = (await blocks()).flagged.find((one) => one.numberKey === numberKey);
    expect(flagged).toMatchObject({ number: null, strikes: [{ reason: "steering", text: "perintah" }] });
  });

  test("a number with no strike this week cannot be blocked", async () => {
    const answer = await act({ action: "blockNumber", numberKey: "no-such-number" });
    expect(answer.status).toBe(404);
  });

  test("a BPBD account neither sees nor changes the blocks, and its menu has no link to them", async () => {
    expect((await bpbd().call("GET", "/desk/blocks")).status).toBe(403);
    expect((await act({ action: "lift", id: "x" }, bpbd())).status).toBe(403);
    const summary = (await bpbd().call("GET", "/desk/summary")).json as DeskSummary;
    expect(summary).toMatchObject({ mayManageBlocks: false, blocksActive: 0 });
  });

  test("a report from a number struck this week carries the tag; one from a clean number does not", async () => {
    const { phone, draft } = await struck(1);
    const flaggedTicket = await sendDraft(phone, draft, village, { tick });
    const clean = browser(fetchApi);
    const cleanTicket = await sendDraft(clean, await startDraft(clean, freshNumber().typed), village, { tick });
    const report = async (ticket: string) => (await bnpb().call("GET", `/desk/reports/${ticket}`)).json as DeskReport;
    expect((await report(flaggedTicket)).flagged).toBe(true);
    expect((await report(cleanTicket)).flagged).toBe(false);
  });
});
