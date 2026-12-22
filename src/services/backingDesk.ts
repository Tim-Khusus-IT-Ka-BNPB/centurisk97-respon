import { backedReport, backingOfReport, type QuakeTie, quakeOfReport } from "../adapters/postgres/backing";
import { signalsAround } from "../adapters/postgres/signals";
import type { DeskQuake, DeskReport } from "../contract/desk";
import type { Signal } from "../domain/backing";
import type { Zone } from "../domain/eventTime";
import { distanceKm, type Point } from "../domain/geo";
import { quakesToPick } from "../domain/quakeTie";
import { slideNote } from "../domain/slideWatch";
import { DAY_MS } from "../domain/time";
import type { ServiceBindings } from "./bindings";
import { at } from "./draftView";

// What the desk is shown of the data behind a report, and of the quake it tells of.

export async function backingView(
  bindings: ServiceBindings,
  reportId: string,
  zone: Zone,
): Promise<DeskReport["backing"]> {
  const kept = await backingOfReport(bindings.db, reportId);
  if (kept === null) return null;
  const { items, asked, silent, people } = kept.result;
  return {
    state: kept.state,
    checkedAt: at(kept.checkedAt, zone),
    ...people,
    items: items.map((item) => ({
      strength: item.strength,
      kind: item.kind,
      credit: item.credit,
      at: at(item.startsAtMs, zone),
      until: item.endsAtMs === null ? null : at(item.endsAtMs, zone),
      km: item.km,
      more: item.more,
      value: { ...item.value },
    })),
    asked: [...asked],
    silent: [...silent],
  };
}

const quakeOf = (signal: Signal, from: Point | null, zone: Zone): DeskQuake => ({
  source: signal.source,
  key: signal.key,
  at: at(signal.startsAtMs, zone),
  magnitude: Number(signal.value.magnitude),
  depthKm: signal.value.depthKm as number | null,
  place: String(signal.value.place),
  km: signal.point === null || from === null ? null : distanceKm(signal.point, from),
});

const tieView = (tie: QuakeTie, from: Point | null, zone: Zone) => ({
  madeBy: tie.madeBy,
  sure: tie.sure,
  quake: tie.quake === null ? null : quakeOf(tie.quake, from, zone),
  answer: tie.answer,
  by: tie.staffLabel,
  at: at(tie.at, zone),
});

export async function quakeView(
  bindings: ServiceBindings,
  ticketNumber: string,
  zone: Zone,
): Promise<NonNullable<DeskReport["quake"]>> {
  const report = await backedReport(bindings.db, ticketNumber);
  const { point, sentMs } = report;
  const [tie, quakes] = await Promise.all([
    quakeOfReport(bindings.db, report.reportId),
    signalsAround(bindings.db, ["quake"], new Date(sentMs - DAY_MS), new Date(sentMs), report.districtCode.slice(0, 5)),
  ]);
  return {
    tie: tie === null ? null : tieView(tie, point, zone),
    choices: quakesToPick(quakes, { point }, sentMs).map((quake) => quakeOf(quake, point, zone)),
  };
}

// Whether slopes are to be watched after this event, and until when; null for one marked not true.
export async function slideNoteView(
  bindings: ServiceBindings,
  found: {
    readonly ticketNumber: string;
    readonly status: string;
    readonly hazardType: string;
    readonly doubt: unknown;
  },
  zone: Zone,
): Promise<DeskReport["slideNote"]> {
  if (found.status === "invalid" || found.doubt !== null) return null;
  if (found.hazardType !== "flood" && found.hazardType !== "earthquake") return null;
  const report = await backedReport(bindings.db, found.ticketNumber);
  const tie = await quakeOfReport(bindings.db, report.reportId);
  const note = slideNote(report, { quake: tie?.quake ?? null, point: report.point }, bindings.clock.now());
  return note && { kind: note.kind, until: at(note.untilMs, zone), recorded: note.recorded };
}
