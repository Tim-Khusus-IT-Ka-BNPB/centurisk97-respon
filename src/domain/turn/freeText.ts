import { checkEventTime, isHourOf, MONTH, namesATime, nearestHour, parseEventTimeText, withJam } from "../eventTime";
import type { Extraction, QuotedValue } from "../extraction";
import {
  countOf,
  countState,
  type EventTimeValue,
  type FieldState,
  type FieldStates,
  isSettled,
  quoted,
} from "../fieldState";
import { chosenHazardType, keepableFields } from "../fields/applicable";
import { type FieldId, fieldById } from "../fields/catalogue";
import { changesNews, isLocked, UNKNOWN_WORDS } from "../followUp";
import type { HazardTypeId } from "../hazards";
import type { FieldError } from "../identityForm";
import { asksForHelpNow, callsForRescue, lifeWords } from "../lifeWords";
import { LENGTHS } from "../limits";
import { type MaskedText, withoutTokens } from "../masking";
import { findNumbers } from "../numbers";
import { isCorrecting, refusedFields, tellsMoreOf, templateParse, withoutRefused } from "../templateParse";
import { folded, spoken, tidy, wordsOf } from "../text";
import { type TopicVerdict, topicGate } from "../topicGate";
import { RISK_COUNTS, riskTold } from "../triage";
import { versionChanges } from "../versions";
import { type DraftContent, type Question, questionFields } from "./content";
import { figurePutRight, tellsByNow, tellsOfDeadAlone, tellsOfLostAlone } from "./figures";
import { type AnswerContext, chronologyWithWords, noteOf, withoutOldNow } from "./forms";
import { foundOf, saysFound, saysLost, saysNoneLost } from "./found";
import { nextQuestion } from "./next";

export type FreeTextKind =
  | { readonly kind: "back" }
  | { readonly kind: "cancel" }
  | { readonly kind: "tooLong"; readonly length: number }
  | { readonly kind: "refused"; readonly topic: TopicVerdict }
  // "cek status": the reporter's sent reports are listed, nothing in the draft changes.
  | { readonly kind: "status" }
  // "tambah foto" and nothing else: the photo card opens again from the review.
  | { readonly kind: "photos" }
  | { readonly kind: "story" };

const BACK_WORDS = /^(?:kembali|balik|salah pilih|undo)$/i;
// "Batal pak", "maaf, hapus laporan saya", "gak jadi lapor". They only open the question whether to cancel.
const CANCEL_WORDS = new RegExp(
  "^(?:(?:maaf|tolong|saya|aku|kami|mau|ingin|pak|bu|min|kak) )*" +
    "(?:batal(?:kan|in)?(?: lapor(?:an(?:nya)?)?)?|cancel|hapus laporan(?:nya)?|(?:tidak |gak?)jadi(?: lapor)?)" +
    "(?: (?:saja|aja|pak|bu|min|kak|mas|mbak|ya|dong|deh|saya|ini|maaf))*$",
);
// "Cek status", and a question about one's own report: "laporan saya kemarin udah diproses belum pak?". Any other word
// may tell something, so the line is read as the story.
const STATUS_WORDS = /^(?:cek )?status$/;
const ASKS_STATUS =
  /\b(?:(?:status|kabar|perkembangan)(?:nya)?|gimana|gmn|bagaimana|sampai mana|di(?:proses|terima|baca|tanggapi|tindaklanjuti))\b/;
const ONLY_STATUS = new RegExp(
  `^(?:${[
    "laporan(?:ku|nya)?|cek|status(?:nya)?|kabar(?:nya)?|perkembangan(?:nya)?|gimana|gmn|bagaimana|sampai|mana|apa(?:kah)?",
    "di(?:proses|terima|baca|tindaklanjuti|tanggapi)|sudah|udah|udh|sdh|be?l[uo][mn]|blm|lom|tidak|gak?|kemarin|kemaren|tadi",
    "saya|aku|kami|yang|yg|mau|tanya|halo|maaf|permisi|tolong|ya|dong|sih|pak|bu|kak|mas|mbak|min|admin|sigap",
  ].join("|")})$`,
);
function asksStatus(text: string): boolean {
  const words = wordsOf(text);
  const said = words.join(" ");
  if (STATUS_WORDS.test(said)) return true;
  return /\blaporan/.test(said) && ASKS_STATUS.test(said) && words.every((word) => ONLY_STATUS.test(word));
}
// A wish to add a photo or video: "mau foto", "tambahkan foto kejadian", "2 orang luka, saya kirim fotonya".
const PHOTO_WORDS = /\b(?:foto|gambar|video)(?:nya)?\b/i;
// "Kirim", "mengirimkan", "ngirim", "nambahin", "lampirkan".
const SEND = "(?:me|men|meng|n|ng)?(?:kirim|irim|tambah|ambah|unggah|lampir)(?:kan|in)?";
const CHANGE = "(?:ubah|ganti|edit|hapus)(?:kan|in)?|salah(?! satu)";
const PHOTO_WISH = new RegExp(`\\b(?:mau|ingin|pengen|pingin|${SEND}|${CHANGE}|upload|coba|bisa|ada)\\b`, "i");
export const wishesPhoto = (text: string): boolean => PHOTO_WORDS.test(text) && PHOTO_WISH.test(text);
// The words of a wish and nothing else: how it is asked, who asks it, and that it is of what happened. Any other word
// tells the officers something ("ada foto jenazah"), so the line is read as the story.
const ONLY_WISH = new RegExp(
  `^(?:${[
    "(?:foto|gambar|video)(?:nya)?",
    "mau|ingin|pengen|pingin|coba|bisa(?:kah)?|ada|minta|mohon|tolong|boleh(?:kah)?|izin|ijin",
    `${SEND}|${CHANGE}|upload`,
    "saya|aku|gue|gw|kami|kita|pak|bu|kak|mas|mbak|min|admin|sigap",
    "ya|yah|dong|deh|nih|sih|kok|kan|lah|dulu|lagi|juga|dan|atau|untuk|buat|dari|di|yang|sini|ini|itu|sekarang|beberapa",
    "gimana|bagaimana|cara(?:nya)?|kenapa|apa(?:kah)?|tidak|gak?|gk|nggak?|enggak|tdk|tak|gabisa|be?l[uo][mn]|blm|lom",
    "halo|hai|maaf|permisi|oke|ok|makasih|terima|kasih|kejadian(?:nya)?|lokasi(?:nya)?|bencana|lapor(?:an)?",
  ].join("|")})$`,
);
// "Tolong kami, ada fotonya" calls for help.
const PLEA = /\btolong (?:saya|aku|kami|kita)\b/i;
const onlyWishesPhoto = (text: string): boolean =>
  wishesPhoto(text) && !PLEA.test(text) && wordsOf(text).every((word) => ONLY_WISH.test(word));

