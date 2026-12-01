import {
  activeBlockCount,
  activeBlocks,
  addBlock,
  blockStarts,
  flaggedCount,
  flaggedSubjects,
  latestStrikeNumber,
  liftBlock,
  type StrikeRecord,
  strikesOf,
} from "../adapters/postgres/strikes";
import type { BlockAction, BlockList, DeskBlocks } from "../contract/blocks";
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

const strikeView = (one: StrikeRecord) => ({
  reason: one.reason,
  text: one.textMasked,
  at: at(one.at, "WIB"),
  device: one.device,
  area: one.area,
  network: one.network,
});

const masked = (number: string | null) => (number === null ? null : maskNumber(number));

const subjectId = (subject: string, key: string) => `${subject}:${key}`;

// A page holds this many devices and accounts.
export const BLOCKS_PAGE_SIZE = 20;

// Each subject's strikes, by subject.
async function strikesBySubject(
  bindings: ServiceBindings,
  subjects: readonly { readonly subject: "device" | "number"; readonly key: string }[],
  since: Date,
  now: Date,
): Promise<Map<string, StrikeRecord[]>> {
  const struck = new Map<string, StrikeRecord[]>();
  for (const one of await strikesOf(bindings.db, subjects, since, now)) {
    const id = subjectId(one.subject, one.subjectKey);
    struck.set(id, [...(struck.get(id) ?? []), one]);
  }
  return struck;
}

// One page of the blocks holding now with the strikes behind them, or of the devices and accounts
// struck this week that no block holds, the one struck last first. A device's number is the one typed
// on it, not proved.
export async function deskBlocks(
  bindings: ServiceBindings,
  staff: StaffPrincipal,
  query: { readonly list: BlockList; readonly page: number },
): Promise<DeskAnswer<DeskBlocks>> {
  const refused = await admitted(bindings, staff, "manageBlocks", "desk.read");
  if (refused) return refused;
  const nowMs = bindings.clock.now();
  const now = new Date(nowMs);
  const since = new Date(nowMs - SHOWN_MS);
  const counts = {
    blocked: await activeBlockCount(bindings.db, now),
    flagged: await flaggedCount(bindings.db, since, now),
  };
  const offset = (query.page - 1) * BLOCKS_PAGE_SIZE;
  const paged = {
    list: query.list,
    counts,
    page: query.page,
    pageCount: Math.ceil(counts[query.list] / BLOCKS_PAGE_SIZE),
  };
  if (query.list === "blocked") {
    const blocks = await activeBlocks(bindings.db, now, offset, BLOCKS_PAGE_SIZE);
    const struck = await strikesBySubject(bindings, blocks, since, now);
    return {
      kind: "ok",
      body: {
        ...paged,
        blocks: blocks.map((one) => {
          const behind = struck.get(subjectId(one.subject, one.key)) ?? [];
          return {
            id: one.id,
            subject: one.subject,
            number: masked(one.number),
            endsAt: at(one.endsAt, "WIB"),
            blockedBy: one.blockedBy,
            total: behind[0]?.total ?? 0,
            strikes: behind.map(strikeView),
          };
        }),
        flagged: [],
      },
    };
  }
  const subjects = await flaggedSubjects(bindings.db, since, now, offset, BLOCKS_PAGE_SIZE);
  const struck = await strikesBySubject(bindings, subjects, since, now);
  return {
    kind: "ok",
    body: {
      ...paged,
      blocks: [],
      flagged: subjects.map((one) => {
        const behind = struck.get(subjectId(one.subject, one.key)) as StrikeRecord[];
        const latest = behind[0] as StrikeRecord;
        return {
          subject: one.subject,
          key: one.key,
          number: masked(latest.number),
          total: latest.total,
          strikes: behind.map(strikeView),
        };
      }),
    },
  };
}

// Lifts a block, or blocks a device or account struck this week for as long as its own block would
// last. Lifting one already over, or blocking one already blocked, changes nothing.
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
  const subject = { subject: action.subject, key: action.key };
  const numberKey = await latestStrikeNumber(bindings.db, subject, new Date(nowMs - SHOWN_MS), now);
  if (numberKey === null) return { kind: "notFound" };
  const { endsMs } = blockEnds(nowMs, (await blockStarts(bindings.db, subject, now)).keptMs);
  const block = { ...subject, id: crypto.randomUUID(), numberKey, endsAt: new Date(endsMs), blockedBy: staff.label };
  await atomically(bindings.db, [addBlock(block, now)]);
  return { kind: "ok", body: {} };
}
