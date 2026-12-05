import { createContext, type ReactNode, useContext } from "react";
import { Form, Link, useLocation, useNavigation } from "react-router";
import type { Card } from "../../../../src/contract/card";
import type { DraftBody } from "../../../../src/contract/draft";
import type { ErrorEnvelope } from "../../../../src/contract/errors";
import { cardProblem, firstInvalid } from "../../../lib/envelope";
import { useFocusOnChange, useMountFocus, useOnline } from "../../../lib/hooks";
import { breakAfterSlash } from "../../../lib/slash";
import { useText } from "../../../lib/text";
import { type Posted, postedValue } from "../../../lib/turnForm";
import { buttonStyles } from "../../atoms/Button";
import { Icon } from "../../atoms/Icon";
import { LifeLine, Notice } from "../../molecules/Notice";
import { SigapAvatar } from "../../molecules/SigapAvatar";

// What every card of the draft page reads: the draft, this render's turn key, and the last refusal.
export type DraftView = {
  readonly draft: DraftBody;
  readonly turnKey: string;
  readonly envelope: ErrorEnvelope | null;
  // The values of a refused post, drawn again so nothing typed is lost.
  readonly posted: Posted | null;
  readonly networkLost: boolean;
  // A place search whose page did not come in time, or met a passing refusal: the conversation is kept.
  readonly searchLost?: boolean;
  // The 112 line the read carries, drawn inside the live card under its heading so it is in view.
  readonly lifeLine: boolean;
  // The site's own address, for absolute links such as the tracking link's QR code.
  readonly origin: string;
};

export const DraftContext = createContext<DraftView | null>(null);

export function useDraftView(): DraftView {
  const view = useContext(DraftContext);
  if (view === null) throw new Error("A card is drawn outside its draft page");
  return view;
}

export const headingIdOf = (card: Card) => `card-${card.cardId}`;

export function usePostedValue(name: string, fallback: string | number | null): string {
  return postedValue(useDraftView().posted, name, fallback);
}

export function usePostedOptions(): readonly string[] | null {
  const { posted } = useDraftView();
  return posted?.optionIds ?? null;
}

// The field that takes focus: the first the server refused, in the order the card draws them.
export function useFocusField(order: readonly string[]): string | null {
  const { envelope } = useDraftView();
  return firstInvalid(envelope, order);
}

// The hidden part of every answer: which draft revision and card it answers, and the turn key
// that makes a retry safe.
export function TurnForm({
  children,
  kind = "answer",
  className,
}: {
  readonly children: ReactNode;
  readonly kind?: string;
  readonly className?: string;
}) {
  const { draft, turnKey } = useDraftView();
  return (
    <Form method="post" replace preventScrollReset className={className ?? "flex min-w-0 flex-col gap-3 md:gap-4"}>
      <input type="hidden" name="action" value="turn" />
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="cardId" value={draft.card.cardId} />
      <input type="hidden" name="revision" value={draft.revision} />
      <input type="hidden" name="turnKey" value={turnKey} />
      {children}
    </Form>
  );
}

type ShellProps = {
  readonly card: Card;
  readonly title: string;
  readonly prompt?: string | null;
  readonly progress?: string | null;
  // The refused field that takes focus instead of the heading, if any.
  readonly focusId: string | null;
  // True when the card draws its own refusal notice where it belongs (the summary, above "Kirim").
  readonly ownProblem?: boolean;
  readonly children: ReactNode;
};

const REFUSALS = new Set(["draft.nothingToUndo", "draft.backLimit"]);

// An answer that did not go: sent again as it was, under the same turn key, so it is recorded once.
function SendAgain({ posted }: { readonly posted: Posted }) {
  const t = useText();
  return (
    <Form method="post" replace preventScrollReset>
      {Object.entries(posted).flatMap(([name, values]) =>
        values.map((value) => <input key={`${name}-${value}`} type="hidden" name={name} value={value} />),
      )}
      <button type="submit" className={buttonStyles({ variant: "secondary", className: "self-start" })}>
        <Icon name="rotateCw" />
        {t("draft.retry")}
      </button>
    </Form>
  );
}

