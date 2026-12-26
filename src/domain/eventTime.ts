import type { EventTimeValue } from "./fieldState";
import { findNumbers } from "./numbers";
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
// Their names, whole and short.
export const MONTH = MONTHS.flatMap((month) => [month, month.slice(0, 3)]).join("|");
const WRITTEN_DATE = /(\d{1,2}) ([a-z]{3,9}) (\d{4})/;
const NUMERIC_DATE = /(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/;
// A day and a month with no year, which is never the "4/2" of a longer number.
const WRITTEN_DAY = /(\d{1,2}) ([a-z]{3,9})\b/g;
const NUMERIC_DAY = /(?<![\d/])(\d{1,2})\/(\d{1,2})(?![\d/])/;
const AGO = /\b(\d{1,2} |setengah |se)(menit|jam|hari) (?:yang )?lalu\b/;
const AGO_MS = { menit: MINUTE_MS, jam: HOUR_MS, hari: DAY_MS } as const;
const NIGHT_WORDS =
  /semalam|tadi malam|(?<!tengah )malam tadi|(?:kemarin(?: lusa)?|tanggal) malam|malam (?:kemarin|tanggal)/;
// "Tadi jam 11 malam" and "sejak sore" said just after midnight are of the evening past. A time said for today or
// later is taken at its word.
const PAST_WORDS = /tadi|barusan|baru saja|sejak/;
const SAID_FOR = /hari ini|nanti|besok|lusa|(?:pagi|siang|sore|petang|malam) ini/;
// Up to two hours ahead it is more likely a slip ("tadi jam 3 sore" said at 14.45), which is asked again.
const SLIP_MS = 2 * HOUR_MS;
// The parts of the day and when each begins.
const PART_STARTS = {
  "dini hari": "00:00",
  subuh: "04:00",
  pagi: "05:00",
  siang: "11:00",
  sore: "15:00",
  petang: "18:00",
  malam: "18:00",
} as const;
type Part = keyof typeof PART_STARTS;
const PARTS = Object.keys(PART_STARTS).join("|");
const PART = new RegExp(`(${PARTS})(?:nya|an)?\\b`, "g");
// The part a story tells its day by, when tadi or sejak stands beside it.
const PAST_PART =
  /(?<=\b(?:tadi|sejak) )(?:subuh|pagi|siang|sore|petang)\b|\b(?:subuh|pagi|siang|sore|petang)(?= tadi\b)/;
// "1.50 meter", "tinggi air 1.50", "12.500" and "-6.20" are figures, not hours.
const MEASURE =
  "(?:tinggi|dalam|luas|lebar|panjang)(?:an|nya)? (?:(?:(?:muka )?air|banjir|genangan|ombak) )?(?:(?:sekitar|kira-kira|kurang lebih|hampir|sampai) )?";
export const UNIT = " ?(?:%|(?:[ckm]?m|m[23]|mtr|meter(?:an)?|ha|hektare?|kg|ton|liter|juta|jt|persen)\\b)";
const CLOCK = `(?<![\\d.,-]|${MEASURE})(\\d{1,2})[.:](\\d{2})(?!\\d|${UNIT})`;
// "14.30", "jam 14.30", "jam 5". "Hujan 1 jam 15 menit" is how long, not when.
const SAYS_JAM = "(?:jam|pukul|pkl) ?";
const HOUR = `(?:${SAYS_JAM})?${CLOCK}|${SAYS_JAM}(\\d{1,2})(?!\\d| menit)`;
const HOUR_TOLD = new RegExp(HOUR);
// The words that say when, told in one breath: "sejak kemarin sore sekitar jam 5", "jam 3 pagi tadi". A comma or any
// other word ends them.
const WHEN = `(?:tadi|kemarin|lusa|semalam|barusan|baru|saja|sekarang|nanti|besok|sejak|hari|ini|itu|tengah|sekitar|kira|kurang|lebih|pada|an|wib|wita|wit|tanggal|${PARTS})(?:nya|an)?(?![a-z])`;
const ONE_BREATH = new RegExp(
  `(?<![a-z\\d])(?:(?:sampai|hingga) )?(?:${[AGO.source, HOUR, WHEN].join("|")})(?:[ -](?:${[AGO.source, HOUR, WHEN].join("|")}))*`,
  "g",
);
const YESTERNIGHT = /kemarin.*malam|malam.*kemarin/;
const SMALL_HOURS_MS = 4 * HOUR_MS;
// "Anak saya demam dari kemarin", "belum makan sejak kemarin", "obatnya habis dari kemarin".
const SUPPLIES = "(?:obat(?:an)?|makanan|minuman|air|beras|susu|sembako|logistik|stok)(?:nya)?";
const SINCE_ILL = new RegExp(
  "\\b(?:sakit|demam|meriang|batuk|diare|mencret|muntah|(?:badan(?:nya)? panas|panas badan)(?:nya)?" +
    "|(?:be?l[uo][mn]|blm|lom|tidak|gak?) (?:makan|minum|tidur)" +
    `|${SUPPLIES}(?: [a-z]+){0,2} h?abis|kehabisan ${SUPPLIES}(?: [a-z]+)?)` +
    "(?: (?:dari|dr|mulai|tinggi|terus|parah|juga|pak|bu|sudah|udah))* $",
);
const ILL_BESIDE = 60;
// How it is now, or until when, is not when it began.
const UNTIL_NOW = /^(?:sampai|hingga|sekarang)/;
// The part of a day told by its date or as kemarin.
const PART_OF_DAY = new RegExp(`(?:kemarin|tanggal)(?: lusa)? (${PARTS})|(${PARTS}) (?:kemarin|tanggal)`);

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
  // "Semalam" is the night before, said in the evening too.
  if (text.includes("semalam")) return todayMs - DAY_MS;
  // "Tadi malam" said before 18.00 means last night.
  if (NIGHT_WORDS.test(text)) return localNowMs - todayMs < 18 * HOUR_MS ? todayMs - DAY_MS : todayMs;
  if (
    /hari ini|tadi|barusan|sekarang|baru saja|(?:pagi|siang|sore|petang) ini|sejak (?:subuh|pagi|siang|sore|petang)/.test(
      text,
    )
  )
    return todayMs;
  return null;
}

