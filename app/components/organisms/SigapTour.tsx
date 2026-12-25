import { Button } from "@centurisk97/platform/kit";
import { type MouseEvent, useEffect, useRef, useState } from "react";
import { cn } from "../../lib/cn";
import type { SigapScene } from "../../lib/sigap";
import { useText } from "../../lib/text";
import { Sigap } from "./Sigap";

type Step = { readonly key: string; readonly target: string | null; readonly scene: SigapScene };

// Upstream's home tour (K82), started from beside the steps: each part of the home from its top down, lit
// inside a dimmed page. A part the screen does not show, as a phone hides the header's language,
// is left out.
const TOUR: readonly Step[] = [
  { key: "welcome", target: null, scene: "greet" },
  { key: "report", target: '[aria-labelledby="door-report"]', scene: "report" },
  { key: "emergency", target: '[aria-labelledby="door-emergency"]', scene: "emergency" },
  { key: "missing", target: '[aria-labelledby="door-missing"]', scene: "missing" },
  { key: "info", target: '[aria-labelledby="door-info"]', scene: "info" },
  { key: "numbers", target: '[aria-labelledby="door-numbers"]', scene: "numbers" },
  { key: "education", target: '[aria-labelledby="door-education"]', scene: "learn" },
  { key: "language", target: 'header a[href^="/language"]', scene: "language" },
  { key: "reports", target: '[data-tour="reports"]', scene: "reports" },
];

const shown = (selector: string) =>
  [...document.querySelectorAll(selector)].find((one) => one.getClientRects().length > 0) ?? null;

const PAD = 6;
// The card's own distance from the screen's edge.
const MARGIN = 16;
// Fewer of a step's words in sight than this, in the size of the letters read, as on a low screen, at 400% zoom or with
// large text, and there is no room for the part lit beside them: the words come first.
const WORDS_REM = 12;
const leastWords = () => WORDS_REM * Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
// The phone's status bar, where the page reaches under it (the iOS app): the body starts below it.
const statusBar = () => Number.parseFloat(getComputedStyle(document.body).paddingTop) || 0;

