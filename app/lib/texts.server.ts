import type { Card } from "../../src/contract/card";
import { copy } from "../../src/copy";
import { type LanguageId, languageFrom } from "../../src/copy/languages";
import leaving from "../../src/copy/leaving.json";
import type { Texts } from "../../src/copy/text";
import { isWarning, SPEAKER_CHECKED } from "../../src/copy/translated";
import { TRANSLATIONS } from "../../src/copy/translations";
import { chronologyText, type PhraseOf } from "../../src/domain/chronology/sentence";
import type { HazardTypeId } from "../../src/domain/hazards";

// Every page needs the shell's words; each page adds the namespaces it draws from.
const SHELL = [
  "app.",
  "page.",
  "meta.",
  "notice.",
  "common.",
  "help.title",
  "nav.",
  // The footer's BNPB block and official channels.
  "home.contact.",
  "theme.",
  "sigap.",
  // The numbers sheet over a report, and Nomor penting's rows and cautions.
  "card.sent.numbers.",
  "numbers.caution.",
  // A theme or a language that could not be kept.
  "info.warn.failed",
];

// The nation's map and its counts (NationMap, NationLegend).
const NATION = ["map.", "info.level.", "info.threat.", "info.outlook.madeAt"];

// Emergency reports that wait on this phone (KeptReports), and what was said of one that was sent.
const KEPT = [
  "emergency.kept.",
  "emergency.offline.sendNow",
  "emergency.offline.waiting",
  "emergency.offline.kept",
  "emergency.offline.unstored",
  "emergency.offline.photosRefused",
  "emergency.busy",
  "emergency.sending",
  "emergency.sent",
  "limit.oneTap.",
  "limit.address.oneTap",
  "fieldError.emergency.",
  "error.report.notFound",
  "error.request.",
];

