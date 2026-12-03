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
let villages: string[] = [];
beforeAll(async () => {
  const found = await query<{ code: string }>`
    select min(v.code) as code from place_village v join place_snapshot s on s.id = v.snapshot_id and s.active
    where v.regency_code = '11.08' group by substr(v.code, 1, 8) order by 1 limit 4`;
  villages = found.map((one) => one.code);
});

const bnpb = () => {
  const phone = browser(fetchApi);
  phone.cookies.set("seeded_session", (SEEDED_SESSIONS[2] as { token: string }).token);
  return phone;
};
const reasonsOf = async (ticket: string) =>
  ((await bnpb().call("GET", `/desk/reports/${ticket}`)).json as DeskReport).triage.reasons;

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
