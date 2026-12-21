import { Icon, type IconName, ProgressBar } from "@centurisk97/platform/kit";
import type { DeskReport } from "../../../../src/contract/desk";
import { cn } from "../../../lib/cn";
import { useText } from "../../../lib/text";
import { ConfirmedChip } from "./DeskDoubt";
import { EmergencyChip, LevelChip, when } from "./parts";

// How far a report is confirmed, and what that rests on (decision 0021): what supports it, what speaks against
// it and what is not there yet, with the sender's own words the SI quoted. The SI's estimate stands beside it
// (decision 0025), to read only: it sets no level.

type Evidence = DeskReport["evidence"];
type Said = NonNullable<Evidence["said"]>;
type About = Said["quotes"][number]["about"];

const GROUPS = ["supports", "against", "missing"] as const;

const SIGN: Readonly<Record<(typeof GROUPS)[number], { readonly icon: IconName; readonly className: string }>> = {
  supports: { icon: "circleCheck", className: "text-primary" },
  against: { icon: "triangleAlert", className: "text-warn-icon" },
  missing: { icon: "circleDashed", className: "text-muted" },
};

const LIFE = ["lifeAtRisk", "lifeHeard"] as const;

const line = "flex items-start gap-2 text-meta";

// How likely the SI finds it that the report is real, and why. The words say the number; the bar repeats it, in the
// warning colour under half, as red is for emergencies.
function Estimate({ estimate }: { readonly estimate: DeskReport["estimate"] }) {
  const t = useText();
  if (estimate === null)
    return <p className="rounded-control bg-sunken p-3 text-meta text-muted">{t("desk.level.estimate.none")}</p>;
  const { percent, reason, at, renewed } = estimate;
  return (
    <div className="flex flex-col gap-2 rounded-control bg-sunken p-3">
      <p className="flex flex-col">
        <span className="text-meta text-muted">
          {t("desk.level.estimate")}
          <span className="sr-only">: </span>
        </span>
        <span>
          <span className="text-ticket font-semibold tabular-nums">{percent}%</span> {t("desk.level.estimate.likely")}
        </span>
      </p>
      {/* The bar's track is the sunken fill too, so an edge shows where the whole ends. */}
      <div className="flex rounded-chip border border-line">
        <ProgressBar percent={percent} tone={percent < 50 ? "warn" : "plain"} />
      </div>
      {reason === null ? null : <p className="text-meta break-words">{reason}</p>}
      <p className="text-meta text-muted tabular-nums">
        {when(t, renewed ? "desk.level.estimate.renewed" : "desk.level.estimate.at", at)}
      </p>
    </div>
  );
}

// The sender's own words the SI quoted for one thing it named.
function Quotes({ said, about }: { readonly said: Said; readonly about: About }) {
  const t = useText();
  return said.quotes
    .filter((one) => one.about === about)
    .map((one) => (
      <span key={one.text} className="border-s-2 border-line ps-2 break-words">
        <span className="sr-only">{t("desk.level.quoted")}: </span>
        <q>{one.text}</q>
      </span>
    ));
}

function Named({ text, said, about }: { readonly text: string; readonly said: Said; readonly about: About }) {
  return (
    <li className="flex flex-col gap-1 text-meta">
      <span className="font-semibold">{text}</span>
      <Quotes said={said} about={about} />
    </li>
  );
}

// What the SI named in what the sender wrote: the kinds of no report, each ground for doubt, and an order given to
// the SI itself.
function Doubts({ said }: { readonly said: Said }) {
  const t = useText();
  if (said.junk.length + said.grounds.length === 0 && !said.addressesReader) return null;
  return (
    <ul className="ms-6 flex flex-col gap-2.5 rounded-control bg-sunken p-3">
      {said.junk.length === 0 ? null : (
        <Named
          text={t("desk.level.said.junk", {
            kinds: said.junk.map((kind) => t(`desk.level.said.junk.${kind}`)).join(", "),
          })}
          said={said}
          about="junk"
        />
      )}
      {said.grounds.map((ground) => (
        <Named key={ground} text={t(`desk.level.said.ground.${ground}`)} said={said} about={ground} />
      ))}
      {said.addressesReader ? (
        <Named text={t("desk.level.said.addressesReader")} said={said} about="addressesReader" />
      ) : null}
      {said.unlike ? <li className="text-meta text-muted">{t("desk.level.said.unlike")}</li> : null}
    </ul>
  );
}

// Where the story and the taps differ, for the officer to look at; never a mark against the report.
function Corrections({ said }: { readonly said: Said }) {
  const t = useText();
  if (said.corrections.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-meta font-semibold">{t("desk.level.corrections")}</h3>
      <ul className="flex flex-col gap-2">
        {said.corrections.map((correction) => (
          <li key={correction} className={line}>
            <Icon name="circleDot" className="mt-0.5 size-4 shrink-0 text-muted" />
            <span className="flex min-w-0 flex-col gap-1">
              {t(`desk.level.said.correction.${correction}`)}
              <Quotes said={said} about={correction} />
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function DeskLevel({ report }: { readonly report: DeskReport }) {
  const t = useText();
  const { level, evidence, triage } = report;
  const life = LIFE.filter((one) => triage.reasons.includes(one));
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <LevelChip level={level} />
          {report.confirmed ? <ConfirmedChip /> : null}
          {triage.tier === "darurat" ? <EmergencyChip /> : null}
        </div>
        <p className="text-meta text-muted">{t(`desk.level.lead.${level}`)}</p>
        {report.confirmed ? <p className="text-meta">{t("desk.level.restored")}</p> : null}
      </div>
      {/* An officer who made it a report again knows better than the SI. */}
      {report.confirmed ? null : <Estimate estimate={report.estimate} />}
      {life.length === 0 ? null : (
        <ul className="flex flex-col gap-2">
          {life.map((reason) => (
            <li key={reason} className={line}>
              <Icon name="triangleAlert" className="mt-0.5 size-4 shrink-0 text-signal" />
              <span>{t(`desk.level.life.${reason}`)}</span>
            </li>
          ))}
        </ul>
      )}
      {GROUPS.map((group) =>
        evidence[group].length === 0 ? null : (
          <div key={group} className="flex flex-col gap-2">
            <h3 className="text-meta font-semibold">{t(`desk.level.${group}`)}</h3>
            <ul className="flex flex-col gap-2">
              {evidence[group].map((reason) => (
                <li key={reason} className={line}>
                  <Icon name={SIGN[group].icon} className={cn("mt-0.5 size-4 shrink-0", SIGN[group].className)} />
                  <span>{t(`desk.level.reason.${reason}`)}</span>
                </li>
              ))}
            </ul>
            {group === "against" && evidence.said !== null ? <Doubts said={evidence.said} /> : null}
          </div>
        ),
      )}
      {evidence.said === null ? null : <Corrections said={evidence.said} />}
      <p className="text-meta text-muted">{t("desk.level.note")}</p>
    </div>
  );
}