// A place search that did not come back: the words typed stay in the field, and "Cari lagi" asks again.
function SearchAgain() {
  const t = useText();
  const { search } = useLocation();
  return (
    <Link
      to={search === "" ? "?" : search}
      replace
      className={buttonStyles({ variant: "secondary", className: "self-start" })}
    >
      <Icon name="rotateCw" />
      {t("draft.retrySearch")}
    </Link>
  );
}

// What a failed send tells: the signal is gone, or the answer did not come in time; either way the
// answers so far are kept and the page stays.
function NotSent({ posted, search }: { readonly posted: Posted | null; readonly search: boolean }) {
  const t = useText();
  const online = useOnline();
  const words = search ? "error.place.offline" : online ? "error.network.slow" : "error.network.lost";
  // Told at once (an alert), and focus moves to its line so the retry is the next Tab stop.
  const line = useMountFocus<HTMLParagraphElement>(true);
  return (
    <Notice kind="error">
      <p ref={line} tabIndex={-1}>
        {t(words)}
      </p>
      {search ? <SearchAgain /> : posted && Object.keys(posted).length > 0 ? <SendAgain posted={posted} /> : null}
    </Notice>
  );
}

// One live card: a section named by its heading, which takes focus when the card arrives.
export function CardShell({ card, title, prompt, progress, focusId, ownProblem = false, children }: ShellProps) {
  const t = useText();
  const { draft, envelope, networkLost, searchLost = false, lifeLine, posted } = useDraftView();
  // While an answer is on its way the card says so, and a second tap sends nothing.
  const navigation = useNavigation();
  // From the tap until the page read after the answer lands, as the send button's own spinner.
  const sending = navigation.state !== "idle" && navigation.formMethod === "POST";
  const problem = ownProblem ? null : cardProblem(envelope);
  // Nothing failed when there is nothing to undo: it is told as a refusal, not an error.
  const refusal = envelope !== null && REFUSALS.has(envelope.error.code);
  const warnings = draft.notices.filter((notice) => notice.kind === "danger");
  // A refusal redrawn with script moves focus as the server's autofocus does with none.
  useFocusOnChange(focusId, envelope);
  // Any refusal keeps focus where it belongs: the refused field, the box, or the pressed control.
  const headingFocus = focusId === null && envelope === null && !networkLost;
  const heading = useMountFocus<HTMLHeadingElement>(headingFocus);
  return (
    <section
      aria-labelledby={headingIdOf(card)}
      data-card-kind={card.kind}
      data-card-id={card.cardId}
      aria-busy={sending ? true : undefined}
      className="@container flex min-w-0 animate-settle flex-col gap-3 card-surface p-3.5 md:gap-4 md:p-6"
    >
      {problem ? <Notice kind={refusal ? "refusal" : "error"}>{t(problem.copyKey, problem.params)}</Notice> : null}
      {networkLost || searchLost ? <NotSent posted={posted} search={searchLost} /> : null}
      <div className="flex flex-col gap-1.5 md:gap-2">
        {/* On a phone Sigap's face stands beside the heading, which has the row to itself on a wider screen. */}
        <p aria-hidden="true" className="flex items-center gap-2 text-meta font-semibold text-muted max-md:hidden">
          <SigapAvatar className="size-7 ring-0" />
          Sigap
        </p>
        <div className="flex items-start gap-2">
          <SigapAvatar className="size-6 ring-0 md:hidden" />
          <h2
            id={headingIdOf(card)}
            tabIndex={-1}
            ref={heading}
            autoFocus={headingFocus}
            className="min-w-0 text-card font-bold text-balance md:text-page"
          >
            {breakAfterSlash(title)}
          </h2>
        </div>
        {lifeLine ? <LifeLine /> : null}
        {progress ? <p className="text-meta text-muted tabular-nums">{progress}</p> : null}
        {prompt ? <p className="text-[0.9375rem] text-muted md:text-body">{breakAfterSlash(prompt)}</p> : null}
      </div>
      {warnings.map((notice) => (
        <Notice key={notice.copyKey} kind="danger">
          {t(notice.copyKey, notice.params)}
        </Notice>
      ))}
      {sending ? (
        <p role="status" className="flex items-center gap-2 text-meta text-muted">
          <Icon name="loader" className="size-4 animate-spin motion-reduce:animate-none" />
          {t("draft.sending")}
        </p>
      ) : null}
      <div className={sending ? "contents pointer-events-none" : "contents"}>{children}</div>
    </section>
  );
}
