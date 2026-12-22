import { hazardKey } from "../../src/copy/hazardKey";
import type { Text } from "../../src/copy/text";
import { dateText, localClockText } from "../../src/copy/time";
import type { NearbyEvent } from "../../src/domain/turn/content";

type Params = Readonly<Record<string, string | number>>;

// A question with its blanks filled in the page's language. The events near a report travel as data in "offers";
// a line stored before that holds them as Indonesian words, which stay as they are.
export function questionText(t: Text, key: string, params: Params): string {
  const { offers } = params;
  if (typeof offers !== "string" || !offers.startsWith("[")) return t(key, params);
  const events = (JSON.parse(offers) as readonly NearbyEvent[]).map((event) =>
    t("card.sameEvent.offer", {
      hazard: t(hazardKey(event.hazardType)).toLowerCase(),
      since: `${dateText(t, event.date)}, ${localClockText(event.time)} ${event.zone}`,
      reporters: event.reporters,
    }),
  );
  return t(key, { ...params, offers: events.join("; ") });
}

// An option's label; the day a quake was on travels as "2026-12-02".
export function optionText(t: Text, option: { readonly labelKey: string; readonly labelParams?: Params | undefined }) {
  const { labelKey, labelParams } = option;
  return t(labelKey, labelParams && { ...labelParams, date: dateText(t, String(labelParams.date)) });
}
