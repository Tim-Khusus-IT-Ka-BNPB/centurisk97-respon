import { lastOneTap, offlineTicket, oneTapsOfDay, openEmergencies, sendOneTap } from "../adapters/postgres/emergency";
import { draftPhotos, insertPhoto } from "../adapters/postgres/photos";
import { knownProfiles, latestConsent, type ProfileRow } from "../adapters/postgres/reporters";
import { ownReports, reportByTicket } from "../adapters/postgres/reports";
import { takeSequence } from "../adapters/postgres/send";
import type { DeskEmergencies, DeskEmergency } from "../contract/desk";
import type { OneTapSent, OneTapStart } from "../contract/emergency";
import { emergencyStates, oneTapDayOpensAt, oneTapOpensAt, type VictimAnswer } from "../domain/emergency";
import { zoneOffsetMs } from "../domain/eventTime";
import type { FieldStates, PlacePoint, PlaceValue } from "../domain/fieldState";
import { completePercent } from "../domain/fields/applicable";
import type { HazardTypeId } from "../domain/hazards";
import { readExif, stripJpeg } from "../domain/jpeg";
import { evidenceOf, leveled, settle } from "../domain/level";
import { OFFLINE_PHOTOS, offlineMark, offlinePhotoClock } from "../domain/offline";
import { maskNumber } from "../domain/phoneNumber";
import { checkPhoto, type DeviceFix } from "../domain/photoChecks";
import { strikeSubject } from "../domain/strikes";
import { formatTicketNumber, ticketDay } from "../domain/ticketNumber";
import { MINUTE_MS } from "../domain/time";
import { triage } from "../domain/triage";
import { EMPTY_CONTENT } from "../domain/turn/content";
import { decide, run, sql } from "../platform/database";
import { sha256Hex } from "../platform/keys";
import type { Principal, StaffPrincipal } from "../ports/identity";
import type { ServiceBindings } from "./bindings";
import { at, draftZone } from "./draftView";
import { checkLimits, giveBack, type LimitRefusal } from "./limits";
import { locatePlace } from "./places";
import { senderOf } from "./reporters";
import { contactOf, trackingOf, trackingToken } from "./tracking";
import { networkOf } from "./triage";
import { messageLimits } from "./turn";

export type Reporter = Extract<Principal, { kind: "device" | "session" }>;

// The reporter last used on this phone or in this session. One tap reports under a reporter who
// has agreed before; nobody else is known here, and nothing is kept of them. A report that names who made it goes under
// them alone, and under nobody while their number is not on this phone.
async function reporterOf(bindings: ServiceBindings, principal: Reporter, sender?: string): Promise<ProfileRow | null> {
  const where = principal.kind === "device" ? { deviceId: principal.deviceId } : { reporterId: principal.reporterId };
  const known = await knownProfiles(bindings.db, where, new Date(bindings.clock.now()));
  if (sender === undefined) return known[0] ?? null;
  for (const one of known) if ((await senderOf(bindings, one.number_key)) === sender) return one;
  return null;
}

export async function oneTapStart(bindings: ServiceBindings, principal: Reporter): Promise<OneTapStart | null> {
  const profile = await reporterOf(bindings, principal);
  if (profile === null) return null;
  const [latest] = await ownReports(bindings.db, { ownerSlot: profile.owner_slot });
  const report = latest === undefined ? null : await reportByTicket(bindings.db, latest.ticketNumber);
  return {
    name: profile.name,
    maskedNumber: maskNumber(profile.number),
    sender: await senderOf(bindings, profile.number_key),
    contact: report === null ? { level: "national" } : (await trackingOf(bindings, report)).contact,
  };
}

export type OneTapAnswer =
  | ({ readonly kind: "sent" } & OneTapSent)
  | { readonly kind: "unknownReporter" }
  | { readonly kind: "place"; readonly rule: "outside" | "notFound" }
  | { readonly kind: "limit"; readonly refusal: LimitRefusal }
  // Its id from the phone is another reporter's report: refused for good, so the phone's queue drops it.
  | { readonly kind: "taken" };

