import { buttonStyles, Icon, Notice } from "@centurisk97/platform/kit";
import { useMemo, useState } from "react";
import { Link, useLocation, useNavigation } from "react-router";
import type { ErrorEnvelope } from "../../../src/contract/errors";
import { clockTime, longDate } from "../../../src/copy/time";
import { isFinalCard, pageNotices, refusedWords } from "../../lib/cards";
import { statusLine, statusText } from "../../lib/draftStatus";
import type { DraftAnswer, DraftPageData } from "../../lib/draftTypes";
import { isLimit } from "../../lib/envelope";
import { limitText } from "../../lib/status";
import { useText } from "../../lib/text";
import { CardView } from "./CardView";
import { ChatLog } from "./ChatLog";
import { DraftContext, type DraftView, LIMIT_NOTICE, type ONE_STEP } from "./cards/CardShell";
import { EndCard } from "./cards/SummaryCards";
import { DraftAside } from "./DraftAside";
import { LifeLine } from "./LifeLine";
import { MessageBox } from "./MessageBox";
import { Page } from "./Page";
import { ReportFrame } from "./ReportFrame";
import { ReportLand } from "./ReportLand";
import { ReportWay } from "./ReportWay";
import { ToldLine } from "./ToldLine";
import { ToldOnce } from "./ToldOnce";
import { WithTicket } from "./WithTicket";

type Loaded = Extract<DraftPageData, { kind: "draft" }>;

// Every answer draws its card and the message box anew. A photo sent or taken back leaves both, the page and the focus
// where they are, under this one name; a message sent on the way does not, for it empties its box.
function usePhotosKey({ card, revision }: DraftView["draft"]): string | null {
  const { formData } = useNavigation();
  const [last, setLast] = useState({ revision, since: revision, message: false });
  const message = formData ? formData.get("kind") === "freeText" : last.message;
  const since = last.message && last.revision !== revision ? revision : last.since;
  if (last.revision !== revision || last.message !== message) setLast({ revision, since, message });
  return card.kind === "photos" ? `photos-${since}` : null;
}

function DraftBodyView({
  view,
  quiet,
  photosKey,
}: {
  readonly view: DraftView;
  readonly quiet: boolean;
  readonly photosKey: string | null;
}) {
  const t = useText();
  const { draft, envelope } = view;
  const { key } = useLocation();
  const card = draft.card;
  const { resumed, limit } = pageNotices(draft.notices, card, quiet);
  const kept = draft.keptUntil;
  const now = Date.now();
  const urgent = buttonStyles({ variant: "signal", className: "mt-2 self-start" });
  return (
    <>
      <ChatLog transcript={draft.transcript} />
      {resumed ? (
        // White as the bubbles are: the notice's own grey goes dull on the shallows.
        <div className="contents *:bg-surface">
          <Notice kind="info">
            <p>{t(draft.followUpOf === null ? "notice.resumed" : "followUp.resumed")}</p>
            <p className="text-meta text-muted tabular-nums">
              {t(draft.followUpOf === null ? "resume.keptUntil" : "card.followUp.keptUntil", {
                time: clockTime(kept),
                zone: kept.zone,
                date: longDate(t, kept),
              })}
            </p>
          </Notice>
        </div>
      ) : null}
      {limit ? (
        <Notice kind="limit">
          <p id={LIMIT_NOTICE} className="tabular-nums">
            {limitText(t, { error: limit, retryAt: limit.retryAt }, now)}
          </p>
          {/* An emergency still goes when the ordinary reports are used up. With them all used up none does: 112 is left. */}
          {limit.copyKey === "limit.send.ahead" ? (
            <Link to="/report?emergency=1" className={urgent}>
              {t("emergency.start")}
            </Link>
          ) : (
            <a href="tel:112" className={urgent}>
              <Icon name="phone" />
              {t("notice.lifeLine.call")}
            </a>
          )}
        </Notice>
      ) : null}
      <CardView key={photosKey ?? card.cardId} card={card} />
      {/* A closed chat says so where the box was; its limit is not said twice. */}
      {envelope !== null && isLimit(envelope) && draft.chatClosedUntil === null ? (
        <>
          <Notice kind="limit">
            <ToldLine answer={envelope}>{limitText(t, envelope, now)}</ToldLine>
          </Notice>
          <LifeLine />
        </>
      ) : null}
      {/* What did not get through is told by its own notice. */}
      <ToldOnce
        line={statusLine(draft, envelope, key)}
        words={view.networkLost || view.searchLost ? "" : statusText(t, draft, envelope, now)}
      />
    </>
  );
}

