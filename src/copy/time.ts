import type { Text } from "./text";

// Times travel as a UTC instant plus the zone of the place; each zone has a fixed offset, so
// the page shows the same clock time on any phone, whatever zone the phone is set to.
type Zone = "WIB" | "WITA" | "WIT";
export type Instant = { readonly utc: string; readonly zone: Zone };

const OFFSET_HOURS: Readonly<Record<Zone, number>> = { WIB: 7, WITA: 8, WIT: 9 };
const HOUR_MS = 3_600_000;

const dayMonthYear = new Intl.DateTimeFormat("id-ID", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const monthYear = new Intl.DateTimeFormat("id-ID", { month: "long", year: "numeric", timeZone: "UTC" });

const shifted = ({ utc, zone }: Instant) => new Date(Date.parse(utc) + OFFSET_HOURS[zone] * HOUR_MS);
const two = (value: number) => String(value).padStart(2, "0");

// "14.05", the 24-hour clock with a dot.
export function clockTime(instant: Instant): string {
  const local = shifted(instant);
  return `${two(local.getUTCHours())}.${two(local.getUTCMinutes())}`;
}

// "2026-11-23", the instant's local date in its zone.
export const localDateOf = (instant: Instant) => shifted(instant).toISOString().slice(0, 10);

// "19 November 2026" for a local date such as "2026-11-19", in the page's language: the month is the
// catalogue's. Day and year go as text, so no number format groups the year's digits.
export function dateText(t: Text, localDate: string): string {
  const [year, month, day] = localDate.split("-");
  return t("common.date", { day: String(Number(day)), month: `common.month.${Number(month)}`, year: year as string });
}

// The same for an instant, in its zone.
export const longDate = (t: Text, instant: Instant) => dateText(t, localDateOf(instant));

// "19 November 2026, 14.05", for a time told beside its zone.
export const dateTimeText = (t: Text, instant: Instant) => `${longDate(t, instant)}, ${clockTime(instant)}`;

// "Kamis, 19 November" for a local date close by, which needs no year: every language writes the year last.
export function weekdayText(t: Text, localDate: string): string {
  const year = new RegExp(`,? ${localDate.slice(0, 4)}$`);
  return `${t(`common.weekday.${new Date(`${localDate}T00:00:00Z`).getUTCDay()}`)}, ${dateText(t, localDate).replace(year, "")}`;
}

// "23 Nov 2026" for a local date string such as "2026-11-23", in the page's language: three letters tell the months
// apart in every one of them.
export function localShortDate(t: Text, localDate: string): string {
  const [year, month, day] = localDate.split("-");
  const short = t(`common.month.${Number(month)}`).slice(0, 3);
  return t("common.date", { day: String(Number(day)), month: short, year: year as string });
}

// The same for an instant, in its zone, for dense lists.
export const shortDate = (t: Text, instant: Instant) => localShortDate(t, localDateOf(instant));

// "23 November 2026" for a local date string such as "2026-11-23".
export const localDateText = (localDate: string) => dayMonthYear.format(new Date(`${localDate}T00:00:00Z`));

// "14.30" for a stored local time such as "14:30".
export const localClockText = (localTime: string) => localTime.replace(":", ".");

// When a refused step may be tried again: the clock time, and the date when it is not today there,
// as the catalogue key that words it and its params.
export function retryText(t: Text, instant: Instant, nowMs: number) {
  const sameDay = localDateOf(instant) === localDateOf({ utc: new Date(nowMs).toISOString(), zone: instant.zone });
  return {
    key: sameDay ? "common.retryTime.today" : "common.retryTime.otherDay",
    params: { time: clockTime(instant), zone: instant.zone, date: longDate(t, instant) },
  };
}

// "2026-11" as "November 2026".
export const monthText = (month: string): string => monthYear.format(new Date(`${month}-01T00:00:00Z`));
