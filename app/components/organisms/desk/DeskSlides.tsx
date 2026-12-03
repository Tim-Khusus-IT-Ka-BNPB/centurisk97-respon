import type { DeskSlideWatch, DeskSummary } from "../../../../src/contract/desk";
import type { Text } from "../../../../src/copy/text";
import { useText } from "../../../lib/text";
import { Icon } from "../../atoms/Icon";
import type { IconName } from "../../atoms/icons";
import { Notice } from "../../molecules/Notice";
import { DeskShell } from "./DeskShell";
import { ALL_FILTERS, when } from "./parts";

type Regency = DeskSlideWatch["regencies"][number];
type Reason = Regency["reasons"][number];

const ICON: Readonly<Record<Reason["kind"], IconName>> = {
  season: "mountain",
  flood: "droplets",
  quake: "activity",
};

function reasonText(t: Text, reason: Reason): string {
  if (reason.kind === "season")
    return t("desk.slides.season", { level: `desk.backing.level.${reason.level}`, count: reason.count });
  const until = when(t, "desk.backing.at", reason.until);
  if (reason.kind === "flood") return t("desk.slides.flood", { until });
  const magnitude = reason.magnitude.toLocaleString("id-ID", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return t("desk.slides.quake", { magnitude, until });
}

function Row({ regency }: { readonly regency: Regency }) {
  const t = useText();
  return (
    <li className="flex flex-col gap-2.5 card-surface p-4 md:p-5">
      <div className="flex flex-col">
        <h2 className="text-card font-bold break-words">{regency.name}</h2>
        <p className="text-meta text-muted">{regency.province}</p>
      </div>
      <ul className="flex flex-col gap-2">
        {regency.reasons.map((reason) => (
          <li key={reason.kind} className="flex items-start gap-2.5">
            <Icon name={ICON[reason.kind]} className="mt-0.5 size-5 shrink-0 text-muted" />
            <span className="min-w-0 break-words tabular-nums">{reasonText(t, reason)}</span>
          </li>
        ))}
      </ul>
    </li>
  );
}

// "Rawan longsor": where a landslide is likelier now and why. A place to look, never a warning.
export function DeskSlidesView({
  watch,
  summary,
}: {
  readonly watch: DeskSlideWatch;
  readonly summary: DeskSummary | null;
}) {
  const t = useText();
  const { regencies, levelsRead } = watch;
  return (
    <DeskShell place={{ filters: ALL_FILTERS, current: null, summary }} account={watch.account.label}>
      <div className="flex flex-col gap-1">
        <h1 className="text-page font-bold">{t("desk.slides.title")}</h1>
        {regencies.length === 0 ? null : (
          <p className="text-muted tabular-nums">{t("desk.slides.count", { count: regencies.length })}</p>
        )}
        <p className="mt-1 max-w-[70ch] text-muted">{t("desk.slides.lead")}</p>
      </div>
      {levelsRead ? null : (
        <Notice kind="limit">
          <p>{t("desk.slides.unread")}</p>
        </Notice>
      )}
      {regencies.length === 0 ? (
        levelsRead ? (
          <Notice kind="info">
            <p>{t("desk.slides.empty")}</p>
          </Notice>
        ) : null
      ) : (
        <ul className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-2">
          {regencies.map((regency) => (
            <Row key={regency.code} regency={regency} />
          ))}
        </ul>
      )}
    </DeskShell>
  );
}
