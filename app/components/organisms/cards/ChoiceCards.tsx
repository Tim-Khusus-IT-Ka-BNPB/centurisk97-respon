import {
  buttonStyles,
  cn,
  errorIdOf,
  Field,
  FieldError,
  Input,
  Notice,
  TileButton,
  TileCheck,
  TileGrid,
} from "@centurisk97/platform/kit";
import type { ChangeEvent } from "react";
import { Link, useSearchParams } from "react-router";
import type { Card } from "../../../../src/contract/card";
import type { Text } from "../../../../src/copy/text";
import { problemOf, problemText } from "../../../lib/envelope";
import { settleExclusive } from "../../../lib/exclusive";
import { hasSign } from "../../../lib/hazardSigns";
import { useBusy } from "../../../lib/hooks";
import { optionText, questionText } from "../../../lib/questionText";
import { useText } from "../../../lib/text";
import { HazardSignButton } from "../HazardSign";
import {
  CardShell,
  ONE_STEP,
  TurnForm,
  useDraftView,
  useFocusField,
  usePostedOptions,
  usePostedValue,
} from "./CardShell";
import { SaveAction } from "./FormCards";

type ChoiceLike = Extract<Card, { kind: "choice" | "multiChoice" | "chronologyStep" }>;
type Option = ChoiceLike["options"][number];

// Types guessed from the reporter's words come first, in the order they were given.
const guessesFirst = (options: readonly Option[]) => [
  ...options.filter((option) => option.guess === true),
  ...options.filter((option) => option.guess !== true),
];

// The name the server refuses the options under: a guided step's own, else the field the card asks.
const optionsField = (card: ChoiceLike) => (card.kind === "chronologyStep" ? "options" : card.fieldId);

const noteOf = (option: Option, t: Text) =>
  option.noteKey !== null && t.has(option.noteKey) ? t(option.noteKey) : null;

function OptionButton({
  option,
  label,
  focus,
}: {
  readonly option: Option;
  readonly label?: string | undefined;
  readonly focus: boolean;
}) {
  const t = useText();
  const busy = useBusy(option.id, "optionIds");
  return (
    <TileButton
      id={`option-${option.id}`}
      name="optionIds"
      value={option.id}
      label={label ?? optionText(t, option)}
      note={noteOf(option, t)}
      extra={option.guess ? t("card.choice.hazardType.guess") : null}
      icon={null}
      busyLabel={busy ? t("common.saving") : null}
      autoFocus={focus}
    />
  );
}

function OtherText({ option, focus }: { readonly option: Option; readonly focus: boolean }) {
  const t = useText();
  const { envelope } = useDraftView();
  const value = usePostedValue("other", null);
  return (
    <Field
      id="other"
      label={optionText(t, option)}
      hint={t("chronology.otherHint", { max: Number(option.freeTextMaxLength) })}
      error={problemText(t, problemOf(envelope, "other"))}
      focus={focus}
      className="reveal-other-text min-w-0 flex-col gap-1.5"
    >
      {(control) => <Input {...control} defaultValue={value} />}
    </Field>
  );
}

// Rows as tall as their own words: a long note in one does not stretch them all.
const ROWS = "@tiles:auto-rows-auto";
const SIGN_GRID = "grid grid-cols-[repeat(auto-fill,minmax(min(100%,8.5rem),1fr))] gap-2.5 md:gap-3";

// One kind of disaster as its sign, for a tap; what has no sign of its own stays a tile across the row.
function HazardOption({
  option,
  label,
  focus,
}: {
  readonly option: Option;
  readonly label?: string | undefined;
  readonly focus: boolean;
}) {
  const t = useText();
  const busy = useBusy(option.id, "optionIds");
  if (!hasSign(option.id))
    return (
      <div className="col-span-full flex">
        <OptionButton option={option} label={label} focus={focus} />
      </div>
    );
  return (
    <HazardSignButton
      id={`option-${option.id}`}
      name="optionIds"
      value={option.id}
      hazard={option.id}
      label={label}
      note={option.guess ? t("card.choice.hazardType.guess") : null}
      detail={noteOf(option, t)}
      busyLabel={busy ? t("common.saving") : null}
      autoFocus={focus}
      className={option.guess ? "before:border-accent" : undefined}
    />
  );
}

