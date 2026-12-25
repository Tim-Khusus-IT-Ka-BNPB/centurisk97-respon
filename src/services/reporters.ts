import { addMessages, DRAFT_LIFE_MS, endDraft, isLive, type OpenDraft, openDraftOf } from "../adapters/postgres/drafts";
import { activeVillage } from "../adapters/postgres/places";
import {
  addConsent,
  createDevice,
  createDraft,
  deleteProfile,
  deleteUnusedReporters,
  knownProfiles,
  makeEmergency,
  profileById,
  profileBySlot,
  profileCount,
  profileOf,
  reporterIdOf,
  saveProfile,
  updateProfile,
  upsertReporter,
} from "../adapters/postgres/reporters";
import type { MeResponse } from "../contract/draft";
import type { PlaceValue } from "../domain/fieldState";
import type { Identity } from "../domain/identityForm";
import { LIMITS } from "../domain/limits";
import { ownerSlotOf, SESSION_SLOT } from "../domain/ownership";
import { maskNumber } from "../domain/phoneNumber";
import { PRIVACY } from "../domain/privacy";
import { type DraftContent, EMERGENCY_CONTENT, EMPTY_CONTENT } from "../domain/turn/content";
import { nextQuestion, stateFor } from "../domain/turn/next";
import { draftKind } from "../domain/turn/steps";
import { atomically, changedOne, decide, holds, inTurn, type Query, row, sql } from "../platform/database";
import { hmacKey, sha256Hex } from "../platform/keys";
import type { Principal } from "../ports/identity";
import type { ServiceBindings } from "./bindings";
import { cardFor } from "./cards";
import { draftZone, LIFE_LINE, at as shownAt } from "./draftView";
import { myReports } from "./tracking";

const DEVICE_KEY_BYTES = 32;

function newDeviceKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(DEVICE_KEY_BYTES));
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

// The first lines of every new draft: the greeting and the place question, or, with a poster's
// village, that village and the question after it.
function opening(draftId: string, at: Date, content: DraftContent, village: PlaceValue | null) {
  if (village === null)
    return {
      state: "place" as const,
      writes: addMessages(
        draftId,
        [
          { speaker: "assistant", copyKey: "chat.greeting", params: {}, cardKind: null },
          { speaker: "assistant", copyKey: "card.placeSearch.title", params: {}, cardKind: "placeSearch" },
        ],
        at,
      ),
    };
  const question = nextQuestion(content);
  const card = cardFor(question, content, {
    cardId: "",
    nowMs: at.getTime(),
    zone: draftZone(village.villageCode),
    reporter: { name: "", role: "citizen" },
    completePercent: 0,
    asked: {},
    photos: [],
    videos: 0,
  });
  return {
    state: stateFor(question, "place"),
    writes: addMessages(
      draftId,
      [
        { speaker: "assistant", copyKey: "chat.greeting", params: {}, cardKind: null },
        {
          speaker: "assistant",
          copyKey: "chat.posterPlace",
          params: { village: village.villageName, district: village.districtName },
          cardKind: null,
        },
        {
          speaker: "assistant",
          copyKey: card.titleKey,
          promptKey: card.promptKey,
          params: card.params,
          cardKind: card.kind,
        },
      ],
      at,
    ),
  };
}

// A new draft, with the open one ended first when it is past its 24 hours. The one-open-draft
// index refuses a second open draft, so a race between two of these ends in one draft.
function newDraft(
  numberKey: string,
  profileIdOf: Query,
  slot: string,
  open: OpenDraft | null,
  at: Date,
  emergency: boolean,
  village: PlaceValue | null,
) {
  const draftId = crypto.randomUUID();
  const expired = open === null ? [] : endDraft(open.id, "expired", at, sql`last_acted_at = ${open.lastActedAt}`);
  const base = emergency ? EMERGENCY_CONTENT : EMPTY_CONTENT;
  // The poster's village stands as set by the service; the reporter changes it on the summary.
  const content: DraftContent =
    village === null ? base : { ...base, states: { place: { state: "value", value: village, origin: "system" } } };
  const first = opening(draftId, at, content, village);
  return {
    draftId,
    writes: [
      ...expired,
      createDraft(draftId, numberKey, profileIdOf, slot, at, [LIFE_LINE], content, {
        state: first.state,
        villageCode: village?.villageCode ?? null,
      }),
      ...first.writes,
    ],
  };
}