// "Darurat sekali ketuk" (K90, D123, D124): the phone's point goes to the desk as an emergency.
// What a report made with no signal adds to the point: its kind, whether anyone is hurt, when it was
// made, and the id it was given on the phone (LR-03 to LR-05).
export type OfflineDetails = {
  readonly hazardType?: HazardTypeId;
  readonly victims?: VictimAnswer;
  // When the phone saved it and when the phone sent it, by the phone's clock: present only for a
  // report kept there with no signal. With whether the phone knew that clock was behind when it saved it.
  readonly takenAtMs?: number;
  readonly sentAtMs?: number;
  readonly clockBehind?: boolean;
  // How long ago the page that sends it made it, by no clock that can be set; none from a page opened since.
  readonly ageMs?: number;
  // Whether that page was in view all along, so the phone never slept and that measure is whole.
  readonly wasInView?: boolean;
  readonly clientId?: string;
  // Who it was made under. A report kept by an earlier version of the page names nobody.
  readonly sender?: string;
};

// The report sent before under this id, answered again only to its own number on its own phone. To any
// other reporter the id is taken: a final refusal that tells nothing of that report, its ticket or token.
async function sentBefore(
  bindings: ServiceBindings,
  profile: ProfileRow,
  clientId: string,
): Promise<OneTapAnswer | null> {
  const before = await offlineTicket(bindings.db, clientId);
  if (before === null) return null;
  if (before.numberKey !== profile.number_key || before.ownerSlot !== profile.owner_slot) return { kind: "taken" };
  const report = (await reportByTicket(bindings.db, before.ticketNumber)) as NonNullable<
    Awaited<ReturnType<typeof reportByTicket>>
  >;
  const place = (report.states.place as { readonly value: PlaceValue }).value;
  return {
    kind: "sent",
    ticketNumber: before.ticketNumber,
    trackingToken: await trackingToken(bindings.settings.keyHmacSecret, before.reportId),
    contact: await contactOf(bindings, place),
  };
}

