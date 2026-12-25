import type { DraftBody } from "../../src/contract/draft";
import type { ErrorEnvelope } from "../../src/contract/errors";
import type { Text } from "../../src/copy/text";
import { isLimit } from "./envelope";
import { factText, parseFacts } from "./noted";
import { searchStatus } from "./place";
import { limitText } from "./status";

type Line = DraftBody["transcript"][number];

// A line of Sigap's in words: what he took from a message is a list on screen.
function lineWords(t: Text, line: Extract<Line, { speaker: "assistant" }>): string {
  if (line.copyKey !== "reply.noted") return t(line.copyKey, line.params);
  const facts = parseFacts(line.params.facts).map((fact) => factText(t, fact));
  return `${t("reply.noted")} ${facts.join("; ")}. ${t("reply.notedHint")}`;
}

// What Sigap answered the last words or press with, a refusal too: his lines just before the new question.
function answerWords(t: Text, { transcript }: DraftBody): string {
  const before = transcript.slice(0, -1);
  const last = before.findLastIndex((line) => line.speaker === "reporter" || line.cardKind !== null);
  return before
    .slice(last + 1)
    .flatMap((line) =>
      line.speaker === "assistant" && /^(reply|refusal)\./.test(line.copyKey) ? [lineWords(t, line)] : [],
    )
    .join(" ");
}

// A search of the reporter's own came after the answer; one for a place they named is part of it.
const ownSearch = ({ card }: DraftBody) =>
  "places" in card && card.places !== null && !(card.kind === "placeSearch" && card.named);

// What the one polite status says: a limit, search counts, or Sigap's answer to what was typed, as the focus goes to the
// question alone. Any other refusal speaks for itself, and nothing else is announced.
export function statusText(t: Text, draft: DraftBody, envelope: ErrorEnvelope | null, nowMs: number): string {
  if (envelope !== null) return isLimit(envelope) ? limitText(t, envelope, nowMs) : "";
  const found = searchStatus(draft.card, t);
  if (ownSearch(draft)) return found;
  return [answerWords(t, draft), found].filter(Boolean).join(" ");
}

// Which try or answer that is, as the same words may come again: a limit and a search are told at each try (its key),
// an answer by the turn its lines were written in.
export const statusLine = (draft: DraftBody, envelope: ErrorEnvelope | null, key: string): string =>
  envelope !== null || ownSearch(draft) ? key : (draft.transcript.at(-1)?.at.utc ?? "");