// What a typed message is, before anything reaches the model: a command, too long, off topic, or a story.
export function classifyFreeText(text: string): FreeTextKind {
  // One character can fold into many: what is read is as long as what it folds into.
  const length = Math.max(text.length, tidy(text).length);
  if (length > LENGTHS.message.max) return { kind: "tooLong", length };
  const words = tidy(text).replace(/[.!]+$/, "");
  if (BACK_WORDS.test(words)) return { kind: "back" };
  if (CANCEL_WORDS.test(wordsOf(spoken(text)).join(" "))) return { kind: "cancel" };
  if (asksStatus(text)) return { kind: "status" };
  if (onlyWishesPhoto(words)) return { kind: "photos" };
  // Someone in danger is never turned away: "jelaskan bagaimana cara keluar, saya terjebak".
  const isCry = lifeWords(text).length > 0 || callsForRescue(text) || asksForHelpNow(text);
  const topic = isCry ? null : topicGate(text);
  return topic ? { kind: "refused", topic } : { kind: "story" };
}

// Words to Sigap himself: a command, a yes or a no to what is on screen, a courtesy.
const TO_SIGAP = new RegExp(
  `^(?:${[
    "(?:di)?(?:kirim|ubah|ganti|edit|hapus|batal|lanjut)(?:kan)?|lewati|tunggu|sebentar|foto(?:nya)?",
    "send|submit|change|delete|cancel|next|skip|wait",
    "ya|iya|ok|oke|okay|okey|sip|siap|baik|benar|bener|betul|sudah|udah|cukup|selesai|be?l[uo][mn]|blm|lom|salah|keliru|bukan|jangan",
    "tidak|gak?|gk|e?ngg?ak?|tdk|tak|yes|no|correct|wrong|done",
    "terima|kasih|makasih|thanks|thank",
  ].join("|")})$`,
);
// And what goes with them.
const BESIDE_THEM = new RegExp(
  `^(?:${[
    "(?:laporan|lokasi|alamat|data|jawaban|kabar)(?:nya)?|semua(?:nya)?|yang|ini|itu|saya|aku|mau|ingin|punya|mohon",
    "saja|aja|dulu|sekarang|lagi|banyak|dong|deh|nih|pak|bu|min|kak|mas|mbak|sigap",
    "it|this|the|my|all|you|now|please|so|much|very|report|location|is",
  ].join("|")})$`,
);
// "Tolong" goes with a command alone: anywhere else it may call for help.
const PLEASE_DO = /\btolong (?=(?:di)?(?:kirim|ubah|ganti|edit|hapus|batal|tunggu))/g;

// What they tell the officers all the same: that something is wrong or is to be changed, or that it is over or not yet.
const REMARK = new RegExp(
  "\\b(?:salah|keliru|bukan|wrong|(?:di)?(?:ubah|ganti|edit)(?:kan)?|change|" +
    "(?:be?l[uo][mn]|blm|lom|tidak|gak?|gk|e?ngg?ak?|tdk|tak) (?:benar|bener|betul)|" +
    "(?:sudah|udah|be?l[uo][mn]|blm|lom|tidak|gak?|gk|e?ngg?ak?|tdk|tak|semua(?:nya)?) selesai)\\b",
);

function toSigap(text: string): "chatter" | "remark" | null {
  const said = withoutTokens(folded(text)).replace(PLEASE_DO, "");
  const words = wordsOf(said);
  if (!words.some((word) => TO_SIGAP.test(word))) return null;
  if (!words.every((word) => TO_SIGAP.test(word) || BESIDE_THEM.test(word))) return null;
  return REMARK.test(said) && !PHOTO_WORDS.test(said) ? "remark" : "chatter";
}

// "Lokasinya salah", "ubah lokasi", "belum selesai": short words that are the story's, whatever a model makes of them.
export const isRemark = (text: string): boolean => toSigap(text) === "remark";

// A line of those words alone tells the officers nothing else, so it is never the story: "sudah benar semua", "kirim".
// Any other word in it makes it one, and so does a card it answers. A bare "salah" under a question only asks it again.
export function isChatter(question: Question, text: string): boolean {
  if (question.kind === "textQuestion") return false;
  if (question.kind === "numberForm" && NONE_WORDS.test(spoken(text))) return false;
  if (question.kind === "eventTime" && namesATime(text)) return false;
  if (toSigap(text) === "chatter") return true;
  // Photos have a card of their own, still to come: a wish for it tells nothing either.
  return question.kind !== "summary" && ((isRemark(text) && longWords(text).length < 2) || onlyWishesPhoto(text));
}

// The words of a line that may tell something, and its figures: another short one is mostly "di" or "pak".
const longWords = (text: string): string[] => wordsOf(text).filter((word) => word.length > 3 || /\d/.test(word));

export type StoryResult =
  | {
      readonly kind: "applied";
      readonly content: DraftContent;
      readonly changed: readonly FieldId[];
      // Someone is in danger now, or more people are missing, dead or hurt than a figure told before, which no
      // answer holds.
      readonly heard: boolean;
    }
  | { readonly kind: "invalid"; readonly errors: readonly FieldError[] };

// The reporter's messages kept for the story, newest last; the steps are read from the last few.
const TOLD_KEPT = 40;

const NONE_WORDS = /^(?:tidak(?: ada)?|nihil)$/;

const OF_FIGURES =
  /^(?:yang|yg|jumlah|korban|orang|org|warga|jiwa|meninggal|dunia|tewas|wafat|mati|h?ilang|hanyut|(?:ter)?luka|c[ei]dera|md|dirawat|rawat|inap|berat|parah|ringan|dan|sama|jadi|ada|tidak|nihil|belum|blm|tahu|cuman?|hanya|saja|sj|aja|doang|ternyata|maaf|eh|itu|ya|kok|pak|bu|kak|min|mas|mbak)(?:nya)?$/;