// The draft in its frame: open, the three parts; ended, its last card in the page's own column.
function DraftParts({ view, quiet }: { readonly view: DraftView; readonly quiet: boolean }) {
  const t = useText();
  const { draft } = view;
  const news = draft.followUpOf !== null;
  const title = t(news ? "followUp.title" : draft.flow === "emergency" ? "emergency.start" : "home.report");
  const photosKey = usePhotosKey(draft);
  const conversation = <DraftBodyView view={view} quiet={quiet} photosKey={photosKey} />;
  if (isFinalCard(draft.card))
    return (
      <>
        <h1 className="sr-only lg:not-sr-only lg:text-display">{title}</h1>
        {conversation}
      </>
    );
  return (
    <ReportFrame
      way={
        <ReportWay
          title={title}
          steps={draft.step === null || draft.flow === "news" ? null : { flow: draft.flow, n: draft.step.n }}
          heading="chat.aside.steps"
          line={
            draft.followUpOf === null ? null : (
              <WithTicket
                words={t("followUp.aside", { ticketNumber: draft.followUpOf })}
                ticketNumber={draft.followUpOf}
              />
            )
          }
        >
          <DraftAside draft={draft} />
        </ReportWay>
      }
      land={<ReportLand draft={draft} />}
      dock={<MessageBox key={photosKey ?? draft.revision} />}
    >
      {conversation}
    </ReportFrame>
  );
}

// The draft with its notices. Read again where it stands (a video that came in, another language) it is no return to
// it: it keeps those it had, and nothing comes in above what is being done.
function useOpened(page: Loaded): Loaded["draft"] {
  const { key } = useLocation();
  const [opened, setOpened] = useState({ key, page, notices: page.draft.notices });
  const told = opened.key !== key || !page.draft.notices.some((notice) => notice.kind === "resumed");
  const { notices } = opened.page !== page && told ? page.draft : opened;
  if (opened.page !== page || opened.key !== key) setOpened({ key, page, notices });
  return useMemo(() => ({ ...page.draft, notices }), [page, notices]);
}

export function DraftScreen({ page, acted }: { readonly page: Loaded; readonly acted: DraftAnswer | null }) {
  const envelope = acted?.envelope ?? page.envelope;
  const stepped = (useLocation().state as Partial<typeof ONE_STEP> | null)?.step === true;
  const quiet = acted !== null || page.searching || stepped;
  const [held, hold] = useState(false);
  const opened = useOpened(page);
  const view = useMemo<DraftView>(() => {
    // A refusal that carries the draft (stale tab, limit) is drawn from that draft.
    const draft = envelope?.draft ?? opened;
    const { lifeLine, limit } = pageNotices(draft.notices, draft.card, quiet);
    return {
      draft,
      turnKey: page.turnKey,
      envelope,
      posted: acted?.posted ?? null,
      networkLost: acted?.networkLost ?? false,
      unsent: acted?.unsent ?? null,
      searchLost: acted === null && page.searchLost === true,
      lifeLine,
      limited: limit !== null,
      origin: page.origin,
      held,
      hold,
    };
  }, [page, opened, envelope, acted, quiet, held]);
  // A refusal adds the words the page lacks and changes none it has.
  const told = acted?.texts;
  const texts = useMemo(() => ({ ...told, ...page.texts }), [page.texts, told]);
  const { card } = view.draft;
  return (
    <DraftContext.Provider value={view}>
      <Page
        texts={texts}
        publicPage={false}
        callSheet
        report={!isFinalCard(card)}
        // A sent report has the wide frame, for its two-column ticket.
        wide={card.kind === "sent"}
      >
        <DraftParts view={view} quiet={quiet} />
      </Page>
    </DraftContext.Provider>
  );
}

// A draft that cannot be opened: expired for its owner, not found, or no reporter yet.
export function RefusedScreen({
  envelope,
  transient = false,
}: {
  readonly envelope: ErrorEnvelope;
  // A passing refusal (the service failing, too many reads): the same address may answer in a moment.
  readonly transient?: boolean;
}) {
  const t = useText();
  const { pathname, search } = useLocation();
  const known = refusedWords(envelope.error.code);
  const title = known.title
    ? t(known.title)
    : isLimit(envelope)
      ? limitText(t, envelope, Date.now())
      : t(envelope.error.copyKey, envelope.error.params);
  return (
    <EndCard icon="circleAlert" headingId="refused-heading" level={1} title={title} action={known.action}>
      {known.body ? <p>{t(known.body)}</p> : null}
      {/* A whole load of the same address, with or without script. */}
      {transient ? (
        <a href={`${pathname}${search}`} className={buttonStyles({ size: "main" })}>
          <Icon name="rotateCw" className="size-5" />
          {t("failed.reload")}
        </a>
      ) : null}
      {known.reports ? (
        <Link to="/reports#reports-link" className={buttonStyles({ size: "main" })}>
          {t(known.reports)}
        </Link>
      ) : null}
    </EndCard>
  );
}
