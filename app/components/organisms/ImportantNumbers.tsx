import type { Card } from "../../../src/contract/card";
import { cn } from "../../lib/cn";
import { useText } from "../../lib/text";
import { Icon } from "../atoms/Icon";
import type { IconName } from "../atoms/icons";

// The national numbers, after any report is sent (upstream, 26 Nov): who to call while the desk reads
// it. Shown at once, with no data to load.
export const NUMBERS = ["112", "117", "115", "119", "110", "113"] as const;

const NUMBER_ICON: Readonly<Record<(typeof NUMBERS)[number], IconName>> = {
  "112": "siren",
  "117": "headset",
  "115": "lifeBuoy",
  "119": "ambulance",
  "110": "shield",
  "113": "flame",
};

type Nearest = Extract<Card, { kind: "sent" }>["nearest"];
type Kind = Nearest[number]["kind"];

// Each kind keeps one colour on its band, as upstream's columns do.
const KIND: Readonly<Record<Kind, { readonly icon: IconName; readonly band: string }>> = {
  rs: { icon: "hospital", band: "bg-signal text-on-signal" },
  puskesmas: { icon: "stethoscope", band: "bg-care text-on-care" },
  polisi: { icon: "shield", band: "bg-primary text-on-primary" },
  damkar: { icon: "flame", band: "bg-accent text-on-accent" },
};

const round = "flex size-11 shrink-0 items-center justify-center rounded-full";

// Six numbers as tiles under a red band, 112 filled as the one to call first.
function NationalNumbers() {
  const t = useText();
  return (
    <section aria-labelledby="national-numbers" className="overflow-hidden rounded-card border border-line">
      <h3 id="national-numbers" className="flex items-center gap-3 bg-signal px-4 py-3 font-bold text-on-signal">
        <Icon name="phone" className="size-5" />
        {t("card.sent.numbers.national")}
      </h3>
      <ul className="grid grid-cols-1 gap-2 bg-signal-tint p-3 @tiles:grid-cols-2 @split:grid-cols-3">
        {NUMBERS.map((number) => {
          const first = number === "112";
          return (
            <li key={number} className="min-w-0">
              <a
                href={`tel:${number}`}
                className={cn(
                  "flex h-full min-h-target-main flex-col items-start gap-2 rounded-control border p-3 no-underline @split:flex-row @split:items-center @split:gap-3",
                  first
                    ? "border-signal bg-signal text-on-signal hover:bg-signal-deep"
                    : "border-line bg-surface text-ink hover:border-signal",
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(round, first ? "bg-on-signal text-signal" : "bg-signal text-on-signal")}
                >
                  <Icon name={NUMBER_ICON[number]} className="size-5" />
                </span>
                <span className="flex min-w-0 flex-col">
                  <span className={cn("text-ticket font-extrabold tabular-nums", first ? "" : "text-signal")}>
                    {number}
                  </span>
                  <span className="text-meta leading-tight">{t(`card.sent.numbers.${number}`)}</span>
                </span>
              </a>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

const routeTo = (one: Nearest[number]) => `https://www.google.com/maps/dir/?api=1&destination=${one.lat},${one.lon}`;

// One kind's places, nearest first: name, distance and number, with a call and the way there.
function KindColumn({ kind, places }: { readonly kind: Kind; readonly places: Nearest }) {
  const t = useText();
  const look = KIND[kind];
  return (
    <section
      aria-labelledby={`nearest-${kind}`}
      className="@container flex min-w-0 flex-col overflow-hidden card-surface"
    >
      <h4 id={`nearest-${kind}`} className={cn("flex items-center gap-3 px-4 py-3 font-bold", look.band)}>
        <Icon name={look.icon} className="size-5" />
        {t(`card.sent.nearest.group.${kind}`)}
      </h4>
      <ul className="flex flex-col">
        {places.map((one) => {
          const phone = one.phone.replace(/^\+62/, "0");
          return (
            <li
              key={`${one.name}-${one.phone}`}
              className="flex flex-col gap-2 border-t border-line px-4 py-3 first:border-t-0 @tiles:flex-row @tiles:items-center @tiles:gap-3"
            >
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="font-semibold leading-snug">{one.name}</span>
                <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-meta text-muted">
                  <span className="inline-flex items-center gap-1 rounded-chip bg-sunken px-1.5 py-0.5 whitespace-nowrap tabular-nums">
                    <Icon name="mapPin" className="size-3.5" />
                    {t("card.sent.nearest.km", { km: one.km })}
                  </span>
                  <span className="tabular-nums">{phone}</span>
                </span>
              </span>
              <span className="flex shrink-0 gap-2">
                <a
                  href={`tel:${phone}`}
                  aria-label={t("card.sent.nearest.call", { name: one.name, phone })}
                  className={cn(round, "bg-signal text-on-signal hover:bg-signal-deep")}
                >
                  <Icon name="phone" className="size-5" />
                </a>
                <a
                  href={routeTo(one)}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={t("card.sent.nearest.route", { name: one.name })}
                  className={cn(
                    round,
                    "bg-primary text-on-primary hover:bg-[color-mix(in_oklab,var(--primary),var(--ink)_22%)]",
                  )}
                >
                  <Icon name="navigation" className="size-5" />
                </a>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

// The hospitals, health centres, police and fire stations nearest the report's place, a column of
// each kind (upstream row 21, from OpenStreetMap and Overture Maps). None near, none shown.
function NearestNumbers({ nearest }: { readonly nearest: Nearest }) {
  const t = useText();
  if (nearest.length === 0) return null;
  const kinds = (Object.keys(KIND) as Kind[]).filter((kind) => nearest.some((one) => one.kind === kind));
  return (
    <section aria-labelledby="nearest-numbers" className="flex flex-col gap-3">
      <h3 id="nearest-numbers" className="font-bold">
        {t("card.sent.nearest.title")}
      </h3>
      <div className="grid grid-cols-1 items-start gap-3 @split:grid-cols-2">
        {kinds.map((kind) => (
          <KindColumn key={kind} kind={kind} places={nearest.filter((one) => one.kind === kind)} />
        ))}
      </div>
      <p className="text-meta text-muted">{t("card.sent.nearest.source")}</p>
    </section>
  );
}

// Nomor penting under a sent report, beside its card rather than in it: the national numbers, then
// the places nearest it.
export function ImportantNumbers({ nearest }: { readonly nearest: Nearest }) {
  const t = useText();
  return (
    <section aria-labelledby="important-numbers" className="@container flex flex-col gap-4">
      <h2 id="important-numbers" className="flex items-center gap-3 text-page font-bold">
        <span
          aria-hidden="true"
          className="flex size-9 items-center justify-center rounded-control bg-selected text-primary"
        >
          <Icon name="phone" className="size-5" />
        </span>
        {t("card.sent.numbers.title")}
      </h2>
      <NationalNumbers />
      <NearestNumbers nearest={nearest} />
    </section>
  );
}
