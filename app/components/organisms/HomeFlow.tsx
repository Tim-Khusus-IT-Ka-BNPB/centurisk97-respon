import { buttonStyles, Icon, useHydrated } from "@centurisk97/platform/kit";
import { type ReactNode, useRef, useState } from "react";
import { cn } from "../../lib/cn";
import { useText } from "../../lib/text";
import { SigapTour } from "./SigapTour";

// What the reporter writes, in the look of the report's own chat. An example, and named so.
function Story({ className }: { readonly className?: string }) {
  const t = useText();
  return (
    <p
      className={cn(
        "w-max max-w-[min(20rem,100%)] rounded-[0.875rem] rounded-ss-[3px] bg-primary px-4 py-3 font-medium text-on-primary",
        className,
      )}
    >
      <span className="block text-meta opacity-80">{t("home.demo.label")}</span>
      {t("home.flow.tell.sample")}
    </p>
  );
}

const STAGES = [
  ["new", true],
  ["seen", true],
  ["in_handling", false],
] as const;

// The ticket the reporter gets back. A drawing, never a real report: it carries "Contoh" too.
function Ticket({ className }: { readonly className?: string }) {
  const t = useText();
  return (
    <div
      className={cn(
        "flex max-w-80 flex-col gap-2 rounded-card bg-surface px-4.5 py-4 text-ink shadow-float",
        className,
      )}
    >
      <p className="flex flex-wrap items-baseline justify-between gap-x-4 text-meta text-muted">
        {t("card.sent.number")}
        <span className="font-semibold">{t("home.demo.label")}</span>
      </p>
      <p className="text-[min(var(--text-page),9vw)] leading-tight font-bold tracking-[-0.02em]">LA-291126-07</p>
      <ol className="flex flex-col gap-1">
        {STAGES.map(([stage, reached]) => (
          <li key={stage} className={cn("flex items-center gap-2", reached ? "font-medium" : "font-bold text-primary")}>
            <Icon name={reached ? "circleCheck" : "circleDot"} className="size-4.5 shrink-0" />
            <span className="min-w-0 wrap-anywhere">{t(`stage.short.${stage}`)}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

// Kabupaten Bogor, the towns in it and Jakarta, from their villages' outlines, on a sheet of 1000 by 871
// (public/map/route.svg). The places on it are real: Urug, the regency's BPBD in Cibinong and BNPB's own office.
const LAND = "/map/route.svg";
const PLACES = [
  { x: 131, y: 656, name: "home.flow.village", side: "below" },
  { x: 511, y: 478, name: "card.sent.contact.regency", side: "right" },
  { x: 559, y: 152, name: "emergency.call117", side: "beside" },
] as const;
const LABEL = { below: "top-4 -left-5", right: "top-1 left-4.5", beside: "left-4.5 -translate-y-1/2" } as const;
const REGENCY = "Kab. Bogor";

const at = (x: number, y: number) => ({ left: `${x / 10}%`, top: `${((y / 871) * 100).toFixed(2)}%` });

// The way a report goes, drawn on the land it crosses: from a village to the regency's BPBD and on to BNPB, with
// what is written at one end and what comes back. The steps beside it say all of it.
function Route() {
  const t = useText();
  return (
    <div aria-hidden="true" className="@container relative aspect-[1000/871]">
      <svg aria-hidden="true" viewBox="0 0 1000 871" className="absolute inset-0 size-full overflow-visible fill-none">
        <use href={`${LAND}#land`} className="fill-route-land/45" />
        <use href={`${LAND}#regency`} className="fill-route-land" />
        <use href={`${LAND}#city`} className="fill-route-city" />
        <use href={`${LAND}#regency-lines`} className="stroke-bg" />
        <use href={`${LAND}#city-lines`} className="stroke-bg" />
        <path
          d="M131 656C205 520 370 600 511 478C622 382 600 262 559 152"
          className="stroke-3 stroke-primary [stroke-linecap:round] [vector-effect:non-scaling-stroke]"
        />
      </svg>
      {PLACES.map(({ x, y, name, side }, index) => (
        <div
          key={name}
          className="absolute"
          // biome-ignore lint/style/noInlineStyles: where a place stands on the drawing is worked out from its sheet
          style={at(x, y)}
        >
          <span
            className={cn(
              "absolute size-4.5 -translate-1/2 rounded-full border-primary",
              index === 0 ? "border-4 bg-accent" : "border-5 bg-bg",
            )}
          />
          <b className={cn("absolute text-[1.0625rem] leading-tight whitespace-nowrap text-ink", LABEL[side])}>
            {t(name, { name: REGENCY })}
          </b>
          {index === 0 ? <Story className="absolute top-11 -left-5 max-w-[min(20rem,43cqw)]" /> : null}
        </div>
      ))}
      <Ticket className="absolute top-[63%] left-[62%] w-max" />
    </div>
  );
}

// In the order the report asks: who reports, what happened, then the BPBD receives it. Each says which
// of the report's six steps it covers, so home tells the same steps as the report and Help.
const STEPS: readonly { readonly key: string; readonly scene: ReactNode }[] = [
  { key: "who", scene: null },
  { key: "tell", scene: <Story /> },
  { key: "track", scene: <Ticket /> },
];

// Sigap shows the home around, once the script that runs it is here. Its room is kept before that.
function Tour() {
  const t = useText();
  const hydrated = useHydrated();
  const [touring, setTouring] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  // The tour leaves the page at the last part it lit. Its end leads back here, where the focus goes too: the dialog
  // gives it back without a scroll, and not at all in Safari, which focuses no button that is pressed.
  const close = () => {
    setTouring(false);
    button.current?.focus({ preventScroll: true });
    button.current?.scrollIntoView({ block: "center" });
  };
  return (
    <div className="min-h-12.5">
      {hydrated ? (
        <button
          ref={button}
          type="button"
          onClick={() => setTouring(true)}
          className={buttonStyles({ variant: "secondary" })}
        >
          <Icon name="circleHelp" className="size-5" />
          {t("sigap.home.tour")}
        </button>
      ) : null}
      {touring ? <SigapTour onClose={close} /> : null}
    </div>
  );
}

// How a report goes: introduce yourself, tell Sigap, the BPBD receives it. Where there is room its way is drawn across
// the land beside the steps; where there is not, the story and the ticket stand inside the steps they belong to. Asked
// of its own width in rem, so large text takes the narrow shape on any screen.
export function HomeFlow() {
  const t = useText();
  return (
    <section aria-labelledby="steps" className="@container">
      <div className="flex flex-col gap-8 @min-[55rem]:ms-[max(-8rem,calc(50%-50vw+1.5rem))] @min-[55rem]:grid @min-[55rem]:grid-cols-[minmax(0,1fr)_23rem] @min-[55rem]:grid-rows-[auto_1fr] @min-[55rem]:gap-x-[clamp(2rem,5vw,5rem)] @min-[55rem]:gap-y-10 @min-[55rem]:pt-6">
        <h2
          id="steps"
          className="scroll-mt-6 text-display text-balance @min-[55rem]:col-start-2 @min-[55rem]:pt-3 @min-[55rem]:text-[min(var(--text-display),3.5rem)]"
        >
          {t("home.flow.title")}
        </h2>
        <div className="hidden @min-[55rem]:col-start-1 @min-[55rem]:row-span-2 @min-[55rem]:row-start-1 @min-[55rem]:block">
          <Route />
        </div>
        <div className="flex flex-col gap-8 @min-[55rem]:col-start-2">
          <ol className="grid grid-cols-[minmax(0,1fr)] gap-9 @min-[40rem]:grid-cols-3 @min-[40rem]:gap-7 @min-[55rem]:grid-cols-[minmax(0,1fr)] @min-[55rem]:gap-10">
            {STEPS.map(({ key, scene }) => (
              <li key={key} className="flex flex-col gap-1.5">
                <p className="text-meta font-medium text-muted">{t(`home.flow.${key}.steps`)}</p>
                <h3 className="text-heading">{t(`home.flow.${key}.title`)}</h3>
                <p className="max-w-[46ch] text-pretty text-muted">{t(`home.flow.${key}.body`)}</p>
                {scene === null ? null : (
                  <div aria-hidden="true" className="mt-3 @min-[55rem]:hidden">
                    {scene}
                  </div>
                )}
              </li>
            ))}
          </ol>
          <Tour />
        </div>
      </div>
    </section>
  );
}
