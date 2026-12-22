import { Button, Icon, type IconName } from "@centurisk97/platform/kit";
import { Form, useNavigation } from "react-router";
import type { DeskQuake, DeskReport } from "../../../../src/contract/desk";
import { hazardKey } from "../../../../src/copy/hazardKey";
import type { Text } from "../../../../src/copy/text";
import { clockTime, localDateText, longDate } from "../../../../src/copy/time";
import { cn } from "../../../lib/cn";
import { useText } from "../../../lib/text";
import { when } from "./parts";

type Backing = NonNullable<DeskReport["backing"]>;
type Item = Backing["items"][number];
type Label = Backing["state"] | "people";
type Shown = NonNullable<DeskReport["estimate"]>["shown"];

const LABEL: Readonly<Record<Label, { readonly icon: IconName; readonly className: string }>> = {
  data: { icon: "circleCheck", className: "bg-selected text-primary border-transparent" },
  people: { icon: "circleCheck", className: "bg-selected text-primary border-transparent" },
  danger: { icon: "triangleAlert", className: "bg-warn-tint text-ink border-transparent" },
  none: { icon: "circleHelp", className: "bg-surface text-ink border-line" },
  unchecked: { icon: "clock", className: "bg-surface text-ink border-line" },
  unseeable: { icon: "info", className: "bg-surface text-ink border-line" },
};

const ICON: Readonly<Record<Item["kind"], IconName>> = {
  quake: "activity",
  warning: "tornado",
  floodLevel: "droplets",
  hotspot: "flame",
  volcano: "mountain",
  eruption: "mountain",
  record: "clipboardCheck",
  riverLevel: "waves",
  rain: "droplets",
  rainForecast: "droplets",
  lightning: "tornado",
};

// Data that saw it says the most, then other people, then a danger near.
function labelOf({ state, otherPhones, freshPhoto }: Backing): Label {
  if (state === "data") return "data";
  return otherPhones || freshPhoto ? "people" : state;
}

