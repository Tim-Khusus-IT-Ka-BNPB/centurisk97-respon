import type { EventTimeValue } from "./fieldState";
import { folded } from "./text";
import { DAY_MS, HOUR_MS, MINUTE_MS } from "./time";

export type Zone = "WIB" | "WITA" | "WIT";

const EVENT_TIME_AHEAD_MS = 10 * MINUTE_MS;
const EVENT_TIME_BACK_MS = 30 * DAY_MS;

const WITA_PROVINCES: ReadonlySet<string | null> = new Set([
  "51",
  "52",
  "53",
  "63",
  "64",
  "65",
  "71",
  "72",
  "73",
  "74",
  "75",
  "76",
]);
const WIT_PROVINCES: ReadonlySet<string | null> = new Set(["81", "82", "91", "92", "93", "94", "95", "96"]);
const OFFSET_HOURS: Readonly<Record<Zone, number>> = { WIB: 7, WITA: 8, WIT: 9 };

// The zone of a province code; WIB before a place is known.
export function provinceZone(provinceCode: string | null): Zone {
  if (WIT_PROVINCES.has(provinceCode)) return "WIT";
  if (WITA_PROVINCES.has(provinceCode)) return "WITA";
  return "WIB";
}

export function zoneOffsetMs(zone: Zone): number {
  return OFFSET_HOURS[zone] * HOUR_MS;
}

// The local calendar date ("YYYY-MM-DD") of an instant in a zone.
export function localDate(instantMs: number, zone: Zone): string {
  return new Date(instantMs + zoneOffsetMs(zone)).toISOString().slice(0, 10);
}

// The local clock time ("HH:MM") of an instant in a zone.
export function localClock(instantMs: number, zone: Zone): string {
  return new Date(instantMs + zoneOffsetMs(zone)).toISOString().slice(11, 16);
}

const TIME = /^(\d{2}):(\d{2})$/;

// A real calendar date written exactly as YYYY-MM-DD.
export function validDate(text: string): boolean {
  const [year, month, day] = text.split("-").map(Number) as [number, number, number];
  const time = Date.UTC(year, month - 1, day);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === text;
}

function validTime(text: string): boolean {
  const match = TIME.exec(text);
  return match !== null && Number(match[1]) <= 23 && Number(match[2]) <= 59;
}

export type EventTimeError = "dateFormat" | "hourFormat" | "inFuture" | "tooOld";

// The event time rule: at most 10 minutes ahead and at most 30 days back, both inclusive.
// A date with no hour passes when that local date can hold such a moment.
export function checkEventTime(value: EventTimeValue, nowMs: number): EventTimeError | null {
  if (value.kind === "olderThan30Days") return null;
  if (!validDate(value.localDate)) return "dateFormat";
  if (value.kind === "dateOnly") {
    if (value.localDate > localDate(nowMs + EVENT_TIME_AHEAD_MS, value.zone)) return "inFuture";
    if (value.localDate < localDate(nowMs - EVENT_TIME_BACK_MS, value.zone)) return "tooOld";
    return null;
  }
  if (!validTime(value.localTime)) return "hourFormat";
  const instant = Date.parse(`${value.localDate}T${value.localTime}:00Z`) - zoneOffsetMs(value.zone);
  if (instant > nowMs + EVENT_TIME_AHEAD_MS) return "inFuture";
  if (instant < nowMs - EVENT_TIME_BACK_MS) return "tooOld";
  return null;
}

// The instant of an event time with its hour; null for a date alone or an old event.
export function eventInstantMs(value: EventTimeValue): number | null {
  if (value.kind !== "dateTime") return null;
  return Date.parse(`${value.localDate}T${value.localTime}:00Z`) - zoneOffsetMs(value.zone);
}