export async function oneTapEmergency(
  bindings: ServiceBindings,
  principal: Reporter,
  address: string,
  reading: PlacePoint & OfflineDetails,
): Promise<OneTapAnswer> {
  const db = bindings.db;
  const profile = await reporterOf(bindings, principal, reading.sender);
  const consent = profile === null ? null : await latestConsent(db, profile.id);
  if (profile === null || consent === null) return { kind: "unknownReporter" };
  // Before anything is counted: a repeat is answered with its ticket, another reporter's id refused.
  if (reading.clientId) {
    const replayed = await sentBefore(bindings, profile, reading.clientId);
    if (replayed) return replayed;
  }
  const nowMs = bindings.clock.now();
  const counted = ["address.oneTap", { kind: "address", bucket: address }] as const;
  // A report kept on the phone can go twice at once (the one-tap page and the home both send it): the
  // copy that lands first is the report. The other, refused for landing second, is answered as above,
  // and its count is given back so the report counts once.
  const twin = async (wasCounted: boolean): Promise<OneTapAnswer | null> => {
    const first = reading.clientId ? await sentBefore(bindings, profile, reading.clientId) : null;
    if (first !== null && wasCounted) await giveBack(bindings, counted, nowMs);
    return first;
  };
  // The phone's clock is a note only: the event is placed at the time it reached the desk (LR-09).
  const { takenAtMs, sentAtMs, ageMs, clockBehind, wasInView } = reading;
  const mark =
    (takenAtMs ?? sentAtMs) === undefined
      ? null
      : offlineMark(takenAtMs, sentAtMs, nowMs, ageMs, clockBehind, wasInView);
  const sender = strikeSubject({ ownerSlot: profile.owner_slot, numberKey: profile.number_key });
  const deviceOpens = async () => oneTapOpensAt(await lastOneTap(db, sender, mark), nowMs);
  const tooSoon = await deviceOpens();
  if (tooSoon !== null)
    return (await twin(false)) ?? { kind: "limit", refusal: { limitId: "oneTap.device", retryAtMs: tooSoon } };
  const tooMany = oneTapDayOpensAt(await oneTapsOfDay(db, profile.number_key, profile.owner_slot, nowMs, mark), nowMs);
  if (tooMany !== null)
    return (await twin(false)) ?? { kind: "limit", refusal: { limitId: "oneTap.number", retryAtMs: tooMany } };
  const refusal = await checkLimits(bindings, [counted], nowMs);
  if (refusal) return (await twin(true)) ?? { kind: "limit", refusal };
  // A tap the service failed is none: the phone sends it again by itself, and its network keeps that count for the
  // others behind it.
  const failed = async (error: unknown): Promise<never> => {
    await giveBack(bindings, counted, nowMs);
    throw error;
  };
  const located = await locatePlace(bindings, reading);
  // The point may be a good one, so it is not refused.
  if (located.kind === "unavailable") return failed(new Error("place.unavailable"));
  if (located.kind !== "found") return (await twin(true)) ?? { kind: "place", rule: located.kind };
  const place = located.reading.village;
  const states: FieldStates = emergencyStates(
    {
      place: { state: "value", value: place, origin: "system" },
      hazardType: reading.hazardType
        ? { state: "value", value: reading.hazardType, origin: "tappedOption" }
        : { state: "notYetKnown" },
    },
    nowMs,
    draftZone(place.villageCode),
  );
  const day = ticketDay(nowMs);
  const reportId = crypto.randomUUID();
  const token = await trackingToken(bindings.settings.keyHmacSecret, reportId);
  // A one-tap emergency goes to its BPBD at once, read from the phone's own position.
  const sent = triage(
    {
      lifeAtRisk: true,
      place: "gps",
      livePhotos: 0,
      otherReporters: 0,
      history: "none",
      completePercent: completePercent(states),
      struck: false,
    },
    null,
  );
  // With no kind told, "other", which is never offered, stands for that alone.
  const hazardType = reading.hazardType ?? "other";
  // It has no words for an AI to read, and nothing stands behind it yet.
  const nothingYet = { otherPhones: 0, freshPhoto: false, data: null };
  const report = {
    reportId,
    trackingHash: await sha256Hex(token),
    draftId: crypto.randomUUID(),
    reporterId: profile.reporter_id,
    numberKey: profile.number_key,
    ownerSlot: profile.owner_slot,
    numberUnverified: principal.kind !== "session",
    network: await networkOf(bindings, address, { hazardType, villageCode: place.villageCode }),
    hazardType,
    villageCode: place.villageCode,
    sentAt: new Date(nowMs),
    content: { ...EMPTY_CONTENT, states },
    reporter: {
      name: profile.name,
      number: profile.number,
      role: profile.role,
      officerRegency: profile.officer_regency,
      officerPosition: profile.officer_position,
    },
    consent,
    completePercent: completePercent(states),
    emergency: { kind: "oneTap", victims: reading.victims ?? "unknown" },
    triage: sent,
    alarm: null,
    level: leveled(evidenceOf(sent.reasons, states, settle(null, null, false), nothingYet)),
    reading: null,
  } as const;
  const offline = reading.clientId ? { clientId: reading.clientId, mark } : null;
  return decide(async (): Promise<OneTapAnswer | null> => {
    const ticketNumber = formatTicketNumber(day, await takeSequence(db, day));
    if (await sendOneTap(db, { ...report, ticketNumber }, profile.id, offline))
      return { kind: "sent", ticketNumber, trackingToken: token, contact: await contactOf(bindings, place) };
    const first = await twin(true);
    if (first !== null) return first;
    // Only a tap that is there says "already sent": a race lost to none is run again.
    const retryAtMs = await deviceOpens();
    return retryAtMs === null ? null : { kind: "limit", refusal: { limitId: "oneTap.device", retryAtMs } };
  }).catch(failed);
}

export type OfflinePhoto = {
  // Which of the report's kept photos this is, from 0, so a send repeated after a lost answer
  // keeps it once.
  readonly index: number;
  readonly bytes: Uint8Array;
  readonly device: DeviceFix | null;
  readonly offsetMinutes: number | null;
  // When the phone saved the report, by the same clock its camera goes by.
  readonly savedAt: number | null;
};

export type OfflinePhotoAnswer =
  | { readonly kind: "kept"; readonly photos: number }
  | { readonly kind: "notFound" }
  | { readonly kind: "refused"; readonly rule: string }
  | { readonly kind: "limit"; readonly refusal: LimitRefusal };

