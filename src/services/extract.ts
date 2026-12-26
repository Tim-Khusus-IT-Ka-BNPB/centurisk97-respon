import type { DraftRecord } from "../adapters/postgres/drafts";
import type { Card } from "../contract/card";
import type { AnswerPart } from "../contract/draft";
import { copy } from "../copy";
import { textFrom } from "../copy/text";
import { localClockText } from "../copy/time";
import { answerText } from "../copy/values";
import { type Extraction, validateExtraction } from "../domain/extraction";
import { chosenHazardType } from "../domain/fields/applicable";
import { LENGTHS } from "../domain/limits";
import type { MaskedText } from "../domain/masking";
import { maskText, type Reporter } from "../domain/masking";
import { joinedAnswer, modelRequests } from "../domain/modelRequest";
import { declinedParse, templateParse, withWordGuesses } from "../domain/templateParse";
import { visible } from "../domain/text";
import type { DraftContent } from "../domain/turn/content";
import { answersAll } from "../domain/turn/forms";
import { answeredFor } from "../domain/turn/freeText";
import { DECLINED } from "../ports/model";
import type { ServiceBindings } from "./bindings";
import { askTogether, type ModelBudget } from "./modelCall";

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
  const reporter = { name: draft.name, number: draft.number };
  // Kept masked, and masked again: the name may have been given after them.
  const earlier = (content.told ?? []).map((line) => maskText(line, reporter));
  const outputs =
    bindings.settings.model.mode !== "off" && !templatesOnly
      ? await askTogether(bindings, draft, modelRequests(message, answeredFor(content, message), earlier), budget)
      : [];
  const answers = outputs.map((output) => (output === DECLINED ? null : output));
  const byCode = () => templateParse(message);
  const read = answers.some(Boolean)
    ? withWordGuesses(maskedAnswer(joinedAnswer(answers, byCode), reporter), message)
    : outputs.includes(DECLINED)
      ? declinedParse(message)
      : byCode();
  return validateExtraction(read, message, hazardType);
}

// A translation is about as long as what was typed, a fifth longer at most, and the word rules read no more than that in
// a moment. What stands after it is cut, as an answer that ends too early is.
const MAX_RENDERED = LENGTHS.message.max * 1.2;
const bounded = (words: string) =>
  words.length > MAX_RENDERED ? `${words.slice(0, MAX_RENDERED).trimEnd()} ...` : words;

// The model writes a number told in words as digits, so its Indonesian is masked as typed words are.
function maskedAnswer(answer: ReturnType<typeof joinedAnswer>, reporter: Reporter) {
  const masked = (words: unknown) => (typeof words === "string" ? bounded(maskText(visible(words), reporter)) : words);
  const fields = answer.fields.map((item) => ({ ...item, quoteIndonesian: masked(item.quoteIndonesian) }));
  return { ...answer, fields, indonesian: masked(answer.indonesian) };
}

const indonesian = textFrom(copy);
const keyIfAny = (key: string) => (copy.has(key) ? key : null);

// A box hidden for the option picked still goes with its form, typed in before or not: no part of the answer.
function hiddenBox(card: Card, id: string, optionIds: readonly string[]): boolean {
  const picked = (option: string) => optionIds.includes(option);
  if (card.kind === "timeCard")
    return id === "date" ? !picked("otherDate") : picked("hourUnknown") || picked("olderThan30Days");
  return (
    id === "other" && "options" in card && !card.options.some((one) => one.freeTextMaxLength !== null && picked(one.id))
  );
}

// The reporter's side of a card answer as one line of the conversation: the labels they picked and what they typed,
// masked, in Indonesian for the desk and part by part for a page in another language. A card with one box needs no
// label: its question is the line above.
export function answerLine(
  card: Card,
  optionIds: readonly string[],
  values: Readonly<Record<string, string>>,
  reporter: Reporter,
): { readonly textMasked: string; readonly parts?: readonly AnswerPart[] } {
  const parts: AnswerPart[] = [];
  const options = "options" in card ? card.options : [];
  for (const id of optionIds) {
    const picked = options.find((option) => option.id === id);
    const labelKey = keyIfAny(picked?.labelKey ?? `common.${id}`);
    const params = picked && "labelParams" in picked ? picked.labelParams : undefined;
    if (labelKey) parts.push({ labelKey, ...(params && { params }) });
  }
  const fields = "fields" in card ? card.fields : [];
  const ids = fields.map((field) => field.id);
  const settled = card.kind === "numberForm" && optionIds.length > 0 && answersAll(values, ids);
  for (const [id, raw] of Object.entries(values)) {
    const typed = raw.trim();
    if (typed === "" || settled || hiddenBox(card, id, optionIds)) continue;
    const labelKey = fields.length > 1 ? keyIfAny(fields.find((field) => field.id === id)?.labelKey ?? "") : null;
    // The browser's time box sends 21:31.
    parts.push({ labelKey, typed: id === "hour" && /^\d{2}:\d{2}$/.test(typed) ? localClockText(typed) : typed });
  }
  const textMasked = maskText(answerText(indonesian, parts), reporter);
  // Words typed with no label beside them read the same in every language.
  if (parts.every(({ labelKey }) => labelKey === null)) return { textMasked };
  const masked = ({ typed, ...part }: AnswerPart) =>
    typed === undefined ? part : { ...part, typed: maskText(typed, reporter) };
  return { textMasked, parts: parts.map(masked) };
}