const isoDate = (localMs: number) => new Date(localMs).toISOString().slice(0, 10);

// A day at an hour, or the day before when that is still ahead.
function dayUpTo(dayMs: number, time: string, localNowMs: number, slackMs: number): string {
  const [hour, minute] = time.split(":").map(Number) as [number, number];
  const ahead = dayMs + hour * HOUR_MS + minute * MINUTE_MS > localNowMs + slackMs;
  return isoDate(ahead ? dayMs - DAY_MS : dayMs);
}

// "Jam 3" with no part of the day, said today, is the last 3 o'clock up to now: 15.00 when said at 15.43, 03.00 when
// said at 09.00. Told as past it may be of the day before: 21.00 for "tadi jam 9" at 00.20.
function latestBareHour(time: string, localNowMs: number, past: boolean): string {
  const [hour, minute] = time.split(":").map(Number) as [number, number];
  if (hour < 1 || hour > 12) return time;
  const morning = hour % 12;
  const isPast = (at: number) =>
    dayOf(localNowMs) + at * HOUR_MS + minute * MINUTE_MS <= localNowMs + EVENT_TIME_AHEAD_MS;
  // With both still ahead it is the evening before, or refused all the same when said for today.
  if (isPast(morning + 12) || !isPast(morning)) return `${pad(morning + 12)}:${pad(minute)}`;
  return past ? `${pad(morning)}:${pad(minute)}` : time;
}

const isPastToday = (said: string) => PAST_WORDS.test(said) && !SAID_FOR.test(said);

