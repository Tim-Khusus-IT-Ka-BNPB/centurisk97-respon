import { Icon, ProgressBar } from "@centurisk97/platform/kit";
import { Link } from "react-router";
import type { DraftBody } from "../../../src/contract/draft";
import { clockTime, longDate } from "../../../src/copy/time";
import { openInSight } from "../../lib/hooks";
import { toldOfDanger } from "../../lib/sigapPose";
import { useText } from "../../lib/text";
import { LifeLine } from "./LifeLine";
import { WithTicket } from "./WithTicket";

// Under the steps on a wide screen: how complete the report is, how long it is kept, the words that work in the
// message box, the way to help, and 112, one tap on every step.
export function DraftAside({ draft }: { readonly draft: DraftBody }) {
  const t = useText();
  const kept = draft.keptUntil;
  const news = draft.followUpOf;
  const sorry = toldOfDanger(draft);
  return (
    <>
      <section aria-labelledby="aside-progress" className="flex flex-col gap-2">
        {news !== null ? (
          <>
            <h2 id="aside-progress" className="text-body font-bold tabular-nums">
              <WithTicket words={t("followUp.aside", { ticketNumber: news })} ticketNumber={news} />
            </h2>
            <p>{t("followUp.asideLead")}</p>
          </>
        ) : (
          <>
            <h2 id="aside-progress" className="text-body font-bold">
              {t("chat.aside.progress")}
            </h2>
            <p className="tabular-nums">{t("card.summary.complete", { percent: draft.completePercent })}</p>
            <ProgressBar percent={draft.completePercent} />
          </>
        )}
        <p className="text-pretty text-muted tabular-nums">
          {t(news ? "card.followUp.keptUntil" : "resume.keptUntil", {
            time: clockTime(kept),
            zone: kept.zone,
            date: longDate(t, kept),
          })}
        </p>
      </section>
      <div className="flex flex-col border-t border-line pt-1">
        {/* With the chat closed there is no box to type them in. */}
        {draft.chatClosedUntil === null ? (
          <details className="group" onToggle={openInSight}>
            <summary className="flex min-h-target-min list-none items-center justify-between gap-2 font-semibold [&::-webkit-details-marker]:hidden">
              {t("about.words.title")}
              <Icon name="chevronRight" className="size-4 shrink-0 rotate-90 group-open:-rotate-90" />
            </summary>
            <ul className="flex flex-col gap-2 pb-2 text-muted">
              <li>{t("about.words.back")}</li>
              <li>{t(news ? "followUp.words.cancel" : "about.words.cancel")}</li>
            </ul>
          </details>
        ) : null}
        <Link to="/help" className="inline-flex min-h-target-min items-center font-semibold underline">
          {t("chat.aside.help")}
        </Link>
      </div>
      <LifeLine
        quiet
        titleKey={sorry ? "sigap.sorry.title" : undefined}
        textKey={sorry ? "sigap.sorry.text" : "draft.life.note"}
      />
    </>
  );
}
