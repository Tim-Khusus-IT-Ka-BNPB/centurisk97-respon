import {
  Button,
  breakAfterSlash,
  buttonStyles,
  Field,
  Icon,
  Input,
  Notice,
  useHydrated,
} from "@centurisk97/platform/kit";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Form, Link, useNavigation, useSubmit } from "react-router";
import type { Card } from "../../../../src/contract/card";
import { dateText } from "../../../../src/copy/time";
import { precisionText } from "../../../../src/copy/values";
import { readPosition } from "../../../lib/device";
import { problemOf, problemText } from "../../../lib/envelope";
import { useBusy, useFocusOnChange } from "../../../lib/hooks";
import { areaName, type PlaceItem, rowText, searchStatus } from "../../../lib/place";
import { useText } from "../../../lib/text";
import { LifeLine } from "../LifeLine";
import { CardShell, headingIdOf, ONE_STEP, TurnForm, useDraftView } from "./CardShell";

const row =
  "flex min-h-target-main w-full min-w-0 items-center gap-3 rounded-control border border-control bg-surface px-4 py-2 text-start text-ink hover:border-ink hover:bg-sunken";

type SearchCard = Extract<Card, { kind: "placeSearch" | "regencyVillages" }>;
type ConfirmCard = Extract<Card, { kind: "placeConfirm" }>;

type Locating =
  | { readonly kind: "idle" | "reading" }
  | { readonly kind: "failed"; readonly reason: "denied" | "unavailable" | "timeout" | "unsupported" };

// Reads the phone's position and sends it as a turn. It needs script, so a page without script
// never shows it: search below stays the way to give the place.
function LocateButton({ label, hint }: { readonly label: string; readonly hint: string }) {
  const t = useText();
  const hydrated = useHydrated();
  const submit = useSubmit();
  const { draft, turnKey } = useDraftView();
  const sending = useBusy("locate", "kind");
  const [locating, setLocating] = useState<Locating>({ kind: "idle" });
  if (!hydrated) return null;
  const read = async () => {
    setLocating({ kind: "reading" });
    const result = await readPosition();
    if (result.kind !== "read") {
      setLocating({ kind: "failed", reason: result.kind });
      return;
    }
    setLocating({ kind: "idle" });
    const form = new FormData();
    for (const [name, value] of Object.entries({
      action: "turn",
      kind: "locate",
      cardId: draft.card.cardId,
      revision: String(draft.revision),
      turnKey,
      lat: String(result.position.lat),
      lon: String(result.position.lon),
      accuracy: String(result.position.accuracy),
    }))
      form.set(name, value);
    submit(form, { method: "post", replace: true, preventScrollReset: true });
  };
  const busy = locating.kind === "reading" || sending;
  return (
    <div className="flex flex-col gap-2">
      {locating.kind === "failed" ? <Notice kind="error">{t(`card.placeSearch.${locating.reason}`)}</Notice> : null}
      <Button
        type="button"
        variant="accent"
        size="main"
        className="@actions:self-start @actions:px-6"
        onClick={read}
        busyLabel={busy ? t("card.placeSearch.locating") : null}
      >
        <Icon name="locateFixed" />
        {locating.kind === "failed" && locating.reason === "denied" ? t("card.placeSearch.retry") : label}
      </Button>
      <p className="text-meta text-muted">{hint}</p>
    </div>
  );
}

const coordinate = (value: number) => value.toFixed(6);
const kilometres = new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 });

// "Lokasi terbaca": the village the reading fell in, its coordinates and accuracy, to confirm or
// replace with one of the nearest villages.
export function PlaceConfirmCard({ card }: { readonly card: ConfirmCard }) {
  const t = useText();
  const { village, point } = card;
  return (
    <CardShell
      card={card}
      title={t(card.titleKey, card.params)}
      prompt={card.promptKey && t(card.promptKey)}
      focusId={null}
    >
      {card.nearby === null ? (
        <>
          <div className="flex flex-col gap-1 rounded-control bg-shoal p-3">
            <p className="flex items-start gap-2 font-semibold break-words">
              <Icon name="mapPin" className="mt-0.5" />
              {breakAfterSlash(t("card.placeSearch.rowVillage", { village: village.villageName }))}
            </p>
            <p className="break-words">
              {breakAfterSlash(
                t("card.placeSearch.rowPlace", {
                  district: village.districtName,
                  regency: village.regencyName,
                  province: village.provinceName,
                }),
              )}
            </p>
            <p className="text-meta tabular-nums">
              {t("card.placeConfirm.coordinates", { lat: coordinate(point.lat), lon: coordinate(point.lon) })}
            </p>
            <p className="text-meta">{precisionText(t, card.precision, point.accuracyM)}</p>
          </div>
          <TurnForm className="flex flex-col gap-2 @actions:flex-row">
            {card.options.map((option) => (
              <OptionButton
                key={option.id}
                id={option.id}
                label={t(option.labelKey)}
                primary={option.id === "confirm"}
              />
            ))}
          </TurnForm>
        </>
      ) : (
        <>
          <TurnForm>
            <ul className="flex flex-col gap-2">
              {card.nearby.map((one) => (
                <li key={one.code} className="min-w-0">
                  <NearbyRow code={one.code}>
                    <span className="flex min-w-0 flex-1 flex-col break-words">
                      <span className="font-semibold">
                        {breakAfterSlash(t("card.placeSearch.rowVillage", { village: one.villageName }))}
                      </span>
                      <span className="text-meta text-muted tabular-nums">
                        {t("card.placeConfirm.nearbyRow", {
                          district: one.districtName,
                          km: kilometres.format(one.km),
                        })}
                      </span>
                    </span>
                  </NearbyRow>
                </li>
              ))}
            </ul>
          </TurnForm>
          <LocateButton label={t("card.placeConfirm.relocate")} hint={t("card.placeConfirm.relocateHint")} />
        </>
      )}
    </CardShell>
  );
}

