import { breakAfterSlash, Icon } from "@centurisk97/platform/kit";
import type { DraftBody } from "../../../src/contract/draft";
import type { Text } from "../../../src/copy/text";
import { answerText } from "../../../src/copy/values";
import { cn } from "../../lib/cn";
import { factText, parseFacts } from "../../lib/noted";
import { questionText } from "../../lib/questionText";
import { useText } from "../../lib/text";
import { SigapAvatar } from "./SigapAvatar";

type Entry = DraftBody["transcript"][number];

// Lines carry no id; their time and speaker name them, counted when two share both.
export function lineKeys(transcript: readonly Entry[]): readonly string[] {
  const seen = new Map<string, number>();
  return transcript.map((entry) => {
    const base = `${entry.at.utc}:${entry.speaker}`;
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return `${base}:${count}`;
  });
}

// A question line: its question when it has one (a guided step's line is stored by its progress
// heading), else its heading, both with the line's params.
function lineText(t: Text, entry: Extract<Entry, { speaker: "assistant" }>) {
  return questionText(t, entry.promptKey ?? entry.copyKey, entry.params);
}

// The reporter's own line: an answer to a card in the page's language. One from before its parts were kept, or whose
// label is gone since, stays as it was stored.
function ownText(t: Text, { parts, textMasked }: Extract<Entry, { speaker: "reporter" }>) {
  const known = parts?.every(({ labelKey }) => labelKey === null || t.has(labelKey));
  return parts && known ? answerText(t, parts) : textMasked;
}

// What Sigap read from a message, listed so the reporter can check it and correct it.
function Noted({ facts }: { readonly facts: unknown }) {
  const t = useText();
  return (
    <div className="flex flex-col gap-2">
      <p>{t("reply.noted")}</p>
      <ul className="flex flex-wrap gap-1.5">
        {parseFacts(facts).map((fact) => (
          <li
            key={fact.field}
            className="inline-flex items-start gap-1.5 rounded-control bg-shoal px-3 py-1.5 text-meta font-semibold"
          >
            <Icon name="check" className="mt-0.5 size-4 shrink-0 text-primary" />
            <span>{factText(t, fact)}</span>
          </li>
        ))}
      </ul>
      <p className="text-meta text-muted">{t("reply.notedHint")}</p>
    </div>
  );
}

function Lines({ entries, keys }: { readonly entries: readonly Entry[]; readonly keys: readonly string[] }) {
  const t = useText();
  return (
    <ol className="flex flex-col gap-2">
      {entries.map((entry, index) => {
        const own = entry.speaker === "reporter";
        // Sigap's face opens each run of its lines; the lines after keep its place. Where he stands beside the
        // conversation himself, the lines go without.
        const opensRun = !own && entries[index - 1]?.speaker !== "assistant";
        return (
          <li
            key={keys[index]}
            className={cn(
              "flex items-start gap-2 md:gap-2.5",
              own ? "max-w-[min(88%,42rem)] self-end" : "max-w-[min(100%,42rem)] self-start",
              opensRun || own ? "not-first:mt-1.5" : "",
            )}
          >
            {own ? null : opensRun ? (
              <SigapAvatar className="size-9 md:size-10 @min-[42rem]/talk:hidden" />
            ) : (
              <span aria-hidden="true" className="w-9 shrink-0 md:w-10 @min-[42rem]/talk:hidden" />
            )}
            <div
              className={cn(
                "min-w-0 rounded-2xl px-3.5 py-2.5 md:px-4 md:py-3",
                own
                  ? "rounded-ee-chip bg-primary font-medium text-on-primary [overflow-wrap:anywhere]"
                  : "rounded-ss-chip bg-surface break-words",
              )}
            >
              {own ? (
                ownText(t, entry)
              ) : entry.copyKey === "reply.noted" ? (
                <Noted facts={entry.params.facts} />
              ) : (
                breakAfterSlash(lineText(t, entry))
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

// The conversation so far, without the live card's own line: the card itself follows. It is a
// log by role so tools can find it, but it does not speak: the polite status speaks for new
// questions, and a resumed history stays silent.
export function ChatLog({ transcript }: { readonly transcript: readonly Entry[] }) {
  const t = useText();
  const last = transcript.at(-1);
  const shown = last?.speaker === "assistant" && last.cardKind !== null ? transcript.slice(0, -1) : transcript;
  if (shown.length === 0) return null;
  const keys = lineKeys(shown);
  // The question last answered, the reporter's words and all Sigap said back stay in view; what came
  // before opens on demand, so the live card stays near the top of the screen.
  const split = Math.max(0, shown.findLastIndex((entry) => entry.speaker === "reporter") - 1);
  return (
    <div role="log" aria-live="off" aria-label={t("chat.log.label")} className="flex flex-col gap-2 md:gap-3">
      {split > 0 ? (
        <details className="group flex flex-col">
          <summary className="mx-auto flex min-h-target-min w-fit list-none items-center gap-1.5 rounded-control px-3 text-meta font-semibold text-muted hover:bg-surface [&::-webkit-details-marker]:hidden">
            <Icon name="chevronRight" className="size-4 rotate-90 group-open:-rotate-90" />
            {t("chat.log.earlier", { count: split })}
          </summary>
          <div className="pt-2">
            <Lines entries={shown.slice(0, split)} keys={keys.slice(0, split)} />
          </div>
        </details>
      ) : null}
      <Lines entries={shown.slice(split)} keys={keys.slice(split)} />
    </div>
  );
}
