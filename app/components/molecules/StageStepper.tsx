import type { TicketStatus } from "../../../src/domain/stages";
import { cn } from "../../lib/cn";
import { useText } from "../../lib/text";
import { Icon } from "../atoms/Icon";
import type { IconName } from "../atoms/icons";

const STAGE_ICON: Readonly<Record<TicketStatus, IconName>> = {
  new: "inbox",
  seen: "search",
  under_review: "list",
  forwarded: "send",
  in_handling: "clipboardCheck",
  closed: "circleCheck",
  invalid: "circleX",
};

export type StepperStage = { readonly status: TicketStatus; readonly reached: boolean };

// The handling stages in a row, as upstream's report list draws them: a reached one filled and
// ticked, the one coming next ringed, the rest waiting. Too narrow for "Ditindaklanjuti" whole,
// the row becomes a list.
export function StageStepper({ stages, label }: { readonly stages: readonly StepperStage[]; readonly label: string }) {
  const t = useText();
  const next = stages.findIndex((stage) => !stage.reached);
  return (
    <ol
      aria-label={label}
      className="grid grid-cols-1 gap-2 text-meta @steps:grid-flow-col @steps:auto-cols-fr @steps:gap-0"
    >
      {stages.map((stage, index) => {
        const coming = index === next;
        return (
          <li
            key={stage.status}
            className={cn(
              "relative flex min-w-0 items-center gap-3 @steps:flex-col @steps:gap-1.5 @steps:text-center",
              // The line from the stage before, drawn behind the circles: solid once this one is reached.
              "@steps:before:absolute @steps:before:top-[calc(1rem-1px)] @steps:before:-start-1/2 @steps:before:end-1/2 @steps:before:h-0.5 @steps:first:before:hidden",
              stage.reached ? "@steps:before:bg-primary" : "@steps:before:bg-line",
            )}
          >
            <span
              aria-hidden="true"
              className={cn(
                "relative z-10 flex size-8 shrink-0 items-center justify-center rounded-full",
                stage.reached && "bg-primary text-on-primary",
                coming && "border-2 border-primary bg-surface text-primary",
                !stage.reached && !coming && "border border-line bg-sunken text-muted",
              )}
            >
              <Icon name={stage.reached ? "check" : STAGE_ICON[stage.status]} className="size-4" />
            </span>
            <span
              className={cn(stage.reached ? "font-semibold" : coming ? "font-semibold text-primary" : "text-muted")}
            >
              {t(`stage.short.${stage.status}`)}
              <span className="sr-only">{stage.reached ? "" : `, ${t("stage.waiting")}`}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
