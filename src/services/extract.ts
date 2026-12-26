import type { DraftRecord } from "../adapters/postgres/drafts";
import type { Card } from "../contract/card";
import { copy } from "../copy";
import { localClockText, localDateText } from "../copy/time";
import { type Extraction, validateExtraction } from "../domain/extraction";
import { chosenHazardType } from "../domain/fields/applicable";
import type { MaskedText } from "../domain/masking";
import { maskText, type Reporter } from "../domain/masking";
import { modelRequest } from "../domain/modelRequest";
import { declinedParse, templateParse, withWordGuesses } from "../domain/templateParse";
import type { DraftContent } from "../domain/turn/content";
import { answersAll } from "../domain/turn/forms";
import { answeredFor } from "../domain/turn/freeText";
import { DECLINED } from "../ports/model";
import type { ServiceBindings } from "./bindings";
import { askModel, type ModelBudget } from "./modelCall";

// Values from the reporter's words: the model's answer when it may be asked and answers in time,
// else the template reading. Either way only what the masked message supports is kept.
export async function extractFrom(
  bindings: ServiceBindings,
  draft: DraftRecord,
  content: DraftContent,
  message: MaskedText,
  templatesOnly: boolean,
  budget: ModelBudget,
): Promise<Extraction> {
  const hazardType = chosenHazardType(content.states);
  // Kept masked, and masked again: the name may have been given after them.
  const earlier = (content.told ?? []).map((line) => maskText(line, { name: draft.name, number: draft.number }));
  const output =
    bindings.settings.model.mode !== "off" && !templatesOnly
      ? await askModel(bindings, draft, modelRequest(message, answeredFor(content, message), earlier), budget)
      : null;
  const read =
    output === DECLINED ? declinedParse(message) : output ? withWordGuesses(output, message) : templateParse(message);
  return validateExtraction(read, message, hazardType);
}

const textOf = (key: string) => (copy.has(key) ? copy.text(key) : null);

// The browser's time and date boxes send 21:31 and 2026-11-20; the line says them as the app does.
const timeText = (id: string, typed: string) => {
  if (id === "hour" && /^\d{2}:\d{2}$/.test(typed)) return localClockText(typed);
  if (id === "date" && /^\d{4}-\d{2}-\d{2}$/.test(typed)) return localDateText(typed);
  return typed;
};

// A box hidden for the option picked still goes with its form, typed in before or not: no part of the answer.
function hiddenBox(card: Card, id: string, optionIds: readonly string[]): boolean {
  const picked = (option: string) => optionIds.includes(option);
  if (card.kind === "timeCard")
    return id === "date" ? !picked("otherDate") : picked("hourUnknown") || picked("olderThan30Days");
  return (
    id === "other" && "options" in card && !card.options.some((one) => one.freeTextMaxLength !== null && picked(one.id))
  );
}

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
        ? copy.format(picked.labelKey, {
            ...picked.labelParams,
            date: localDateText(String(picked.labelParams.date)),
          })
        : textOf(picked?.labelKey ?? `common.${id}`);
    if (label) parts.push(label);
  }
  const fields = "fields" in card ? card.fields : [];
  const ids = fields.map((field) => field.id);
  const settled = card.kind === "numberForm" && optionIds.length > 0 && answersAll(values, ids);
  for (const [id, raw] of Object.entries(values)) {
    const typed = raw.trim();
    if (typed === "" || settled || hiddenBox(card, id, optionIds)) continue;
    const label = fields.length > 1 ? textOf(fields.find((field) => field.id === id)?.labelKey ?? "") : null;
    const shown = card.kind === "timeCard" ? timeText(id, typed) : typed;
    parts.push(label ? `${label}: ${shown}` : shown);
  }
  return maskText(parts.join(", "), reporter);
}