function OptionButton({
  id,
  label,
  primary,
}: {
  readonly id: string;
  readonly label: string;
  readonly primary: boolean;
}) {
  const t = useText();
  const busy = useBusy(id, "optionIds");
  return (
    <Button
      name="optionIds"
      value={id}
      variant={primary ? "accent" : "secondary"}
      size="main"
      busyLabel={busy ? t("common.saving") : null}
    >
      {label}
    </Button>
  );
}

function NearbyRow({ code, children }: { readonly code: string; readonly children: ReactNode }) {
  const t = useText();
  const busy = useBusy(code, "villageCode");
  return (
    <button
      type="submit"
      name="villageCode"
      value={code}
      aria-disabled={busy ? true : undefined}
      onClick={(event) => busy && event.preventDefault()}
      className={row}
    >
      {busy ? <span className="flex-1">{t("common.saving")}</span> : children}
      <Icon name="chevronRight" className="text-muted" />
    </button>
  );
}

function RowWords({ item }: { readonly item: PlaceItem }) {
  const t = useText();
  const { lead, place } = rowText(item, t);
  return (
    <span className="flex min-w-0 flex-1 flex-col break-words">
      {lead ? <span className="font-semibold">{breakAfterSlash(lead)}</span> : null}
      <span className={lead ? "text-meta text-muted" : "font-semibold"}>{breakAfterSlash(place)}</span>
    </span>
  );
}

// In one district's list a village is named once, as a tile: its district, regency and province are
// the heading's. A search that mixes places keeps the line that tells same-name villages apart.
const tile =
  "flex min-h-target w-full min-w-0 items-center rounded-control border border-control bg-surface px-3 py-2 text-start text-body font-semibold text-pretty text-ink break-words hover:border-ink hover:bg-sunken";

function VillageRow({ item, named }: { readonly item: PlaceItem; readonly named: boolean }) {
  const t = useText();
  const busy = useBusy(item.code, "villageCode");
  return (
    <button
      type="submit"
      name="villageCode"
      value={item.code}
      aria-disabled={busy ? true : undefined}
      onClick={(event) => busy && event.preventDefault()}
      className={named ? tile : row}
    >
      {busy ? (
        <span className="flex-1">{t("common.saving")}</span>
      ) : named ? (
        breakAfterSlash(rowText(item, t).lead as string)
      ) : (
        <RowWords item={item} />
      )}
      {named ? null : <Icon name="chevronRight" className="text-muted" />}
    </button>
  );
}

const boxId = "q";

// "Apakah maksudnya ...?": above its own places when they are listed, else a search for it, its name in
// the box as if typed there.
function DidYouMean({ suggestion }: { readonly suggestion: { readonly text: string; readonly listed: boolean } }) {
  const t = useText();
  const asked = t("card.placeSearch.didYouMean", { suggestion: suggestion.text });
  return suggestion.listed ? (
    <p className="font-semibold">{asked}</p>
  ) : (
    <Link
      to={`?q=${encodeURIComponent(suggestion.text)}`}
      replace
      preventScrollReset
      onClick={() => {
        (document.getElementById(boxId) as HTMLInputElement).value = suggestion.text;
      }}
      className="self-start font-semibold underline"
    >
      {asked}
    </Link>
  );
}

// A search on its way.
function useSearching(): boolean {
  const { state, formMethod, location } = useNavigation();
  return state === "loading" && formMethod !== "POST" && new URLSearchParams(location.search).has("q");
}

