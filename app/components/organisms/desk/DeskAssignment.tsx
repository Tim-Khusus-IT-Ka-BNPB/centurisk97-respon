import { Form, useNavigation } from "react-router";
import type { DeskReport } from "../../../../src/contract/desk";
import type { ErrorEnvelope } from "../../../../src/contract/errors";
import type { Text } from "../../../../src/copy/text";
import type { DeskArea } from "../../../lib/deskTypes";
import { problemOf } from "../../../lib/envelope";
import { useText } from "../../../lib/text";
import { Button } from "../../atoms/Button";
import { Select } from "../../atoms/controls";
import { Icon } from "../../atoms/Icon";
import { Field } from "../../molecules/Field";
import { DoubtPast } from "./DeskDoubt";

type Assignment = DeskReport["assignment"];

// A BPBD by its area: a province's ("11") is named as one, a regency's or city's by its name.
export const bpbdOf = (t: Text, { area, name }: Pick<Assignment, "area" | "name">): string =>
  t(area.includes(".") ? "desk.assign.bpbd" : "desk.assign.province", { area: name });

// The BPBD that has the report.
export function AssignedLine({ assignment }: { readonly assignment: Assignment }) {
  const t = useText();
  return (
    <span className="inline-flex items-start gap-1.5 text-meta">
      <Icon name="landmark" className="mt-0.5 size-4 shrink-0 text-muted" />
      <span className="min-w-0">{bpbdOf(t, assignment)}</span>
    </span>
  );
}

// Every province's BPBD before its regencies', the one it has picked.
function Reassign({
  report,
  areas,
  envelope,
}: {
  readonly report: DeskReport;
  readonly areas: readonly DeskArea[];
  readonly envelope: ErrorEnvelope | null;
}) {
  const t = useText();
  const busy = useNavigation().formData?.get("action") === "assign";
  const problem = problemOf(envelope, "area");
  const provinces = areas.filter((one) => one.level === "province");
  return (
    // Given on, the form starts closed again at the BPBD it now has.
    <details key={report.assignment.area} className="group" open={problem !== null}>
      <summary className="flex min-h-target-min cursor-pointer list-none items-center gap-1.5 font-semibold text-primary [&::-webkit-details-marker]:hidden">
        <Icon
          name="chevronRight"
          className="size-4 transition-transform group-open:rotate-90 motion-reduce:transition-none"
        />
        {t("desk.assign.other")}
      </summary>
      <Form method="post" preventScrollReset className="flex flex-col gap-3 pt-2">
        <input type="hidden" name="action" value="assign" />
        <input type="hidden" name="revision" value={report.revision} />
        <Field
          id="area"
          label={t("desk.assign.select")}
          hint={t("desk.assign.hint")}
          problem={problem}
          focus={problem !== null}
        >
          {(control) => (
            <Select {...control} defaultValue={report.assignment.area}>
              {provinces.map((province) => (
                <optgroup key={province.area} label={province.name}>
                  <option value={province.area}>{t("desk.assign.province", { area: province.name })}</option>
                  {areas
                    .filter((one) => one.level === "regency" && one.area.startsWith(`${province.area}.`))
                    .map((regency) => (
                      <option key={regency.area} value={regency.area}>
                        {regency.name}
                      </option>
                    ))}
                </optgroup>
              ))}
            </Select>
          )}
        </Field>
        <Button type="submit" variant="secondary" className="self-start" busyLabel={busy ? t("desk.busy") : null}>
          {t("desk.assign.submit")}
        </Button>
      </Form>
    </details>
  );
}

const ENDED = ["closed", "invalid"];

// Which BPBD has the report, and what was decided about it in the folder. Pusdalops may give it on while it is
// open.
export function DeskAssignment({
  report,
  areas,
  envelope,
}: {
  readonly report: DeskReport;
  readonly areas: readonly DeskArea[] | null;
  readonly envelope: ErrorEnvelope | null;
}) {
  const t = useText();
  const { assignment } = report;
  // In the folder it is in no BPBD's list, so there is nothing to give on.
  const mayGive = areas !== null && report.doubt === null && !ENDED.includes(report.status);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <p className="flex items-center gap-2 text-card font-bold">
          <Icon name="landmark" className="size-5 text-muted" />
          {bpbdOf(t, assignment)}
        </p>
        <p className="text-meta text-muted">
          {t(report.doubt === null ? "desk.assign.lead" : "desk.assign.doubtLead", { bpbd: bpbdOf(t, assignment) })}
        </p>
      </div>
      {report.doubtCase === null || report.doubt !== null ? null : <DoubtPast doubtCase={report.doubtCase} />}
      {mayGive ? <Reassign report={report} areas={areas} envelope={envelope} /> : null}
    </div>
  );
}
