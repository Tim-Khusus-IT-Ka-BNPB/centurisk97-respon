import { buttonStyles, Icon, Notice, useMountFocus } from "@centurisk97/platform/kit";
import { createContext, type FormEventHandler, type ReactNode, useContext, useMemo } from "react";
import { Form, Link, useLocation, useNavigation } from "react-router";
import type { Card } from "../../../../src/contract/card";
import type { DraftBody } from "../../../../src/contract/draft";
import type { ErrorEnvelope } from "../../../../src/contract/errors";
import { cardProblem, firstInvalid } from "../../../lib/envelope";
import { useFocusOnChange } from "../../../lib/hooks";
import { useKeptFocus } from "../../../lib/keptFocus";
import { asksShort, sigapPose } from "../../../lib/sigapPose";
import { useText } from "../../../lib/text";
import { type Posted, postedValue } from "../../../lib/turnForm";
import { AskCard } from "../AskCard";
import { LifeLine } from "../LifeLine";
import { ToldLine } from "../ToldLine";
import { SendAgain } from "./SendAgain";

// What every card of the draft page reads: the draft, this render's turn key, and the last refusal.
export type DraftView = {
  readonly draft: DraftBody;
  readonly turnKey: string;
  readonly envelope: ErrorEnvelope | null;
  // The values of a refused post, drawn again so nothing typed is lost.
  readonly posted: Posted | null;
  readonly networkLost: boolean;
  // The answer that did not go, whole, for "Kirim lagi".
  readonly unsent?: FormData | null;
  // A place search whose page did not come in time, or met a passing refusal: the conversation is kept.
  readonly searchLost?: boolean;
  // The 112 line the read carries, drawn inside the live card under its heading so it is in view.
  readonly lifeLine: boolean;
  // Whether the page tells above the card that the number has used up its reports.
  readonly limited?: boolean;
  // The site's own address, for absolute links such as the tracking link's QR code.
  readonly origin: string;
  // While a photo is made ready no message goes: it would take the turn the photo is to go under.
  readonly held?: boolean;
  readonly hold?: (held: boolean) => void;
};

// A link that goes one step back within the report: its page says no word of a report opened again.
export const ONE_STEP = { step: true } as const;

export const DraftContext = createContext<DraftView | null>(null);

export function useDraftView(): DraftView {
  const view = useContext(DraftContext);
  if (view === null) throw new Error("A card is drawn outside its draft page");
  return view;
}

