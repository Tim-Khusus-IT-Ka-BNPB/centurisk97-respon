import { ActionRow, errorIdOf, Field, FieldError, Icon, Input, Textarea, TileCheck } from "@centurisk97/platform/kit";
import { type FormEvent, useState } from "react";
import type { Card } from "../../../../src/contract/card";
import { rowParts } from "../../../../src/copy/values";
import { problemOf, problemText } from "../../../lib/envelope";
import { openInSight, useFocusOnChange } from "../../../lib/hooks";
import { useText } from "../../../lib/text";
import { CardShell, TurnForm, useDraftView, useFocusField, usePostedOptions, usePostedValue } from "./CardShell";
import { OptionAction, SaveAction, useCharCount } from "./FormCards";
import { StateMark } from "./SummaryCards";

type TimeCard = Extract<Card, { kind: "timeCard" }>;
const DAYS = ["today", "yesterday", "otherDate", "olderThan30Days"] as const;

// Where a refused date sends focus: the date box when "Tanggal lain" is picked, else the picked day.
export function dateFocusTarget(picked: readonly string[] | null): string {
  if (picked?.includes("otherDate")) return "date";
  const day = DAYS.find((id) => picked?.includes(id));
  return day ? `day-${day}` : "day-today";
}

export function TimeCardView({ card }: { readonly card: TimeCard }) {
  const t = useText();
  const { envelope } = useDraftView();
  const picked = usePostedOptions();
  const focus = useFocusField(["date", "hour"]);
  const date = card.fields.find((box) => box.id === "date");
  const dateValue = usePostedValue("date", date?.value ?? null);
  const hourValue = usePostedValue("hour", null);
  const dateProblem = problemOf(envelope, "date");
  const dateTarget = focus === "date" ? dateFocusTarget(picked) : null;
  const refused = dateProblem ? errorIdOf("date") : undefined;
  // One for each press, so each is answered.
  const [halfHour, setHalfHour] = useState<object | null>(null);
  useFocusOnChange(halfHour === null ? null : "hour", halfHour);
  // A box half filled in ("14:--") goes out as an empty one, so only the page can tell it from an hour not given.
  const holdHalfHour = (event: FormEvent<HTMLFormElement>) => {
    const form = event.currentTarget;
    const box = form.elements.namedItem("hour") as HTMLInputElement;
    const ids = new FormData(form).getAll("optionIds");
    const half = box.validity.badInput && !ids.includes("hourUnknown") && !ids.includes("olderThan30Days");
    setHalfHour(half ? {} : null);
    if (half) event.preventDefault();
  };
  const option = (id: string) => card.options.find((choice) => choice.id === id);
  const days = DAYS.flatMap((id) => card.options.filter((choice) => choice.id === id));
  return (
    <CardShell
      card={card}
      title={t(card.titleKey, card.params)}
      prompt={card.promptKey ? t(card.promptKey, card.params) : null}
      focusId={dateTarget ?? focus}
    >
      <TurnForm onSubmit={holdHalfHour}>
        <fieldset className="flex min-w-0 flex-col gap-3">
          <legend className="sr-only">{t("card.timeCard.date")}</legend>
          <div className="grid grid-cols-1 gap-2 md:gap-3 @tiles:grid-cols-2">
            {days.map(({ id, labelKey, guess }) => (
              <TileCheck
                key={id}
                id={`day-${id}`}
                type="radio"
                name="optionIds"
                value={id}
                checked={picked ? picked.includes(id) : guess === true}
                autoFocus={dateTarget === `day-${id}`}
                describedBy={refused}
                label={t(labelKey)}
                extra={guess ? t("card.choice.hazardType.guess") : null}
              />
            ))}
          </div>
          <Field
            id="date"
            label={t("card.timeCard.date")}
            error={null}
            focus={dateTarget === "date"}
            className="reveal-other-date min-w-0 flex-col gap-1.5"
          >
            {(control) => (
              <Input
                {...control}
                type="date"
                aria-invalid={dateProblem ? true : undefined}
                aria-describedby={refused}
                min={String(date?.min ?? "")}
                max={String(date?.max ?? "")}
                defaultValue={dateValue}
                className="w-auto max-w-full tabular-nums"
              />
            )}
          </Field>
          <FieldError id="date" error={problemText(t, dateProblem)} />
        </fieldset>
        <div className="hide-when-older flex flex-col gap-3">
          <Field
            id="hour"
            label={t("card.timeCard.hour")}
            error={halfHour !== null ? t("fieldError.time.hourFormat") : problemText(t, problemOf(envelope, "hour"))}
            focus={focus === "hour"}
            className="dim-when-hour-unknown flex min-w-0 flex-col gap-1.5 transition-opacity duration-150 motion-reduce:transition-none"
          >
            {(control) => (
              <div className="flex flex-wrap items-center gap-2">
                {/* The browser's own time box: digits only, 2131 reads as 21:31, a picker on a phone. */}
                <Input
                  {...control}
                  type="time"
                  autoComplete="off"
                  defaultValue={hourValue}
                  className="w-auto min-w-[min(8.5rem,100%)] tabular-nums"
                />
                <span className="text-body text-muted">{card.zone}</span>
              </div>
            )}
          </Field>
          <TileCheck
            type="checkbox"
            name="optionIds"
            value="hourUnknown"
            checked={picked?.includes("hourUnknown") ?? false}
            label={t(option("hourUnknown")?.labelKey ?? "card.timeCard.hourUnknown")}
          />
        </div>
        <SaveAction />
      </TurnForm>
    </CardShell>
  );
}

