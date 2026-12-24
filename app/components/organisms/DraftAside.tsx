import { Icon, ProgressBar } from "@centurisk97/platform/kit";
import { Link } from "react-router";
import type { DraftBody } from "../../../src/contract/draft";
import { clockTime, longDate } from "../../../src/copy/time";
import { toldOfDanger } from "../../lib/sigapPose";
import { useText } from "../../lib/text";
import { LifeLine } from "./LifeLine";

// Under the steps on a wide screen: how complete the report is, how long it is kept, the words that work in the
// message box, the way to help, and 112, one tap on every step.
export function DraftAside({ draft }: { readonly draft: DraftBody }) {
  const t = useText();
  const kept = draft.keptUntil;
  const news = draft.followUpOf !== null;
  const sorry = toldOfDanger(draft);
  return (
    <>
      <div className="flex flex-col gap-2">
        {news ? (
          <>
            <p className="text-body font-bold tabular-nums">
              {t("followUp.aside", { ticketNumber: draft.followUpOf as string })}
            </p>
            <p>{t("followUp.asideLead")}</p>
          </>
        ) : (
          <>
            <p className="font-bold tabular-nums">{t("card.summary.complete", { percent: draft.completePercent })}</p>
            <ProgressBar percent={draft.completePercent} />
          </>
        )}
        <p className="text-muted tabular-nums">
          {t(news ? "card.followUp.keptUntil" : "resume.keptUntil", {
            time: clockTime(kept),
            zone: kept.zone,
            date: longDate(t, kept),
          })}
        </p>
      </div>
      <div className="flex flex-col border-t border-line pt-1">
        {/* With the chat closed there is no box to type them in. */}
        {draft.chatClosedUntil === null ? (
          <details className="group">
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
      <div className="border-t border-line pt-4">
        {sorry ? <p className="pb-1 font-bold">{t("sigap.sorry.title")}</p> : null}
        <LifeLine quiet textKey={sorry ? "sigap.sorry.text" : "draft.life.note"} />
      </div>
    </>
  );
}