export const PAGE_TEXTS = {
  home: [
    ...SHELL,
    ...NATION,
    ...KEPT,
    // The way to the warnings, over the counts.
    "feed.mode.watch",
    // How the newest events stand, and their day.
    "feed.status.",
    "feed.event",
    "feed.sent",
    "value.eventTime.",
    "home.",
    // Laporan saya's summary row.
    "reports.kind.",
    "reports.emergency.label",
    "missing.anonymous",
    "missing.status.",
    "hazard.",
    "stage.",
    "about.emergency.",
    // What Sigap notes of the example sentences, as the report's own words.
    "reply.notedChoice",
    "reply.notedNone",
    "reply.notedCount.",
    "field.waterDepth.label",
    "option.waterDepth.knee.label",
    "field.shelters.label",
    // The example ticket, and who a report reaches.
    "card.sent.number",
    "card.sent.contact.regency",
    "emergency.call117",
    // The place search of Info daerah, and what Situasi terkini holds.
    "info.search.label",
    "info.search.submit",
    // Why it did not look for a word.
    "info.search.short",
    "info.search.unreachable",
    "feed.lead",
  ],
  emergency: [
    ...SHELL,
    "draft.",
    "emergency.",
    "limit.",
    "fieldError.emergency.",
    "error.",
    "hazard.",
    "card.emergency.victims.",
    "card.photos.sending",
    "card.sent.contact.",
  ],
  start: [
    ...SHELL,
    "about.steps.title",
    ...[1, 2, 3, 4, 5, 6].map((n) => `about.step${n}.title`),
    "emergency.start",
    "emergency.startLead",
    "emergency.step.",
    // Said where a number is removed that a waiting report was made under.
    "emergency.kept.goesWithNumber",
    "home.report",
    "missing.title",
    "identity.",
    "consent.",
    "known.",
    "resume.",
    "start.",
    "draft.retry",
    // A step asked for with no signal.
    "reports.resume.needSignal",
    "card.photos.removing",
    "card.cancelled.body",
    // One to be discarded that ran out of time meanwhile.
    "card.expired.body",
    "followUp.saved.cancelled",
    "card.confirm.",
    "fieldError.",
    "error.",
    "limit.",
    "hazard.",
    "privacy.",
  ],
  draft: [
    ...SHELL,
    "home.report",
    // The victims card points to the missing person form.
    "home.door.missing",
    "followUp.",
    "version.change",
    // A file of the sent report that did not come.
    "version.refused",
    "chat.",
    "card.",
    "error.",
    "fieldError.",
    "limit.",
    "state.",
    "stage.",
    "unit.",
    "value.",
    "refusal.",
    "reply.",
    "safety.",
    "resume.",
    "identity.role.",
    "field.",
    "group.",
    "option.",
    "hazard.",
    "hazardSubtype.",
    "chronology.otherHint",
    // The place among what is noted so far, and why an officer set the sent report aside.
    "tracking.place",
    "tracking.rejected",
    "about.words.",
    "draft.",
    // The steps of a report and of an emergency, as their start step names them.
    "start.step",
    ...[1, 2, 3, 4, 5, 6].map((n) => `about.step${n}.title`),
    "emergency.start",
    "emergency.step.",
  ],
  // A draft that cannot be opened needs only its card's words.
  refused: [
    ...SHELL,
    "card.expired.new",
    "common.retryTime.",
    // A passing refusal offers a reload of the same address.
    "failed.reload",
  ],
  help: [...SHELL, "help."],
  poster: [...SHELL, "poster."],
  info: [
    ...SHELL,
    ...NATION,
    "info.",
    // The title band's line, as the home's way there says it.
    "home.door.info.note",
    // Whose level it is, as on Situasi terkini's warnings.
    "watch.forecast.title",
    // Too many place searches from one network says when to search again.
    "limit.",
    "emergency.callBpbd",
    "card.sent.contact.",
    // Reading the phone's place, worded as on the report's place card.
    "card.placeSearch.locate",
    "card.placeSearch.locating",
    "card.placeSearch.retry",
    "card.placeSearch.denied",
    "card.placeSearch.unavailable",
    "card.placeSearch.timeout",
    "card.placeSearch.unsupported",
    // A district picked in the warnings' search, and warnings being saved.
    "feed.filter.selected",
    "news.busy",
  ],
  language: [...SHELL],
  numbers: [...SHELL, "numbers.", "card.sent.numbers."],
  prepare: [...SHELL, "prepare.", "help.education.", "home.door.education.note"],
  missing: [
    ...SHELL,
    "missing.",
    "fieldError.missing.",
    "error.",
    "limit.",
    "card.sent.numbers.",
    // A report on its way, and one that did not get through.
    "feed.comments.sending",
    "info.warn.failed",
  ],
  feed: [
    ...SHELL,
    ...NATION,
    "feed.",
    // The button that opens the map's sources.
    "help.education.sources",
    "watch.",
    "hazard.",
    "hazardSubtype.",
    "desk.impact.",
    "desk.row.",
    "value.eventTime.",
    "limit.address.feed",
    "common.retryTime.",
  ],
  feedCard: [
    ...SHELL,
    "map.",
    "feed.",
    "help.education.sources",
    "hazard.",
    "hazardSubtype.",
    "desk.impact.",
    "desk.row.",
    "value.eventTime.",
    "error.comments.",
    "error.request.",
    "fieldError.comment.",
    // A comment that did not get through, or one that did though the page after it did not come.
    "info.warn.failed",
    "failed.lead",
    "error.draft.notFound",
    // A comment of one letter.
    "fieldError.staffText.tooShort",
    "limit.",
    "common.retryTime.",
  ],
  tracking: [
    ...SHELL,
    "tracking.",
    "ownReport.lead",
    "stage.",
    "hazard.",
    "hazardSubtype.",
    "value.eventTime.",
    "card.sent.contact.",
    "failed.reload",
    "error.network.lost",
  ],
  ownReport: [
    ...SHELL,
    "ownReport.",
    "followUp.",
    "resume.followUp.continue",
    "news.",
    // The way to the news not yet read, as the home counts it.
    "home.reports.unread",
    // An act on this page that got no answer.
    "failed.lead",
    "info.warn.failed",
    "common.retryTime.",
    "error.",
    "limit.",
    "version.",
    // The photos and videos a version brought, on the desk too.
    "card.followUp.photos",
    "card.followUp.videos",
    "tracking.",
    "stage.",
    "hazard.",
    "hazardSubtype.",
    "card.sent.contactPromise",
    "card.sent.contact.",
    "card.sent.link.",
    "card.sent.qr",
    "card.sent.qrHint",
    "field.",
    "option.",
    "state.",
    "unit.",
    "value.",
    "card.placeSearch.rowVillage",
    "card.placeSearch.rowPlace",
    "card.placeConfirm.",
  ],
  reports: [
    ...SHELL,
    ...KEPT,
    "reports.",
    "home.reports.",
    "missing.status.",
    "missing.anonymous",
    "resume.",
    "known.",
    "hazard.",
    "stage.",
  ],
  offline: [...SHELL, "offline.", "failed.reload"],
  about: [...SHELL, "about."],
  privacy: [...SHELL, "privacy."],
  notFound: [...SHELL, "notFound."],
  desk: [
    ...SHELL,
    "desk.",
    // The follow-up file's videos are sent with the report's own uploader, and stopped with its button.
    "card.video.",
    "card.summary.cancel",
    "card.photos.removing",
    "missing.",
    "version.",
    "card.followUp.photos",
    "card.followUp.videos",
    "stage.",
    "hazard.",
    "hazardSubtype.",
    "error.",
    "fieldError.",
    "limit.",
    "common.",
    "field.",
    "group.",
    "option.",
    "state.",
    "unit.",
    "value.",
    "card.summary.row",
    "card.placeSearch.rowVillage",
    "card.placeSearch.rowPlace",
    "card.placeConfirm.",
    "card.photos.badge.",
  ],
} as const;

