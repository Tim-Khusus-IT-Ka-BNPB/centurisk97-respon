import {
  activeBlocks,
  addBlock,
  blockedUntil,
  latestBlockStart,
  liftBlock,
  numberStruck,
  type StrikeRecord,
  strikesSince,
} from "../adapters/postgres/strikes";
import type { BlockAction, DeskBlocks } from "../contract/blocks";
import { maskNumber } from "../domain/phoneNumber";
import { blockEnds } from "../domain/strikes";
import { DAY_MS } from "../domain/time";
import { atomically } from "../platform/database";
import type { StaffPrincipal } from "../ports/identity";
import type { ServiceBindings } from "./bindings";
import { admitted, type DeskAnswer } from "./desk";
import { at } from "./draftView";

// The desk shows the strikes of the last week.
const SHOWN_MS = 7 * DAY_MS;

const strikeView = (one: StrikeRecord) => ({ reason: one.reason, text: one.textMasked, at: at(one.at, "WIB") });

const masked = (number: string | null) => (number === null ? null : maskNumber(number));

// The blocks holding now with the strikes behind them, then the numbers struck this week that no
// number block holds, newest strike first.
export async function deskBlocks(bindings: ServiceBindings, staff: StaffPrincipal): Promise<DeskAnswer<DeskBlocks>> {
  const refused = await admitted(bindings, staff, "manageBlocks", "desk.read");
  if (refused) return refused;
  const nowMs = bindings.clock.now();
  const blocks = await activeBlocks(bindings.db, new Date(nowMs));
  const strikes = await strikesSince(bindings.db, new Date(nowMs - SHOWN_MS), new Date(nowMs));
  const numberBlocked = new Set(blocks.filter((one) => one.subject === "number").map((one) => one.key));
  const flagged = new Map<string, StrikeRecord[]>();
  for (const one of strikes)
    if (!numberBlocked.has(one.numberKey)) flagged.set(one.numberKey, [...(flagged.get(one.numberKey) ?? []), one]);
  return {
    kind: "ok",
    body: {
      blocks: blocks.map((one) => ({
        id: one.id,
        subject: one.subject,
        number: masked(one.number),
        endsAt: at(one.endsAt, "WIB"),
        blockedBy: one.blockedBy,
        strikes: strikes
          .filter((struck) =>
            one.subject === "number"
              ? struck.numberKey === one.key
              : struck.subject === "device" && struck.subjectKey === one.key,
          )
          .map(strikeView),
      })),
      flagged: [...flagged.values()].map((struck) => ({
        numberKey: (struck[0] as StrikeRecord).numberKey,
        number: masked((struck[0] as StrikeRecord).number),
        strikes: struck.map(strikeView),
      })),
    },
  };
}

// Lifts a block, or blocks a number struck this week, as long as a block of its own would last.
// Lifting one already over, or blocking a number already blocked, changes nothing.
export async function actOnBlocks(
  bindings: ServiceBindings,
  staff: StaffPrincipal,
  action: BlockAction,
): Promise<DeskAnswer<Record<string, never>>> {
  const refused = await admitted(bindings, staff, "manageBlocks", "desk.write");
  if (refused) return refused;
  const nowMs = bindings.clock.now();
  const now = new Date(nowMs);
  if (action.action === "lift") {
    await liftBlock(bindings.db, action.id, staff.label, now);
    return { kind: "ok", body: {} };
  }
  if (!(await numberStruck(bindings.db, action.numberKey, new Date(nowMs - SHOWN_MS), now)))
    return { kind: "notFound" };
  if ((await blockedUntil(bindings.db, null, action.numberKey, now)) !== null) return { kind: "ok", body: {} };
  const subject = { subject: "number", key: action.numberKey } as const;
  const latest = (await latestBlockStart(bindings.db, subject, now))?.getTime() ?? null;
  const block = {
    ...subject,
    id: crypto.randomUUID(),
    numberKey: action.numberKey,
    endsAt: new Date(blockEnds(nowMs, latest)),
    blockedBy: staff.label,
  };
  await atomically(bindings.db, [addBlock(block, now)]);
  return { kind: "ok", body: {} };
}