const tellsOnlyFigures = (words: string): boolean =>
  wordsOf(words).every((word) => OF_FIGURES.test(word) || (word !== "seorang" && findNumbers(word).size > 0));
const VICTIM_COUNTS: readonly FieldId[] = ["dead", "missing", "injured", "injuredInpatient"];

// The current card answered in words: a time, a text answer, or "belum tahu" and "tidak ada" for a form.
function directAnswer(
  question: Question,
  { states }: DraftContent,
  message: MaskedText,
  words: string,
  context: AnswerContext,
): Partial<Record<FieldId, FieldState>> | FieldError {
  const text = spoken(message);
  // As the form's own buttons do, it leaves those told dead, missing or hurt.
  const fields = questionFields(question).filter((id) => !(VICTIM_COUNTS.includes(id) && countOf(states[id])));
  if (question.kind === "eventTime") {
    const parsed = parseEventTimeText(words, context.nowMs, context.zone);
    const told = (value: EventTimeValue) =>
      ({ eventTime: { state: "value", value, origin: "quote", quote: message } }) as const;
    if ("value" in parsed) return told(parsed.value);
    // Words that do not try to say when are more of the story, not a time to refuse.
    if (!namesATime(words)) return {};
    // Asked again, an hour alone is of the day told before.
    const { eventTime } = states;
    const held = eventTime?.state === "value" ? (eventTime.value as EventTimeValue) : null;
    const right = held && correctedTime(held, words, false, context);
    if (right) return told(right);
    return {
      fieldId: "date",
      rule: `time.${parsed.error === "dateFormat" ? "dateRequired" : parsed.error}`,
      params: { label: "card.timeCard.date" },
    };
  }
  if (question.kind !== "numberForm" && question.kind !== "textQuestion") return {};
  const quote = { origin: "quote", quote: message } as const;
  let state: FieldState | null = null;
  if (UNKNOWN_WORDS.test(text)) state = { state: "confirmedUnknown", ...quote };
  else if (NONE_WORDS.test(text)) state = { state: "none", ...quote };
  else if (question.kind === "textQuestion") state = { state: "value", value: message, ...quote };
  if (state === null) return {};
  return Object.fromEntries(fields.map((fieldId) => [fieldId, state]));
}

// A value read from the reporter's words, stored as a tapped answer would be: one option, several,
// or a none, with the words it came from.
function storyState(fieldId: FieldId, value: QuotedValue): FieldState {
  if (value.kind === "count") return countState(value.count, "quote", value.quote, value.translation);
  const source = quoted(value.quote, value.translation);
  if (value.kind === "text") return { state: "value", value: value.text, ...source };
  const field = fieldById(fieldId) as {
    readonly kind: string;
    readonly options: readonly { id: string; meaning?: string }[];
  };
  const [first] = value.optionIds;
  if (field.options.some((option) => option.id === first && option.meaning === "none"))
    return { state: "none", ...source };
  if (field.kind === "choice") return { state: "value", value: first as string, ...source };
  return { state: "value", value: { optionIds: value.optionIds, otherText: null }, ...source };
}

const RESCUE_NEEDED: Readonly<Partial<Record<FieldId, readonly string[]>>> = {
  trapped: ["seen", "heardOf"],
  medicalHelp: ["seriousInjuries", "suddenIllness", "both"],
};

// The whole message as the quote, with its Indonesian where it is in another language.
const inWords = (message: string, words: string) => quoted(message, words === message ? null : words);

// And so is a slope that still moves.
const DANGERS = { ...RESCUE_NEEDED, currentState: ["growing"] };
const isOneOf = (dangers: typeof RESCUE_NEEDED) => (id: FieldId, state: FieldState | undefined) =>
  state?.state === "value" && dangers[id]?.includes(state.value as string) === true;
const needsRescue = isOneOf(RESCUE_NEEDED);
const isDanger = isOneOf(DANGERS);

// The first answer that tells of someone dead, missing, hurt or trapped.
const tellsVictims = (states: FieldStates): FieldId | undefined =>
  VICTIM_COUNTS.find((id) => (countOf(states[id]) ?? 0) > 0) ??
  (Object.keys(RESCUE_NEEDED) as FieldId[]).find((id) => needsRescue(id, states[id]));

// Someone in danger whom the SI hears, or dead or missing with no figure told of them: "bapak saya udah ga ada".
export const hearsDanger = ({ lifeAtRisk, uncounted }: Extraction): boolean => lifeAtRisk || uncounted !== undefined;

// Whether the words tell of someone dead, or missing, with a figure or none. What may be of a thing is of no one where
// nobody is heard to be in danger.
const tellsOf = (id: FieldId, words: string, isHeard: boolean): boolean =>
  lifeWords(words).some(
    ({ dead, quote, unlikely }) =>
      (isHeard || !unlikely) && ((id === "dead" && dead) || (id === "missing" && saysLost(quote))),
  );

// Such words answer "Ada korban?" with a Ya, quoting the value that told it.
function victimsTold(states: FieldStates): FieldState | null {
  const state = states[tellsVictims(states) as FieldId];
  if (state === undefined || !("quote" in state)) return null;
  return { state: "value", value: "yes", ...quoted(state.quote, state.translation ?? null) };
}

// Words that put right what was told before, on any card; the AI says so too, in any language and for more ways to say
// it, and these stand when it is not asked or does not answer. "Ini bukan banjir biasa", "saya bukan warga sini",
// "harusnya ada perahu karet" and "jalannya salah arah" only tell more.
const FIGURE =
  "(?:\\d|(?:nol|satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh|sebelas|seratus|seribu|seorang|jam|pukul|pkl|tanggal|tgl|hari|kemarin|tadi|semalam)\\b(?!-))";
// What an answer is of, as it is named where it is put right.
const OF_ANSWER =
  "(?:yang|yg|jumlah|angka|data|korban|orang|warga|jiwa|meninggal|dunia|tewas|wafat|mati|h?ilang|hanyut|(?:ter)?luka|c[ei]dera|berat|sedang|parah|ringan|anak|tadi|itu|jam|waktu|tanggal|hari|mulai|kejadian|laporan|air|banjir|longsor|gempa|rumah|rusak|terendam|roboh|(?:peng|meng|ng)ungsi|dong)(?:nya)?";