// That notice's words. The focus goes to the question under them, so the question names them.
export const LIMIT_NOTICE = "limit-notice";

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
// that makes a retry safe. The server checks every field and says what is wrong beside it; the browser's
// own check would hold the answer back, without a word, over a field the card has hidden.
export function TurnForm({
  children,
  kind = "answer",
  className,
  onSubmit,
}: {
  readonly children: ReactNode;
  readonly kind?: string;
  readonly className?: string;
  readonly onSubmit?: FormEventHandler<HTMLFormElement>;
}) {
  const { draft, turnKey } = useDraftView();
  return (
    <Form
      method="post"
      replace
      preventScrollReset
      noValidate
      onSubmit={onSubmit}
      className={className ?? "flex min-w-0 flex-col gap-3 md:gap-4"}
    >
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
  readonly title: ReactNode;
  readonly prompt?: ReactNode;
  readonly progress?: string | null;
  // The refused field that takes focus instead of the heading, if any.
  readonly focusId: string | null;
  // True when the card draws a refused sending itself, where it belongs (the summary, above "Kirim").
  readonly ownProblem?: boolean;
  // True while the card makes an answer ready to send.
  readonly busy?: boolean;
  readonly children: ReactNode;
};

// "Kembali" with nowhere to go back to.
export const REFUSALS = new Set(["draft.nothingToUndo", "draft.backLimit"]);

// What went wrong with sending a report or its news.
export const sendProblem = (envelope: ErrorEnvelope | null) =>
  envelope !== null && REFUSALS.has(envelope.error.code) ? null : cardProblem(envelope);

// It is told above "Kirim", at each try anew, as the same words may come again.
export function SendProblem() {
  const t = useText();
  const { envelope } = useDraftView();
  const { key } = useLocation();
  const problem = sendProblem(envelope);
  return problem === null ? null : (
    <Notice key={key} kind="error">
      {t(problem.copyKey, problem.params)}
    </Notice>
  );
}

// A place search that did not come back: the words typed stay in the field, and "Cari lagi" asks again.
function SearchAgain({ onFocus }: { readonly onFocus: ReturnType<typeof useKeptFocus> }) {
  const t = useText();
  const { search } = useLocation();
  const asking = useNavigation().state !== "idle";
  return (
    <Link
      to={search === "" ? "?" : search}
      replace
      onFocus={onFocus}
      aria-disabled={asking ? true : undefined}
      onClick={(event) => asking && event.preventDefault()}
      className={buttonStyles({ variant: "secondary", className: "self-start" })}
    >
      <Icon name="rotateCw" className={asking ? "animate-spin motion-reduce:animate-none" : undefined} />
      {t(asking ? "card.placeSearch.loading" : "draft.retrySearch")}
    </Link>
  );
}

// What a failed send tells: the signal is gone, or the answer did not come in time; either way the
// answers so far are kept and the page stays. The way to send again is the caller's.
export function NotSent({ search = false, children }: { readonly search?: boolean; readonly children: ReactNode }) {
  const t = useText();
  const { key } = useLocation();
  // As it was when the answer did not go: a signal that comes back since changes nothing of why.
  // biome-ignore lint/correctness/useExhaustiveDependencies: each try brings a key of its own.
  const online = useMemo(() => navigator.onLine !== false, [key]);
  const words = search ? "error.place.offline" : online ? "error.network.slow" : "error.network.lost";
  const again = useNavigation().state !== "idle";
  // Told at once (an alert), and focus moves to its line so the retry is the next Tab stop.
  const line = useMountFocus<HTMLParagraphElement>(true);
  // Another try that does not go either is told again: each brings a key of its own.
  useFocusOnChange("not-sent", key);
  return (
    // While it goes again only its button shows, where it was pressed: nothing has failed yet.
    <div className={again ? "invisible [&_:is(a,button)]:visible" : undefined}>
      <Notice kind="error">
        <p id="not-sent" ref={line} tabIndex={-1}>
          {t(words)}
        </p>
        {children}
      </Notice>
    </div>
  );
}

// One live card: a section named by its heading, which takes focus when the card arrives.
export function CardShell({
  card,
  title,
  prompt,
  progress,
  focusId,
  ownProblem = false,
  busy = false,
  children,
}: ShellProps) {
  const t = useText();
  const { draft, envelope, networkLost, searchLost = false, lifeLine, limited, unsent } = useDraftView();
  // While an answer is on its way the card says so, and a second tap sends nothing.
  const navigation = useNavigation();
  // Each try brings a key of its own, so the same words are told again.
  const { key } = useLocation();
  // From the tap until the page read after the answer lands, as the send button's own spinner.
  const sending = busy || (navigation.state !== "idle" && navigation.formMethod === "POST");
  // Nothing failed when there is nothing to undo: it is told as a refusal, not an error, and has to do with no sending.
  const refusal = envelope !== null && REFUSALS.has(envelope.error.code);
  const problem = ownProblem && !refusal ? null : cardProblem(envelope);
  const warnings = draft.notices.filter((notice) => notice.kind === "danger");
  // A refusal redrawn with script moves focus as the server's autofocus does with none; one that is gone moves nothing.
  useFocusOnChange(envelope === null ? null : focusId, envelope);
  // "Kirim lagi" and "Cari lagi" go once they have worked, on a card that may stay.
  const keepFocus = useKeptFocus(() => document.getElementById(headingIdOf(card)));
  // Any refusal keeps focus where it belongs: the refused field, the box, or the pressed control.
  const headingFocus = focusId === null && envelope === null && !networkLost;
  return (
    <AskCard
      headingId={headingIdOf(card)}
      describedBy={limited ? LIMIT_NOTICE : undefined}
      title={title}
      lead={prompt}
      progress={progress ?? null}
      pose={sigapPose(draft)}
      tall={asksShort(card)}
      focusHeading={headingFocus}
      data-card-kind={card.kind}
      data-card-id={card.cardId}
      aria-busy={sending ? true : undefined}
      notices={
        <>
          {problem ? (
            <Notice kind={refusal ? "refusal" : "error"}>
              <ToldLine key={key} answer={envelope} role={refusal ? "alert" : undefined}>
                {t(problem.copyKey, problem.params)}
              </ToldLine>
            </Notice>
          ) : null}
          {networkLost || searchLost ? (
            <NotSent search={searchLost}>
              {searchLost ? (
                <SearchAgain onFocus={keepFocus} />
              ) : unsent ? (
                <SendAgain unsent={unsent} onFocus={keepFocus} />
              ) : null}
            </NotSent>
          ) : null}
        </>
      }
    >
      {lifeLine ? <LifeLine /> : null}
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
    </AskCard>
  );
}
