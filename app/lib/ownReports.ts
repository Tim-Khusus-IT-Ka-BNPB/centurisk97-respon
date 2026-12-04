import type { MeResponse } from "../../src/contract/draft";
import type { Instant } from "../../src/copy/time";
import type { MissingMine } from "./missingTypes";

export type OwnReport = MeResponse["reports"][number];

// One row of Laporan saya: a disaster report or a missing person report, with when it was sent.
export type OwnEntry =
  | { readonly kind: "disaster"; readonly at: Instant; readonly report: OwnReport }
  | { readonly kind: "missing"; readonly at: Instant; readonly missing: MissingMine };

// Both kinds in one list, newest first. A missing person report carries no zone, so its time is
// told in WIB, with the zone named.
export function ownEntries(reports: readonly OwnReport[], missing: readonly MissingMine[]): OwnEntry[] {
  return [
    ...reports.map((report) => ({ kind: "disaster" as const, at: report.sentAt, report })),
    ...missing.map((one) => ({
      kind: "missing" as const,
      at: { utc: one.createdAt, zone: "WIB" as const },
      missing: one,
    })),
  ].sort((a, b) => Date.parse(b.at.utc) - Date.parse(a.at.utc));
}
