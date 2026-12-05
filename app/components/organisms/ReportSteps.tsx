import { FLOW_STEPS } from "../../../src/domain/turn/steps";
import { cn } from "../../lib/cn";
import { useText } from "../../lib/text";

type Flow = keyof typeof FLOW_STEPS;

// A step's name by its flow and place: a report's six as its start step names them; an emergency's
// start is the same "Kenalkan diri", then its own four.
const stepTitle = (flow: Flow, n: number) =>
  flow === "emergency" && n > 1 ? `emergency.step.${n - 1}` : `about.step${n}.title`;

// On a phone, above the page: which step this is of the flow's, said and drawn as one segmented bar.
export function StepBar({
  flow,
  n,
  className,
}: {
  readonly flow: Flow;
  readonly n: number;
  readonly className?: string;
}) {
  const t = useText();
  const total = FLOW_STEPS[flow].length;
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <p className="text-meta font-semibold text-muted">{t("start.step", { n, total, title: stepTitle(flow, n) })}</p>
      <ol aria-hidden="true" className="grid grid-flow-col gap-1">
        {FLOW_STEPS[flow].map((key, index) => (
          <li key={key} className={cn("h-1.5 rounded-chip", index + 1 <= n ? "bg-primary" : "bg-sunken")} />
        ))}
      </ol>
    </div>
  );
}

// Beside the page on a wide screen: the flow's steps, the one the reporter is on marked.
export function StepList({ flow, n, heading }: { readonly flow: Flow; readonly n: number; readonly heading: string }) {
  const t = useText();
  return (
    <section aria-labelledby="aside-steps" className="card-surface flex flex-col gap-3 p-5">
      <h2 id="aside-steps" className="text-meta font-semibold text-muted">
        {t(heading)}
      </h2>
      <ol className="flex flex-col gap-1">
        {FLOW_STEPS[flow].map((key, index) => {
          const step = index + 1;
          const current = step === n;
          return (
            <li
              key={key}
              aria-current={current ? "step" : undefined}
              className={cn(
                "flex items-center gap-3 rounded-control px-2 py-1.5",
                current ? "bg-selected font-semibold text-ink shadow-[inset_0_0_0_2px_var(--primary)]" : "text-muted",
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "flex size-7 shrink-0 items-center justify-center rounded-full text-meta font-bold tabular-nums",
                  current ? "bg-primary text-on-primary" : "border border-line",
                )}
              >
                {step}
              </span>
              {t(stepTitle(flow, step))}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
