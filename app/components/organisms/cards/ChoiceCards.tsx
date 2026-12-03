import type { ChangeEvent } from "react";
import { Link, useSearchParams } from "react-router";
import type { Card } from "../../../../src/contract/card";
import type { Text } from "../../../../src/copy/text";
import { errorIdOf, problemOf } from "../../../lib/envelope";
import { settleExclusive } from "../../../lib/exclusive";
import { HAZARD_ICONS } from "../../../lib/hazardIcons";
import { useBusy } from "../../../lib/hooks";
import { useText } from "../../../lib/text";
import { buttonStyles } from "../../atoms/Button";
import { Input } from "../../atoms/controls";
import type { IconName } from "../../atoms/icons";
import { TileButton, TileCheck, TileGrid } from "../../molecules/ChoiceTile";
import { Field, FieldError } from "../../molecules/Field";
import { Notice } from "../../molecules/Notice";
import { CardShell, TurnForm, useDraftView, useFocusField, usePostedOptions, usePostedValue } from "./CardShell";
import { SaveAction } from "./FormCards";

type ChoiceLike = Extract<Card, { kind: "choice" | "multiChoice" | "chronologyStep" }>;
type Option = ChoiceLike["options"][number];

// Types guessed from the reporter's words come first, in the order they were given.
const guessesFirst = (options: readonly Option[]) => [
  ...options.filter((option) => option.guess === true),
  ...options.filter((option) => option.guess !== true),
];

const noteOf = (option: Option, t: Text) =>
  option.noteKey !== null && t.has(option.noteKey) ? t(option.noteKey) : null;

function OptionButton({
  option,
  icon,
  focus,
}: {
  readonly option: Option;
  readonly icon: IconName | null;
  readonly focus: boolean;
}) {
  const t = useText();
  const busy = useBusy(option.id, "optionIds");
  return (
    <TileButton
      id={`option-${option.id}`}
      value={option.id}
      label={t(option.labelKey, option.labelParams)}
      note={noteOf(option, t)}
      extra={option.guess ? t("card.choice.hazardType.guess") : null}
      icon={icon}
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
      label={t(option.labelKey, option.labelParams)}
      hint={t("chronology.otherHint", { max: Number(option.freeTextMaxLength) })}
      problem={problemOf(envelope, "other")}
      focus={focus}
      className="reveal-other-text min-w-0 flex-col gap-1.5"
    >
      {(control) => <Input {...control} defaultValue={value} />}
    </Field>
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
  const focus = useFocusField(["options", "other"]);
  const refused = problemOf(envelope, "options") ? errorIdOf("options") : undefined;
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
        <TileGrid>
          {card.options.map((option, index) => (
            <TileCheck
              key={option.id}
              id={`option-${option.id}`}
              type={multiple ? "checkbox" : "radio"}
              name="optionIds"
              value={option.id}
              checked={posted ? posted.includes(option.id) : option.guess === true}
              autoFocus={focus === "options" && index === 0}
              describedBy={refused}
              label={t(option.labelKey, option.labelParams)}
              note={noteOf(option, t)}
              extra={option.guess ? t("card.choice.hazardType.guess") : null}
              onChange={multiple ? change : undefined}
            />
          ))}
        </TileGrid>
        <FieldError id="options" problem={problemOf(envelope, "options")} />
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
  const busy = useBusy(guess.id, "optionIds");
  return (
    <CardShell
      card={card}
      title={t(card.titleKey, card.params)}
      prompt={t("card.choice.hazardType.confirm")}
      focusId={null}
    >
      <TurnForm>
        <TileButton
          id={`option-${guess.id}`}
          value={guess.id}
          label={t("card.choice.hazardType.yes", { hazard: t(guess.labelKey) })}
          note={noteOf(guess, t)}
          extra={t("card.choice.hazardType.guess")}
          icon={HAZARD_ICONS[guess.id] ?? null}
          busyLabel={busy ? t("common.saving") : null}
        />
      </TurnForm>
      <Link to="?types=all" replace preventScrollReset className={buttonStyles({ variant: "secondary" })}>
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
  const focus = useFocusField(["options", "other"]);
  const multiple = card.kind === "multiChoice" || (card.kind === "chronologyStep" && card.multiple);
  const stepped = card.kind === "chronologyStep";
  const twoSteps = multiple || card.options.some((option) => option.freeTextMaxLength !== null);
  const hazardCard = card.kind === "choice" && card.fieldId === "hazardType";
  const title = t(stepped ? (card.promptKey ?? card.titleKey) : card.titleKey, card.params);
  return (
    <CardShell
      card={card}
      title={title}
      prompt={stepped || card.promptKey === null ? null : t(card.promptKey, card.params)}
      progress={stepped ? t("card.chronologyStep.progress", card.params) : null}
      focusId={focus === "options" ? `option-${guessesFirst(card.options)[0]?.id}` : focus}
    >
      {card.options.length === 0 ? (
        <Notice kind="error">{t("error.card.noOptions")}</Notice>
      ) : twoSteps ? (
        <CheckedTiles card={card} multiple={multiple} legend={title} />
      ) : (
        <TurnForm>
          <TileGrid>
            {guessesFirst(card.options).map((option, index) => (
              <OptionButton
                key={option.id}
                option={option}
                icon={hazardCard ? (HAZARD_ICONS[option.id] ?? null) : null}
                focus={focus === "options" && index === 0}
              />
            ))}
          </TileGrid>
          <FieldError id="options" problem={problemOf(envelope, "options")} />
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
