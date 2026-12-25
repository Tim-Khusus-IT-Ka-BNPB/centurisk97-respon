import type { ReactNode } from "react";
import type { DraftBody } from "../../../src/contract/draft";
import { hazardOf, rowParts } from "../../../src/copy/values";
import { toldOfDanger } from "../../lib/sigapPose";
import { useText } from "../../lib/text";
import { NationMap } from "./NationMap";
import { SigapAvatar } from "./SigapAvatar";
import { VillageMap } from "./VillageMap";

type Row = DraftBody["noted"][number];
type PlaceValue = Extract<NonNullable<Row["value"]>, { kind: "place" }>;

const placeOf = (noted: readonly Row[]) =>
  noted.map((row) => row.value).find((value): value is PlaceValue => value?.kind === "place") ?? null;

// The navy beside a report on a wide screen, what it says in a white panel docked at its foot.
function Navy({ map, children }: { readonly map: ReactNode; readonly children?: ReactNode }) {
  return (
    <div className="hidden overflow-clip navy lg:block">
      {/* The page's header takes 61px until the page scrolls: the map runs on that far below, so it fills what the
          header leaves. */}
      <div className="sticky top-0 flex h-[calc(100dvh-61px)] min-h-[34rem] flex-col justify-end p-4">
        {map}
        {children ? (
          <div className="relative flex max-h-[54%] flex-col overflow-hidden rounded-dock bg-surface text-ink in-data-[theme=dark]:ring-1 in-data-[theme=dark]:ring-line [--focus:var(--focus-page)]">
            {children}
          </div>
        ) : null}
      </div>
    </div>
  );
}

// Before a place is known: the whole country, quiet, and what Sigap says about the way ahead, if this is one.
export function QuietLand({ words = true }: { readonly words?: boolean }) {
  const t = useText();
  return (
    <Navy map={<NationMap className="absolute inset-x-0 top-[24%]" />}>
      {words ? (
        <div className="flex items-start gap-3 p-5">
          <SigapAvatar className="size-12" />
          <div className="flex min-w-0 flex-col gap-1">
            <p className="text-card font-bold">{t("sigap.draft.title")}</p>
            <p className="text-muted">{t("sigap.draft.text")}</p>
          </div>
        </div>
      ) : null}
    </Navy>
  );
}

// The land the report is about, its village marked, and under it what is noted so far. The chronology is told whole in
// its own card, not here.
export function ReportLand({ draft }: { readonly draft: DraftBody }) {
  const t = useText();
  // None come from a server put back to the version before.
  const { villageCode, noted = [] } = draft;
  const place = placeOf(noted);
  if (villageCode === null || place === null) return <QuietLand words={!toldOfDanger(draft)} />;
  const hazardType = hazardOf([{ groupId: "", rows: [...noted] }]);
  const rows = noted
    .filter((row) => row.fieldId !== "chronology")
    .map((row) => {
      const { label, value } = rowParts(t, row, hazardType);
      if (row.value?.kind !== "place") return { id: row.fieldId, label, value };
      const { villageName: village, districtName: district, regencyName: regency } = row.value;
      return { id: row.fieldId, label, value: t("tracking.place", { village, district, regency }) };
    });
  return (
    <Navy
      map={
        <>
          {/* Taller than its room and hung above it, so the village stands clear of the panel under it. */}
          <div className="absolute inset-x-0 -top-[calc(24%+61px)] h-[calc(124%+122px)]">
            <VillageMap key={villageCode} draftId={draft.draftId} revision={draft.revision} />
          </div>
          <p className="absolute inset-x-4 bottom-[73%] text-center text-meta text-balance text-map-text [text-shadow:0_0_4px_var(--hero),0_0_8px_var(--hero)]">
            <b className="block text-card font-bold text-on-hero">{place.villageName}</b>
            {t("card.placeSearch.rowPlace", {
              district: place.districtName,
              regency: place.regencyName,
              province: place.provinceName,
            })}
          </p>
        </>
      }
    >
      <section aria-labelledby="noted-so-far" className="flex min-h-0 flex-col px-5 pt-4">
        <h2 id="noted-so-far" className="pb-2 text-card font-bold min-[90rem]:text-heading">
          {t("chat.aside.noted")}
        </h2>
        {/* Its foot fades, so a list longer than its room is seen to go on. */}
        <dl className="-mx-5 overflow-y-auto px-5 pb-6 [mask-image:linear-gradient(#000_calc(100%-2.25rem),transparent)]">
          {rows.map(({ id, label, value }) => (
            <div
              key={id}
              className="flex flex-col border-t border-line py-2.5 first:border-t-0 min-[90rem]:grid min-[90rem]:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] min-[90rem]:gap-3"
            >
              <dt className="text-meta text-muted min-[90rem]:pt-0.5">{label}</dt>
              <dd className="font-semibold wrap-anywhere">{value}</dd>
            </div>
          ))}
        </dl>
      </section>
    </Navy>
  );
}