const CLAUSE_END = "\\s*(?:[,.;:!]|$)";
const BUKAN = "bukan(?! (?:cuma|hanya|sekadar|sekedar|main|saja|hoaks|hoax|bohong|bercanda|becanda)\\b)";
const SURE = "(?<!\\b(?:tidak|tak|gak?|ngg?ak?|engg?ak?|kagak|tdk|gk) )";
const CORRECTION = new RegExp(
  [
    "\\b(?:koreksi|ralat)(?:nya)?\\b",
    // "Kalau tidak keliru" and "kalau tidak salah" are only unsure.
    `${SURE}\\bkeliru\\b`,
    "\\bmaksud(?:nya| saya|ku)\\b",
    // "Ubah yang meninggal jadi 2", "jumlah yang benar meninggal 2".
    `\\b(?:ubah|ganti|edit) (?:${OF_ANSWER} ){1,5}(?:men)?jadi ${FIGURE}`,
    `(?:^|[,.;:!] ?|\\b(?:maaf|eh|iya|ternyata|salah|bukan|(?<!\\bada )(?:jumlah|angka|data|info)(?:nya)?) )(?:${OF_ANSWER} ){0,3}(?:yang|yg) (?:benar|bener|betul)(?: (?:itu|adalah|cuma|hanya|ada|tuh|mah|${OF_ANSWER})){0,3} ${FIGURE}`,
    // "Harusnya 5", "harusnya yang meninggal dua orang", "5 orang harusnya".
    `\\b(?:se)?harusnya(?= (?:\\p{L}+ ){0,2}${FIGURE}|${CLAUSE_END})`,
    // "Yang tadi salah, 5 orang", "saya salah ketik".
    `${SURE}\\bsalah(?! (?:satu|seorang)\\b)(?= ${FIGURE}| (?:tulis|ketik|sebut|isi|pilih|pencet|tekan|hitung)|(?: (?:pak|bu|kak|min))?${CLAUSE_END})`,
    // "Bukan jam 6", "bukan yang tiga", but "bapak bukan seorang nelayan" tells what he is.
    `\\b${BUKAN}(?! seorang (?!yang |yg )\\p{L}) (?:\\p{L}+ )?${FIGURE}`,
    // "Bukan meninggal tapi luka berat".
    `(?<!\\b(?:saya|aku|kami|kita) )\\b${BUKAN}(?: (?!biasa\\b)[\\p{L}\\d.]+){1,5},? (?:tapi|tetapi|melainkan)\\b`,
    // "Rusak berat, bukan ringan".
    `(?<!(?:^|[.;] ?)(?:saya|aku|kami|kita)\\b[^.;]*), ?${BUKAN}(?: [\\p{L}\\d]+){1,3}${CLAUSE_END}`,
  ].join("|"),
  "iu",
);
export const isCorrection = (message: string): boolean => CORRECTION.test(withoutTokens(message));

// The half of a correction that is not so: "bukan jam 6".
const NOT_SO = /\bbukan\b.*?(?=\b(?:tapi|tetapi|melainkan)\b|[,;]|\.(?!\d)|$)/gi;
const REFUSES_TIME = /bukan (?:\p{L}+ )?(?:jam|pukul|pkl|tanggal|tgl|hari|kemarin|tadi|semalam)\b/iu;
const withoutWrongTime = (words: string): string =>
  words.replace(NOT_SO, (half) => (REFUSES_TIME.test(half) ? "" : half));
// A none takes the place of those told dead, missing or hurt only where the words put that right, and of nobody else:
// "di rt sebelah ga ada yang meninggal" is of the neighbours.
const OF_OTHERS =
  /\b(?:sebelah|seberang|sana|tetangga(?:nya)?|lain(?:nya)?|rt|rw|dusun|dsn|desa|kampung|kp|blok|gang|kelurahan|kecamatan)\b/;
const PUTS_RIGHT = /\b(?:bukan|salah|keliru|ralat|koreksi|ternyata)\b/;
const CLAUSE = /[.,;:!?\n]/;
const CLOCK = /\b(?:jam|jm|pukul|pkl|tanggal|tgl) ?[\d.:/]+/i;
// "Salah, ga ada yang meninggal", "yang 2 itu ga jadi meninggal", but not "2 luka, ga ada yang meninggal lagi".
function putsRight(words: string, none: string, count: number): boolean {
  const own = words.split(CLAUSE).find((clause) => folded(clause).includes(folded(none)));
  const names = (part: string) => count > 0 && findNumbers(part).has(count);
  return String(own).split(CLOCK).some(names) || PUTS_RIGHT.test(withoutWrongTime(folded(words)));
}
// "Eh jam 5 bukan jam 6, barusan 1 orang meninggal" puts the hour right, and no figure.
const putsHourRight = (words: string): boolean =>
  REFUSES_TIME.test(words) && !PUTS_RIGHT.test(withoutWrongTime(folded(words)));
// "Yang hilang tinggal 1", "sisa dua orang", but not "yang tinggal di rt 1".
const LEFT = /\b(?:tinggal|sisa(?:nya)?)((?: (?!di )[\p{L}\d]+){1,3})/gu;
const areLeft = (words: string, count: number): boolean =>
  [...folded(words).matchAll(LEFT)].some(([, told]) => findNumbers(told as string).has(count));

// Words that say when it happened, not merely "tadi pagi saya salah tulis".
const AN_HOUR =
  "(?:jam|pukul|pkl)\\s*(?:\\d|(?:satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh|sebelas|setengah)\\b)";
