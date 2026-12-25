import {
  markProof,
  publicProofKey,
  publicProofs,
  type ShownRow,
  shownReports,
  shownTickets,
} from "../adapters/postgres/publicFeed";
import { referenceFile } from "../adapters/postgres/reports";
import type { Feed, FeedEntry, Newest, Watch } from "../contract/publicFeed";
import type { Cluster } from "../domain/clusters";
import { localDate } from "../domain/eventTime";
import { FEED_MOST, type FeedPeriod, feedSince } from "../domain/feedPeriod";
import type { EventTimeValue, PlaceValue } from "../domain/fieldState";
import { checkForecastFile, warningsOf } from "../domain/forecast";
import { impactOf } from "../domain/impact";
import { regencyPoint } from "../domain/nationMap";
import { DAY_MS } from "../domain/time";
import { checkVolcanoFile, volcanoSummary } from "../domain/volcano";
import { hmacKey } from "../platform/keys";
import type { StaffPrincipal } from "../ports/identity";
import type { ServiceBindings } from "./bindings";
import { CLUSTER_DAYS, clusterMap } from "./clusters";
import { changeTicket, type DeskChange } from "./desk";
import { at, draftZone } from "./draftView";
import { FEED_KEPT } from "./kept";
import { checkLimits, type LimitRefusal } from "./limits";

// The home points to it with the newest of them.
const NEWEST = 3;
// Everyone sees the same feed, so one read serves a process's readers for a minute.
const FEED_SECONDS = 60;
const PROOFS = 4;

export type FeedFilter = {
  readonly hazardType: string | null;
  readonly provinceCode: string | null;
  readonly period: FeedPeriod;
};

type States = Record<string, { readonly state: string; readonly value?: unknown }>;

const fieldValue = <T>(states: States, field: string): T | null => {
  const state = states[field];
  return state?.state === "value" ? (state.value as T) : null;
};

const rounded = (degrees: number) => Math.round(degrees * 1e4) / 1e4;

export function entryOf(row: ShownRow, id: string, reporters: number | null, proofs: readonly string[]): FeedEntry {
  const states = row.fields as States | null as States;
  const place = fieldValue<PlaceValue>(states, "place") as PlaceValue;
  const subtype = fieldValue<string>(states, "hazardSubtype");
  return {
    id,
    hazardType: row.hazard_type as FeedEntry["hazardType"],
    hazardSubtype: subtype === "unknown" ? null : subtype,
    status: row.status as FeedEntry["status"],
    place: {
      villageName: place.villageName,
      districtName: place.districtName,
      regencyName: place.regencyName,
      provinceName: place.provinceName,
    },
    centre:
      row.centre_lat === null || row.centre_lon === null
        ? null
        : { lat: rounded(row.centre_lat), lon: rounded(row.centre_lon) },
    eventTime: fieldValue<EventTimeValue>(states, "eventTime"),
    sentAt: at(Date.parse(row.sent_at), draftZone(row.village_code)),
    impact: impactOf(states),
    reporters,
    proofs: proofs.slice(0, PROOFS),
  };
}

// One card per cluster, told by its newest handled report; the rows come newest first.
function standingOf<Row extends { readonly ticket_number: string }>(
  shown: readonly Row[],
  clusterOf: ReadonlyMap<string, Cluster>,
): Map<string, Row> {
  const standing = new Map<string, Row>();
  for (const row of shown) {
    const key = clusterOf.get(row.ticket_number)?.tickets[0] ?? row.ticket_number;
    if (!standing.has(key)) standing.set(key, row);
  }
  return standing;
}

// Every report of the event this one tells of.
const membersOf = (clusterOf: ReadonlyMap<string, Cluster>, ticketNumber: string): readonly string[] =>
  clusterOf.get(ticketNumber)?.tickets ?? [ticketNumber];

// A card as the feed shows it: its newest handled report, the reporters of its cluster, and the
// photos of the work marked public on any report of it.
function cardEntry(
  row: ShownRow,
  id: string,
  clusterOf: ReadonlyMap<string, Cluster>,
  proofs: readonly { readonly id: string; readonly ticket_number: string }[],
): FeedEntry {
  const members = new Set(membersOf(clusterOf, row.ticket_number));
  const own = proofs.filter((proof) => members.has(proof.ticket_number)).map((proof) => proof.id);
  return entryOf(row, id, clusterOf.get(row.ticket_number)?.reporters ?? null, own);
}

// A card's id: made from its cluster's first ticket, so it names no ticket.
const cardIdOf = async (bindings: ServiceBindings, key: string) =>
  (await hmacKey(bindings.settings.keyHmacSecret, "feed", key)).slice(0, 16);

