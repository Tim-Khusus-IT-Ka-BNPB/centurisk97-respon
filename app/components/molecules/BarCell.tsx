import { cn } from "../../lib/cn";

// A bottom bar cell's look: the page open in the primary colour, bold, with a bar on top of the cell.
export const barCell = (current: boolean) =>
  cn(
    "relative flex h-bar flex-col items-center justify-start gap-0.5 px-1 pt-2.5 text-center text-tab no-underline",
    current
      ? "font-bold text-primary before:absolute before:inset-x-4 before:top-0 before:h-mark before:bg-primary"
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
