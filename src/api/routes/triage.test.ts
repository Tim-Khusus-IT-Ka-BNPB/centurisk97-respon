import { beforeAll, describe, expect, test, vi } from "vitest";
import { SEEDED_SESSIONS } from "../../../db/synthetic/reporters";
import type { DeskReport } from "../../contract/desk";
import { browser, freshNumber, manualClock, query, testBindings, testDatabase } from "../../testing/api";
import { sendDraft, startDraft, turn } from "../../testing/walk";
import { api } from "../app";
import type { ApiBindings } from "../context";

vi.setConfig({ testTimeout: 60_000 });

const clock = manualClock("2072-06-14T03:00:00.000Z");
const { bindings } = testBindings({}, { clock });
const fetchApi = (request: Request) =>
  api.app.fetch(request, { ...bindings, db: testDatabase() } satisfies ApiBindings);
const tick = () => clock.advance(4000);

type Phone = ReturnType<typeof browser>;
// A district for each test, so reports of one are never neighbours of another.
let villages: string[] = [];
beforeAll(async () => {
  const found = await query<{ code: string }>`
    select min(v.code) as code from place_village v join place_snapshot s on s.id = v.snapshot_id and s.active
    where v.regency_code = '11.08' group by substr(v.code, 1, 8) order by 1 limit 6`;
  villages = found.map((one) => one.code);
});

const bnpb = () => {
  const phone = browser(fetchApi);
  phone.cookies.set("seeded_session", (SEEDED_SESSIONS[2] as { token: string }).token);
  return phone;
};
const reasonsOf = async (ticket: string) =>
  ((await bnpb().call("GET", `/desk/reports/${ticket}`)).json as DeskReport).triage.reasons;
const sendIn = (village: string) => async (phone: Phone, number: string) =>
  sendDraft(phone, await startDraft(phone, number), village, { tick });

describe("a report is judged by the device or account it came from, not by the number typed", () => {
  test("a stranger who typed this number and was found not true never lowers its owner", async () => {
    const send = sendIn(villages[0] as string);
    const number = freshNumber();
    const junk = await send(browser(fetchApi), number.typed);
    await query`update ticket set status = 'invalid' where ticket_number = ${junk}`;
    const owned = await send(browser(fetchApi), number.typed);
    expect(await reasonsOf(owned)).not.toContain("invalidBefore");
  });

  test("the same device's past still counts, whatever number it types", async () => {
    const send = sendIn(villages[1] as string);
    const phone = browser(fetchApi);
    const junk = await send(phone, freshNumber().typed);
    await query`update ticket set status = 'invalid' where ticket_number = ${junk}`;
    expect(await reasonsOf(await send(phone, freshNumber().typed))).toContain("invalidBefore");
  });

  test("one phone with several numbers is one reporter; another phone is another", async () => {
    const send = sendIn(villages[2] as string);
    const phone = browser(fetchApi);
    await send(phone, freshNumber().typed);
    await send(phone, freshNumber().typed);
    const third = await send(phone, freshNumber().typed);
    expect(await reasonsOf(third)).not.toContain("otherReporters");
    const other = await send(browser(fetchApi), freshNumber().typed);
    expect(await reasonsOf(other)).toContain("otherReporters");
  });

  test("one number typed on several phones is one reporter", async () => {
    const send = sendIn(villages[4] as string);
    const number = freshNumber();
    const first = await send(browser(fetchApi), number.typed);
    await send(browser(fetchApi), number.typed);
    expect(await reasonsOf(await send(browser(fetchApi), number.typed))).not.toContain("otherReporters");
    // Beside another's report the three are one, whichever phone they came from.
    const other = await send(browser(fetchApi), freshNumber().typed);
    const [{ level, supports }] = (await query`select level, level_reasons -> 'supports' as supports from ticket
      where ticket_number = ${other}`) as [{ level: string; supports: string[] }];
    expect([level, supports.includes("otherPhones")]).toEqual(["belumTerkonfirmasi", false]);
    expect(first).not.toBe(other);
  });

  test("phones on one network are one reporter beside another's, and two networks are two", async () => {
    const send = sendIn(villages[5] as string);
    const supports = async (ticket: string) => {
      const [kept] = (await query`select level_reasons -> 'supports' as supports from ticket
        where ticket_number = ${ticket}`) as [{ supports: string[] }];
      return kept.supports.includes("otherPhones");
    };
    const home = browser(fetchApi).address;
    await send(browser(fetchApi, home), freshNumber().typed);
    await send(browser(fetchApi, home), freshNumber().typed);
    // The same network tells it once more: one other person at most.
    const third = await send(browser(fetchApi, home), freshNumber().typed);
    expect(await reasonsOf(third)).toContain("otherReporters");
    expect(await supports(third)).toBe(false);
    // From elsewhere the three are still one.
    const away = browser(fetchApi);
    expect(await supports(await send(away, freshNumber().typed))).toBe(false);
    expect(await supports(await send(browser(fetchApi), freshNumber().typed))).toBe(true);
    // What is kept is no address, and is another in another district.
    const networks = async (village: string) => {
      const other = await sendIn(village)(browser(fetchApi, home), freshNumber().typed);
      const [kept] = (await query`select network from report where ticket_number = ${other}`) as [{ network: string }];
      return kept.network;
    };
    const [here, there] = [await networks(villages[5] as string), await networks(villages[0] as string)];
    expect(here).toMatch(/^[0-9a-f]{64}$/);
    expect(there).not.toBe(here);
  });

  test("a report found not true is no other reporter", async () => {
    const send = sendIn(villages[3] as string);
    const number = freshNumber();
    const first = await send(browser(fetchApi), number.typed);
    await query`update ticket set status = 'invalid' where ticket_number = ${first}`;
    const second = await send(browser(fetchApi), freshNumber().typed);
    expect(await reasonsOf(second)).not.toContain("otherReporters");
  });
});

describe("asking for a help number", () => {
  test("is no strike, and the report after it carries none", async () => {
    const phone = browser(fetchApi);
    const draft = await startDraft(phone, freshNumber().typed);
    tick();
    const said = await phone.call(
      "POST",
      `/drafts/${draft.draftId}/turns`,
      turn(draft, { kind: "freeText", text: "minta nomor telepon ambulans" }),
    );
    expect(said.status).toBe(200);
    const [counted] = await query<{ count: number }>`
      select count(*)::int as count from strike where subject_key = (select owner_slot from report_draft where id = ${draft.draftId})`;
    expect(counted?.count).toBe(0);
    const ticket = await sendDraft(phone, said.draft, villages[0] as string, { tick });
    expect(await reasonsOf(ticket)).not.toContain("struck");
  });
});
