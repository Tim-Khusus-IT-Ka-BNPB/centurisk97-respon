import { ProgressBar } from "@centurisk97/platform/kit";
import { Link } from "react-router";
import type { DraftBody } from "../../../src/contract/draft";
import { clockTime, longDate } from "../../../src/copy/time";
import { useText } from "../../lib/text";
import { LifeLine } from "./LifeLine";
import { StepList } from "./ReportSteps";
import { SigapSays } from "./Sigap";

const heading = "text-meta font-semibold text-muted";

// The 112 line also stands on a first card, on a draft opened again and on the summary: only after words or a tap
// that told of it does it mean someone may be hurt.
function toldOfDanger({ notices, transcript, card }: DraftBody): boolean {
  const has = (kind: DraftBody["notices"][number]["kind"]) => notices.some((notice) => notice.kind === kind);
  if (has("danger")) return true;
  const told = transcript.some((entry) => entry.speaker === "reporter");
  return has("lifeLine") && told && !has("resumed") && card.kind !== "summary";
}

// Sigap beside the conversation: concerned once someone may be hurt or in danger (the page's own
// 112 panel is the way to call), else helping the report along.
function DraftSigap({ draft }: { readonly draft: DraftBody }) {
  const t = useText();
  const sorry = toldOfDanger(draft);
  return sorry ? (
    <SigapSays scene="sorry" title={t("sigap.sorry.title")} text={t("sigap.sorry.text")} />
  ) : (
    <SigapSays scene="report" title={t("sigap.draft.title")} text={t("sigap.draft.text")} />
  );
}

// Beside the conversation on a wide screen: Sigap, how complete the report is, how long it is kept,
// the words that work in the message box, and the way to help.
export function DraftAside({ draft }: { readonly draft: DraftBody }) {
  const t = useText();
  const kept = draft.keptUntil;
  return (
    <div className="flex flex-col gap-4">
      {/* 112 first, one tap beside the conversation on every step, as on step one. */}
      <LifeLine textKey="draft.life.note" />
      <DraftSigap draft={draft} />
      {draft.step === null || draft.flow === "news" ? null : (
        <StepList flow={draft.flow} n={draft.step.n} heading="chat.aside.steps" />
      )}
      <section aria-labelledby="aside-progress" className="card-surface flex flex-col gap-3 p-5">
        {draft.followUpOf === null ? (
          <>
            <h2 id="aside-progress" className={heading}>
              {t("chat.aside.progress")}
            </h2>
            <p className="text-card font-bold tabular-nums">
              {t("card.summary.complete", { percent: draft.completePercent })}
            </p>
            <ProgressBar percent={draft.completePercent} />
          </>
        ) : (
          <>
            <h2 id="aside-progress" className="text-card font-bold tabular-nums">
              {t("followUp.aside", { ticketNumber: draft.followUpOf })}
            </h2>
            <p className="text-meta">{t("followUp.asideLead")}</p>
          </>
        )}
        <p className="text-meta text-muted tabular-nums">
          {t(draft.followUpOf === null ? "resume.keptUntil" : "card.followUp.keptUntil", {
            time: clockTime(kept),
            zone: kept.zone,
            date: longDate(t, kept),
          })}
        </p>
      </section>
      <section aria-labelledby="aside-words" className="card-surface flex flex-col gap-2 p-5">
        <h2 id="aside-words" className={heading}>
          {t("about.words.title")}
        </h2>
        {/* With the chat closed there is no box to type them in. */}
        {draft.chatClosedUntil === null ? (
          <ul className="flex flex-col gap-2 text-meta">
            <li>{t("about.words.back")}</li>
            <li>{t(draft.followUpOf === null ? "about.words.cancel" : "followUp.words.cancel")}</li>
          </ul>
        ) : null}
        <Link to="/help" className="inline-flex min-h-target-min items-center text-meta font-semibold underline">
          {t("chat.aside.help")}
        </Link>
      </section>
    </div>
  );
}
