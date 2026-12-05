import type { Card } from "../../../src/contract/card";
import { cn } from "../../lib/cn";
import { useText } from "../../lib/text";
import { Icon } from "../atoms/Icon";
import type { IconName } from "../atoms/icons";
import { CallRow } from "../molecules/CallRow";

// The national numbers, after any report is sent (upstream, 26 Nov): who to call while the desk reads
// it. Shown at once, with no data to load.
const NUMBERS = ["112", "117", "115", "119", "110", "113"] as const;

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

// The six national numbers as the call rows of Nomor penting: one design for numbers on every page,
// 112 first and filled, the rows of one line of the grid as tall as each other.
function NationalNumbers() {
  const t = useText();
  return (
    <section aria-labelledby="national-numbers" className="flex flex-col gap-3">
      <h3 id="national-numbers" className="text-card font-bold">
        {t("card.sent.numbers.national")}
      </h3>
      <ul className="grid gap-3 md:grid-cols-2">
        {NUMBERS.map((number) => (
          <li key={number} className="flex min-w-0">
            <CallRow number={number} label={t(`card.sent.numbers.${number}`)} first={number === "112"} />
          </li>
        ))}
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
                  className={cn(round, "bg-primary text-on-primary hover:bg-primary-deep")}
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