// The village a poster's code named, when the active place data has it; anything else is ignored.
export const posterVillage = (bindings: ServiceBindings, code: string | null) =>
  code === null ? Promise.resolve(null) : activeVillage(bindings.db, code);

const STILL_OPEN = (draftId: string) =>
  holds(
    sql`exists (select 1 from report_draft where id = ${draftId} and state not in ('sent', 'cancelled', 'expired'))`,
  );

export type ConsentResult =
  | { readonly kind: "draft"; readonly draftId: string; readonly deviceKey: string | null }
  // Who reports is known, and no report is started: a missing person's report needs only that.
  | { readonly kind: "known"; readonly deviceKey: string | null }
  | { readonly kind: "deviceFull" };

// "Setuju" and "Ya": number, binding, profile, consent and the first draft are written together.
// Nothing exists before this. A repeated post returns the draft already open. With no draft asked
// for, everything but the draft is written.
export async function giveConsent(
  bindings: ServiceBindings,
  principal: Principal,
  identity: Identity,
  privacyVersion: number,
  emergency: boolean,
  village: PlaceValue | null = null,
  startDraft = true,
): Promise<ConsentResult> {
  const at = new Date(bindings.clock.now());
  const deviceKey = principal.kind === "anonymous" ? newDeviceKey() : null;
  const fingerprint = deviceKey === null ? null : await sha256Hex(deviceKey);
  const numberKey =
    identity.number === null ? null : await hmacKey(bindings.settings.keyHmacSecret, "number", identity.number);
  return decide(async (): Promise<ConsentResult | null> => {
    const db = bindings.db;
    let key: string;
    let deviceId: string | null = null;
    const writes: Query[] = [];
    if (principal.kind === "session") {
      const known = await row<{ number_key: string }>(
        db,
        sql`select number_key from reporter where id = ${principal.reporterId}`,
      );
      key = (known as { number_key: string }).number_key;
    } else {
      key = numberKey as string;
      if (principal.kind === "device") deviceId = principal.deviceId;
      else {
        deviceId = crypto.randomUUID();
        writes.push(createDevice(deviceId, fingerprint as string, at));
      }
      writes.push(upsertReporter(crypto.randomUUID(), identity.number as string, key, at));
    }
    const slot = deviceId ?? SESSION_SLOT;
    const reporterId = principal.kind === "session" ? principal.reporterId : await reporterIdOf(db, key);
    const existing = reporterId === null ? null : await profileBySlot(db, reporterId, slot);
    const max = LIMITS["device.numbers"].max;
    if (!existing && principal.kind === "device") {
      const counted = await row<{ count: number }>(db, sql`select ${profileCount(principal.deviceId)} as count`);
      if ((counted as { count: number }).count >= max) return { kind: "deviceFull" };
    }
    const profileIdOf = profileOf(key, slot);
    const turn = inTurn(deviceId ?? key);
    writes.push(saveProfile(crypto.randomUUID(), key, slot, deviceId, identity, at));
    // A second number on the same device in the same moment cannot pass the cap either.
    if (deviceId !== null) writes.push(holds(sql`${profileCount(deviceId)} <= ${max}`));
    writes.push(addConsent(crypto.randomUUID(), profileIdOf, privacyVersion, at));
    if (!startDraft) return (await atomically(db, [turn, ...writes])) === null ? null : { kind: "known", deviceKey };
    const open = reporterId === null ? null : await openDraftOf(db, reporterId, slot);
    const live = open !== null && isLive(open, at);
    if (open && live && !open.followUp) {
      const kept = await atomically(db, [
        turn,
        ...writes,
        STILL_OPEN(open.id),
        ...(emergency ? [makeEmergency(open.id)] : []),
      ]);
      return kept === null ? null : { kind: "draft", draftId: open.id, deviceKey };
    }
    // News not sent yet never stands in for the report being started, least of all an emergency.
    const dropped = open !== null && live ? endDraft(open.id, "cancelled", at) : [];
    const created = newDraft(key, profileIdOf, slot, live ? null : open, at, emergency, village);
    const done = await atomically(db, [turn, ...dropped, ...writes, ...created.writes]);
    return done === null ? null : { kind: "draft", draftId: created.draftId, deviceKey };
  });
}

