import { Form, useNavigation } from "react-router";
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
import { type Item, LevelChip, when } from "./parts";

// The folder, Sampah: reports whose words the SI read twice as no report at all, with nothing that confirms them
// and no life at risk. They are out of every other list until an officer makes one a report again, or proof
// comes to it. Nothing there waits for anyone.

type Doubt = NonNullable<Item["doubt"]>;
type Folder = NonNullable<DeskSummary["folder"]>;
type DoubtCase = NonNullable<DeskReport["doubtCase"]>;

const chip = "inline-flex items-center gap-1 rounded-chip px-2 py-0.5 text-meta font-semibold whitespace-nowrap";

// An officer took it out of the folder as a real report: what the machine read in its words no longer leads.
export function ConfirmedChip() {
  const t = useText();
  return (
    <span className={cn(chip, "bg-selected text-primary")}>
      <Icon name="circleCheck" className="size-4" />
      {t("desk.doubt.confirmed")}
    </span>
  );
}

// A report in the folder: that it is there, and whether something new came to it.
export function FolderChips({ doubt }: { readonly doubt: Doubt }) {
  const t = useText();
  return (
    <>
      <LevelChip level="sampah" />
      {doubt.fresh.length > 0 ? (
        <span className={cn(chip, "bg-selected text-primary")}>
          <Icon name="bell" className="size-4" />
          {t("desk.doubt.freshChip")}
        </span>
      ) : null}
    </>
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
          {t("desk.doubt.week", { entered: week.entered, real: week.real })}
        </p>
      )}
    </div>
  );
}

// What the rule before levels kept of a report it set aside, in its own words. A report read the new way tells
// why with its level.
function OldConcerns({ doubtCase }: { readonly doubtCase: DoubtCase }) {
  const t = useText();
  if (doubtCase.concerns.length === 0) return null;
  return (
    <ul className="flex flex-col gap-2">
      {doubtCase.concerns.map((concern) => (
        <li key={concern} className="flex items-start gap-2 text-meta">
          <Icon name="triangleAlert" className="mt-0.5 size-4 shrink-0 text-warn-icon" />
          <span>{t(`desk.doubt.old.${concern}`)}</span>
        </li>
      ))}
    </ul>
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

// A report in the folder: why it is there, and the one tap that makes it a report again. Marking it not true
// stays possible, with how the officer knows and a note its reporter reads.
export function FolderDecision({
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
      <div className="flex flex-col gap-2">
        <p className="text-meta text-muted tabular-nums">{when(t, "desk.doubt.since", doubtCase.enteredAt)}</p>
        <p>{t(`desk.doubt.why.${doubtCase.kind}`)}</p>
        <OldConcerns doubtCase={doubtCase} />
      </div>
      <Fresh doubtCase={doubtCase} />
      <Form method="post" preventScrollReset className="flex flex-col gap-2 border-t border-line pt-4">
        <input type="hidden" name="action" value="doubt" />
        <input type="hidden" name="revision" value={report.revision} />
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
        <p className="text-meta text-muted">{t("desk.doubt.hint")}</p>
      </Form>
      {/* Refused, the form opens again on the field to mend. */}
      <details key={String(invalid)} className="group" open={invalid !== null}>
        <summary className="flex min-h-target-min cursor-pointer list-none items-center gap-1.5 font-semibold text-primary [&::-webkit-details-marker]:hidden">
          <Icon
            name="chevronRight"
            className="size-4 transition-transform group-open:rotate-90 motion-reduce:transition-none"
          />
          {t("desk.doubt.notTrue")}
        </summary>
        <Form method="post" preventScrollReset className="flex flex-col gap-4 pt-2">
          <input type="hidden" name="action" value="doubt" />
          <input type="hidden" name="revision" value={report.revision} />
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
        </Form>
      </details>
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
        <Icon name="trash" className="size-4 text-muted" />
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
