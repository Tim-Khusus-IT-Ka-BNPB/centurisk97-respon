import { useMountFocus } from "@centurisk97/platform/kit";
import type { ReactNode } from "react";
import { splitAround } from "../../../src/copy/values";
import { FLOW_STEPS } from "../../../src/domain/turn/steps";
import { cn } from "../../lib/cn";
import { useText } from "../../lib/text";

type Flow = keyof typeof FLOW_STEPS;

// A step's name by its flow and place: a report's six as its start step names them; an emergency's
// start is the same "Kenalkan diri", then its own four.
const stepTitle = (flow: Flow, n: number) =>
  flow === "emergency" && n > 1 ? `emergency.step.${n - 1}` : `about.step${n}.title`;

// A stop on the way: filled once passed, BNPB's orange where the reporter is, a ring while it waits.
const stop = (step: number, n: number) =>
  step < n
    ? "size-3 border-primary bg-primary"
    : step === n
      ? "size-4 border-primary bg-accent"
      : "size-3 border-control bg-surface";

// On a phone, above the conversation: which step this is of the flow's, and the stops drawn as one line.
function StepTrail({ flow, n }: { readonly flow: Flow; readonly n: number }) {
  const t = useText();
  const total = FLOW_STEPS[flow].length;
  const { before, after } = splitAround(t, "start.step", { n, total }, "title");
  return (
    <>
      <p className="text-meta text-muted">
        {before}
        <b className="font-bold text-ink">{t(stepTitle(flow, n))}</b>
        {after}
      </p>
      <ol aria-hidden="true" className="flex items-center">
        {FLOW_STEPS[flow].map((key, index) => (
          <li key={key} className="flex flex-1 items-center last:flex-none">
            <span className={cn("shrink-0 rounded-full border-[2.5px]", stop(index + 1, n))} />
            {index + 1 === total ? null : (
              <span className={cn("h-0.5 flex-1", index + 1 < n ? "bg-primary" : "bg-line")} />
            )}
          </li>
        ))}
      </ol>
    </>
  );
}

// On a wide screen, beside the conversation: every step by its name, the one the reporter is on marked.
function StepList({ flow, n, heading }: { readonly flow: Flow; readonly n: number; readonly heading: string }) {
  const t = useText();
  return (
    <ol aria-label={t(heading)} className="flex flex-col">
      {FLOW_STEPS[flow].map((key, index) => {
        const step = index + 1;
        return (
          <li
            key={key}
            aria-current={step === n ? "step" : undefined}
            className={cn(
              "relative flex items-start gap-4 pb-5 last:pb-0",
              "not-last:before:absolute not-last:before:start-[7px] not-last:before:top-3 not-last:before:-bottom-1 not-last:before:w-0.5",
              step < n ? "not-last:before:bg-primary" : "not-last:before:bg-line",
              step === n ? "font-bold" : step < n ? "font-medium" : "font-medium text-muted",
            )}
          >
            <span aria-hidden="true" className="relative mt-1 flex size-4 shrink-0 items-center justify-center">
              <span className={cn("rounded-full border-[2.5px]", stop(step, n))} />
            </span>
            <span className="min-w-0">{t(stepTitle(flow, step))}</span>
          </li>
        );
      })}
    </ol>
  );
}

// The way through a report: the page's name, its steps, and on a wide screen what is good to know along it. On a
// phone a slim bar that stays in sight while the conversation moves, if the screen has the height for it.
export function ReportWay({
  title,
  named = false,
  steps,
  heading,
  line,
  opens = false,
  children,
}: {
  readonly title: string;
  // A phone shows the page's name too, where the steps do not say it.
  readonly named?: boolean;
  readonly steps: { readonly flow: Flow; readonly n: number } | null;
  // What the list of steps is called.
  readonly heading: string;
  // A phone's line in place of the steps, for a page that has none.
  readonly line?: ReactNode;
  // The page was just opened: its name takes the focus, so what stands before the first question is read on the way.
  readonly opens?: boolean;
  readonly children?: ReactNode;
}) {
  const name = useMountFocus<HTMLHeadingElement>(opens);
  const shown = named || steps !== null || Boolean(line);
  return (
    <div
      className={cn(
        "z-20 bg-surface lg:border-e lg:border-line [@media(min-height:40em)]:sticky [@media(min-height:40em)]:top-[env(safe-area-inset-top)] lg:static!",
        shown && "border-b border-line lg:border-b-0",
      )}
    >
      <div
        className={cn(
          "flex flex-col gap-2 px-4 md:px-6",
          shown && "py-2.5",
          "lg:sticky lg:top-0 lg:h-[calc(100dvh-61px)] lg:gap-6 lg:scroll-pb-48 lg:overflow-y-auto lg:ps-8 lg:pe-4 lg:pt-8 lg:pb-0 min-[75rem]:pe-6",
        )}
      >
        <h1
          ref={name}
          tabIndex={-1}
          autoFocus={opens}
          className={cn(named ? "text-page font-bold" : "sr-only", "lg:not-sr-only lg:text-heading")}
        >
          {title}
        </h1>
        {steps === null ? (
          line ? (
            <p className="text-meta font-semibold text-muted tabular-nums lg:hidden">{line}</p>
          ) : null
        ) : (
          <>
            <div className="flex flex-col gap-2 lg:hidden">
              <StepTrail {...steps} />
            </div>
            <div className="hidden lg:block">
              <StepList {...steps} heading={heading} />
            </div>
          </>
        )}
        {/* What stands under the steps starts at the foot; with no steps it follows the name, and only its last does. */}
        <div className={cn("hidden text-meta lg:contents", steps === null ? "*:last:mt-auto" : "*:first:mt-auto")}>
          {children}
        </div>
      </div>
    </div>
  );
}