export function SigapTour({ onClose }: { readonly onClose: () => void }) {
  const t = useText();
  const dialog = useRef<HTMLDialogElement>(null);
  const ways = useRef<HTMLDivElement>(null);
  const [steps] = useState(() => TOUR.filter((step) => step.target === null || shown(step.target) !== null));
  const [at, setAt] = useState(0);
  const light = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLElement>(null);
  const words = useRef<HTMLDivElement>(null);
  const [lit, setLit] = useState(false);
  // The card stands where the screen has more room beside the part lit: over the phone's bar, under anything else.
  const [above, setAbove] = useState(false);
  const step = steps[at] as Step;
  useEffect(() => {
    dialog.current?.showModal();
    // On the way forward: left alone the browser takes the first button, which is Sigap himself.
    ways.current?.querySelector("button")?.focus();
  }, []);
  useEffect(() => {
    const target = step.target === null ? null : shown(step.target);
    target?.scrollIntoView({ block: "start", behavior: "instant" });
    // Its light too stands within the screen.
    if (target && target.getBoundingClientRect().top < statusBar() + 2 * PAD)
      scrollBy({ top: -3 * PAD, behavior: "instant" });
    setLit(target !== null);
    if (target !== null) return;
    setAbove(false);
    (card.current as HTMLElement).style.maxHeight = "";
  }, [step]);
  // The light follows its part as the page scrolls or turns, without a render each time.
  useEffect(() => {
    const target = lit && step.target !== null ? shown(step.target) : null;
    if (target === null) return;
    const measure = () => {
      const rect = target.getBoundingClientRect();
      const style = (light.current as HTMLDivElement).style;
      style.top = `${rect.top - PAD}px`;
      style.left = `${rect.left - PAD}px`;
      style.width = `${rect.width + 2 * PAD}px`;
      style.height = `${rect.height + 2 * PAD}px`;
      const over = rect.top - statusBar();
      const under = innerHeight - rect.bottom;
      setAbove(over > under);
      // No higher than the room there, so the part stays seen; its words then scroll, with the buttons in sight. Where
      // the part leaves next to no room it still takes the better half of the screen, and the whole of it where that
      // leaves the words, over the buttons, next to none.
      const height = Math.round(Math.max(Math.max(over, under) - MARGIN - 2 * PAD, innerHeight * 0.6));
      const left = height - (ways.current as HTMLDivElement).offsetHeight;
      const needed = Math.min((words.current as HTMLDivElement).scrollHeight, leastWords());
      (card.current as HTMLElement).style.maxHeight = left < needed ? "" : `${height}px`;
    };
    measure();
    addEventListener("resize", measure);
    addEventListener("scroll", measure, true);
    return () => {
      removeEventListener("resize", measure);
      removeEventListener("scroll", measure, true);
    };
  }, [step, lit]);
  const last = at === steps.length - 1;
  const back = ({ currentTarget }: MouseEvent<HTMLButtonElement>) => {
    // On the first step this button goes: the focus moves to the way forward, before it.
    if (at === 1) (currentTarget.previousElementSibling as HTMLElement).focus();
    setAt(at - 1);
  };
  return (
    <dialog
      ref={dialog}
      aria-labelledby="tour-title"
      aria-describedby="tour-text"
      onClose={onClose}
      className="m-0 h-dvh max-h-none w-full max-w-none overflow-hidden bg-transparent p-0 backdrop:bg-transparent"
    >
      {lit ? (
        <div
          ref={light}
          aria-hidden="true"
          className="pointer-events-none fixed rounded-card shadow-[0_0_0_100vmax_rgb(0_0_0/0.55)] ring-4 ring-accent"
        />
      ) : (
        <div aria-hidden="true" className="fixed inset-0 bg-[rgb(0_0_0/0.55)]" />
      )}
      <div
        className={cn(
          "@container fixed inset-x-4 mx-auto max-w-md",
          above ? "top-[calc(1rem+env(safe-area-inset-top))]" : "bottom-4",
        )}
      >
        <div className="flex items-end gap-2">
          {/* Large letters need his room. */}
          <Sigap
            key={step.key}
            scene={step.scene}
            className="size-24 max-sm:@max-[20rem]:size-16 sm:size-28 @max-[15rem]:hidden"
          />
          <section
            ref={card}
            className="flex max-h-[calc(100dvh-32px-env(safe-area-inset-top))] min-w-0 flex-1 flex-col rounded-2xl rounded-bl-sm bg-surface text-ink shadow-xl"
          >
            {/* Read out as it changes, its buttons not: the focus stays on the one that changed it. */}
            <div aria-live="polite" className="flex min-h-0 flex-col">
              <div key={step.key} ref={words} className="flex min-h-0 flex-col gap-2 overflow-y-auto px-4 pt-4 pb-2">
                <p className="text-meta text-muted tabular-nums">
                  {t("sigap.tour.of", { n: at + 1, total: steps.length })}
                </p>
                <h2 id="tour-title" className="text-card font-bold wrap-break-word">
                  {t(`sigap.tour.${step.key}.title`)}
                </h2>
                <p id="tour-text" className="text-meta wrap-break-word">
                  {t(`sigap.tour.${step.key}.text`)}
                </p>
              </div>
            </div>
            <div ref={ways} className="flex shrink-0 flex-wrap items-center gap-2 px-4 pt-1 pb-4">
              <Button
                type="button"
                variant="primary"
                size="min"
                onClick={() => (last ? dialog.current?.close() : setAt(at + 1))}
              >
                {t(last ? "sigap.tour.done" : "sigap.tour.next")}
              </Button>
              {at > 0 ? (
                <Button type="button" variant="secondary" size="min" onClick={back}>
                  {t("sigap.tour.back")}
                </Button>
              ) : null}
              {last ? null : (
                <Button
                  type="button"
                  variant="quiet"
                  size="min"
                  className="ms-auto"
                  onClick={() => dialog.current?.close()}
                >
                  {t("sigap.tour.skip")}
                </Button>
              )}
            </div>
          </section>
        </div>
      </div>
    </dialog>
  );
}
