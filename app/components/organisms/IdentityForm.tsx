import {
  ActionRow,
  Button,
  errorIdOf,
  Field,
  FieldError,
  Icon,
  Input,
  Notice,
  PrefixedInput,
  TileCheck,
} from "@centurisk97/platform/kit";
import { type ComponentProps, useEffect, useState } from "react";
import { Form, useLocation, useSearchParams } from "react-router";
import type { ErrorEnvelope } from "../../../src/contract/errors";
import { typedWhole } from "../../../src/domain/phoneNumber";
import { cn } from "../../lib/cn";
import { cardProblem, firstInvalid, isLimit, problemOf, problemText } from "../../lib/envelope";
import { useBusy, useFocusOnChange } from "../../lib/hooks";
import type { SigapPose } from "../../lib/sigap";
import type { IdentityValues } from "../../lib/startTypes";
import { limitText } from "../../lib/status";
import { useText } from "../../lib/text";
import { AskCard } from "./AskCard";
import { NotSent } from "./cards/CardShell";
import { PrivacyText } from "./PrivacyText";
import { ToldLine } from "./ToldLine";

const ORDER = ["role", "name", "number", "officerRegency", "officerPosition"] as const;
const PREFIX_ID = "number-prefix";

// The values typed so far, carried through the render-only steps (read-back, decline) unchanged.
export function HiddenValues({
  values,
  withNumber,
  profileId,
  editing,
}: {
  readonly values: IdentityValues;
  readonly withNumber: boolean;
  readonly profileId: string | null;
  readonly editing: boolean;
}) {
  return (
    <>
      {ORDER.filter((name) => withNumber || name !== "number").map((name) => (
        <input key={name} type="hidden" name={name} value={values[name]} />
      ))}
      {values.privacyVersion ? <input type="hidden" name="privacyVersion" value={values.privacyVersion} /> : null}
      {profileId ? <input type="hidden" name="profileId" value={profileId} /> : null}
      {editing ? <input type="hidden" name="editProfile" value="1" /> : null}
    </>
  );
}

// Closing the privacy text from inside it needs script; with none, its summary closes it.
function ClosePrivacy() {
  const t = useText();
  const [scripted, setScripted] = useState(false);
  useEffect(() => setScripted(true), []);
  if (!scripted) return null;
  return (
    <Button
      type="button"
      onClick={(event) => {
        const details = event.currentTarget.closest("details") as HTMLDetailsElement;
        details.open = false;
        details.querySelector("summary")?.focus();
      }}
      className="self-start"
    >
      {t("consent.privacyClose")}
    </Button>
  );
}

// Sigap greets who comes to report, and is grave where life is at stake: an emergency, or someone missing.
export function useStartPose(pose: SigapPose): SigapPose {
  const [params] = useSearchParams();
  return params.has("emergency") || params.has("missing") ? "ht" : pose;
}

// What kept the last step from going, when no field of the form says it.
export function Refusal({ envelope }: { readonly envelope: ErrorEnvelope | null }) {
  const t = useText();
  // Each try brings a key of its own, so the same words are told again.
  const { key } = useLocation();
  const problem = cardProblem(envelope);
  if (envelope === null || (problem === null && !isLimit(envelope))) return null;
  return (
    <Notice kind={problem ? "error" : "limit"}>
      <ToldLine key={key} answer={envelope} role={problem ? undefined : "alert"}>
        {problem ? t(problem.copyKey, problem.params) : limitText(t, envelope, Date.now())}
      </ToldLine>
    </Notice>
  );
}

// Beside the buttons, since the form is longer than a phone: it goes again as it now stands, with what was put right.
function StepAgain({ action }: { readonly action: string }) {
  const t = useText();
  const busy = useBusy(action, "action");
  return (
    <NotSent>
      <Button name="action" value={action} className="self-start" busyLabel={busy ? t("common.saving") : null}>
        <Icon name="rotateCw" />
        {t("draft.retry")}
      </Button>
    </NotSent>
  );
}

// The number's box, led by +62. One typed with a country's code of its own, +62 too, stands without it.
function NumberInput({
  defaultValue,
  ...control
}: Omit<ComponentProps<typeof PrefixedInput>, "prefix" | "prefixId" | "defaultValue"> & {
  readonly defaultValue: string;
}) {
  const t = useText();
  const [whole, setWhole] = useState(typedWhole(defaultValue));
  return (
    <div className={cn("contents", whole && "[&_input]:rounded-s-control [&_span]:hidden")}>
      <PrefixedInput
        {...control}
        aria-describedby={
          [whole ? null : PREFIX_ID, control["aria-describedby"]].filter(Boolean).join(" ") || undefined
        }
        prefix={t("identity.number.prefix")}
        prefixId={PREFIX_ID}
        type="tel"
        inputMode="tel"
        placeholder={t("identity.number.placeholder")}
        defaultValue={defaultValue}
        onInput={(event) => setWhole(typedWhole(event.currentTarget.value))}
        aria-required
      />
    </div>
  );
}

type FormProps = {
  readonly values: IdentityValues;
  readonly envelope: ErrorEnvelope | null;
  // Of the privacy text shown on the form.
  readonly privacyVersion: number;
  // A main-site session already knows the number; changing a known profile keeps its number.
  readonly askNumber: boolean;
  readonly profileId: string | null;
  readonly editing: boolean;
  readonly unreadable: boolean;
  // Back from the read-back by "Ganti": the number is what is being changed.
  readonly focusNumber: boolean;
  // The page was just opened, so the focus stays at its name.
  readonly opens: boolean;
  // The step that did not go, by its button.
  readonly unsent: string | null;
};

