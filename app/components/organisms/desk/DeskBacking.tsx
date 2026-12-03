import { Form, useNavigation } from "react-router";
import type { DeskQuake, DeskReport, DeskSummary } from "../../../../src/contract/desk";
import type { Text } from "../../../../src/copy/text";
import { clockTime, longDate } from "../../../../src/copy/time";
import { cn } from "../../../lib/cn";
import { useText } from "../../../lib/text";
import { Button } from "../../atoms/Button";
import { Icon } from "../../atoms/Icon";
import type { IconName } from "../../atoms/icons";
import { when } from "./parts";

type Backing = NonNullable<DeskReport["backing"]>;
type Item = Backing["items"][number];
type Label = Backing["state"] | "people";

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
};

const SOURCES: readonly string[] = [
  "quakes",
  "emsc",
  "warnings",
  "floodLevels",
  "hotspots",
  "volcanoes",
  "pusdalops",
  "dibi",
  "rivers",
  "rain",
  "jatim",
];

// Outside data that stopped coming, on top of every desk page of Pusdalops: nobody else would be told.
export function DataNotice({ data }: { readonly data: DeskSummary["data"] }) {
  const t = useText();
  if (data === null) return null;
  const sources = data.sources.map(({ name, credit, asOf }) => {
    const source = SOURCES.includes(name) ? t(`desk.data.source.${name}`) : credit;
    return asOf === null
      ? t("desk.data.never", { source })
      : t("desk.data.last", { source, date: longDate(asOf), time: clockTime(asOf), zone: asOf.zone });
  });
  return (
    <section aria-label={t("desk.data")} className="flex items-start gap-2 bg-warn-tint px-4 py-2 text-meta md:px-6">
      <Icon name="clock" className="mt-0.5 size-4 shrink-0 text-warn-icon" />
      <p className="min-w-0 break-words">
        {data.away === null
          ? t("desk.data.stopped", { sources: sources.join("; ") })
          : when(t, "desk.data.away", data.away)}
      </p>
    </section>
  );
}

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
  return (
    <Line icon={ICON[item.kind]}>
      <p className="break-words">{sentenceOf(t, item)}</p>
      <p className="text-meta text-muted tabular-nums">{facts.join(", ")}</p>
      <p className="text-meta text-muted">{t("desk.backing.credit", { credit: item.credit })}</p>
    </Line>
  );
}

// What stands behind a report: which data, what it says, when and how far; or whose data was asked.
export function DeskBacking({ backing }: { readonly backing: Backing | null }) {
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
          date: longDate(at),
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
