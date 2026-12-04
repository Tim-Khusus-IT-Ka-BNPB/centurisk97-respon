import type { ReactNode } from "react";
import { questionHref, splitMatches } from "../../lib/help";
import { useText } from "../../lib/text";
import { buttonStyles } from "../atoms/Button";
import { Icon } from "../atoms/Icon";

// Words with each match of the search term marked; the term alone when there is none.
export function Marked({ text, query }: { readonly text: string; readonly query: string | null }) {
  return (
    <>
      {splitMatches(text, query).map((part, index) =>
        part.match ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one fixed text never move.
          <mark key={index} className="rounded-chip bg-selected text-ink">
            {part.text}
          </mark>
        ) : (
          part.text
        ),
      )}
    </>
  );
}

// One question as its own card: it opens with or without script, its answer in the main ink, and a
// link that opens this question alone.
export function FaqItem({
  id,
  question,
  open = false,
  topic,
  children,
}: {
  readonly id: string;
  readonly question: ReactNode;
  readonly open?: boolean;
  // On a search result: the topic it sits in.
  readonly topic?: string;
  readonly children: ReactNode;
}) {
  const t = useText();
  return (
    <details
      id={id}
      open={open}
      className="group scroll-mt-20 rounded-card border border-line bg-surface shadow-card open:border-control lg:scroll-mt-6"
    >
      <summary className="flex min-h-target-main cursor-pointer list-none items-center justify-between gap-4 rounded-card px-4 py-3 font-semibold text-ink hover:bg-sunken group-open:rounded-b-none md:px-5 [&::-webkit-details-marker]:hidden">
        <span className="flex min-w-0 flex-col items-start gap-1">
          {topic ? (
            <span className="rounded-chip bg-sunken px-2 py-0.5 text-meta font-semibold text-muted">{topic}</span>
          ) : null}
          <span>{question}</span>
        </span>
        <Icon
          name="chevronRight"
          className="shrink-0 text-muted transition-transform duration-200 ease-settle motion-reduce:transition-none group-open:rotate-90"
        />
      </summary>
      <div className="flex flex-col gap-3 px-4 pt-1 pb-5 text-ink md:px-5">
        {children}
        <a
          href={questionHref(id)}
          className={buttonStyles({ variant: "link", size: "min", className: "-ms-2 self-start text-meta" })}
        >
          <Icon name="link" className="size-4" />
          {t("help.q.link")}
        </a>
      </div>
    </details>
  );
}
