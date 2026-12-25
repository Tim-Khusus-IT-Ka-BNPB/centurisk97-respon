import { Button, buttonStyles, Field, FieldError, Icon, Input, Notice, Textarea } from "@centurisk97/platform/kit";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Form, Link, useActionData, useLocation, useNavigation } from "react-router";
import type { ErrorEnvelope } from "../../../src/contract/errors";
import { RELATIONS, SEXES } from "../../../src/domain/missingPerson";
import { cn } from "../../lib/cn";
import { preparePhoto } from "../../lib/device";
import { firstInvalid, problemOf, problemText } from "../../lib/envelope";
import { useFocusOnChange, useSearchField, useSubmitInMemory } from "../../lib/hooks";
import { SECTION_TITLE } from "../../lib/look";
import type { MissingLoad, MissingVillage } from "../../lib/missingTypes";
import { unitText, useText } from "../../lib/text";
import { type Posted, postedValue } from "../../lib/turnForm";
import { DangerPanel } from "./DangerPanel";
import { NumberLines } from "./NumberLines";

type FormLoad = Extract<MissingLoad, { kind: "form" }>;

// The fields as the form draws them: the first one refused takes the focus.
const ORDER = [
  "villageCode",
  "name",
  "nickname",
  "relation",
  "sex",
  "age",
  "clothes",
  "marks",
  "photo",
  "lastSeenDate",
  "lastSeenTime",
  "contactNumber",
  "personNumber",
  "waitPlace",
] as const;
const takesFocus = (envelope: ErrorEnvelope | null, name: string) => firstInvalid(envelope, ORDER) === name;

// The photo drawn smaller, as the report's own are, so it gets through on a weak line; one this phone cannot draw goes
// as it is, for the service to judge.
async function withSmallPhoto(form: FormData): Promise<FormData> {
  const photo = form.get("photo");
  if (!(photo instanceof File) || photo.size === 0) return form;
  const small = await preparePhoto(photo).catch(() => null);
  if (small !== null) form.set("photo", new File([new Uint8Array(small)], photo.name, { type: "image/jpeg" }));
  return form;
}

// A choice drawn as a tile: the whole tile takes the tap, and the picked one is marked by more than colour.
const tile =
  "flex min-h-target items-center gap-3 rounded-control border border-line bg-surface px-3 py-2 has-[:checked]:border-primary has-[:checked]:bg-selected has-[:checked]:font-semibold";

