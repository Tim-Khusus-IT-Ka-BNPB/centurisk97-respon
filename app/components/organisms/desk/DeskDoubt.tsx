import { Form, Link, useNavigation } from "react-router";
import type { DeskReport, DeskSummary } from "../../../../src/contract/desk";
import type { ErrorEnvelope } from "../../../../src/contract/errors";
import { longDate } from "../../../../src/copy/time";
import { DOUBT_REASONS } from "../../../../src/domain/doubt";
import { cn } from "../../../lib/cn";
import type { DeskTyped } from "../../../lib/deskTypes";
import { firstInvalid, problemOf } from "../../../lib/envelope";
import { useFocusOnChange } from "../../../lib/hooks";
import { useText } from "../../../lib/text";
import { Button } from "../../atoms/Button";
import { Select, Textarea } from "../../atoms/controls";
import { Icon } from "../../atoms/Icon";
import { Field } from "../../molecules/Field";
import { Notice } from "../../molecules/Notice";
import { FolderDot, type Item, statusChip, when } from "./parts";

// The Diragukan folder: reports the AI doubts twice and nothing backs up, out of every other list until an
// officer decides by hand.

type Doubt = NonNullable<Item["doubt"]>;
type Folder = NonNullable<DeskSummary["folder"]>;
type DoubtCase = NonNullable<DeskReport["doubtCase"]>;

const chip = "inline-flex items-center gap-1 rounded-chip px-2 py-0.5 text-meta font-semibold whitespace-nowrap";

// An officer took it out of the folder as a real report: what the machine thought of it no longer leads.
export function ConfirmedChip() {
  const t = useText();
  return (
    <span className={cn(chip, "bg-selected text-primary")}>
      <Icon name="circleCheck" className="size-4" />
      {t("desk.doubt.confirmed")}
    </span>
  );
}

// Where a report in the folder stands: in it, something new came to it, or it waited too long.
export function DoubtChips({ doubt }: { readonly doubt: Doubt }) {
  const t = useText();
  return (
    <>
      <span className={statusChip}>
        <FolderDot />
        {t("desk.doubt.chip")}
      </span>
      {doubt.fresh.length > 0 ? (
        <span className={cn(chip, "bg-selected text-primary")}>
          <Icon name="bell" className="size-4" />
          {t("desk.doubt.freshChip")}
        </span>
      ) : null}
      {doubt.late ? (
        <span className={cn(chip, "bg-danger-tint text-danger")}>
          <Icon name="clock" className="size-4" />
          {t("desk.doubt.lateChip")}
        </span>
      ) : null}
    </>
  );
}

// The longest wait in the folder, on top of every desk page: undecided reports are never forgotten.
export function FolderReminder({ folder }: { readonly folder: Folder | null }) {
  const t = useText();
  if (folder === null || folder.oldest === null) return null;
  const { ticketNumber, days, decideBy, late } = folder.oldest;
  return (
    <section
      aria-label={t("desk.doubt.chip")}
      className={cn(
        "flex flex-col gap-x-4 px-4 py-2.5 sm:flex-row sm:items-center md:px-6",
        late ? "bg-danger-tint text-danger" : "bg-warn-tint text-ink",
      )}
    >
      <p className="flex min-w-0 flex-1 items-start gap-2 font-semibold">
        <Icon name="clock" className={cn("mt-0.5 size-5 shrink-0", late ? "" : "text-warn-icon")} />
        <span>
          {late
            ? t("desk.doubt.reminderLate", { count: folder.late, ticket: ticketNumber, days })
            : t("desk.doubt.reminder", { ticket: ticketNumber, days, date: longDate(decideBy) })}
        </span>
      </p>
      <Link
        to={`/desk/${ticketNumber}`}
        className="inline-flex min-h-target-min items-center font-semibold text-inherit underline"
      >
        {t("desk.doubt.open", { ticket: ticketNumber })}
      </Link>
    </section>
  );
}

// What the folder is, over its list; to Pusdalops also its figures, and whether it stopped.
export function FolderHead({ folder }: { readonly folder: Folder }) {
  const t = useText();
  const { week, stopped } = folder;
  return (
    <div className="flex flex-col gap-3">
      <p className="max-w-[75ch] text-muted">{t("desk.doubt.lead")}</p>
      {stopped === null ? null : (
        <Notice kind="error">
          <p>
            {t("desk.doubt.stopped", {
              date: longDate(stopped.at),
              released: stopped.released,
              real: stopped.real,
            })}
          </p>
        </Notice>
      )}
      {week === null ? null : (
        <p className="text-meta text-muted tabular-nums">
          {t("desk.doubt.week", { entered: week.entered, inADay: week.inADay, real: week.real })}
        </p>
      )}
    </div>
  );
}

