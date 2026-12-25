import { buttonStyles, Icon } from "@centurisk97/platform/kit";
import type { ComponentProps, ReactNode } from "react";
import type { ReportVersion } from "../../../src/contract/ownReport";
import type { Text } from "../../../src/copy/text";
import { clockTime, longDate } from "../../../src/copy/time";
import { rowParts } from "../../../src/copy/values";
import { useText } from "../../lib/text";
import { FileRefused, FileWords, useReportFiles } from "./ReportFile";

type Change = ReportVersion["changes"][number];

// What a value said at one time: the value in the summary's words, or the words of its empty state.
function told(t: Text, row: Change["from"], hazardType: string | null): string {
  if (row === null) return t("state.notYetKnown");
  const parts = rowParts(t, row, hazardType);
  return parts.value ?? t(`state.${parts.state}`);
}

// What was added to a story that says all it said before; null for one told differently, or any other value.
function addedTo(t: Text, change: Change, hazardType: string | null): string | null {
  if (change.fieldId !== "chronology") return null;
  const before = `${told(t, change.from, hazardType)} `;
  const now = told(t, change.to, hazardType);
  return now.startsWith(before) ? now.slice(before.length) : null;
}

// The values that changed, each with what it said before and says now, or with the words added to it.
export function ChangeList({
  changes,
  hazardType,
  photos = 0,
  videos = 0,
}: {
  readonly changes: readonly Change[];
  readonly hazardType: string | null;
  // How many came with them.
  readonly photos?: number;
  readonly videos?: number;
}) {
  const t = useText();
  return (
    <ul className="flex flex-col gap-1">
      {changes.map((change) => {
        const added = addedTo(t, change, hazardType);
        return (
          <li key={change.fieldId} className="min-w-0 break-words">
            <span className="text-muted">{t(t.variant(`field.${change.fieldId}.label`, hazardType))}: </span>
            {added === null ? <>{t("version.change", { from: told(t, change.from, hazardType) })} </> : null}
            <span className="font-semibold">{added ?? told(t, change.to, hazardType)}</span>
          </li>
        );
      })}
      {photos > 0 ? <li className="font-semibold">{t("card.followUp.photos", { count: photos })}</li> : null}
      {videos > 0 ? <li className="font-semibold">{t("card.followUp.videos", { count: videos })}</li> : null}
    </ul>
  );
}

// The two files of a version, side by side. What each button is comes from the page: a link on the
// reporter's, a form's button on the desk.
export function FileButtons({
  version,
  button,
}: {
  readonly version: number;
  readonly button: (
    format: "pdf" | "docx",
    look: Pick<ComponentProps<"a">, "className" | "aria-label" | "aria-disabled"> &
      ReturnType<ReturnType<typeof useReportFiles>["button"]>,
    children: ReactNode,
  ) => ReactNode;
}) {
  const t = useText();
  const files = useReportFiles();
  const one = (format: "pdf" | "docx") => {
    const busy = files.busy(format);
    return button(
      format,
      {
        ...files.button(format),
        className: buttonStyles({ variant: "secondary", size: "min", className: "flex-auto @actions:flex-none" }),
        "aria-label": busy ? undefined : t(`version.download.${format}Label`, { version }),
      },
      <FileWords busy={busy}>{t(`version.download.${format}`)}</FileWords>,
    );
  };
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap gap-2 @actions:justify-end">
        {one("pdf")}
        {one("docx")}
      </div>
      {files.refused ? (
        <FileRefused id={`version-${version}`} refused={files.refused} words={t("version.refused")} />
      ) : null}
    </div>
  );
}

// Every version of a report, the newest first: who made it, when, what it changed, and its files.
export function VersionList({
  versions,
  hazardType,
  voice,
  files,
}: {
  readonly versions: readonly ReportVersion[];
  readonly hazardType: string | null;
  // The reporter is told "Anda"; staff are told "pelapor".
  readonly voice: "own" | "desk";
  readonly files: (version: number) => ReactNode;
}) {
  const t = useText();
  return (
    <ol className="flex flex-col divide-y divide-line">
      {versions.map((one, index) => {
        const maker = one.madeBy === "officer" ? "officer" : one.version === 1 ? "first" : "reporter";
        return (
          <li key={one.version} className="@container flex flex-col gap-3 py-4 first:pt-0 last:pb-0">
            <div className="flex flex-col gap-3 @actions:flex-row @actions:items-start">
              {/* Never squeezed by the files: where a language's words are long, those stand under each other. */}
              <div className="flex min-w-0 items-start gap-3 @actions:min-w-[14rem] @actions:flex-1">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-control bg-selected text-primary">
                  <Icon name="fileText" />
                </span>
                <div className="flex min-w-0 flex-col gap-0.5">
                  <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-semibold">{t("version.name", { version: one.version })}</span>
                    {index === 0 && versions.length > 1 ? (
                      <span className="rounded-chip bg-selected px-2 py-0.5 text-meta font-semibold text-primary">
                        {t("version.newest")}
                      </span>
                    ) : null}
                  </p>
                  <p className="text-meta text-muted tabular-nums">
                    {t(`version.maker.${voice}.${maker}`)}
                    {", "}
                    {t("version.at", { date: longDate(t, one.at), time: clockTime(one.at), zone: one.at.zone })}
                  </p>
                </div>
              </div>
              {files(one.version)}
            </div>
            {/* The first changed nothing: what it holds is the report itself. An earlier version's server counts no files. */}
            {one.version > 1 && (one.changes.length > 0 || one.photos > 0 || one.videos > 0) ? (
              <ChangeList changes={one.changes} photos={one.photos} videos={one.videos} hazardType={hazardType} />
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}
