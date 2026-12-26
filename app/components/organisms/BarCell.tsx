import { cn } from "../../lib/cn";

// A bottom bar cell's look: the page open in navy, bold, with a short orange mark on top of the cell. A
// cell is as wide as its words ask, and never under a finger's width but
// on a bar too narrow for five, as a page zoomed far is.
export const barCell = (current: boolean) =>
  cn(
    "relative flex h-bar min-w-target-min flex-col items-center justify-start gap-0.5 px-1 pt-2.5 max-[272px]:min-w-0 max-[272px]:px-0 text-center text-tab no-underline",
    current
      ? "font-bold text-primary before:absolute before:top-0 before:left-1/2 before:h-mark before:w-8 before:-translate-x-1/2 before:bg-accent"
      : "font-medium text-muted hover:text-ink",
  );

// Two lines of room at the label's own size, the label centred in it, so a one-line label sits level
// with the middle of a wrapped one. It breaks at a space or its own hyphen, never inside a word.
export function CellLabel({ children }: { readonly children: string }) {
  return (
    <span className="flex h-[2.5em] max-w-full items-center">
      <span className="text-balance">{children}</span>
    </span>
  );
}
