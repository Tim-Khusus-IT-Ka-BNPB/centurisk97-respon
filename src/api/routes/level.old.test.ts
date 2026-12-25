import { readFileSync } from "node:fs";
import { expect, test, vi } from "vitest";
import { BACKING_STATES } from "../../domain/backing";
import { evidenceOf, leveled, type Settled } from "../../domain/level";
import type { TriageReason } from "../../domain/triage";
import { run } from "../../platform/database";
import { query, testDatabase } from "../../testing/api";
import { reportFrom } from "../../testing/doubt";

vi.setConfig({ testTimeout: 120_000 });

// Migration 0023 as the server applies it, statement by statement.
const MIGRATION = readFileSync(
  new URL("../../../db/migrations/0023_levels_for_all.sql", import.meta.url),
  "utf8",
).split("--> statement-breakpoint");
const apply = async (statements: readonly string[]) => {
  for (const text of statements) await run(testDatabase(), { text, values: [] });
};
const kept = async (ticket: string) =>
  (
    await query`select level, level_reasons as reasons, level_order as "order" from ticket
      where ticket_number = ${ticket}`
  )[0];

// What a triage kept of where a report is, of its sender's record and of misuse, the stronger word first.
const PLACES: readonly TriageReason[][] = [["searched"], ["gps"], ["gps", "doubted"]];
const HISTORIES: readonly TriageReason[][] = [[], ["handledBefore"], ["handledBefore", "invalidBefore"]];
const STRUCK: readonly TriageReason[][] = [[], ["struck"]];
// What was last found behind it: nothing looked up, or each thing data says with and without other people.
const BEHIND = [
  null,
  ...BACKING_STATES.flatMap((state) =>
    [false, true].flatMap((otherPhones) => [false, true].map((freshPhoto) => ({ state, otherPhones, freshPhoto }))),
  ),
];
const NOTHING = { junk: [], grounds: [], addressesReader: false, corrections: [], unlike: false } as const;

test("a report from before levels gets its own by the rule, from what is stored", async () => {
  const { ticket } = await reportFrom();
  const untouched = await reportFrom();
  const before = await kept(untouched.ticket);
  const [{ id }] = (await query<{
    id: string;
  }>`select report_id as id from ticket where ticket_number = ${ticket}`) as [{ id: string }];
  for (const column of ["level", "level_reasons", "level_order"])
    await apply([`alter table ticket alter column ${column} drop not null`]);
  for (const behind of BEHIND) {
    await query`delete from report_backing where report_id = ${id}`;
    if (behind !== null) {
      const { state, ...people } = behind;
      await query`insert into report_backing (report_id, checked_at, rules, state, result)
        values (${id}, now(), 2, ${state}, ${{ people }})`;
    }
    for (const inFolder of [false, true])
      for (const place of PLACES)
        for (const history of HISTORIES)
          for (const struck of STRUCK) {
            const reasons = [...place, ...history, ...struck];
            await query`update ticket set level = null, level_reasons = null, level_order = null,
              doubted = ${inFolder}, triage_reasons = ${reasons} where ticket_number = ${ticket}`;
            await apply([MIGRATION[1] as string]);
            // No reading of its words; what sits in the folder was read as no report by the rule before.
            const settled: Settled = { reading: inFolder ? "notAReport" : "none", ...NOTHING };
            // It kept only that there was another phone, and one was enough then.
            const withPhones = (otherPhones: number) =>
              leveled(
                evidenceOf(reasons, {}, settled, {
                  otherPhones: behind?.otherPhones ? otherPhones : 0,
                  freshPhoto: behind?.freshPhoto ?? false,
                  data: behind?.state ?? null,
                }),
              );
            const byRule = { ...withPhones(2), order: withPhones(1).order };
            expect(await kept(ticket), JSON.stringify({ behind, inFolder, reasons })).toEqual({
              ...byRule,
              level: inFolder ? "sampah" : byRule.level,
            });
          }
  }
  // The whole of it: a report the rule before left waiting stays in its list, a level that was kept is left as it
  // is, and from here on no report is without one.
  await query`delete from report_backing where report_id = ${id}`;
  await query`update ticket set level = null, level_reasons = null, level_order = null, doubted = false,
    triage_reasons = ${["searched"]} where ticket_number = ${ticket}`;
  await query`insert into report_doubt (ticket_number, state, kind, hazard_group, first_ai, second_ai, ai_model,
      checked_at)
    values (${ticket}, 'waiting', 'suspect', 'B', '{"plausible":"unlikely","concerns":[]}',
      '{"plausible":"unlikely","concerns":[]}', 'm', now())`;
  await apply(MIGRATION);
  expect(await query`select state from report_doubt where ticket_number = ${ticket}`).toEqual([{ state: "stayed" }]);
  expect((await kept(ticket))?.level).toBe("belumTerkonfirmasi");
  expect(await kept(untouched.ticket)).toEqual(before);
  const required = await query`select is_nullable from information_schema.columns
    where table_name = 'ticket' and column_name in ('level', 'level_reasons', 'level_order')`;
  expect(required).toEqual([{ is_nullable: "NO" }, { is_nullable: "NO" }, { is_nullable: "NO" }]);
});