// Tiles that need a second step (several picks, or a typed "Lainnya") are native boxes with a save.
function CheckedTiles({
  card,
  multiple,
  legend,
}: {
  readonly card: ChoiceLike;
  readonly multiple: boolean;
  readonly legend: string;
}) {
  const t = useText();
  const { envelope } = useDraftView();
  const posted = usePostedOptions();
  const field = optionsField(card);
  const focus = useFocusField([field, "other"]);
  const problem = problemOf(envelope, field);
  const refused = problem ? errorIdOf(field) : undefined;
  const exclusive = new Set(card.options.filter((option) => option.exclusive).map((option) => option.id));
  const other = card.options.find((option) => option.freeTextMaxLength !== null) ?? null;
  const change = (event: ChangeEvent<HTMLInputElement>) => {
    const form = event.currentTarget.form as HTMLFormElement;
    const boxes = [...form.querySelectorAll<HTMLInputElement>('input[name="optionIds"]')];
    settleExclusive(boxes, event.currentTarget, exclusive);
  };
  return (
    <TurnForm>
      <fieldset className="flex min-w-0 flex-col gap-2 md:gap-3">
        <legend className="sr-only">{legend}</legend>
        {multiple ? <p className="text-meta text-muted">{t("card.multiChoice.hint")}</p> : null}
        {/* Over the tiles, beside the first one, which takes focus: under a long list it would be off the screen.
            The scroll margin keeps it in view when the page goes up to that tile. */}
        <FieldError id={field} error={problemText(t, problem)} />
        <TileGrid className={cn(ROWS, "[&_input]:scroll-mt-24")}>
          {card.options.map((option, index) => (
            <TileCheck
              key={option.id}
              id={`option-${option.id}`}
              type={multiple ? "checkbox" : "radio"}
              name="optionIds"
              value={option.id}
              checked={posted ? posted.includes(option.id) : option.guess === true}
              autoFocus={focus === field && index === 0}
              describedBy={refused}
              label={optionText(t, option)}
              note={noteOf(option, t)}
              extra={option.guess ? t("card.choice.hazardType.guess") : null}
              onChange={multiple ? change : undefined}
            />
          ))}
        </TileGrid>
      </fieldset>
      {other ? <OtherText option={other} focus={focus === "other"} /> : null}
      <SaveAction />
    </TurnForm>
  );
}

// The one type the story named, to confirm with a tap. "Bukan" opens the whole list: a link, so it works
// with no script.
function ConfirmGuess({ card }: { readonly card: ChoiceLike }) {
  const t = useText();
  const guess = card.options.find((option) => option.guess === true) as Option;
  return (
    <CardShell
      card={card}
      title={t(card.titleKey, card.params)}
      prompt={t("card.choice.hazardType.confirm")}
      focusId={null}
    >
      <TurnForm>
        <div className="grid @[26rem]:grid-cols-2">
          <HazardOption
            option={guess}
            label={t("card.choice.hazardType.yes", { hazard: t(guess.labelKey) })}
            focus={false}
          />
        </div>
      </TurnForm>
      <Link
        to="?types=all"
        replace
        preventScrollReset
        state={ONE_STEP}
        className={buttonStyles({ variant: "secondary" })}
      >
        {t("card.choice.hazardType.other")}
      </Link>
    </CardShell>
  );
}

// Choice, multiple choice and one step of the guided chronology; the type card asks first about the one
// type the story named.
export function ChoiceCard({ card }: { readonly card: ChoiceLike }) {
  const [search] = useSearchParams();
  if (card.kind === "choice" && card.confirm === true && search.get("types") !== "all")
    return <ConfirmGuess card={card} />;
  return <ChoiceList card={card} />;
}

function ChoiceList({ card }: { readonly card: ChoiceLike }) {
  const t = useText();
  const { envelope } = useDraftView();
  const field = optionsField(card);
  const focus = useFocusField([field, "other"]);
  const multiple = card.kind === "multiChoice" || (card.kind === "chronologyStep" && card.multiple);
  const stepped = card.kind === "chronologyStep";
  const twoSteps = multiple || card.options.some((option) => option.freeTextMaxLength !== null);
  const hazardCard = card.kind === "choice" && card.fieldId === "hazardType";
  const title = t(stepped ? (card.promptKey ?? card.titleKey) : card.titleKey, card.params);
  return (
    <CardShell
      card={card}
      title={title}
      prompt={stepped || card.promptKey === null ? null : questionText(t, card.promptKey, card.params)}
      progress={stepped ? t("card.chronologyStep.progress", card.params) : null}
      focusId={focus === field ? `option-${guessesFirst(card.options)[0]?.id}` : focus}
    >
      {card.options.length === 0 ? (
        <Notice kind="error">{t("error.card.noOptions")}</Notice>
      ) : twoSteps ? (
        <CheckedTiles card={card} multiple={multiple} legend={title} />
      ) : (
        <TurnForm>
          {hazardCard ? (
            <div className={SIGN_GRID}>
              {guessesFirst(card.options).map((option, index) => (
                <HazardOption key={option.id} option={option} focus={focus === field && index === 0} />
              ))}
            </div>
          ) : (
            <TileGrid className={ROWS}>
              {guessesFirst(card.options).map((option, index) => (
                <OptionButton key={option.id} option={option} focus={focus === field && index === 0} />
              ))}
            </TileGrid>
          )}
          <FieldError id={field} error={problemText(t, problemOf(envelope, field))} />
        </TurnForm>
      )}
      {card.kind === "choice" && card.fieldId === "victims" ? (
        <p className="text-meta text-muted">
          {t("card.choice.victims.missing")}{" "}
          <Link to="/missing" className="font-semibold text-primary">
            {t("home.door.missing")}
          </Link>
        </p>
      ) : null}
    </CardShell>
  );
}