export type ShownCard = {
  readonly cardId: string;
  readonly tickets: readonly string[];
  // The report whose values the card shows.
  readonly ticketNumber: string;
};

// Every card the Alun-alun shows now, of every kind and time, also those a filter reaches past the
// newest the unfiltered feed reads: each by the key its id is made from. Kept as long as the feed.
const standingCards = (bindings: ServiceBindings) =>
  bindings.edge.keep(`${FEED_KEPT} cards`, FEED_SECONDS, async () => {
    const [shown, clusterOf] = await Promise.all([shownTickets(bindings.db), clusterMap(bindings)]);
    return [...standingOf(shown, clusterOf).entries()].map(([key, row]) => ({
      key,
      tickets: membersOf(clusterOf, row.ticket_number),
      ticketNumber: row.ticket_number,
    }));
  });

// The card a report shows on, with its id; null where the feed shows it on none. Only that card's id
// is made: the desk reads this with every report.
export async function cardOfReport(bindings: ServiceBindings, ticketNumber: string): Promise<ShownCard | null> {
  const card = (await standingCards(bindings)).find((one) => one.tickets.includes(ticketNumber));
  if (card === undefined) return null;
  return { cardId: await cardIdOf(bindings, card.key), tickets: card.tickets, ticketNumber: card.ticketNumber };
}

// The card the feed shows under this id; null where it shows none. Every card's id is made once for as
// long as the feed is kept, so a card opened by a shared link costs no more than a look.
export async function cardById(bindings: ServiceBindings, cardId: string): Promise<ShownCard | null> {
  const byId = await bindings.edge.keep(`${FEED_KEPT} card ids`, FEED_SECONDS, async () => {
    const cards = await standingCards(bindings);
    return new Map(await Promise.all(cards.map(async (card) => [await cardIdOf(bindings, card.key), card] as const)));
  });
  const card = byId.get(cardId);
  return card === undefined ? null : { cardId, tickets: card.tickets, ticketNumber: card.ticketNumber };
}

export type FeedAnswer =
  | { readonly kind: "ok"; readonly feed: Feed }
  | { readonly kind: "limit"; readonly refusal: LimitRefusal };

// The feed's newest events of a period, each by its key and its newest handled report's ticket. They are cut only once
// the reports are joined into events, so the thousands of one large disaster never push another event out. A report
// older than the clusters reach is an event of its own, so of those no more are read than the feed shows.
async function newestStanding(
  { db, clock }: ServiceBindings,
  { hazardType, provinceCode, period }: FeedFilter,
  clusterOf: ReadonlyMap<string, Cluster>,
): Promise<ReadonlyMap<string, string>> {
  const nowMs = clock.now();
  const of = { hazardType, provinceCode };
  const [latest] = period === "latest" ? await shownTickets(db, { ...of, most: 1 }) : [];
  const sinceMs = feedSince(period, nowMs, latest ? Date.parse(latest.sent_at) : null);
  const joinedMs = nowMs - CLUSTER_DAYS * DAY_MS;
  const [recent, alone] = await Promise.all([
    shownTickets(db, { ...of, since: new Date(Math.max(sinceMs ?? 0, joinedMs)) }),
    shownTickets(db, { ...of, since: new Date(sinceMs ?? 0), before: new Date(joinedMs), most: FEED_MOST }),
  ]);
  const standing = [...standingOf([...recent, ...alone], clusterOf)].slice(0, FEED_MOST);
  return new Map(standing.map(([key, one]) => [one.ticket_number, key]));
}

// What is being handled. One entry per cluster, told by its newest handled report.
function feedOf(bindings: ServiceBindings, filter: FeedFilter): Promise<Feed> {
  const key = `${FEED_KEPT}?hazard=${filter.hazardType ?? ""}&province=${filter.provinceCode ?? ""}&period=${filter.period}`;
  return bindings.edge.keep(key, FEED_SECONDS, async (): Promise<Feed> => {
    const clusterOf = await clusterMap(bindings);
    const keyOf = await newestStanding(bindings, filter, clusterOf);
    const tickets = [...keyOf.keys()];
    const [shown, proofs] = await Promise.all([
      shownReports(bindings.db, tickets),
      publicProofs(
        bindings.db,
        tickets.flatMap((ticket) => membersOf(clusterOf, ticket)),
      ),
    ]);
    const entries = await Promise.all(
      shown.map(async (row) =>
        cardEntry(row, await cardIdOf(bindings, keyOf.get(row.ticket_number) as string), clusterOf, proofs),
      ),
    );
    return { entries };
  });
}