export type StartResult =
  | { readonly kind: "draft"; readonly draftId: string }
  | { readonly kind: "openExists"; readonly draftId: string }
  | { readonly kind: "notFound" };

// A known reporter starts a draft with one tap. An open draft is replaced only after its confirm.
export async function startDraft(
  bindings: ServiceBindings,
  principal: Principal,
  profileId: string,
  replaceOpenDraft: boolean,
  edit: Omit<Identity, "number"> | null,
  emergency: boolean,
  village: PlaceValue | null = null,
): Promise<StartResult> {
  const at = new Date(bindings.clock.now());
  const slot = ownerSlotOf(principal);
  return decide(async (): Promise<StartResult | null> => {
    const profile = await profileById(bindings.db, profileId);
    if (!profile || profile.owner_slot !== slot) return { kind: "notFound" };
    if ("reporterId" in principal && profile.reporter_id !== principal.reporterId) return { kind: "notFound" };
    const open = await openDraftOf(bindings.db, profile.reporter_id, profile.owner_slot);
    const live = open !== null && isLive(open, at);
    if (open !== null && live && !replaceOpenDraft) return { kind: "openExists", draftId: open.id };
    const replaced = open !== null && live ? endDraft(open.id, "cancelled", at) : [];
    const created = newDraft(
      profile.number_key,
      sql`${profile.id}`,
      profile.owner_slot,
      live ? null : open,
      at,
      emergency,
      village,
    );
    const done = await atomically(bindings.db, [
      inTurn(profile.id),
      ...replaced,
      updateProfile(profile.id, edit, at),
      changedOne,
      ...created.writes,
    ]);
    return done === null ? null : { kind: "draft", draftId: created.draftId };
  });
}

// "Hapus dari perangkat ini": the binding goes, its open draft is cancelled, and the number row
// goes when nothing else uses it. Sent versions keep their own copy.
export async function removeProfile(
  bindings: ServiceBindings,
  principal: Principal,
  profileId: string,
): Promise<boolean> {
  if (principal.kind !== "device") return false;
  const at = new Date(bindings.clock.now());
  return decide(async (): Promise<boolean | null> => {
    const profile = await profileById(bindings.db, profileId);
    if (!profile || profile.device_id !== principal.deviceId) return false;
    const open = await openDraftOf(bindings.db, profile.reporter_id, profile.owner_slot);
    const done = await atomically(bindings.db, [
      ...(open === null ? [] : endDraft(open.id, "removedNumber", at)),
      deleteProfile(profile.id),
      changedOne,
      deleteUnusedReporters(sql`(${profile.reporter_id})`),
    ]);
    return done === null ? null : true;
  });
}

// GET /me: the numbers known on this device or in this session, each with its open draft, and
// the reports sent from them.
// A number as its own phone keeps it with a report that waits: the same once it is removed there and entered again.
export const senderOf = (bindings: ServiceBindings, numberKey: string): Promise<string> =>
  hmacKey(bindings.settings.keyHmacSecret, "sender", numberKey);

export async function knownReporters(bindings: ServiceBindings, principal: Principal): Promise<MeResponse> {
  const nowMs = bindings.clock.now();
  const where =
    principal.kind === "device"
      ? { deviceId: principal.deviceId }
      : principal.kind === "session"
        ? { reporterId: principal.reporterId }
        : null;
  const rows = where === null ? [] : await knownProfiles(bindings.db, where, new Date(nowMs - DRAFT_LIFE_MS));
  return {
    reports: await myReports(bindings, principal),
    knownReporters: await Promise.all(
      rows.map(async (row) => ({
        profileId: row.id,
        name: row.name,
        maskedNumber: maskNumber(row.number),
        sender: await senderOf(bindings, row.number_key),
        role: row.role,
        lastUsedAt: shownAt(row.last_used_at, "WIB"),
        openDraft:
          row.draft_id === null
            ? null
            : {
                draftId: row.draft_id,
                hazardType: row.draft_hazard_type,
                followUpOf: row.draft_follow_up_of,
                kind: draftKind(row.draft_follow_up_of, row.draft_emergency),
                lastActedAt: shownAt(row.draft_last_acted_at as Date, draftZone(row.draft_village_code)),
              },
      })),
    ),
    privacyVersion: PRIVACY.version,
    session:
      principal.kind === "session" ? { kind: "reporter" } : principal.kind === "staff" ? { kind: "staff" } : null,
  };
}
