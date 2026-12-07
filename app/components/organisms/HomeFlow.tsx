import { Icon } from "@centurisk97/platform/kit";
import type { ReactNode } from "react";
import { cn } from "../../lib/cn";
import { useText } from "../../lib/text";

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
    <div className="flex flex-col gap-3 rounded-card border border-line bg-surface p-3.5 wrap-anywhere">
      {/* A drawing, never a real report: it carries the demo card's "Contoh" too, below the number when
          large text leaves no room beside it. */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="flex flex-col">
          <span className="text-meta text-muted">{t("card.sent.number")}</span>
          <span className="text-card font-bold tabular-nums">LA-291126-07</span>
        </p>
        <span className="rounded-chip bg-sunken px-2 py-0.5 text-meta font-semibold text-muted">
          {t("home.demo.label")}
        </span>
      </div>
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

// In the order the report asks: who reports, what happened, then the BPBD receives it. Each says which
// of the report's six steps it covers, so home tells the same steps as the report and Help.
const STEPS: readonly { readonly key: string; readonly scene: () => ReactNode }[] = [
  { key: "who", scene: Who },
  { key: "tell", scene: Tell },
  { key: "track", scene: Track },
];

// How a report goes: introduce yourself, tell Sigap, the BPBD receives it, each shown as it looks on
// the report's own screens, with the report's steps it covers above its name.
export function HomeFlow() {
  const t = useText();
  return (
    <section aria-labelledby="steps" className="flex flex-col gap-6">
      <h2 id="steps" className="scroll-mt-6 text-section font-bold tracking-[-0.015em]">
        {t("home.flow.title")}
      </h2>
      {/* Side by side, the drawings share one row's height and the words start on one line. */}
      <ol className="grid grid-cols-[minmax(0,1fr)] gap-x-8 gap-y-10 md:grid-cols-3 md:grid-rows-[auto_auto] md:gap-y-4">
        {STEPS.map(({ key, scene: Scene }) => (
          <li key={key} className="flex flex-col gap-4 md:row-span-2 md:grid md:grid-rows-subgrid">
            <div aria-hidden="true" className="flex min-h-44 flex-col justify-center rounded-card bg-sunken p-4">
              <Scene />
            </div>
            <div className="flex flex-col gap-1.5">
              <p className="text-meta text-muted">{t(`home.flow.${key}.steps`)}</p>
              <h3 className="text-card font-bold">{t(`home.flow.${key}.title`)}</h3>
              <p className="max-w-[40ch] text-muted">{t(`home.flow.${key}.body`)}</p>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