function Choices({
  name,
  options,
  typed,
  envelope,
}: {
  readonly name: "relation" | "sex";
  readonly options: readonly string[];
  readonly typed: Posted;
  readonly envelope: ErrorEnvelope | null;
}) {
  const t = useText();
  const problem = problemOf(envelope, name);
  return (
    <fieldset className="flex min-w-0 flex-col gap-2" aria-describedby={problem ? `${name}-error` : undefined}>
      <legend className="mb-2 font-semibold">{t(`missing.field.${name}`)}</legend>
      {/* Over the choices, beside the one that takes the focus: under a long list it would be off the screen. */}
      <FieldError id={name} error={problemText(t, problem)} />
      {/* Three beside each other at the most, fewer as the text grows, so no word is cut. */}
      <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,max(9.75rem,30%)),1fr))] gap-2">
        {options.map((option, index) => (
          <label key={option} className={tile}>
            <input
              id={index === 0 ? name : undefined}
              type="radio"
              name={name}
              value={option}
              defaultChecked={typed[name]?.includes(option)}
              autoFocus={index === 0 && takesFocus(envelope, name)}
              className="size-5 shrink-0"
            />
            {t(`missing.${name}.${option}`)}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function VillageChoice({
  villages,
  typed,
  envelope,
}: {
  readonly villages: readonly MissingVillage[];
  readonly typed: Posted;
  readonly envelope: ErrorEnvelope | null;
}) {
  const t = useText();
  const problem = problemOf(envelope, "villageCode");
  return (
    <fieldset className="flex min-w-0 flex-col gap-2" aria-describedby={problem ? "villageCode-error" : undefined}>
      {/* What a search is for: with no script the browser goes to it by its autofocus. */}
      <legend
        id="missing-villages"
        tabIndex={-1}
        autoFocus={envelope === null}
        // With the first villages under it.
        className="mb-2 scroll-mt-40 scroll-mb-48 font-semibold lg:scroll-mt-24"
      >
        {t("missing.place.pick")}
      </legend>
      <FieldError id="villageCode" error={problemText(t, problem)} />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-2 @min-[34rem]:grid-cols-2">
        {villages.map((village, index) => (
          <label key={village.code} className={tile}>
            <input
              id={index === 0 ? "villageCode" : undefined}
              type="radio"
              name="villageCode"
              value={village.code}
              required
              defaultChecked={typed.villageCode?.includes(village.code) || villages.length === 1}
              autoFocus={index === 0 && takesFocus(envelope, "villageCode")}
              className="size-5 shrink-0"
            />
            <span className="min-w-0 break-words">
              {t("missing.place.option", {
                village: village.name,
                district: village.districtName,
                regency: village.regencyName,
              })}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function TextField({
  name,
  typed,
  envelope,
  optional = false,
  hint = false,
  long = false,
  max = 60,
  type = "text",
  inputMode,
  autoComplete = "off",
  unitKey,
  inputClassName,
}: {
  readonly name: string;
  readonly typed: Posted;
  readonly envelope: ErrorEnvelope | null;
  readonly optional?: boolean;
  readonly hint?: boolean;
  readonly long?: boolean;
  // As many letters as the report keeps, so none typed is cut off after.
  readonly max?: number;
  readonly type?: string;
  readonly inputMode?: "numeric" | "tel";
  readonly autoComplete?: string;
  readonly unitKey?: string;
  readonly inputClassName?: string;
}) {
  const t = useText();
  const unit = unitKey ?? (optional ? "missing.optional" : null);
  return (
    <Field
      id={name}
      label={t(`missing.field.${name}`)}
      unit={unit && unitText(t(unit))}
      hint={hint ? t(`missing.field.${name}Hint`) : undefined}
      error={problemText(t, problemOf(envelope, name))}
      focus={takesFocus(envelope, name)}
    >
      {(control) =>
        long ? (
          <Textarea {...control} defaultValue={postedValue(typed, name, null)} maxLength={max} />
        ) : (
          <Input
            {...control}
            type={type}
            inputMode={inputMode}
            autoComplete={autoComplete}
            defaultValue={postedValue(typed, name, null)}
            maxLength={max}
            className={inputClassName}
          />
        )
      }
    </Field>
  );
}

// One part of the form under its own heading, set off from the part before it.
function Part({ id, title, children }: { readonly id: string; readonly title: string; readonly children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-5 border-t border-line pt-8 md:pt-10">
      <h2 id={id} className="text-heading">
        {title}
      </h2>
      {children}
    </section>
  );
}

// The report of a missing person (K105): a village found, then who is missing, when they were last
// seen, and how to reach the one who reports. Server forms, so it works with no script.
export function MissingScreen({
  load,
  envelope,
  typed = {},
  lost = false,
}: {
  readonly load: MissingLoad;
  readonly envelope: ErrorEnvelope | null;
  readonly typed?: Posted;
  // The report did not get through.
  readonly lost?: boolean;
}) {
  const t = useText();
  return (
    <div className="flex flex-col gap-9 md:gap-10">
      <DangerPanel row title={<p className="text-heading text-balance">{t("missing.urgent")}</p>}>
        <a
          href="tel:115"
          aria-label={`115 ${t("card.sent.numbers.115")}`}
          className={buttonStyles({ variant: "secondary", size: "main" })}
        >
          <Icon name="phone" />
          115
        </a>
      </DangerPanel>
      {load.kind === "whoFirst" ? <WhoFirst /> : <Report load={load} envelope={envelope} typed={typed} lost={lost} />}
    </div>
  );
}

// Beside the form on a wide screen: what happens once it is sent, and who to call meanwhile.
export function MissingAside() {
  const t = useText();
  return (
    <div className="flex flex-col gap-9">
      <section aria-labelledby="missing-after" className="flex flex-col gap-3">
        <h2 id="missing-after" className="text-card font-semibold">
          {t("missing.aside.title")}
        </h2>
        <ol className="flex flex-col">
          {[1, 2, 3].map((step) => (
            <li key={step} className="stage-line relative flex gap-3 pb-5 last:pb-0">
              <span
                aria-hidden="true"
                className="flex size-8 shrink-0 items-center justify-center rounded-full border-2 border-control text-meta font-bold tabular-nums"
              >
                {step}
              </span>
              <span className="pt-1">{t(`missing.aside.step${step}`)}</span>
            </li>
          ))}
        </ol>
      </section>
      <section aria-labelledby="missing-call" className="flex flex-col gap-3">
        <h2 id="missing-call" className="text-card font-semibold">
          {t("card.sent.numbers.title")}
        </h2>
        <NumberLines
          size="small"
          rows={["112", "115", "117"].map((number) => ({ number, label: t(`card.sent.numbers.${number}`) }))}
        />
      </section>
    </div>
  );
}

function WhoFirst() {
  const t = useText();
  return (
    <section aria-labelledby="missing-who" className="flex flex-col gap-4">
      <h2 id="missing-who" className={SECTION_TITLE}>
        {t("missing.whoFirst.title")}
      </h2>
      <p className="max-w-[60ch] text-pretty md:text-card">{t("missing.whoFirst.body")}</p>
      <Link
        to="/report?missing=1"
        className={buttonStyles({
          variant: "primary",
          size: "main",
          className: "mt-2 px-7 max-sm:w-full sm:self-start",
        })}
      >
        {t("missing.whoFirst.go")}
      </Link>
    </section>
  );
}

// The village search, a GET form so it works with no script. Its answer is brought on screen, clear of the bars: the
// villages to pick from, or the field to type in again and the line that says why.
function PlaceSearch({ load }: { readonly load: FormLoad }) {
  const t = useText();
  const { kind } = load.search;
  const { looking, onTyped } = useSearchField("missing-q", load.query);
  // One for each search, so the same answer is told again.
  const { key } = useLocation();
  const asked = useRef(false);
  useEffect(() => {
    if (!asked.current) return;
    asked.current = false;
    const found = load.search.kind === "results";
    document.getElementById(found ? "missing-villages" : "missing-q")?.focus({ preventScroll: true });
    document
      .getElementById(found ? "missing-villages" : "missing-said")
      ?.scrollIntoView({ block: found ? "start" : "center" });
  }, [load]);
  return (
    <section aria-labelledby="missing-place" className="flex flex-col gap-4">
      <h2 id="missing-place" className="text-heading">
        {t("missing.place.title")}
      </h2>
      <Form
        method="get"
        action="/missing"
        preventScrollReset
        onSubmit={() => {
          asked.current = true;
        }}
        className="flex flex-wrap items-end gap-3"
      >
        <div className="flex min-w-0 flex-1 basis-56 flex-col gap-1.5">
          <label htmlFor="missing-q" className="font-semibold">
            {t("missing.place.label")}
          </label>
          <p id="missing-q-hint" className="text-meta text-muted">
            {t("missing.place.hint")}
          </p>
          <Input
            id="missing-q"
            name="q"
            type="search"
            aria-describedby="missing-q-hint missing-said"
            defaultValue={load.query}
            onChange={onTyped}
            autoFocus={kind !== "start" && kind !== "results"}
            maxLength={60}
          />
        </div>
        <Button variant="secondary" busyLabel={looking ? t("common.loading") : null}>
          <Icon name="search" className="size-5" />
          {t("missing.place.submit")}
        </Button>
      </Form>
      {/* In the page while empty too, or what it says would not be read out: the focus is in the field already. */}
      <div id="missing-said" role="status" className="empty:sr-only">
        {kind === "short" ? (
          <p key={key} className="text-meta text-danger">
            {t("missing.place.short")}
          </p>
        ) : null}
        {kind === "none" ? (
          <p key={key} className="text-meta text-muted">
            {t("missing.place.none")}
          </p>
        ) : null}
        {kind === "unavailable" ? (
          <Notice key={key} kind="error">
            {t("missing.place.unavailable")}
          </Notice>
        ) : null}
      </div>
    </section>
  );
}

function Report({
  load,
  envelope,
  typed,
  lost,
}: {
  readonly load: FormLoad;
  readonly envelope: ErrorEnvelope | null;
  readonly typed: Posted;
  readonly lost: boolean;
}) {
  const t = useText();
  const submitInMemory = useSubmitInMemory({}, withSmallPhoto);
  const sending = useNavigation().formMethod === "POST";
  // The form stays once drawn, with all typed in it, whatever the next search comes to; a report sent ends it.
  const [kept, keep] = useState<readonly MissingVillage[] | null>(null);
  const villages = load.search.kind === "results" ? load.search.villages : load.sent ? null : kept;
  if (villages !== kept) keep(villages);
  const general = envelope !== null && envelope.fields.length === 0 ? envelope.error : null;
  const failed = general ? t(general.copyKey, general.params) : lost ? t("info.warn.failed") : null;
  useFocusOnChange(firstInvalid(envelope, ORDER) ?? (failed === null ? null : "missing-failed"), useActionData());
  useFocusOnChange(load.sent ? "missing-sent" : null, load.sent);
  return (
    <>
      {load.sent ? (
        <section
          aria-labelledby="missing-sent"
          className="flex flex-col gap-2 rounded-dock bg-shoal p-5 md:p-6"
          role="status"
        >
          <h2 id="missing-sent" tabIndex={-1} autoFocus className="flex items-center gap-2.5 text-heading">
            <Icon name="circleCheck" className="size-6 shrink-0 text-primary" />
            {t("missing.sent.title")}
          </h2>
          <p className="max-w-[60ch]">{t("missing.sent.body")}</p>
        </section>
      ) : null}
      {load.mine.length > 0 ? (
        <section aria-labelledby="missing-mine" className="flex flex-col gap-3">
          <h2 id="missing-mine" className="text-heading">
            {t("missing.mine.title")}
          </h2>
          <ul className="flex flex-col">
            {load.mine.map((one) => (
              <li
                key={one.id}
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-line py-3.5"
              >
                <span className="min-w-0">
                  {t("missing.mine.item", { name: one.name ?? t("missing.anonymous"), village: one.villageName })}
                </span>
                <span
                  className={cn(
                    "rounded-control px-2 py-0.5 text-meta font-semibold",
                    one.status === "open" ? "bg-warn-tint" : "bg-sunken",
                  )}
                >
                  {t(`missing.status.${one.status}`)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <PlaceSearch load={load} />
      {villages ? (
        <Form
          method="post"
          encType="multipart/form-data"
          onSubmit={submitInMemory}
          // Fields stand side by side by the room beside the aside, in the reader's own text size.
          className="@container flex flex-col gap-9 md:gap-10"
          aria-label={t("missing.title")}
          noValidate
        >
          <VillageChoice villages={villages} typed={typed} envelope={envelope} />
          <Part id="missing-person" title={t("missing.person.title")}>
            <div className="grid gap-4 @min-[34rem]:grid-cols-2">
              <TextField name="name" typed={typed} envelope={envelope} max={80} />
              <TextField name="nickname" typed={typed} envelope={envelope} max={40} optional />
            </div>
            <Choices name="relation" options={RELATIONS} typed={typed} envelope={envelope} />
            <div className="grid items-start gap-5 @min-[34rem]:grid-cols-[minmax(0,1fr)_auto]">
              <Choices name="sex" options={SEXES} typed={typed} envelope={envelope} />
              <TextField
                name="age"
                typed={typed}
                envelope={envelope}
                inputMode="numeric"
                unitKey="missing.field.ageUnit"
                inputClassName="@min-[34rem]:w-40"
              />
            </div>
            <div className="grid gap-4 @min-[34rem]:grid-cols-2">
              <TextField name="clothes" typed={typed} envelope={envelope} max={120} optional hint long />
              <TextField name="marks" typed={typed} envelope={envelope} max={120} optional hint long />
            </div>
            <Field
              id="photo"
              label={t("missing.field.photo")}
              unit={unitText(t("missing.optional"))}
              hint={t("missing.field.photoHint")}
              error={problemText(t, problemOf(envelope, "photo"))}
              focus={takesFocus(envelope, "photo")}
            >
              {(control) => (
                <input
                  {...control}
                  type="file"
                  accept="image/jpeg"
                  className="min-h-target w-full min-w-0 rounded-control border border-dashed border-control bg-surface p-2 text-meta file:me-3 file:min-h-target-min file:rounded-control file:border-0 file:bg-sunken file:px-3 file:font-semibold file:text-ink"
                />
              )}
            </Field>
          </Part>
          <Part id="missing-when" title={t("missing.lastSeen.title")}>
            {/* One under the other where half a line cuts the date short. */}
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9.5rem),1fr))] gap-4 sm:max-w-md">
              <TextField name="lastSeenDate" typed={typed} envelope={envelope} type="date" />
              <TextField name="lastSeenTime" typed={typed} envelope={envelope} type="time" optional />
            </div>
          </Part>
          <Part id="missing-contact" title={t("missing.contact.title")}>
            <div className="grid gap-4 @min-[34rem]:grid-cols-2">
              <TextField
                name="contactNumber"
                typed={typed}
                envelope={envelope}
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                hint
              />
              <TextField
                name="personNumber"
                typed={typed}
                envelope={envelope}
                type="tel"
                inputMode="tel"
                optional
                hint
              />
            </div>
            <TextField name="waitPlace" typed={typed} envelope={envelope} max={200} hint long />
          </Part>
          <div className="flex flex-col gap-5 border-t border-line pt-8 md:flex-row md:flex-wrap md:items-center md:justify-between">
            <p className="max-w-[52ch] text-meta text-muted md:flex-1 md:basis-72">{t("missing.privacy")}</p>
            {failed === null ? null : (
              // Another try takes the words off, not their room, so the button stays under the finger.
              <div
                id="missing-failed"
                tabIndex={-1}
                autoFocus
                className={cn("md:order-first md:basis-full", sending && "invisible")}
              >
                <Notice kind="error">{failed}</Notice>
              </div>
            )}
            <Button
              type="submit"
              variant="primary"
              size="main"
              className="px-7"
              busyLabel={sending ? t("feed.comments.sending") : null}
            >
              <Icon name="send" className="size-5" />
              {t("missing.submit")}
            </Button>
          </div>
        </Form>
      ) : null}
    </>
  );
}
