import type { ReactNode } from "react";
import { cn } from "../../lib/cn";
import { useText } from "../../lib/text";
import { Icon } from "../atoms/Icon";

// What each step looks like on the report's own screens, drawn small; the words beside it say it.
function Tell() {
  const t = useText();
  return (
    <p className="ms-auto max-w-[90%] rounded-[1.125rem] rounded-ee-chip bg-primary px-4 py-2.5 text-on-primary">
      {t("home.flow.tell.sample")}
    </p>
  );
}

// Who reports: the name and number fields, filled as the reporter would, and the privacy agreed to.
function Who() {
  const t = useText();
  return (
    <div className="flex flex-col gap-2 rounded-card border border-line bg-surface p-3.5 text-meta">
      {(["name", "number"] as const).map((field) => (
        <p key={field} className="flex flex-col gap-1">
          <span className="font-semibold">{t(`identity.${field}.label`)}</span>
          <span className="rounded-control border border-control px-2.5 py-1.5 text-muted tabular-nums">
            {t(`identity.${field}.placeholder`)}
          </span>
        </p>
      ))}
      <p className="flex items-center gap-2 font-semibold text-primary">
        <Icon name="squareCheck" className="size-4" />
        {t("consent.agree")}
      </p>
    </div>
  );
}

function Track() {
  const t = useText();
  const stages = [
    ["new", true],
    ["seen", true],
    ["in_handling", false],
  ] as const;
  return (
    <div className="flex flex-col gap-3 rounded-card border border-line bg-surface p-3.5">
      <p className="flex flex-col">
        <span className="text-meta text-muted">{t("card.sent.number")}</span>
        <span className="text-card font-bold tabular-nums">LA-291126-07</span>
      </p>
      <ol className="flex flex-col gap-1.5 text-meta">
        {stages.map(([stage, reached]) => (
          <li key={stage} className={cn("flex items-center gap-2", reached ? "" : "font-semibold text-primary")}>
            {reached ? (
              <Icon name="circleCheck" className="size-4 text-primary" />
            ) : (
              <Icon name="circleDot" className="size-4" />
            )}
            {t(`stage.short.${stage}`)}
          </li>
        ))}
      </ol>
    </div>
  );
}

// In the order the report asks: who reports, what happened, then the BPBD receives it. Each names the
// report's own steps it covers, so home tells the same six steps as the report and Help.
const STEPS: readonly { readonly key: string; readonly covers: readonly number[]; readonly scene: () => ReactNode }[] =
  [
    { key: "who", covers: [1], scene: Who },
    { key: "tell", covers: [2, 3, 4, 5], scene: Tell },
    { key: "track", covers: [6], scene: Track },
  ];

// How a report goes: introduce yourself, tell Sigap, the BPBD receives it, each shown as it looks on
// the report's own screens, with the report's numbered steps it covers above its name.
export function HomeFlow() {
  const t = useText();
  return (
    <section aria-labelledby="steps" className="flex flex-col gap-6">
      <h2 id="steps" className="scroll-mt-6 text-section font-bold tracking-[-0.015em]">
        {t("home.flow.title")}
      </h2>
      {/* Side by side, the drawings, the report steps and the words each share one row. */}
      <ol className="grid grid-cols-[minmax(0,1fr)] gap-x-8 gap-y-10 md:grid-cols-3 md:grid-rows-[auto_auto_auto] md:gap-y-4">
        {STEPS.map(({ key, covers, scene: Scene }) => (
          <li key={key} className="flex flex-col gap-4 md:row-span-3 md:grid md:grid-rows-subgrid">
            <div aria-hidden="true" className="flex min-h-44 flex-col justify-center rounded-card bg-sunken p-4">
              <Scene />
            </div>
            <ol
              start={covers[0]}
              className="flex flex-wrap content-start gap-x-4 gap-y-1.5 text-meta text-muted max-md:-mb-2.5"
            >
              {covers.map((step) => (
                <li key={step} className="flex items-center gap-2">
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-selected font-bold text-primary tabular-nums">
                    {step}
                  </span>
                  {t(`about.step${step}.title`)}
                </li>
              ))}
            </ol>
            <div className="flex flex-col gap-1.5">
              <h3 className="text-card font-bold">{t(`home.flow.${key}.title`)}</h3>
              <p className="max-w-[40ch] text-muted">{t(`home.flow.${key}.body`)}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