const MONTHS = [
  "januari",
  "februari",
  "maret",
  "april",
  "mei",
  "juni",
  "juli",
  "agustus",
  "september",
  "oktober",
  "november",
  "desember",
];
const WRITTEN_DATE = /(\d{1,2}) ([a-z]{3,9}) (\d{4})/;
const NUMERIC_DATE = /(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/;
// A day and a month with no year, which is never the "4/2" of a longer number.
const WRITTEN_DAY = /(\d{1,2}) ([a-z]{3,9})\b/g;
const NUMERIC_DAY = /(?<![\d/])(\d{1,2})\/(\d{1,2})(?![\d/])/;
const AGO = /\b(\d{1,2} ?|setengah |se)(menit|jam|hari) (?:yang )?lalu\b/;
const AGO_MS = { menit: MINUTE_MS, jam: HOUR_MS, hari: DAY_MS } as const;
const NIGHT_WORDS = /semalam|tadi malam|malam tadi/;
// "Tadi jam 11 malam" and "sejak sore" said just after midnight are of the evening past. A time said for today or
// later is taken at its word.
const PAST_WORDS = /tadi|barusan|baru saja|sejak/;
const SAID_FOR = /hari ini|nanti|besok|lusa|(?:pagi|siang|sore|malam) ini/;
// Up to two hours ahead it is more likely a slip ("tadi jam 3 sore" said at 14.45), which is asked again.
const SLIP_MS = 2 * HOUR_MS;
// When the part of the day told with no hour begins.
const PAST_PART = /(?<=\b(?:tadi|sejak) )(?:subuh|pagi|siang|sore)\b|\b(?:subuh|pagi|siang|sore)(?= tadi\b)/;
const PART_STARTS: Readonly<Record<string, string>> = { subuh: "04:00", pagi: "05:00", siang: "11:00", sore: "15:00" };
// "1.50 meter", "tinggi air 1.50", "12.500" and "-6.20" are figures, not hours.
const MEASURE =
  "(?:tinggi|dalam|luas|lebar|panjang)(?:an|nya)? (?:(?:(?:muka )?air|banjir|genangan|ombak) )?(?:(?:sekitar|kira-kira|kurang lebih|hampir|sampai) )?";
const UNIT = " ?(?:%|(?:[ckm]?m|m[23]|mtr|meter(?:an)?|ha|hektare?|kg|ton|liter|juta|jt|persen)\\b)";
const CLOCK = new RegExp(`(?<![\\d.,-]|${MEASURE})(\\d{1,2})[.:](\\d{2})(?!\\d|${UNIT})`);
// "Hujan 1 jam 15 menit" is how long, not when.
const SPOKEN_HOUR = /(?:jam|pukul|pkl)\s*(\d{1,2})(?!\d| menit)/;

const pad = (n: number) => String(n).padStart(2, "0");

const dayOf = (localMs: number) => Math.floor(localMs / DAY_MS) * DAY_MS;

function relativeDay(text: string, localNowMs: number): number | null {
  const ago = AGO.exec(text);
  // So long ago tells the day, not the hour.
  if (ago) {
    const count = ago[1] === "se" ? 1 : ago[1] === "setengah " ? 0.5 : Number(ago[1]);
    return dayOf(localNowMs - count * AGO_MS[ago[2] as keyof typeof AGO_MS]);
  }
  const todayMs = dayOf(localNowMs);
  if (text.includes("kemarin lusa")) return todayMs - 2 * DAY_MS;
  if (text.includes("kemarin")) return todayMs - DAY_MS;
  // "Tadi malam" said before 18.00 means last night.
  if (NIGHT_WORDS.test(text)) return localNowMs - todayMs < 18 * HOUR_MS ? todayMs - DAY_MS : todayMs;
  if (/hari ini|tadi|barusan|sekarang|baru saja|(?:pagi|siang|sore) ini|sejak (?:subuh|pagi|siang|sore)/.test(text))
    return todayMs;
  return null;
}

// The night told with its hour is the last such hour up to now: "tadi malam jam 2" said at 8 is this
// morning, "jam 22" the evening before.
function latestDate(localNowMs: number, time: string, slackMs: number): string {
  const [hour, minute] = time.split(":").map(Number) as [number, number];
  const todayMs = dayOf(localNowMs);
  const ahead = todayMs + hour * HOUR_MS + minute * MINUTE_MS > localNowMs + slackMs;
  return new Date(ahead ? todayMs - DAY_MS : todayMs).toISOString().slice(0, 10);
}

// "Jam 3" with no pagi, siang, sore, malam or subuh, said today, is the last 3 o'clock up to now: 15.00 when
// said at 15.43, 03.00 when said at 09.00. Told as past it may be of the day before: 21.00 for "tadi jam 9" at 00.20.
const DAY_PARTS = /\b(?:dini|pagi|siang|sore|malam|subuh)\b/;
function latestBareHour(words: string, time: string, localNowMs: number, past: boolean): string {
  const [hour, minute] = time.split(":").map(Number) as [number, number];
  if (hour < 1 || hour > 12 || DAY_PARTS.test(words)) return time;
  const morning = hour % 12;
  const isPast = (at: number) =>
    dayOf(localNowMs) + at * HOUR_MS + minute * MINUTE_MS <= localNowMs + EVENT_TIME_AHEAD_MS;
  // With both still ahead it is the evening before, or refused all the same when said for today.
  if (isPast(morning + 12) || !isPast(morning)) return `${pad(morning + 12)}:${pad(minute)}`;
  return past ? `${pad(morning)}:${pad(minute)}` : time;
}

// The last such day: this year's, or last year's when this year's is still to come.
function lastSuchDay(day: string, month: number, localNowMs: number): string {
  const inYear = (year: number) => `${year}-${pad(month)}-${pad(Number(day))}`;
  const year = new Date(localNowMs).getUTCFullYear();
  return inYear(Date.parse(inYear(year)) > localNowMs ? year - 1 : year);
}

function dayAndMonth(text: string, localNowMs: number): { date: string; matched: string } | null {
  for (const [matched, day, word] of text.matchAll(WRITTEN_DAY)) {
    const month = MONTHS.findIndex((name) => name === word || name.slice(0, 3) === word);
    if (month >= 0) return { date: lastSuchDay(day as string, month + 1, localNowMs), matched };
  }
  const numeric = NUMERIC_DAY.exec(text);
  return numeric && { date: lastSuchDay(numeric[1] as string, Number(numeric[2]), localNowMs), matched: numeric[0] };
}

function writtenDate(text: string, localNowMs: number): { date: string; matched: string } | null {
  const written = WRITTEN_DATE.exec(text);
  if (written) {
    // A month is known by its first three letters, so "Des" and a misspelt "Desmber" both read.
    const month = MONTHS.findIndex((name) => name.startsWith((written[2] as string).slice(0, 3)));
    if (month >= 0) return { date: `${written[3]}-${pad(month + 1)}-${pad(Number(written[1]))}`, matched: written[0] };
  }
  const numeric = NUMERIC_DATE.exec(text);
  if (!numeric) return dayAndMonth(text, localNowMs);
  const year = Number(numeric[3]) < 100 ? 2000 + Number(numeric[3]) : Number(numeric[3]);
  return { date: `${year}-${pad(Number(numeric[2]))}-${pad(Number(numeric[1]))}`, matched: numeric[0] };
}

// The hour told in folded words: "14.30", "jam 5 sore". Null when none is.
function readClock(text: string): string | null {
  const clock = CLOCK.exec(text);
  const spoken = clock ? null : SPOKEN_HOUR.exec(text);
  if (!clock && !spoken) return null;
  let hour = Number(clock ? clock[1] : (spoken as RegExpExecArray)[1]);
  const minute = clock ? Number(clock[2]) : 0;
  if (text.includes("siang") && hour < 6) hour += 12;
  else if (text.includes("sore") && hour < 12) hour += 12;
  else if (text.includes("malam") && hour === 12) hour = 0;
  else if (text.includes("malam") && hour >= 6 && hour <= 11) hour += 12;
  return `${pad(hour)}:${pad(minute)}`;
}

export type ParsedEventTime = { readonly value: EventTimeValue } | { readonly error: "dateRequired" | EventTimeError };

// Reads an event time from typed words. The date is required; the hour is optional and never guessed.
const TIME_WORDS =
  /\b(?:besok|lusa|kemarin|tadi|semalam|barusan|sekarang|pagi|siang|sore|malam|subuh|jam|pukul|pkl|tanggal|tgl|hari|minggu|bulan|tahun|senin|selasa|rabu|kamis|jumat|sabtu|ahad|lalu)\b/;

// Whether typed words try to say when at all: an hour, a date, a day or a time of day, read or not.
// Texting short forms of the time words: "td pagi", "kmrn sore", "smlm", "tdi jm 11mlm".
const SHORT_FORMS: readonly (readonly [RegExp, string])[] = [
  [/(?<=\d)(?=[a-z])/g, " "],
  [/\b(?:td|tdi)\b/g, "tadi"],
  [/\bke?ma?r[ei]?n\b/g, "kemarin"],
  [/\b(?:mlm|mlam|malem)\b/g, "malam"],
  [/\b(?:se?mlm|smalam|se?malem)\b/g, "semalam"],
  [/\bjm\b/g, "jam"],
];
const dayWords = (text: string) => SHORT_FORMS.reduce((words, [form, word]) => words.replace(form, word), folded(text));

export function namesATime(text: string): boolean {
  const words = dayWords(text);
  return readClock(words) !== null || TIME_WORDS.test(words) || MONTHS.some((month) => words.includes(month));
}

export function parseEventTimeText(text: string, nowMs: number, zone: Zone): ParsedEventTime {
  const words = dayWords(text);
  const localNowMs = nowMs + zoneOffsetMs(zone);
  const explicit = writtenDate(words, localNowMs);
  const relative = explicit ? null : relativeDay(words, localNowMs);
  if (!explicit && relative === null) return { error: "dateRequired" };
  const read = readClock(explicit ? words.replace(explicit.matched, " ") : words);
  const today = !explicit && relative === dayOf(localNowMs) && !NIGHT_WORDS.test(words);
  const past = today && PAST_WORDS.test(words) && !SAID_FOR.test(words);
  const time = read !== null && today ? latestBareHour(words, read, localNowMs, past) : read;
  let date = explicit ? explicit.date : new Date(relative as number).toISOString().slice(0, 10);
  if (!explicit && time !== null && NIGHT_WORDS.test(words)) date = latestDate(localNowMs, time, EVENT_TIME_AHEAD_MS);
  const told = time ?? PART_STARTS[PAST_PART.exec(words)?.[0] as string];
  if (past && told) date = latestDate(localNowMs, told, SLIP_MS);
  const value: EventTimeValue =
    time === null
      ? { kind: "dateOnly", localDate: date, zone }
      : { kind: "dateTime", localDate: date, localTime: time, zone };
  const error = checkEventTime(value, nowMs);
  return error ? { error } : { value };
}
