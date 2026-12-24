import { cn } from "../../lib/cn";
import { LEVEL_FILL, type Level } from "../../lib/levels";
import { useText } from "../../lib/text";

// A forecast's level: its word on its colour. A volcano's level hands in its own word.
export function LevelTag({ level, word }: { readonly level: Level; readonly word?: string }) {
  const t = useText();
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-chip px-2.5 py-1 text-meta leading-tight font-bold",
        LEVEL_FILL[level],
      )}
    >
      {word ?? t(`info.level.${level}`)}
    </span>
  );
}