function Results({ card }: { readonly card: SearchCard }) {
  const t = useText();
  const { searchLost } = useDraftView();
  const searching = useSearching();
  // What a search found comes up from under the message box; with nothing found the box stays in view. Focus
  // stays in the box, or comes here when the link that asked is gone.
  const status = useRef<HTMLParagraphElement>(null);
  const asked = useRef(false);
  const found = (card.places?.total ?? 0) > 0;
  useEffect(() => {
    if (asked.current && !searching && !searchLost) {
      status.current?.scrollIntoView({ block: found ? "start" : "nearest" });
      if (document.activeElement === document.body) status.current?.focus({ preventScroll: true });
    }
    asked.current = searching;
  }, [searching, searchLost, found]);
  const loadingKey = card.kind === "placeSearch" ? "card.placeSearch.loading" : "card.regencyVillages.loading";
  if (searching)
    return (
      <div className="flex flex-col gap-2">
        <p className="text-meta text-muted">{t(loadingKey)}</p>
        {[0, 1, 2].map((slot) => (
          <div key={slot} className="min-h-target-main rounded-control border border-line bg-sunken" />
        ))}
      </div>
    );
  if (card.places === null) return null;
  const villages = card.places.items.filter((item) => item.level === "village");
  // One district's villages, under a heading that names the district, regency and province.
  const district = card.kind === "regencyVillages" && card.areaLevel === "district";
  // A regency's districts, then the regencies and districts a search found.
  const areas = [...(card.places.districts ?? []), ...card.places.items.filter((item) => item.level !== "village")];
  return (
    <div className="flex flex-col gap-3">
      <p ref={status} tabIndex={-1} className="text-meta tabular-nums">
        {searchStatus(card, t)}
      </p>
      {card.places.suggestion ? <DidYouMean suggestion={card.places.suggestion} /> : null}
      {card.places.readAs ? (
        <p className="text-meta text-muted">{t("card.placeSearch.readAs", { readAs: card.places.readAs })}</p>
      ) : null}
      {card.places.similar ? <p className="text-meta text-muted">{t("card.placeSearch.similar")}</p> : null}
      {areas.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {areas.map((item) => (
            <li key={item.code}>
              <Link to={`?area=${encodeURIComponent(item.code)}`} replace className={row}>
                <RowWords item={item} />
                <Icon name="chevronRight" className="text-muted" />
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      {villages.length > 0 ? (
        <TurnForm>
          <ul
            className={
              district
                ? "grid grid-cols-2 gap-2 lg:grid-cols-3"
                : card.kind === "regencyVillages"
                  ? "grid gap-2 @tiles:grid-cols-2"
                  : "flex flex-col gap-2"
            }
          >
            {villages.map((item) => (
              <li key={item.code} className="flex min-w-0">
                <VillageRow item={item} named={district} />
              </li>
            ))}
          </ul>
        </TurnForm>
      ) : null}
      <p className="text-meta text-muted">
        {t("card.placeSearch.dataDate", { dataDate: dateText(t, card.places.dataDate) })}
      </p>
    </div>
  );
}

// Place search and the villages of one area. Both are GET forms, so searching works with no script.
export function PlaceCard({ card }: { readonly card: SearchCard }) {
  const t = useText();
  const { envelope } = useDraftView();
  const problem = problemOf(envelope, "q");
  const unavailable = envelope?.error.code === "place.unavailable";
  const searching = useSearching();
  // A place the reporter named is searched for them: the card arrives as any other, keyboard closed.
  const typed = card.query !== null && !(card.kind === "placeSearch" && card.named === true);
  const searched = typed || unavailable || problem !== null;
  const area = card.kind === "regencyVillages";
  // The link to an area, and the one back out of it, are gone with the list they stood in.
  useFocusOnChange(searched ? null : headingIdOf(card), area ? card.areaCode : null);
  return (
    <CardShell
      card={card}
      title={area ? t("card.regencyVillages.title", { areaName: areaName(card, t) }) : t(card.titleKey, card.params)}
      prompt={area ? null : card.promptKey && t(card.promptKey, card.params)}
      focusId={searched ? boxId : null}
    >
      {area ? null : <LocateButton label={t("card.placeSearch.locate")} hint={t("card.placeSearch.locateHint")} />}
      <Form method="get" replace preventScrollReset className="flex min-w-0 flex-col gap-3">
        {area ? <input type="hidden" name="area" value={card.areaCode} /> : null}
        <Field
          id={boxId}
          label={t(area ? "card.regencyVillages.prompt" : "card.placeSearch.input")}
          hint={area ? null : t("card.placeSearch.hintMin")}
          // What was wrong with the word before is not said of the one asked for now.
          error={searching ? null : problemText(t, problem)}
          focus={searched}
        >
          {(control) => (
            <div className="flex flex-wrap gap-2">
              <Input
                {...control}
                // A new list starts from its own words: a regency's filter is not the search typed before it.
                key={area ? card.areaCode : "country"}
                type="search"
                enterKeyHint="search"
                autoComplete="off"
                defaultValue={card.query ?? ""}
                placeholder={area ? undefined : t("card.placeSearch.placeholder")}
                className="min-w-[min(100%,11rem)] flex-1"
              />
              <Button variant={area ? "primary" : "secondary"}>
                {t(area ? "card.regencyVillages.submit" : "card.placeSearch.submit")}
              </Button>
            </div>
          )}
        </Field>
      </Form>
      {unavailable ? <LifeLine /> : <Results card={card} />}
      {area ? (
        <Link to="?" replace state={ONE_STEP} className={buttonStyles({ variant: "quiet" })}>
          {t("card.regencyVillages.back")}
        </Link>
      ) : null}
    </CardShell>
  );
}