const decimal = (value: number): string => value.toLocaleString("id-ID", { maximumFractionDigits: value < 10 ? 1 : 0 });
const strength = (magnitude: number): string =>
  magnitude.toLocaleString("id-ID", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function sentenceOf(t: Text, { kind, strength: seen, value }: Item): string {
  switch (kind) {
    case "quake":
      return t("desk.backing.quake", { magnitude: strength(Number(value.magnitude)), place: String(value.place) });
    case "warning":
      return t("desk.backing.warning", { event: String(value.event) });
    case "floodLevel":
      return t("desk.backing.floodLevel", { level: `desk.backing.level.${value.level}` });
    case "hotspot":
      return t(`desk.backing.hotspot.${seen}`);
    case "volcano":
      return t("desk.backing.volcano", {
        volcano: String(value.volcano),
        level: `desk.backing.volcanoLevel.${value.level}`,
      });
    case "record":
      return t(`desk.backing.record.${seen}`, { label: String(value.label) });
    case "riverLevel":
      return t("desk.backing.riverLevel", { post: String(value.post), level: `desk.backing.river.${value.level}` });
    case "rain":
      return t("desk.backing.rain", { post: String(value.post), mm: decimal(Number(value.mmDay)) });
    default:
      return t("desk.backing.eruption", { volcano: String(value.volcano) });
  }
}

function Line({ icon, children }: { readonly icon: IconName; readonly children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-2.5">
      <Icon name={icon} className="mt-0.5 size-5 shrink-0 text-muted" />
      <div className="flex min-w-0 flex-col gap-0.5">{children}</div>
    </li>
  );
}

// What one source says, what else is known of it, and who made it.
function Said({
  icon,
  text,
  facts,
  credit,
}: {
  readonly icon: IconName;
  readonly text: string;
  readonly facts: string | null;
  readonly credit: string;
}) {
  const t = useText();
  return (
    <Line icon={icon}>
      <p className="break-words">{text}</p>
      {facts === null ? null : <p className="text-meta text-muted tabular-nums">{facts}</p>}
      <p className="text-meta text-muted">{t("desk.backing.credit", { credit })}</p>
    </Line>
  );
}

function Seen({ item }: { readonly item: Item }) {
  const t = useText();
  const from = when(t, "desk.backing.at", item.at);
  const time =
    item.until === null ? from : t("desk.backing.until", { from, until: when(t, "desk.backing.at", item.until) });
  const facts = [
    time,
    ...(item.km === null ? [] : [t("desk.backing.km", { km: decimal(item.km) })]),
    ...(item.more === 0 ? [] : [t("desk.backing.more", { count: item.more })]),
  ];
  return <Said icon={ICON[item.kind]} text={sentenceOf(t, item)} facts={facts.join(", ")} credit={item.credit} />;
}

// The figures the SI was given for its estimate that no line above names, so an officer can check its reason. They
// tell of the regency at large, not of the event.
function AlsoRead({ shown, hazardType }: { readonly shown: Shown; readonly hazardType: string }) {
  const t = useText();
  const { quake, rainForecast, lightning, history } = shown;
  if ([quake, rainForecast, lightning, history].every((one) => one === null)) return null;
  return (
    <div className="flex flex-col gap-3 border-t border-line pt-3.5">
      <div className="flex flex-col gap-0.5">
        <h3 className="text-meta font-semibold">{t("desk.backing.alsoRead")}</h3>
        <p className="text-meta text-muted">{t("desk.backing.alsoRead.lead")}</p>
      </div>
      <ul className="flex flex-col gap-3">
        {quake === null ? null : (
          <Said
            icon={ICON.quake}
            text={t("desk.backing.strongest", {
              magnitude: strength(quake.magnitude),
              shaking: `desk.backing.shaking.${quake.shaking}`,
            })}
            facts={[when(t, "desk.backing.at", quake.at), t("desk.backing.km", { km: decimal(quake.km) })].join(", ")}
            credit={quake.credit}
          />
        )}
        {rainForecast === null ? null : (
          <Said
            icon={ICON.rainForecast}
            text={t("desk.backing.rainForecast", { mm: decimal(rainForecast.mm) })}
            facts={localDateText(rainForecast.day)}
            credit={rainForecast.credit}
          />
        )}
        {lightning === null ? null : (
          <Said
            icon={ICON.lightning}
            text={t("desk.backing.lightning", { strikes: lightning.strikes })}
            facts={localDateText(lightning.day)}
            credit={lightning.credit}
          />
        )}
        {history === null ? null : (
          <Said
            icon={ICON.record}
            text={t("desk.backing.history", {
              hazard: hazardKey(hazardType),
              inMonth: history.inMonth,
              month: `common.month.${history.month}`,
              inAll: history.inAll,
              // As text, so no number format groups a year's digits.
              fromYear: String(history.fromYear),
              toYear: String(history.toYear),
            })}
            facts={null}
            credit={history.credit}
          />
        )}
      </ul>
    </div>
  );
}

// What stands behind a report: which data, what it says, when and how far; or whose data was asked. And what else
// the SI read for its estimate, when it gave one.
export function DeskBacking({
  backing,
  shown,
  hazardType,
}: {
  readonly backing: Backing | null;
  readonly shown: Shown | null;
  readonly hazardType: string;
}) {
  const t = useText();
  if (backing === null) return <p className="text-muted">{t("desk.backing.pending")}</p>;
  const label = labelOf(backing);
  const { asked, silent, items, otherPhones, freshPhoto } = backing;
  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex flex-col items-start gap-2">
        <span
          className={cn(
            "inline-flex items-center gap-1.5 rounded-chip border px-2.5 py-1 text-meta font-semibold",
            LABEL[label].className,
          )}
        >
          <Icon name={LABEL[label].icon} className="size-4" />
          {t(`desk.backing.state.${label}`)}
        </span>
        <p>{t(`desk.backing.lead.${label}`)}</p>
      </div>
      {items.length > 0 || otherPhones || freshPhoto ? (
        <ul className="flex flex-col gap-3 border-t border-line pt-3.5">
          {items.map((item) => (
            <Seen key={`${item.kind} ${item.strength}`} item={item} />
          ))}
          {otherPhones ? <Line icon="users">{t("desk.backing.otherPhones")}</Line> : null}
          {freshPhoto ? <Line icon="camera">{t("desk.backing.freshPhoto")}</Line> : null}
        </ul>
      ) : null}
      {shown === null ? null : <AlsoRead shown={shown} hazardType={hazardType} />}
      <div className="flex flex-col gap-1 text-meta text-muted">
        {asked.length === 0 ? null : <p>{t("desk.backing.asked", { sources: asked.join("; ") })}</p>}
        {backing.state === "unchecked" && silent.length > 0 ? (
          <p>{t("desk.backing.silent", { sources: silent.join("; ") })}</p>
        ) : null}
        <p className="tabular-nums">{when(t, "desk.backing.checked", backing.checkedAt)}</p>
      </div>
    </div>
  );
}

