import type { DraftRecord } from "../adapters/postgres/drafts";
import { claimModelCall } from "../adapters/postgres/limits";
import type { Card } from "../contract/card";
import { copy } from "../copy";
import { localClockText, localDateText } from "../copy/time";
import { type Extraction, validateExtraction } from "../domain/extraction";
import { chosenHazardType } from "../domain/fields/applicable";
import { LIMITS } from "../domain/limits";
import type { MaskedText } from "../domain/masking";
import { maskText, type Reporter } from "../domain/masking";
import { modelRequest } from "../domain/modelRequest";
import { declinedParse, templateParse } from "../domain/templateParse";
import { ticketDay } from "../domain/ticketNumber";
import type { DraftContent } from "../domain/turn/content";
import { answeredFor } from "../domain/turn/freeText";
import { DECLINED } from "../ports/model";
import type { ServiceBindings } from "./bindings";

// The model is stopped after 6.5 s, which a long story can take on a slow call; its answer is never
// stored late. A turn that reads the story and then its steps stays inside the page's 15 s wait.
export const MODEL_DEADLINE_MS = 6500;

export async function withinDeadline(work: Promise<unknown>, ms: number): Promise<unknown> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  try {
    return await Promise.race([work.catch(() => null), late]);
  } finally {
    clearTimeout(timer);
  }
}

// Values from the reporter's words: the model's answer when it may be asked and answers in time,
// else the template reading. Either way only what the masked message supports is kept.
export async function extractFrom(
  bindings: ServiceBindings,
  draft: DraftRecord,
  content: DraftContent,
  message: MaskedText,
  templatesOnly: boolean,
): Promise<Extraction> {
  const hazardType = chosenHazardType(content.states);
  let output: unknown = null;
  if (bindings.settings.model.mode !== "off" && !templatesOnly) {
    const caps = { draft: LIMITS["model.draft"].max, day: LIMITS["model.day"].max };
    const day = ticketDay(bindings.clock.now());
    if (await claimModelCall(bindings.db, draft.id, draft.numberKey, day, caps)) {
      const signal = AbortSignal.timeout(MODEL_DEADLINE_MS);
      const request = modelRequest(message, answeredFor(content));
      output = await withinDeadline(bindings.model.extract(request, signal), MODEL_DEADLINE_MS);
    }
  }
  const read = output === DECLINED ? declinedParse(message) : (output ?? templateParse(message));
  return validateExtraction(read, message, hazardType);
}

const textOf = (key: string) => (copy.has(key) ? copy.text(key) : null);

// The browser's time and date boxes send 21:31 and 2026-11-20; the line says them as the app does.
const timeText = (id: string, typed: string) => {
  if (id === "hour" && /^\d{2}:\d{2}$/.test(typed)) return localClockText(typed);
  if (id === "date" && /^\d{4}-\d{2}-\d{2}$/.test(typed)) return localDateText(typed);
  return typed;
};

// The reporter's side of a card answer as one line of the conversation: the labels they picked
// and what they typed, masked. A card with one box needs no label: its question is the line above.
export function answerLine(
  card: Card,
  optionIds: readonly string[],
  values: Readonly<Record<string, string>>,
  reporter: Reporter,
): string {
  const parts: string[] = [];
  const options = "options" in card ? card.options : [];
  for (const id of optionIds) {
    const picked = options.find((option) => option.id === id);
    const label =
      picked && "labelParams" in picked && picked.labelParams
        ? copy.format(picked.labelKey, picked.labelParams)
        : textOf(picked?.labelKey ?? `common.${id}`);
    if (label) parts.push(label);
  }
  const fields = "fields" in card ? card.fields : [];
  for (const [id, raw] of Object.entries(values)) {
    const typed = raw.trim();
    if (typed === "") continue;
    const label = fields.length > 1 ? textOf(fields.find((field) => field.id === id)?.labelKey ?? "") : null;
    const shown = card.kind === "timeCard" ? timeText(id, typed) : typed;
    parts.push(label ? `${label}: ${shown}` : shown);
  }
  return maskText(parts.join(", "), reporter);
}