// The id of a kept photo, the same each time the phone sends it: a UUID of version 8, cut from a fingerprint. Before,
// its version digits were the fingerprint's own; a photo stored under that id is the same photo.
async function keptPhotoIds(clientId: string, index: number): Promise<{ id: string; before: string }> {
  const hex = await sha256Hex(`${clientId}:${index}`);
  const cut = (version: string, variant: string) =>
    `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${version}${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
  return { id: cut("8", "8"), before: cut(hex.charAt(12), hex.charAt(16)) };
}

// A photo kept with a report made with no signal, sent after the report (LR-06). Only the phone or
// session that sent the report adds to it. The photo is checked against when the phone saved the
// report, not when it arrived; a refused photo leaves the report as it is.
export async function addOfflinePhoto(
  bindings: ServiceBindings,
  principal: Reporter,
  address: string,
  clientId: string,
  photo: OfflinePhoto,
): Promise<OfflinePhotoAnswer> {
  const [profile, ticket] = await Promise.all([reporterOf(bindings, principal), offlineTicket(bindings.db, clientId)]);
  if (profile === null || ticket === null || ticket.ownerSlot !== profile.owner_slot) return { kind: "notFound" };
  const { id, before } = await keptPhotoIds(clientId, photo.index);
  const kept = await draftPhotos(bindings.db, ticket.draftId);
  // The phone sends every kept photo again on each try until the last has gone: one kept before is no new message.
  if (kept.some((one) => one.id === id || one.id === before)) return { kind: "kept", photos: kept.length };
  const nowMs = bindings.clock.now();
  const counted = messageLimits(principal, address, ticket);
  const refusal = await checkLimits(bindings, counted, nowMs);
  if (refusal) return { kind: "limit", refusal };
  if (photo.index >= OFFLINE_PHOTOS || kept.length >= OFFLINE_PHOTOS) return { kind: "refused", rule: "tooMany" };
  const report = (await reportByTicket(bindings.db, ticket.ticketNumber)) as NonNullable<
    Awaited<ReturnType<typeof reportByTicket>>
  >;
  const place = (report.states.place as { readonly value: PlaceValue }).value;
  const checked = checkPhoto({
    bytes: photo.bytes,
    // A save time the service could not believe still tells whether the photo was taken with the report.
    nowMs: offlinePhotoClock(ticket.savedAt ?? photo.savedAt, nowMs),
    // One tap places a report at the phone's own point.
    placePoint: place.point as PlacePoint,
    count: kept.length,
    exif: readExif(photo.bytes),
    device: photo.device,
    fallbackOffsetMinutes: photo.offsetMinutes ?? zoneOffsetMs(draftZone(ticket.villageCode)) / MINUTE_MS,
  });
  if (checked.kind === "refused") return checked;
  const clean = stripJpeg(photo.bytes);
  if (clean === null) return { kind: "refused", rule: "broken" };
  const storeKey = `photos/${ticket.draftId}/${id}.jpg`;
  await bindings.photos.put(storeKey, clean).catch(async (error: unknown) => {
    // The store being away is not the sender's doing: their phone tries for as long as it is, and none of it counts.
    for (const one of counted) await giveBack(bindings, one, nowMs);
    throw error;
  });
  // The same photo sent twice at once lands once: its id and file are the same, so the copy that comes
  // second finds the row in place and is answered as kept.
  const keptRow = { ...checked, id, storeKey, bytes: clean.length, doubts: [] };
  await run(bindings.db, sql`${insertPhoto(ticket.draftId, keptRow, new Date(nowMs))} on conflict do nothing`);
  return { kind: "kept", photos: kept.length + 1 };
}

const SHOWN = 20;

// What rings in this account's region and nobody has opened: what the desk alarms for.
export async function emergencyList(bindings: ServiceBindings, staff: StaffPrincipal): Promise<DeskEmergencies> {
  const { open, ...ringing } = await openEmergencies(bindings.db, staff.scope, SHOWN);
  return {
    emergencies: open.map(({ villageCode, sentAt, ...one }) => ({
      ...one,
      hazardType: one.hazardType as DeskEmergency["hazardType"],
      sentAt: at(sentAt, draftZone(villageCode)),
    })),
    ringing,
  };
}