function QuakeLine({ quake }: { readonly quake: DeskQuake }) {
  const t = useText();
  const { at, magnitude, place, km } = quake;
  return (
    <div className="flex min-w-0 flex-col">
      <p className="font-semibold tabular-nums">
        {t("desk.quake.line", {
          magnitude: strength(magnitude),
          date: longDate(t, at),
          time: clockTime(at),
          zone: at.zone,
        })}
      </p>
      <p className="text-meta break-words text-muted">
        {km === null ? place : `${place}, ${t("desk.backing.km", { km: decimal(km) })}`}
      </p>
    </div>
  );
}

function TieForm({ quake, label }: { readonly quake: DeskQuake | null; readonly label: string }) {
  const t = useText();
  const tying = useNavigation().formData;
  const busy = tying?.get("action") === "quake" && tying.get("key") === (quake?.key ?? "");
  return (
    <Form method="post" preventScrollReset>
      <input type="hidden" name="action" value="quake" />
      <input type="hidden" name="source" value={quake?.source ?? ""} />
      <input type="hidden" name="key" value={quake?.key ?? ""} />
      <Button type="submit" variant="secondary" busyLabel={busy ? t("desk.busy") : null}>
        {label}
      </Button>
    </Form>
  );
}

// How a tie is known, in words; what the reporter answered when they picked none.
function tiedBy(t: Text, { madeBy, sure, quake, answer, by }: NonNullable<NonNullable<DeskReport["quake"]>["tie"]>) {
  if (quake === null && answer !== null) return t(`desk.quake.answer.${answer}`);
  if (madeBy === "officer") return t(quake === null ? "desk.quake.untied" : "desk.quake.officer", { by: String(by) });
  return t(madeBy === "reporter" ? "desk.quake.reporter" : `desk.quake.rule.${sure ? "sure" : "maybe"}`);
}

// The quake an earthquake report tells of, and the others it could be, for an officer to tie or let go.
export function DeskQuakeTie({ report }: { readonly report: DeskReport }) {
  const t = useText();
  const { tie, choices } = report.quake as NonNullable<DeskReport["quake"]>;
  const tied = tie?.quake ?? null;
  const others = choices.filter((one) => one.key !== tied?.key || one.source !== tied.source);
  const mayTie = report.doubt === null;
  return (
    <div className="flex flex-col gap-4">
      {tied === null ? null : <QuakeLine quake={tied} />}
      <p className="text-muted">{tie === null ? t("desk.quake.none") : tiedBy(t, tie)}</p>
      {mayTie && tied !== null ? <TieForm quake={null} label={t("desk.quake.untie")} /> : null}
      {mayTie && others.length > 0 ? (
        <div className="flex flex-col gap-3 border-t border-line pt-4">
          <p className="font-semibold">{t("desk.quake.choices")}</p>
          <ul className="flex flex-col gap-3">
            {others.map((quake) => (
              <li key={`${quake.source} ${quake.key}`} className="flex flex-wrap items-center justify-between gap-3">
                <QuakeLine quake={quake} />
                <TieForm quake={quake} label={t("desk.quake.tie")} />
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
