import { cn } from "../../lib/cn";
import { type SigapPose, sigapSmall, sigapSrc } from "../../lib/sigap";

// The point of the card that leads to Sigap's mouth, so the question is seen to be his.
function Tail() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 28 36"
      className="absolute -end-px top-[41%] hidden h-9 w-7 fill-surface @min-[42rem]/talk:block"
    >
      <path d="M28 0v32C19 36 9 36 0 33 12 28 23 16 28 0Z" />
    </svg>
  );
}

// Sigap asking a report's question: one still picture and no control, so he is never in the way of an answer. Where
// the conversation has the width he stands beside the card, his feet at its foot or his head just over its top, and
// goes along while a tall card scrolls; in less he stands on the card, and on a phone in the corner of it. He gives
// way on a low window, by its full height, so he keeps his size while a phone's bars come and go. A picture, he does
// not grow with the reader's text.
export function SigapFigure({ pose, tall }: { readonly pose: SigapPose; readonly tall: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "pointer-events-none float-end ms-2 block shrink-0",
        tall ? "-mt-8 h-[clamp(--spacing(28),19vh,--spacing(37))] w-24" : "-mt-2 h-21 w-14",
        "@[23rem]:ms-0 @[23rem]:-mt-22 @[23rem]:h-[clamp(--spacing(32),28vh,--spacing(52))] @[23rem]:w-28",
        "@min-[42rem]/talk:absolute @min-[42rem]/talk:end-full @min-[42rem]/talk:bottom-0 @min-[42rem]/talk:mt-0 @min-[42rem]/talk:h-auto @min-[42rem]/talk:min-h-[calc(100%+--spacing(10))] @min-[42rem]/talk:w-48",
      )}
    >
      <span className="relative block h-full @min-[42rem]/talk:sticky @min-[42rem]/talk:top-4 @min-[42rem]/talk:h-[clamp(--spacing(39),40vh,--spacing(88))]">
        <Tail />
        <img
          src={sigapSrc(pose)}
          srcSet={`${sigapSmall(pose)} 256w, ${sigapSrc(pose)} 640w`}
          sizes={`(min-width: 48rem) 22rem, (min-width: 27rem) 13rem, ${tall ? "9.25rem" : "5.25rem"}`}
          alt=""
          width={112}
          height={112}
          decoding="async"
          className={cn(
            "absolute bottom-0 left-1/2 h-full w-auto max-w-none -translate-x-1/2",
            // His thought hangs over one shoulder: he steps aside for it, so it stays clear of the words.
            pose === "pikir" && "-translate-x-[59%]",
          )}
        />
      </span>
    </span>
  );
}