const SAYS_HOUR = new RegExp(`\\b${AN_HOUR}`, "i");
// Beside another answer put right, an hour in the middle of a clause tells of something else: "ambulans datang jam 8".
const HOUR_FIRST = new RegExp(`(?:^|[,.;:!]|\\b(?:koreksi|ralat|keliru|salah|harusnya)) *${AN_HOUR}`, "i");
// "24/12", "23-12-2026", "23 desember", and not the 3/4 of an RT and RW.
const A_DATE = `(?<![\\d/]|\\b(?:rt|rw|no|nomor|blok)[ .:]{0,3})(?:\\d{1,2}/\\d{1,2}|\\d{1,2}[/.-]\\d{1,2}[/.-]\\d{2,4}|\\d{1,2} (?:${MONTH}))\\b`;
const WRITTEN_DATE = new RegExp(A_DATE, "i");
const SAYS_WHEN = new RegExp(`\\b(?:tanggal|tgl)\\s*\\d|\\b(?:waktu|kejadian)(?:nya)?\\b|${A_DATE}`, "i");
// On the summary, words that say when it happened change the time without calling it wrong.
const HAPPENED = new RegExp(
  `\\b(?:(?:ke|ter)jadi(?:an)?(?:nya)?|waktunya) (?:\\p{L}+ ){0,2}(?:(?:jam|pukul|pkl|tanggal|tgl|hari|kemarin|tadi|semalam)\\b|${A_DATE})`,
  "iu",
);
const OF_WHEN =
  /^(?:\d|waktu|(?:ke|ter)jadi|sekitar|sejak|(?:kira|mungkin|kayaknya|sepertinya|setengah|seperempat|lewat|lebih|kurang|satu|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh|sebelas|belas|puluh|menit)$)/;
const tellsOnlyWhen = (words: string, correction: boolean): boolean =>
  longWords(correction ? withoutWrongTime(words) : words).every(
    (word) => OF_WHEN.test(word) || namesATime(word.split("nya")[0] as string) || (correction && isCorrecting(word)),
  );
// So does a date told with nothing else: "tanggalnya 23/12/2026". Beside other words it may be of the rain.
const isDateAlone = (words: string): boolean => WRITTEN_DATE.test(words) && tellsOnlyWhen(words, true);

// "Abaikan yang tadi" speaks of the message before, and "sekarang butuh makanan" of now: neither says when it began.
const NOT_WHEN =
  /\b(?:yang|yg|abaikan|lupakan|hapus|pesan saya) tadi\b(?! (?:pagi|siang|sore|petang|malam|malem|mlm|subuh|dini|jam|jm|pukul|pkl)\b)|\btadi(?= (?:saya |aku |kami )?(?:salah|keliru)\b)|\bsekarang\b/gi;

// "Anak saya tadi main di kali" says when the child played, not when it happened.
const EVERYDAY =
  /\b(?:(?:ber)?main|mandi|(?:me)?mancing|nyuci|mencuci|berenang|belanja|(?:pergi|berangkat) (?:ke )?(?:sekolah|pasar|sawah|ladang|kebun|kantor|kerja|laut))\b/i;
const MORE_CLAUSES = /[,.;:!?\n][^.!?]/;

type TimeRead = Exclude<EventTimeValue, { readonly kind: "olderThan30Days" }>;
const dayInWords = (localDate: string): string => localDate.split("-").reverse().join("/");
const timeInWords = (time: TimeRead): string =>
  dayInWords(time.localDate) + (time.kind === "dateTime" ? ` jam ${time.localTime}` : "");

const timeIn = (words: string, context: AnswerContext): TimeRead | null => {
  const read = parseEventTimeText(words, context.nowMs, context.zone);
  return "value" in read ? (read.value as TimeRead) : null;
};

// The clause that tells a time, for its quote: the rest of a story is told in its chronology. A time put together from
// more than one is quoted by the whole message, and so is one not read yet that more than one may tell.
const TIME_CLAUSE = /[;!?\n]|[.,](?!\d)/;
function clauseOf(message: string, words: string, context: AnswerContext, time?: TimeRead): string {
  const named = message.split(TIME_CLAUSE).filter(namesATime);
  const own = named.find((clause) => time && JSON.stringify(timeIn(clause, context)) === JSON.stringify(time));
  // A word of another language may only look like a time: "my leg is sore".
  const [only] = named.length === 1 && words === message ? named : [];
  return (own ?? only ?? message).trim();
}

// Words that tell of an hour still ahead in the west, and gone by in the east: seven in the morning, told in Papua at
// eight. Before the place is known they are kept, to be read in its zone.
const mayTellInTheEast = (words: string, content: DraftContent, { nowMs }: AnswerContext): boolean =>
  content.states.place?.state !== "value" &&
  !isSettled(content.states.eventTime) &&
  (["WITA", "WIT"] as const).some((zone) => "value" in parseEventTimeText(words, nowMs, zone));

const OF_HOUR = /\b(?:jam|jm|pukul|waktu) ?(?:nya\b|kejadian)/i;
// "Jamnya salah pak", "ralat jamnya".
const HOUR_WRONG =
  /\b(?:jam|jm|pukul|waktu) ?(?:kejadian)?(?:nya)?(?: (?:yang|yg|itu|juga)){0,2}[ ,]+(?:salah|keliru)\b|\b(?:salah|keliru|ralat|koreksi) (?:jam|jm|pukul|waktu)(?: ?nya)?\b/i;
// The time as corrected: null where the words tell none that can be read, undefined when they correct something else.
// "Jam 8, bukan jam 6" keeps the day already told, and the half of it, and "kejadiannya kemarin" its hour.
function correctedTime(
  before: EventTimeValue | null,
  message: string,
  besideOthers: boolean,
  context: AnswerContext,
): TimeRead | null | undefined {
  const refused = Array.from(message.matchAll(NOT_SO), ([half]) => half);
  const rest = String(message.split(NOT_SO));
  // "Ralat, 7 bukan 6" is of the hour where six was told, and nothing else is spoken of.
  const isHourRefused = (half: string) => before?.kind === "dateTime" && isHourOf(half.slice("bukan ".length), before);
  const isOfHour = !besideOthers && tellsOnlyWhen(rest, true) && refused.some(isHourRefused);
  const words = withJam(rest, OF_HOUR.test(message) || isOfHour);
  const hour = SAYS_HOUR.test(words);
  const saysHour = besideOthers ? HOUR_FIRST.test(words) : hour;
  const isWrong = saysHour || HOUR_WRONG.test(message) || refused.some((half) => REFUSES_TIME.test(half));
  if (!isWrong && !SAYS_WHEN.test(words) && !refused.some(namesATime)) return undefined;
  const read = timeIn(words, context);
  if (before === null || before.kind === "olderThan30Days") return read;
  const told = read ?? (hour ? timeIn(`${dayInWords(before.localDate)} ${words}`, context) : null);
  if (told === null) return isWrong ? null : undefined;
  const right = told.kind === "dateOnly" ? { ...before, localDate: told.localDate } : nearestHour(words, told, before);
  if (checkEventTime(right, context.nowMs) === null) return right;
  return told.kind === "dateOnly" ? told : null;
}