// Identity and consent as one form. Officer fields show by CSS when "Petugas BPBD" is checked.
export function IdentityForm({
  values,
  envelope,
  privacyVersion,
  askNumber,
  profileId,
  editing,
  unreadable,
  focusNumber,
  opens,
  unsent,
}: FormProps) {
  const t = useText();
  const focus = firstInvalid(envelope, ORDER) ?? (focusNumber && askNumber ? "number" : null);
  const agree = editing ? "useProfile" : askNumber ? "readBack" : "consent";
  const busy = useBusy(agree, "action");
  useFocusOnChange(focus, envelope);
  // The officer's fields keep a hint with an example; name and number show theirs inside the box and
  // say a rule only when it is broken.
  const field = (name: (typeof ORDER)[number], autoComplete: string) => (
    <Field
      id={name}
      label={t(`identity.${name}.label`)}
      hint={name === "officerRegency" || name === "officerPosition" ? t(`identity.${name}.hint`) : null}
      error={problemText(t, problemOf(envelope, name))}
      focus={focus === name}
    >
      {(control) =>
        name === "number" ? (
          <NumberInput {...control} autoComplete={autoComplete} defaultValue={values[name]} />
        ) : (
          <Input
            {...control}
            autoComplete={autoComplete}
            placeholder={name === "name" ? t("identity.name.placeholder") : undefined}
            defaultValue={values[name]}
            aria-required
          />
        )
      }
    </Field>
  );
  const refusedRole = problemOf(envelope, "role");
  // One of two, so it is told what to pick rather than what to fill in.
  const roleProblem =
    refusedRole?.copyKey === "fieldError.required" ? { copyKey: "identity.role.required", params: {} } : refusedRole;
  return (
    <AskCard
      headingId="identity-heading"
      title={t("identity.title")}
      pose={useStartPose("lambai")}
      focusHeading={focus === null && !opens}
      lead={
        editing ? null : (
          <>
            <b className="block">{t("sigap.start.title")}</b>
            {t("sigap.start.text")}
          </>
        )
      }
    >
      {unreadable ? <Notice kind="info">{t("start.error.knownUnreadable")}</Notice> : null}
      <Refusal envelope={envelope} />
      <Form method="post" preventScrollReset className="flex min-w-0 flex-col gap-4 md:gap-5">
        {/* Enter presses a form's first button: a dead one, so consent is given or refused by a tap alone. */}
        {editing ? null : <button type="submit" disabled hidden />}
        <input type="hidden" name="privacyVersion" value={privacyVersion} />
        {profileId ? <input type="hidden" name="profileId" value={profileId} /> : null}
        {editing ? <input type="hidden" name="editProfile" value="1" /> : null}
        <fieldset className="flex min-w-0 flex-col gap-2">
          <legend className="mb-1.5 text-body font-semibold">{t("identity.role.label")}</legend>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,8.75rem),1fr))] gap-2 md:gap-3">
            {(["citizen", "claimedOfficer"] as const).map((role, index) => (
              <TileCheck
                key={role}
                id={index === 0 ? "role" : `role-${role}`}
                type="radio"
                name="role"
                value={role}
                checked={values.role === role}
                autoFocus={focus === "role" && index === 0}
                describedBy={roleProblem ? errorIdOf("role") : undefined}
                label={t(role === "citizen" ? "identity.role.citizen" : "identity.role.officer")}
              />
            ))}
          </div>
          <FieldError id="role" error={problemText(t, roleProblem)} />
        </fieldset>
        {field("name", "name")}
        {askNumber ? (
          field("number", "tel-national")
        ) : (
          <div className="flex flex-col gap-2">
            <p className="text-body font-semibold">{t("identity.number.label")}</p>
            <p className="flex items-center gap-2 rounded-control bg-shoal px-4 py-3">
              <Icon name="circleCheck" className="text-primary" />
              {t("identity.number.session")}
            </p>
          </div>
        )}
        <div className="reveal-officer flex-col gap-5">
          {field("officerRegency", "off")}
          {field("officerPosition", "organization-title")}
        </div>
        <div className="flex flex-col border-t border-line pt-4 wrap-anywhere">
          <p className="text-meta">{t("consent.text")}</p>
          <details className="group mt-2">
            <summary className="flex min-h-target cursor-pointer list-none items-center gap-1.5 rounded-control font-semibold text-primary hover:underline [&::-webkit-details-marker]:hidden">
              {t("consent.privacyOpen")}
              <Icon name="chevronRight" className="size-4 rotate-90 group-open:-rotate-90" />
            </summary>
            <div className="mt-1 flex flex-col gap-4 border-t border-line pt-4 pb-2">
              <PrivacyText headingLevel={3} />
              <ClosePrivacy />
            </div>
          </details>
        </div>
        {unsent === null ? null : <StepAgain action={unsent} />}
        <ActionRow>
          {editing ? null : (
            <Button name="action" value="decline" size="main" className="@actions:px-6">
              {t("consent.decline")}
            </Button>
          )}
          <Button
            name="action"
            value={agree}
            variant="accent"
            size="main"
            className="@actions:flex-1"
            busyLabel={busy ? t("common.saving") : null}
          >
            {t("consent.agree")}
          </Button>
        </ActionRow>
      </Form>
    </AskCard>
  );
}