// "Dari cerita Anda": the reporter's story, the steps it answers, and what else it told, to take at
// once or, when it answers a step, to check step by step.
export function ChronologyCheckCard({ card }: { readonly card: Extract<Card, { kind: "chronologyCheck" }> }) {
  const t = useText();
  return (
    <CardShell
      card={card}
      title={t(card.titleKey, card.params)}
      prompt={card.promptKey ? t(card.promptKey, card.params) : null}
      focusId={null}
    >
      <figure className="flex flex-col gap-1 rounded-control bg-shoal px-4 py-3">
        <figcaption className="text-meta text-muted">{t("card.chronologyCheck.story")}</figcaption>
        <blockquote className="break-words">“{card.story}”</blockquote>
      </figure>
      {card.rows.length + card.told.length > 0 ? (
        <ul className="flex flex-col divide-y divide-line border-y border-line">
          {card.rows.map((row) => (
            <li key={`step-${row.step}`} className="flex flex-col gap-1 py-3">
              <span className="text-meta text-muted">{t(row.questionKey)}</span>
              {row.answerKeys.map((key) => (
                <Told key={key} text={t(key)} />
              ))}
              <span className="text-meta text-muted">{t("card.chronologyCheck.quote", { quote: row.quote })}</span>
            </li>
          ))}
          {card.told.map((row) => {
            const parts = rowParts(t, row, card.hazardType);
            return (
              <li key={row.fieldId} className="flex flex-col gap-1 py-3">
                <span className="text-meta text-muted">{parts.label}</span>
                {parts.value === null ? (
                  <StateMark state={parts.state as Exclude<typeof parts.state, "value">} />
                ) : (
                  <Told text={parts.value} />
                )}
              </li>
            );
          })}
        </ul>
      ) : null}
      <TurnForm>
        <ActionRow>
          {card.options.map((option) => (
            <OptionAction
              key={option.id}
              id={option.id}
              labelKey={option.labelKey}
              variant={option.id === "accept" ? "accent" : "secondary"}
            />
          ))}
        </ActionRow>
      </TurnForm>
    </CardShell>
  );
}

function Told({ text }: { readonly text: string }) {
  return (
    <span className="flex items-start gap-2 font-semibold">
      <Icon name="check" className="mt-0.5 shrink-0 text-primary" />
      {text}
    </span>
  );
}

export function ChronologyReviewCard({ card }: { readonly card: Extract<Card, { kind: "chronologyReview" }> }) {
  const t = useText();
  const { envelope } = useDraftView();
  const focus = useFocusField(["note"]);
  const note = usePostedValue("note", null);
  // Drawn open, it is what the reporter was at: the page is at its field already.
  const open = focus === "note" || note !== "";
  const count = useCharCount(note);
  const box = card.fields[0];
  const max = box?.maxLength ?? 0;
  const text = card.chronology.kind === "chronology" ? card.chronology.text : "";
  return (
    <CardShell
      card={card}
      title={t(card.titleKey, card.params)}
      prompt={card.promptKey ? t(card.promptKey, card.params) : null}
      focusId={focus}
    >
      <p className="rounded-control bg-shoal px-4 py-3">{text}</p>
      <TurnForm>
        <details
          open={open}
          onToggle={open ? undefined : (event) => openInSight(event, "note")}
          className="group flex flex-col gap-3"
        >
          <summary className="flex min-h-target cursor-pointer items-center rounded-control border border-control bg-surface px-4 font-semibold group-open:border-primary">
            {t("card.chronologyReview.add")}
          </summary>
          <div className="mt-3 flex flex-col gap-3">
            <Field
              id="note"
              label={t("card.chronologyReview.add")}
              hint={t("card.chronologyReview.noteHint")}
              error={problemText(t, problemOf(envelope, "note"))}
              focus={focus === "note"}
            >
              {(control) => <Textarea {...control} defaultValue={note} onInput={count.onInput} />}
            </Field>
            <p className="text-meta text-muted tabular-nums">{t("common.charCount", { length: count.length, max })}</p>
            <OptionAction id="add" labelKey="common.save" />
          </div>
        </details>
        <ActionRow>
          <OptionAction id="done" labelKey="card.chronologyReview.done" variant="accent" />
        </ActionRow>
      </TurnForm>
    </CardShell>
  );
}