// On the summary and in a reopened group, words put right what was answered before.
const wordsCorrect = (question: Question, content: DraftContent): boolean =>
  question.kind === "summary" || content.overlay?.kind === "edit";

// What the AI takes as answered and need not look for; where words correct answers, the kind of disaster alone.
export function answeredFor(content: DraftContent, message: string): FieldStates {
  const { states } = content;
  if (wordsCorrect(nextQuestion(content), content) || isCorrection(message)) return { hazardType: states.hazardType };
  // Someone may be dead, missing or hurt after nobody was, and more by now than were; trapped or ill too, and a slope
  // may move again.
  const isOpen = (id: FieldId, state: FieldState) =>
    RISK_COUNTS.includes(id) ? tellsByNow(message) || !countOf(state) : id in DANGERS && !isDanger(id, state);
  return Object.fromEntries(Object.entries(states).filter(([id, state]) => !isOpen(id as FieldId, state)));
}

// Whether a message holds words of its own beside the ones its answers quote. Those of a correction, and what it says is
// not so, are none.
function tellsMore(message: MaskedText, answers: readonly { readonly quote: string }[], correction: boolean): boolean {
  let rest = withoutTokens(folded(message));
  for (const { quote } of answers) rest = rest.replace(folded(quote), "");
  if (correction) {
    const timeless = withoutWrongTime(rest);
    rest = withoutRefused(timeless);
    // "Bukan dua yang kejebak tiga, ...": the figure that is so went with the one that is not.
    const refused = timeless.split("").filter((letter, at) => letter !== rest[at]);
    if (findNumbers(refused.join("")).size > 1) return true;
  }
  return longWords(rest).filter((word) => !(correction && isCorrecting(word))).length > 1;
}

// Whether an answer now says something else than the words of it the chronology tells: the words that changed it
// follow them there, or the chronology would hold the wrong figure alone.
function outdatesStory(before: FieldStates, after: FieldStates): boolean {
  const note = noteOf(before.chronology);
  if (note === null) return false;
  return versionChanges(before, after).some(
    ({ from }) => from && "quote" in from && folded(note).includes(folded(from.quote)),
  );
}

const NOT_ONLY = /\b(?:cuman?|hanya|sekadar|sekedar|saja|aja|doang|juga|karena|krn|gara|akibat)\b/;
const kindsIn = (words: string): readonly HazardTypeId[] =>
  (templateParse(words as MaskedText) as Pick<Extraction, "hazardGuesses">).hazardGuesses.map((one) => one.hazardType);
// "Eh bukan banjir tapi longsor pak": the kind told before is not so, whatever the other one is. "Bukan cuma banjir",
// "bukan karena banjir" and "bukan banjir biasa, banjir bandang" leave it.
const refusesKind = (words: string, kind: HazardTypeId): boolean =>
  !NOT_ONLY.test(folded(words)) &&
  kindsIn(String(words.match(NOT_SO))).includes(kind) &&
  !kindsIn(String(words.split(NOT_SO))).includes(kind);