// The date of the day words tell or have written in them, with the hour told of it. A night goes on past midnight:
// "tadi malam jam 2" said at 8 is this morning, "jam 22" the evening before. "Kemarin jam 12 malam" is the midnight
// yesterday ended with.
function dateTold(said: string, writtenMs: number | null, time: string | null, localNowMs: number, midnight?: boolean) {
  const dayMs = writtenMs ?? (relativeDay(said, localNowMs) as number);
  const todayMs = dayOf(localNowMs);
  if (time !== null && (midnight || NIGHT_WORDS.test(said))) {
    const fromMs = time >= PART_STARTS.malam ? dayMs : Math.min(dayMs + DAY_MS, todayMs);
    return dayUpTo(fromMs, time, localNowMs, EVENT_TIME_AHEAD_MS);
  }
  const told = time ?? PART_STARTS[PAST_PART.exec(said)?.[0] as Part];
  return writtenMs === null && dayMs === todayMs && told && isPastToday(said)
    ? dayUpTo(todayMs, told, localNowMs, SLIP_MS)
    : isoDate(dayMs);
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

const partsOf = (text: string): Part[] => Array.from(text.matchAll(PART), ([, part]) => part as Part);

type HourTold = {
  readonly run: string;
  readonly hour: number;
  readonly minute: string;
  // "04.12" is of a clock of 24 hours, where nobody writes half past four in the afternoon.
  readonly whole: boolean;
  // The part of the day right beside the hour: "jam 3 pagi", or else "pagi jam 3".
  readonly part: Part | undefined;
};

function hourIn(run: string): HourTold | null {
  const found = HOUR_TOLD.exec(run);
  if (found === null) return null;
  const [after] = partsOf(run.slice(found.index + found[0].length));
  return {
    run,
    hour: Number(found[1] ?? found[3]),
    minute: found[2] ?? "00",
    whole: found[1]?.[0] === "0",
    part: after ?? partsOf(run).at(-1),
  };
}

// "Jam 5 sore" is 17.00, "jam 12 malam" 00.00.
function inPart(hour: number, part: Part | undefined): number {
  if (hour > 12) return hour;
  const afternoon = part === "siang" || part === "sore" || part === "petang";
  if (hour === 12) return part === undefined || afternoon ? 12 : 0;
  const later = part === "siang" ? hour < 6 : part === "malam" ? hour >= 6 : afternoon;
  return later ? hour + 12 : hour;
}

type TimeTold = { readonly date: string; readonly time: string | null };

function partOfDay(said: string): Part | undefined {
  const found = PART_OF_DAY.exec(said);
  return (found?.[1] ?? found?.[2]) as Part | undefined;
}

// The day words tell with no hour. Another part of the day that comes before the one its day is told by may be of the
// day after: "hujan sejak kemarin sore, paginya banjir".
function dayAlone(runs: readonly string[], writtenMs: number | null, localNowMs: number): TimeTold | null {
  const said = runs.join(", ");
  const by = partOfDay(said) ?? (NIGHT_WORDS.test(said) ? "malam" : undefined);
  const others = runs.filter((run) => relativeDay(run, localNowMs) === null).flatMap(partsOf);
  if (others.some((part) => PART_STARTS[part] < PART_STARTS[by as Part])) return null;
  return { date: dateTold(said, writtenMs, null, localNowMs), time: null };
}

// When folded words say it happened, on the date written in them if any. Null where they name no day, and where two
// days or two hours could be meant: the card asks then.
function timeTold(words: string, writtenMs: number | null, localNowMs: number): TimeTold | null {
  const written = writtenMs !== null;
  const dated = (run: string) => !written && relativeDay(run, localNowMs) !== null;
  // The day someone fell ill is not the day of the flood they are in.
  const all = Array.from(words.matchAll(ONE_BREATH))
    .filter(({ index }) => !SINCE_ILL.test(words.slice(Math.max(0, index - ILL_BESIDE), index)))
    .map(([run]) => run);
  const begun = all.filter((run) => !UNTIL_NOW.test(run));
  const runs = written || begun.some(dated) ? begun : all;
  const [first, ...later] = runs.flatMap((run) => hourIn(run) ?? []);
  // An hour told with its day is of that day, whatever else the words tell of.
  const own = first !== undefined && dated(first.run);
  const said = own ? first.run : runs.join();
  const days = new Set(runs.filter(dated).map((run) => dateTold(run, null, null, localNowMs)));
  if (!written && !own && days.size !== 1) return null;
  // Said in the small hours, "kemarin malam" is this night or the one before.
  if (YESTERNIGHT.test(said) && localNowMs - dayOf(localNowMs) < SMALL_HOURS_MS) return null;
  if (first === undefined) return dayAlone(runs, writtenMs, localNowMs);
  if (later.some(({ part }) => part !== undefined && part !== first.part)) return null;
  const today = !written && relativeDay(said, localNowMs) === dayOf(localNowMs);
  const at = (part: Part | undefined) => {
    const time = `${pad(inPart(first.hour, part))}:${first.minute}`;
    return part === undefined && today && !first.whole ? latestBareHour(time, localNowMs, isPastToday(said)) : time;
  };
  // With no part of the day beside it, the hour goes with the one told elsewhere, where only one hour can be meant.
  const elsewhere = partsOf(all.join());
  const around = own || elsewhere.length === 0 ? [undefined, ...elsewhere] : elsewhere;
  const [time, ...others] = new Set((first.part ? [first.part] : around).map(at)) as unknown as [string, ...string[]];
  if (others.length > 0) return null;
  // "Hujan sejak kemarin sore, banjir jam 3 pagi" may be of the day after.
  const by = partOfDay(said);
  const part = first.part ?? (first.hour > 12 ? undefined : (by ?? elsewhere[0]));
  if (part !== by && time < PART_STARTS[by as Part]) return null;
  const midnight = first.hour === 12 && part === "malam";
  return { date: dateTold(said, writtenMs, time, localNowMs, midnight), time };
}

type AtHour = Extract<EventTimeValue, { readonly kind: "dateTime" }>;
// The hour nearest to the one told before, where it is put right with no part of the day beside it: "eh salah, jam 9",
// after eight at night, is nine at night.
export function nearestHour(text: string, read: AtHour, before: EventTimeValue): AtHour {
  const words = dayWords(text);
  const { hour, whole } = hourIn(words) as HourTold;
  if (before.kind !== "dateTime" || whole || hour > 12 || partsOf(words).length > 0) return read;
  const held = Number(before.localTime.slice(0, 2));
  let near = (hour % 12) - 12;
  while (near + 6 < held) near += 12;
  const localMs = Date.parse(read.localDate) + near * HOUR_MS;
  return { ...read, localDate: isoDate(localMs), localTime: `${pad((near + 24) % 24)}${read.localTime.slice(2)}` };
}

export type ParsedEventTime = { readonly value: EventTimeValue } | { readonly error: "dateRequired" | EventTimeError };

// Reads an event time from typed words. The date is required; the hour is optional and never guessed.
const TIME_WORDS =
  /\b(?:besok|lusa|kemarin|tadi|semalam|barusan|sekarang|pagi|siang|sore|petang|malam|subuh|jam|pukul|pkl|tanggal|tgl|hari|minggu|bulan|tahun|senin|selasa|rabu|kamis|jumat|sabtu|ahad|lalu)\b/;

const UNIT_WORD = "(?:satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan)";
// Whether typed words try to say when at all: an hour, a date, a day or a time of day, read or not.
// Texting short forms of the time words: "td pagi", "kmrn sore", "smlm", "tdi jm 11mlm".
const SHORT_FORMS: readonly (readonly [RegExp, string])[] = [
  [/(?<=\d)(?=[a-z])/g, " "],
  [/\b(?:td|tdi)\b/g, "tadi"],
  [/\bke?ma?r[ei]?n\b/g, "kemarin"],
  [/\b(?:mlm|mlam|malem)\b/g, "malam"],
  [/\b(?:se?mlm|smalam|se?malem)\b/g, "semalam"],
  [/\bdinihari\b/g, "dini hari"],
  [/\bje?m\b/g, "jam"],
  [/\bse?te?n?ga?h\b/g, "setengah"],
  [new RegExp(`\\b(?:jam|pukul) ?nya (?=\\d|(?:setengah|sepuluh|sebelas|${UNIT_WORD})\\b)`, "g"), "jam "],
  // The prayers are told as the part of the day they are said in.
  [/\b(?:d[zh]?|z)uhur\b/g, "siang"],
  [/\ba(?:sh|s)ar\b/g, "sore"],
  [/\bmagh?rib\b/g, "petang"],
  [/\bisyak?\b/g, "malam"],
];
// "Tadi habis maghrib", "sejak sebelum subuh": the part of the day is what tells the day.
const BESIDE_A_PART = new RegExp(
  `(?<=\\b(?:tadi|sejak) )(?:(?:habis|abis|sehabis|setelah|sesudah|selepas|selesai|sebelum|menjelang|waktu|saat|ketika|pas|sekitar|hampir|pada|bakda|bada|ba da|sh?olat|salat) )+(?=(?:${PARTS})\\b)`,
);
// An hour in words, as people write it and as other languages are translated: "jam satu malam", "setengah tujuh",
// "pukul dua belasan". "Setengah dua meter" is no hour.
// Nobody says an hour of twenty-five: "jam dua puluh lima" is five past eight at night.
const IN_WORDS =
  `(?:(${UNIT_WORD} puluh(?: (?<!\\b(?:jam|pukul|pkl) dua puluh (?=lima))${UNIT_WORD}(?! (?:belas|puluh)))?)|` +
  `(${UNIT_WORD} belas|sepuluh|sebelas|${UNIT_WORD}(?! (?:belas|puluh)))(?:an)?)\\b`;
const COUNTS =
  "(?! ?(?:orang|org|warga|jiwa|kk|anak|korban|rumah|rmh|kampung|desa|dusun|rt|meter|m|cm|km|jam|hari|minggu|bulan)\\b)";
// "Jam tujuh", "jam setengah tujuh", and both figures of "jam tujuh lewat sepuluh".
const HOUR_IN_WORDS = new RegExp(
  `(?<=\\b(?:jam|pukul|pkl) (?:setengah |(?:\\S+ ){1,2}(?:lewat|lebih|kurang) )?)${IN_WORDS}`,
  "g",
);
const HALF_IN_WORDS = new RegExp(`(?<=\\bsetengah )${IN_WORDS}${COUNTS}`, "g");
const digits = (_: string, tens?: string, unit?: string) => String([...findNumbers(String(tens ?? unit))][0]);
// "Jam 7 lewat 15", "jam 7 kurang seperempat". "Jam 7 lebih 20 orang hanyut" counts people.
const BESIDE_HOUR = new RegExp(
  `\\b(jam|pukul|pkl) (\\d{1,2}) (lewat|lebih|kurang) ([1-5]\\d|[1-9]|seperempat)\\b(?: menit\\b)?${COUNTS}`,
);
function minutesBeside(_: string, jam: string, hour: string, beside: string, minutes: string): string {
  const past = minutes === "seperempat" ? 15 : Number(minutes);
  // Twelve comes before one, on a clock of twelve hours.
  const before = Number(hour) === 1 ? 12 : Number(hour) - 1;
  return beside === "kurang" ? `${jam} ${before}.${60 - past}` : `${jam} ${hour}.${pad(past)}`;
}
// "Jam enam tiga puluh", "jam enam tiga lima", and not "jam enam tiga puluh orang hanyut" nor "tiga puluh dua". A figure
// right after the hour counts what is named after it, where that can be counted.
const COUNTED =
  "keluarga|ibu|bapak|bayi|balita|lansia|siswa|santri|penumpang|pekerja|petugas|relawan|nelayan|ekor|sapi|kambing|kerbau|ayam" +
  "|motor|mobil|truk|perahu|kapal|kendaraan|pohon|tiang|jembatan|sekolah|masjid|gedung" +
  "|bangunan|toko|kios|ruko|warung|kandang|tenda|titik|unit|buah|kali|persen|hektar|kelurahan|kecamatan" +
  "|(?:me)?ninggal|tewas|mati|(?:ter)?luka|sakit|selamat|yang|yg|hanyut|h?ilang|(?:ter|ke)(?:jebak|timbun|seret)|mengungsi";
const MINUTES_IN_WORDS = new RegExp(
  "\\b((?:jam|pukul|pkl) \\d{1,2}) ((?:dua|tiga|empat|lima) puluh(?: lima)?|lima belas|sepuluh|(?:(?:nol|kosong|satu|dua|tiga|empat|lima) )?lima)\\b" +
    `${COUNTS}(?! (?:${UNIT_WORD}|belas|puluh|ratus|ribu|${COUNTED})\\b)`,
);
// "Tiga lima" is thirty-five.
const DIGIT_BY_DIGIT = /(?<=(?:^|\b(?:lewat|lebih|kurang) ))(satu|dua|tiga|empat|lima) (?=lima\b)/;
const inTens = (words: string) => words.replace(DIGIT_BY_DIGIT, "$1 puluh ");
// "Setengah 12" is half past eleven.
const HALF_PAST = /\bsetengah (\d{1,2})\b/g;
const inFull = (text: string) => SHORT_FORMS.reduce((words, [form, word]) => words.replace(form, word), folded(text));
const dayWords = (text: string) =>
  inTens(inFull(text))
    .replace(BESIDE_A_PART, "")
    .replace(HOUR_IN_WORDS, digits)
    .replace(HALF_IN_WORDS, digits)
    .replace(
      MINUTES_IN_WORDS,
      (_, hour: string, minutes: string) => `${hour}.${pad(Number(digits(minutes, inTens(minutes))))}`,
    )
    .replace(BESIDE_HOUR, minutesBeside)
    .replace(HALF_PAST, (_, hour) => `${(Number(hour) + 11) % 12 || 12}.30`);

// An hour put right stands without its jam too: "setengah delapan bukan setengah tujuh", "07.00 bukan 06.00". A figure
// alone in its clause is one only where the words speak of the hour: "jamnya salah, 7 bukan 6".
const HOURS = `(?:\\d{1,2}|sepuluh|sebelas|${UNIT_WORD}(?: belas)?)`;
const PLAIN_HOUR = new RegExp(
  `(?<![\\d.,:/-]|${MEASURE}|\\b(?:jam|pukul|pkl) )\\b(?=setengah ${HOURS}\\b${COUNTS}|(?:0\\d[.:]|\\d{1,2}:)[0-5]\\d(?!\\d|${UNIT}))`,
);
const HOUR_ALONE = new RegExp(
  `(?<=(?:^|[,.;:!]|\\b(?:salah|keliru|koreksi|ralat|harusnya|benar|(?:te)?tapi|melainkan|(?:waktu|kejadian)(?:nya)?)) ?)(?<!\\d[.:])\\b(?=${HOURS}(?:[.:][0-5]\\d)?(?: (?:${PARTS}))?(?: (?:pak|bu|kak))? *(?:[,;!]|\\.(?!\\d)|$))`,
);
export function withJam(text: string, isOfHour: boolean): string {
  const words = inFull(text);
  return (isOfHour ? words.replace(HOUR_ALONE, "jam ") : words).replace(PLAIN_HOUR, "jam ");
}
// Whether words are the hour told before, on a clock of twelve hours: "18.30", "setengah 7".
export function isHourOf(text: string, { localTime }: AtHour): boolean {
  const told = hourIn(dayWords(withJam(text, true)));
  const [hour, minute] = localTime.split(":");
  return told !== null && told.hour % 12 === Number(hour) % 12 && told.minute === minute;
}

export function namesATime(text: string): boolean {
  const words = dayWords(text);
  return HOUR_TOLD.test(words) || TIME_WORDS.test(words) || MONTHS.some((month) => words.includes(month));
}

export function parseEventTimeText(text: string, nowMs: number, zone: Zone): ParsedEventTime {
  const words = dayWords(text);
  const localNowMs = nowMs + zoneOffsetMs(zone);
  const written = writtenDate(words, localNowMs);
  if (written && !validDate(written.date)) return { error: "dateFormat" };
  const told = written
    ? timeTold(words.replace(written.matched, "tanggal"), Date.parse(written.date), localNowMs)
    : timeTold(words, null, localNowMs);
  if (told === null) return { error: "dateRequired" };
  const { date, time } = told;
  const value: EventTimeValue =
    time === null
      ? { kind: "dateOnly", localDate: date, zone }
      : { kind: "dateTime", localDate: date, localTime: time, zone };
  const error = checkEventTime(value, nowMs);
  return error ? { error } : { value };
}

// "Udah 3 bulan lebih ga ujan": how long it has gone on, in months. Not when it began for sure, so it is only marked.
const FOR_MONTHS =
  /(?<!\b(?:umur|usia|bayi|hamil) )\b(?:(?:[2-9]|1\d|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|sepuluh|beberapa) ?(?:bulan|bln)|berbulan[ -]bulan|(?:1 ?|satu |se)(?:bulan|bln) lebih)\b(?! (?:lagi|depan|\d))/;
export const tellsOfMonths = (text: string): boolean => FOR_MONTHS.test(folded(text));
