import { Icon } from "@centurisk97/platform/kit";
import type { ComponentProps, MouseEvent } from "react";
import { cn } from "../../lib/cn";
import { HAZARD_SIGNS, type SignedHazard } from "../../lib/hazardSigns";
import { useText } from "../../lib/text";

// A hazard's sign alone, decoration beside its word. Its gaps take --plate, the colour it lies on.
export function HazardPictogram({ hazard, className }: { readonly hazard: SignedHazard; readonly className?: string }) {
  const { box, art } = HAZARD_SIGNS[hazard];
  return (
    <svg viewBox={box} aria-hidden="true" focusable="false" className={cn("size-12 shrink-0", className)}>
      {art}
    </svg>
  );
}

// The plate of an evacuation sign, worn by what is pressed: a button, a link, or the label around a radio. Navy
// with a thin white line inside its edge; lighter under a pointer, lighter still when pressed or sending. Picked
// is orange with a check on its corner, so a pick is never told by colour alone.
export const signStyles = cn(
  "group/sign @container relative flex w-full min-w-0 cursor-pointer rounded-dock bg-(--plate) p-3.5 text-start text-on-hero no-underline",
  "[--plate:var(--hero)] hover:[--plate:color-mix(in_oklab,var(--hero),var(--on-hero)_14%)] active:[--plate:color-mix(in_oklab,var(--hero),var(--on-hero)_26%)]",
  "before:pointer-events-none before:absolute before:inset-1 before:rounded-[calc(var(--radius-dock)-4px)] before:border-2 before:border-current",
  "disabled:cursor-not-allowed disabled:text-muted disabled:[--plate:var(--sunken)] has-disabled:cursor-not-allowed has-disabled:text-muted has-disabled:[--plate:var(--sunken)]",
  "aria-disabled:cursor-progress aria-disabled:[--plate:color-mix(in_oklab,var(--hero),var(--on-hero)_26%)]",
  "aria-pressed:text-on-accent aria-pressed:[--plate:var(--accent)] has-checked:text-on-accent has-checked:[--plate:var(--accent)]",
  "has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-(--focus)",
);

type Face = {
  readonly hazard: SignedHazard;
  // What the sign says when it is not the hazard's own name, as "Ya, banjir".
  readonly label?: string | undefined;
  // A small second line.
  readonly note?: string | null;
  // What the hazard is like, in a few words, quieter than the note.
  readonly detail?: string | null;
  // The sign over its word at every width, both grown with the plate: for a few plates with room.
  readonly tall?: boolean;
};

// The face of the plate: the sign over its word on a narrow plate, beside it on a wider one. Every size is in
// rem, so at large text a plate goes back to the narrow face before a word leaves it.
export function HazardSign({ hazard, label, note = null, detail = null, tall = false }: Face) {
  const t = useText();
  return (
    <>
      <span
        className={cn(
          "flex min-w-0 flex-1 flex-col justify-between gap-2",
          tall ? "gap-3" : "@[9rem]:flex-row @[9rem]:items-center @[9rem]:justify-start @[13rem]:gap-3.5",
        )}
      >
        <HazardPictogram
          hazard={hazard}
          className={
            tall
              ? "size-20 supports-[width:1cqi]:size-[clamp(3rem,48cqi,12.5rem)]"
              : "@[9rem]:size-10.5 @[13rem]:size-14"
          }
        />
        <span className="flex min-w-0 flex-col gap-1 wrap-break-word">
          <span
            className={cn(
              "leading-[1.15] font-bold tracking-[-0.02em]",
              tall ? "text-body @[11rem]:text-heading" : "text-body @[13rem]:text-card",
            )}
          >
            {label ?? t(`hazard.${hazard}.label`)}
          </span>
          {note === null ? null : <span className="text-meta leading-snug font-medium">{note}</span>}
          {detail === null ? null : <span className="text-[0.8125rem] leading-snug opacity-85">{detail}</span>}
        </span>
      </span>
      <span
        aria-hidden="true"
        className="absolute -end-2 -top-2 hidden size-7 items-center justify-center rounded-full bg-hero text-on-hero ring-2 ring-bg group-has-checked/sign:flex group-aria-pressed/sign:flex"
      >
        <Icon name="check" className="size-4.5" />
      </span>
    </>
  );
}

// A sign that answers on tap: a submit button that sends its value under its name. While its form is sent it says
// so in place of its word, and a second press does nothing.
export function HazardSignButton({
  hazard,
  label,
  note,
  detail,
  tall,
  busyLabel = null,
  className,
  ...button
}: Face & { readonly busyLabel?: string | null } & Omit<ComponentProps<"button">, "children" | "onClick">) {
  const busy = busyLabel !== null;
  return (
    <button
      type="submit"
      {...button}
      aria-disabled={busy ? true : undefined}
      onClick={(event: MouseEvent) => busy && event.preventDefault()}
      className={cn(signStyles, className)}
    >
      <HazardSign
        hazard={hazard}
        label={busyLabel ?? label}
        note={busy ? null : note}
        detail={busy ? null : detail}
        tall={tall}
      />
    </button>
  );
}