// Applies a story: the card's own answer, then each value the extraction kept. A value never
// replaces a settled answer, except where words correct it.
// Only words that are not the card's own answer are kept as the story.
export function applyStory(
  question: Question,
  content: DraftContent,
  message: MaskedText,
  extraction: Extraction,
  context: AnswerContext,
): StoryResult {
  // A time is read from Indonesian words, so words in another language are read as they were translated.
  const words = extraction.indonesian ?? message;
  const isCry = hearsDanger(extraction);
  const answer = directAnswer(question, content, message, words, context);
  const isNoTime = "rule" in answer;
  // An hour with no day is asked again. Told beside anything else, "anak saya hanyut jam 4 sore", it is of the story.
  if (isNoTime && tellsOnlyWhen(words, false) && !isCry && Object.keys(extraction.fields).length === 0)
    return { kind: "invalid", errors: [answer as FieldError] };
  const direct = isNoTime ? {} : answer;
  const isDirect = Object.keys(direct).length > 0;
  const correction = isCorrection(message) || extraction.correction;
  const onReview = wordsCorrect(question, content);
  const correcting = correction || onReview;
  const kind = chosenHazardType(content.states);
  const read = Object.entries(extraction.fields).map(
    ([id, value]) => [id as FieldId, value, storyState(id as FieldId, value)] as const,
  );
  const readStates: FieldStates = Object.fromEntries(read.map(([id, , state]) => [id, state]));
  // The missing are found where the words say it plainly, and the SI reads nobody dead, missing, hurt or in danger there.
  const isAnyoneRead = isCry || readStates.victims?.state === "value" || tellsVictims(readStates) !== undefined;
  const missing = countOf(content.states.missing) ?? 0;
  const found = `${message}${words}`.includes("?") ? null : foundOf(words, missing);
  const allFound = found && "all" in found && !isAnyoneRead ? found.all : null;
  // Whoever was told to be in danger stays so: a Ya and someone trapped are taken back by a tap alone.
  const { victims: ya } = content.states;
  const isToldByYa = (id: FieldId) =>
    ya !== undefined && "quote" in ya && tellsOf(id, ya.translation ?? ya.quote, true);
  const isAtRisk = content.lifeHeard === true || riskTold({}, content.states);
  const offered: Partial<Record<FieldId, FieldState>> = {};
  let moreAtRisk = false;
  // A none that what was told outweighs: its words are the story's, for the officers.
  let isRefused = false;
  for (const [id, value, state] of read) {
    const quote = value.translation ?? value.quote;
    const isNone = state.state === "none";
    // That nobody died says nothing of those hurt, missing or trapped.
    const ofDead = isNone && id === "victims" && tellsOfDeadAlone(quote);
    if (ofDead && extraction.fields.dead) continue;
    const fieldId = ofDead ? "dead" : id;
    const held = content.states[fieldId];
    const before = countOf(held) ?? 0;
    const { count } = value as { readonly count: number };
    // Beside a figure told before, how many more is no figure of all: the one told stands, and the words are the story's.
    // But "ralat, yang meninggal 1, yang 1 lagi luka berat" is of someone else.
    const tellsMore = (part: string) => tellsMoreOf(part, count);
    const isOfElse = correction && folded(words).split(folded(quote)).some(tellsMore);
    if (before > 0 && tellsMore(words) && !isOfElse) {
      moreAtRisk ||= RISK_COUNTS.includes(fieldId);
      continue;
    }
    // Nor does a smaller figure take its place, where nothing puts it right or says how many are left: one more who died
    // says nothing of the two before.
    // The card reopened to change that very figure takes it, where nothing but figures is told: "barusan 1 orang
    // meninggal di rs" is of one more.
    const isAsked =
      content.overlay?.kind === "edit" && questionFields(question).includes(fieldId) && tellsOnlyFigures(words);
    const isPutRight = isAsked || (correction && !putsHourRight(words));
    const isRest = fieldId === "missing" && found !== null && "some" in found;
    const isLeft = fieldId !== "dead" && areLeft(words, count);
    if (VICTIM_COUNTS.includes(fieldId) && count > 0 && count < before && !isPutRight && !isRest && !isLeft) {
      moreAtRisk ||= isAtRisk && RISK_COUNTS.includes(fieldId);
      isRefused = true;
      continue;
    }
    // Nobody died, told before, is not taken back by a figure whose own words tell of those swept away: beside it, where
    // more than that is quoted. It rings for them.
    const own = wordsOf(value.quote).length > 2 ? value.quote : message;
    if (fieldId === "dead" && held?.state === "none" && countOf(state) && tellsOfLostAlone(own)) {
      moreAtRisk = true;
      continue;
    }
    // A none of those told dead, missing or hurt, with a figure or by the Ya, is taken only where it puts them right.
    const isOfCount = isNone && VICTIM_COUNTS.includes(fieldId);
    const isOfTold = isOfCount && (before > 0 || isToldByYa(fieldId));
    const isRight =
      fieldId === "missing"
        ? allFound !== null || (saysNoneLost(quote) && (correcting || putsRight(words, quote, before)))
        : putsRight(words, quote, before);
    if (
      (fieldId === "trapped" && needsRescue(fieldId, held) && !needsRescue(fieldId, state)) ||
      (isNone && fieldId === "victims" && ya?.state === "value" && (isAtRisk || "quote" in ya)) ||
      (isOfCount && (isOfTold || isAtRisk) && OF_OTHERS.test(folded(words))) ||
      (isOfTold && !isRight) ||
      // "Udin udah ketemu" says nothing of whoever else is gone, though nobody told how many are.
      (isNone && fieldId === "missing" && isAtRisk && allFound === null && saysFound(quote))
    ) {
      isRefused = true;
      continue;
    }
    // Words of victims are taken on any card, against a "Tidak ada" too, and so is what puts a figure of them right.
    const victims = fieldId === "victims" && state.state === "value";
    // So are any after nobody or a not known, and more by now than were told: "skrg yg meninggal udah 3".
    const isMore =
      RISK_COUNTS.includes(fieldId) && (countOf(state) as number) > before && (before === 0 || tellsByNow(words));
    // And a danger after a no: "ga ada yang kejebak", and then "nenek saya kejebak di loteng".
    const isWorse =
      isDanger(fieldId, state) &&
      !isDanger(fieldId, held) &&
      (fieldId !== "currentState" || (kind ?? "landslide") === "landslide");
    if (!correcting && !victims && !isOfTold && !isMore && !isWorse && isSettled(held)) continue;
    offered[fieldId] = state;
  }
  // "Yang hilang 2 udah ketemu", after 2 missing: none is any more, whether or not the SI says so.
  if (allFound && missing > 0)
    offered.missing = {
      state: "none",
      ...(words === message ? quoted(allFound, null) : quoted(message, allFound)),
    };
  const right = correction && Object.keys(offered).length === 0 ? figurePutRight(words, content.states) : null;
  if (right) offered[right.fieldId] = countState(right.count, "quote", message, words === message ? null : words);
  Object.assign(offered, direct);
  // A Ya stays as it was told; a none or a not known gives way to words of victims, on any card, as does an
  // emergency's own answer.
  const victims = offered.victims?.state === "value" ? offered.victims : victimsTold(offered);
  if (victims && content.states.victims?.state === "value") delete offered.victims;
  else if (victims) offered.victims = victims;
  // A story that says when ("tadi malam jam 10") answers the time card too, and a correction the time told.
  const { eventTime, chronology } = content.states;
  const besideOthers = Object.keys(offered).some((id) => isSettled(content.states[id as FieldId]));
  // "Yg ilang tadi udah ketemu" says when they were found, or told of, and not when it happened.
  // Nor does an everyday thing told with nothing of an event.
  const ofElse =
    (missing > 0 && saysFound(words)) ||
    (EVERYDAY.test(words) &&
      !MORE_CLAUSES.test(words) &&
      Object.keys(offered).length === 0 &&
      kindsIn(words).length === 0 &&
      !isCry);
  let time: TimeRead | null | undefined;
  const when = isDirect ? words : String(words.split(NOT_WHEN));
  let timeWords = when;
  if (!isDirect && !isSettled(eventTime)) {
    // "Bukan jam 7, tapi tadi jam 5" tells of five.
    if (correction) timeWords = withoutWrongTime(when);
    time = ofElse ? null : timeIn(timeWords, context);
  } else if (!isDirect && (correction || (onReview && (HAPPENED.test(words) || isDateAlone(words))))) {
    const held = eventTime as FieldState;
    const before = held.state === "value" ? (held.value as EventTimeValue) : null;
    time = correctedTime(before, when, besideOthers, context);
  }
  // Put right as the west reads no hour, one kept until the place is known is put right as the east does.
  const { timeRead } = content;
  const east = { ...context, zone: "WIT" } as const;
  const eastern =
    correction && timeRead
      ? correctedTime(timeIn(timeRead.words, { ...east, nowMs: timeRead.atMs }), when, besideOthers, east)
      : undefined;
  if (time) {
    const quote = clauseOf(message, words, context, time);
    offered.eventTime = { state: "value", value: time, origin: "quote", quote };
  }
  const told = offered.eventTime as { readonly value: TimeRead } | undefined;
  const alone = JSON.stringify(told?.value) === JSON.stringify(timeIn(timeWords, context));
  const corrected =
    onReview || (correction && Object.keys(offered).some((id) => isSettled(content.states[id as FieldId])));
  const base = content.followUp?.base;
  const applicable = new Set(keepableFields({ ...content.states, ...offered }).map((field) => field.id));
  const states = Object.fromEntries(
    Object.entries(offered).filter(([id]) => applicable.has(id) && !(base && isLocked(base, id as FieldId))),
  ) as Partial<Record<FieldId, FieldState>>;
  const after = { ...content.states, ...states };
  // Each was read from these words, and quotes them.
  // A Ya to victims or to someone trapped says nothing of who or where, nor a time of what else its clause tells:
  // those words are still to be told.
  const tellsNotAll = ([id, state]: [FieldId, FieldState]): boolean => {
    if (id !== "eventTime") return (id === "victims" && state.state === "value") || needsRescue(id, state);
    const { quote } = state as { readonly quote: string };
    return !(isDateAlone(words) || tellsOnlyWhen(words === message ? quote : words, correction));
  };
  const answers = (Object.entries(states) as [FieldId, FieldState][])
    .filter((answer) => !tellsNotAll(answer))
    .map(([, state]) => state as { readonly quote: string });
  // A correction that changed nothing, or refuses a figure that stands, is told whole: what it says would be lost.
  const untaken =
    correction &&
    (versionChanges(content.states, after).length === 0 || refusedFields(message).some((id) => !(id in states)));
  const tells = untaken ? tellsMore(message, [], false) : tellsMore(message, answers, correction);
  // More of the story after the chronology is settled joins it. Words that correct answers join it where they tell
  // more than those. In news, words of a danger join it always, and so do words that change nothing else: they could
  // not be sent otherwise. Said again in the same words, it is there already.
  const settled = chronology?.state === "value";
  const { currentState } = states;
  const left = currentState?.state === "value" ? withoutOldNow(content, currentState.value) : content;
  const isOutdated = JSON.stringify(left.states.chronology) !== JSON.stringify(chronology);
  const joins =
    !content.told?.includes(message) &&
    ((settled && (tells || !corrected || isRefused)) ||
      (base && (tells || isCry || !changesNews(base, content.states, after))));
  if (isOutdated || (!isDirect && (joins || outdatesStory(content.states, after))))
    states.chronology = chronologyWithWords(
      left.states.chronology,
      message,
      chosenHazardType(content.states) as HazardTypeId,
      context.phraseOf,
    );
  const guessed = extraction.hazardGuesses.map((guess) => guess.hazardType);
  let guesses = [...new Set([...guessed, ...content.guesses])];
  // "Tidak tahu" is no kind to mark.
  const named = extraction.hazardGuesses.filter(({ subtype }) => subtype !== null && subtype !== "unknown");
  const subtypes = Object.fromEntries(named.map((guess) => [guess.hazardType, guess.subtype]));
  const changed = Object.keys(states) as FieldId[];
  let overlay = content.overlay;
  const own = questionFields(question);
  if (overlay?.kind === "edit" && changed.some((fieldId) => own.includes(fieldId)))
    overlay = { ...overlay, done: [...overlay.done, ...own] };
  // Another kind than the one told: its question comes again with that one marked, and the time stays as it was told.
  const isOther = guessed.some((guess) => guess !== kind);
  const canAskAgain = !base && overlay?.kind !== "cancelConfirm";
  // An hour called wrong, where no other can be read, does not stand unsaid: the time is asked again.
  const isHourOpen = canAskAgain && !content.emergency && time === null && eventTime?.state === "value";
  if (kind && isOther && canAskAgain && refusesKind(words, kind)) {
    guesses = guesses.filter((guess) => guess !== kind);
    overlay = { kind: "edit", groupId: "event", done: isHourOpen ? [] : ["eventTime"] };
  } else if (isHourOpen)
    overlay = { kind: "edit", groupId: "event", done: ["hazardType", "hazardSubtype", "chronology"] };
  const now: Partial<Record<FieldId, FieldState>> = { ...content.states, ...states };
  // What is open again a sent report would go on showing as if it stood: its news tells that it is not known.
  const leaveOpen = (id: FieldId) => {
    if (base?.[id]) now[id] = { state: "confirmedUnknown", ...inWords(message, words) };
    else delete now[id];
  };
  // Someone dead or missing told with no figure, after nobody was: how many is not known, and never made up.
  for (const id of ["dead", "missing"] as const)
    if (now[id]?.state === "none" && (tellsOf(id, words, isCry) || extraction.uncounted?.includes(id))) leaveOpen(id);
  // Where only some are found, how many are left is not sure, unless it is told.
  if (found && "some" in found && [null, ...found.some].includes(countOf(offered.missing))) leaveOpen("missing");
  const isHeard = isCry || moreAtRisk;
  // "Belum ada korban" says nothing of a danger told of later: whether anyone is hurt is asked once more. A sent
  // report keeps it, as its news rings by itself.
  if (isHeard && !base && !extraction.fields.victims && now.victims?.state === "none" && "quote" in now.victims)
    delete now.victims;
  let kept: Pick<DraftContent, "timeRead"> = {};
  const typed = { atMs: context.nowMs, quote: clauseOf(message, words, context) };
  // One put together from two messages is kept as its day and hour.
  if (told !== undefined)
    kept = { timeRead: { words: alone ? timeWords : timeInWords(told.value), atMs: context.nowMs } };
  else if (eastern?.kind === "dateTime") kept = { timeRead: { words: timeInWords(eastern), ...typed } };
  // The hour told was wrong, and no other can be read: it is asked.
  else if (eastern === null && namesATime(when)) kept = { timeRead: null };
  else if (!isDirect && !ofElse && !timeRead && mayTellInTheEast(timeWords, content, context))
    kept = { timeRead: { words: timeWords, ...typed } };
  return {
    kind: "applied",
    content: {
      ...left,
      ...(isHeard ? { lifeHeard: true } : {}),
      states: now,
      guesses,
      ...(named.length > 0 ? { subtypes: { ...content.subtypes, ...subtypes } } : {}),
      overlay,
      ...(content.emergency && victims ? { emergency: { victims: "yes" } } : {}),
      danger: null,
      ...kept,
      told: isDirect ? (content.told ?? []) : [...(content.told ?? []), message].slice(-TOLD_KEPT),
    },
    changed,
    heard: isHeard,
  };
}