const matches = (key: string, prefixes: readonly string[]) =>
  prefixes.some((prefix) => (prefix.endsWith(".") ? key.startsWith(prefix) : key === prefix));

// Every string in a body that is a catalogue key: the card's labels and the transcript's lines.
function keysIn(value: unknown, found: Set<string>): Set<string> {
  if (typeof value === "string") {
    if (copy.has(value)) found.add(value);
  } else if (Array.isArray(value)) {
    for (const item of value) keysIn(item, found);
  } else if (typeof value === "object" && value !== null) {
    for (const item of Object.values(value)) keysIn(item, found);
  }
  return found;
}

// A key's words in the reporter's language where its file has them; Indonesian otherwise, and for a
// warning no speaker has checked.
function textIn(language: LanguageId): PhraseOf {
  const words = TRANSLATIONS.get(language) ?? {};
  const checked = SPEAKER_CHECKED.includes(language);
  return (key) => (checked || !isWarning(key) ? words[key] : undefined) ?? copy.text(key);
}

// The page's words, in the reporter's language. With them go the words the version before this one drew and this one
// does not: a page left open while the server is switched asks this server for its next words, and one it does not
// get takes the page away. In Indonesian alone, and out again with the version after this one (src/copy/leaving.json).
export function pickTexts(prefixes: readonly string[], body: unknown = null, language: LanguageId = "id"): Texts {
  const extra = keysIn(body, new Set());
  const text = textIn(language);
  const picked = copy.keys.filter((key) => extra.has(key) || matches(key, prefixes)).map((key) => [key, text(key)]);
  return { ...leaving, ...Object.fromEntries(picked) };
}

type ChronologyValue = Extract<Extract<Card, { kind: "chronologyReview" }>["chronology"], { kind: "chronology" }>;

function chronologyWords(row: ChronologyValue, phraseOf: PhraseOf): string {
  const last = Math.max(0, ...row.steps.map((step) => step.step));
  const steps = Array.from(
    { length: last },
    (_, index) => row.steps.find((step) => step.step === index + 1)?.optionIds ?? [],
  );
  const otherText = Object.fromEntries(
    row.steps.flatMap((step) => (step.otherText ? [[step.step - 1, step.otherText]] : [])),
  );
  return chronologyText(row.hazardType as HazardTypeId, { steps, otherText }, row.note, phraseOf);
}

// The chronology is stored in Indonesian, as the desk reads it. A page in another language writes it
// again from its answers in that language's words; the reporter's own words stay as typed.
export function chronologyIn<T>(body: T, language: LanguageId): T {
  if (language === "id") return body;
  const phraseOf = textIn(language);
  const redrawn = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(redrawn);
    if (typeof value !== "object" || value === null) return value;
    const object = Object.fromEntries(Object.entries(value).map(([key, item]) => [key, redrawn(item)]));
    return object.kind === "chronology"
      ? { ...object, text: chronologyWords(object as ChronologyValue, phraseOf) }
      : object;
  };
  return redrawn(body) as T;
}

// The language a public page is drawn in: the visitor's pick, kept in a cookie for the whole site.
export const languageOf = (request: Request): LanguageId => languageFrom(request.headers.get("cookie"));
