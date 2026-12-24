import { cn } from "../../lib/cn";
import { sigapSrc } from "../../lib/sigap";

// Sigap standing beside a question: one still picture, so a weak phone fetches nothing more, and no control, so he is
// never in the way of an answer. The render has air on both sides; the box is as wide as he is.
export function SigapFigure({ pose, className }: { readonly pose: string; readonly className?: string }) {
  return (
    <span aria-hidden="true" className={cn("relative block shrink-0", className)}>
      <img
        src={sigapSrc(pose)}
        alt=""
        width={112}
        height={112}
        decoding="async"
        className="absolute bottom-0 left-1/2 h-full w-auto max-w-none -translate-x-1/2"
      />
    </span>
  );
}