export async function publicFeed(bindings: ServiceBindings, address: string, filter: FeedFilter): Promise<FeedAnswer> {
  const refusal = await checkLimits(bindings, [["address.feed", { kind: "address", bucket: address }]]);
  if (refusal) return { kind: "limit", refusal };
  return { kind: "ok", feed: await feedOf(bindings, filter) };
}

// The first few entries of that same kept feed, in short.
export async function newestEvents(bindings: ServiceBindings): Promise<Newest> {
  const { entries } = await feedOf(bindings, { hazardType: null, provinceCode: null, period: "all" });
  return {
    entries: entries.slice(0, NEWEST).map(({ id, hazardType, status, place, centre, eventTime, sentAt }) => ({
      id,
      hazardType,
      status,
      place,
      centre,
      eventTime,
      sentAt,
    })),
  };
}

export type FeedCardAnswer =
  | { readonly kind: "ok"; readonly entry: FeedEntry }
  | { readonly kind: "notFound" }
  | { readonly kind: "limit"; readonly refusal: LimitRefusal };

// One card the Alun-alun shows, by its id, wherever it stands in the feed.
export async function feedCard(bindings: ServiceBindings, address: string, cardId: string): Promise<FeedCardAnswer> {
  const refusal = await checkLimits(bindings, [["address.feed", { kind: "address", bucket: address }]]);
  if (refusal) return { kind: "limit", refusal };
  const card = await cardById(bindings, cardId);
  if (card === null) return { kind: "notFound" };
  const [[row], clusterOf, proofs] = await Promise.all([
    shownReports(bindings.db, [card.ticketNumber]),
    clusterMap(bindings),
    publicProofs(bindings.db, card.tickets),
  ]);
  // The kept cards may still name a report that left the feed by a change no officer made.
  if (row === undefined) return { kind: "notFound" };
  return { kind: "ok", entry: cardEntry(row, cardId, clusterOf, proofs) };
}

export type FeedProofAnswer =
  | { readonly kind: "file"; readonly bytes: Uint8Array }
  | { readonly kind: "notFound" }
  | { readonly kind: "limit"; readonly refusal: LimitRefusal };

// A photo of the work an officer marked public, of a report the feed shows.
export async function feedProof(bindings: ServiceBindings, address: string, proofId: string): Promise<FeedProofAnswer> {
  const refusal = await checkLimits(bindings, [["address.feed", { kind: "address", bucket: address }]]);
  if (refusal) return { kind: "limit", refusal };
  const key = await publicProofKey(bindings.db, proofId);
  const bytes = key === null ? null : await bindings.photos.get(key);
  return bytes === null ? { kind: "notFound" } : { kind: "file", bytes };
}

// An officer shows a photo of the work on the feed, or takes it off.
export function markProofPublic(
  bindings: ServiceBindings,
  staff: StaffPrincipal,
  ticketNumber: string,
  proofId: string,
  shown: boolean,
): Promise<DeskChange> {
  return changeTicket(bindings, staff, "addHandling", ticketNumber, async (_found, at) =>
    (await markProof(bindings.db, staff, ticketNumber, proofId, shown, at)) ? null : { kind: "notFound" },
  );
}

export type WatchAnswer =
  | { readonly kind: "ok"; readonly watch: Watch }
  | { readonly kind: "limit"; readonly refusal: LimitRefusal };

// What is on watch, for anyone: the outlook's regencies at Waspada or above today and the days ahead, and the volcanoes
// at Siaga or Awas, each from its upstream file as imported. The regencies are those the nation's map counts (maps.ts);
// an outlook too old for the map is still listed, under the time it was made, until its last day is over.
export async function watchView(bindings: ServiceBindings, address: string): Promise<WatchAnswer> {
  const refusal = await checkLimits(bindings, [["address.feed", { kind: "address", bucket: address }]]);
  if (refusal) return { kind: "limit", refusal };
  const today = localDate(bindings.clock.now(), "WIB");
  const [forecast, volcanoes] = await Promise.all([
    referenceFile(bindings.db, "forecast").then(checkForecastFile),
    referenceFile(bindings.db, "volcanoes").then(checkVolcanoFile),
  ]);
  return {
    kind: "ok",
    watch: {
      forecast:
        forecast === null || !forecast.kode.HJN?.hari.some((date) => date >= today)
          ? null
          : {
              madeAt: forecast.dibuat,
              regencies: warningsOf(forecast, today).map((one) => ({
                ...one,
                threats: [...one.threats],
                at: regencyPoint(one.regencyCode),
              })),
            },
      volcanoes:
        volcanoes === null ? null : { ...volcanoSummary(volcanoes), raised: [...volcanoSummary(volcanoes).raised] },
    },
  };
}