// Why it is there, in the words of both answers of the AI, and what stands for it since.
function Why({ doubtCase }: { readonly doubtCase: DoubtCase }) {
  const t = useText();
  return (
    <div className="flex flex-col gap-3">
      <p>{t(`desk.doubt.why.${doubtCase.kind}`)}</p>
      <ul className="flex flex-col gap-2">
        {doubtCase.concerns.map((concern) => (
          <li key={concern} className="flex items-start gap-2 text-meta">
            <Icon name="triangleAlert" className="mt-0.5 size-4 shrink-0 text-warn-icon" />
            <span>
              {t(concern === "unlikely" ? "desk.triage.reason.modelUnlikely" : `desk.triage.reason.concern.${concern}`)}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Fresh({ doubtCase }: { readonly doubtCase: DoubtCase }) {
  const t = useText();
  if (doubtCase.fresh.length === 0) return null;
  return (
    <div className="flex flex-col gap-2 rounded-control bg-selected p-3.5">
      <p className="flex items-center gap-2 font-bold">
        <Icon name="bell" className="size-5 text-primary" />
        {t("desk.doubt.freshChip")}
      </p>
      <ul className="flex flex-col gap-1.5">
        {doubtCase.fresh.map((kind) => (
          <li key={kind} className="flex items-start gap-2 text-meta">
            <Icon name="circleCheck" className="mt-0.5 size-4 shrink-0 text-primary" />
            {t(`desk.doubt.fresh.${kind}`)}
          </li>
        ))}
      </ul>
    </div>
  );
}

// The two buttons of the folder: a real report from now, or not true. Each is told with how the officer
// knows; a note is asked where the reporter reads it.
export function DoubtDecision({
  report,
  doubtCase,
  envelope,
  typed,
}: {
  readonly report: DeskReport;
  readonly doubtCase: DoubtCase;
  readonly envelope: ErrorEnvelope | null;
  readonly typed: DeskTyped | null;
}) {
  const t = useText();
  const deciding = useNavigation().formData;
  const busy = deciding?.get("action") === "doubt" ? String(deciding.get("decision")) : null;
  const invalid = firstInvalid(envelope, ["reason", "note"]);
  useFocusOnChange(invalid, envelope);
  return (
    <div className="flex flex-col gap-4">
      <p className="flex flex-wrap items-baseline gap-x-2 text-meta text-muted tabular-nums">
        <span>{when(t, "desk.doubt.since", doubtCase.enteredAt)}</span>
        <span className={doubtCase.late ? "font-semibold text-danger" : ""}>
          {when(t, doubtCase.late ? "desk.doubt.lateBy" : "desk.doubt.decideBy", doubtCase.decideBy)}
        </span>
      </p>
      <Why doubtCase={doubtCase} />
      <Fresh doubtCase={doubtCase} />
      <Form method="post" preventScrollReset className="flex flex-col gap-4 border-t border-line pt-4">
        <input type="hidden" name="action" value="doubt" />
        <input type="hidden" name="revision" value={report.revision} />
        <p className="text-meta text-muted">{t("desk.doubt.hint")}</p>
        <Field
          id="reason"
          label={t("desk.doubt.reason")}
          problem={problemOf(envelope, "reason")}
          focus={problemOf(envelope, "reason") !== null}
        >
          {(control) => (
            <Select {...control} defaultValue={typed?.values.reason ?? ""}>
              <option value="">{t("desk.doubt.reason.pick")}</option>
              {DOUBT_REASONS.map((reason) => (
                <option key={reason} value={reason}>
                  {t(`desk.doubt.reason.${reason}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field
          id="note"
          label={t("desk.doubt.note")}
          hint={t("desk.doubt.noteHint")}
          problem={problemOf(envelope, "note")}
          focus={problemOf(envelope, "note") !== null}
        >
          {(control) => <Textarea {...control} rows={3} defaultValue={typed?.values.note} />}
        </Field>
        <div className="flex flex-col gap-3">
          <Button
            type="submit"
            name="decision"
            value="real"
            variant="primary"
            busyLabel={busy === "real" ? t("desk.busy") : null}
          >
            <Icon name="check" className="size-5" />
            {t("desk.doubt.real")}
          </Button>
          <Button
            type="submit"
            name="decision"
            value="notTrue"
            variant="danger"
            busyLabel={busy === "notTrue" ? t("desk.busy") : null}
          >
            <Icon name="x" className="size-5" />
            {t("desk.doubt.notTrue")}
          </Button>
        </div>
      </Form>
    </div>
  );
}

// A report that was in the folder: who let it out or marked it, and how they knew.
export function DoubtPast({ doubtCase }: { readonly doubtCase: DoubtCase }) {
  const t = useText();
  const { decided, state } = doubtCase;
  if (decided === null) return null;
  return (
    <div className="flex flex-col gap-1 rounded-control bg-sunken p-3.5 text-meta">
      <p className="flex items-center gap-2 font-semibold">
        <Icon name="circleHelp" className="size-4 text-muted" />
        {t(`desk.doubt.past.${state}`)}
      </p>
      <p className="text-muted tabular-nums">
        {decided.by === null
          ? when(t, "desk.history.at", decided.at)
          : t("desk.reply.by", { actor: decided.by, at: when(t, "desk.history.at", decided.at) })}
      </p>
      {decided.reason === null ? null : (
        <p>{t("desk.doubt.from", { reason: `desk.doubt.reason.${decided.reason}` })}</p>
      )}
      {decided.note === null ? null : <p className="break-words whitespace-pre-line">{decided.note}</p>}
    </div>
  );
}
