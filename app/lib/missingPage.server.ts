import type { ApiCall } from "../../src/api/bridge";
import type { PlaceResults } from "../../src/contract/card";
import type { MeResponse } from "../../src/contract/draft";
import type { ErrorEnvelope } from "../../src/contract/errors";
import type { LanguageId } from "../../src/copy/languages";
import type { MissingLoad, MissingMine, MissingSearch, MissingVillage } from "./missingTypes";
import { PAGE_TEXTS, pickTexts } from "./texts.server";
import { type Posted, postedOf } from "./turnForm";

const villagesOf = (items: PlaceResults["items"]): MissingVillage[] =>
  items.flatMap((item) =>
    item.level === "village"
      ? [{ code: item.code, name: item.name, districtName: item.districtName ?? "", regencyName: item.regencyName }]
      : [],
  );

async function searchOf(query: string, api: ApiCall): Promise<MissingSearch> {
  if (query.length < 3) return { kind: "short" };
  const response = await api("GET", `/places/search?q=${encodeURIComponent(query)}`);
  if (!response.ok) return { kind: "unavailable" };
  const villages = villagesOf(((await response.json()) as PlaceResults).items);
  return villages.length === 0 ? { kind: "none" } : { kind: "results", villages };
}

// GET /missing: read on the server so it works with no script. A phone that has not said
// who reports is sent to say so first; then a village search, and the form under its results.
// The service failing is said as such: nobody is asked again who they are for it.
export async function loadMissingPage(url: URL, api: ApiCall, language: LanguageId): Promise<MissingLoad> {
  const texts = pickTexts(PAGE_TEXTS.missing, null, language);
  const [mine, me] = await Promise.all([api("GET", "/missing/mine"), api("GET", "/me")]);
  if (mine.status >= 500 || me.status >= 500) throw new Response(null, { status: 503 });
  const known = mine.ok && me.ok && ((await me.json()) as MeResponse).knownReporters.length > 0;
  if (!known) return { kind: "whoFirst", texts };
  const asked = url.searchParams.get("q");
  const query = (asked ?? "").trim().slice(0, 60);
  return {
    kind: "form",
    texts,
    query,
    search: asked === null ? { kind: "start" } : await searchOf(query, api),
    mine: (await mine.json()) as MissingMine[],
    sent: url.searchParams.has("sent"),
  };
}

export type MissingActed =
  | { readonly kind: "sent" }
  | {
      readonly kind: "refused";
      readonly status: number;
      readonly envelope: ErrorEnvelope;
      readonly typed: Posted;
    };

// POST /missing: the form as typed, its photo too, on to the service.
export async function actOnMissing(form: FormData, api: ApiCall): Promise<MissingActed> {
  const response = await api("POST", "/missing", form);
  if (response.ok) return { kind: "sent" };
  const answer = (await response.json()) as ErrorEnvelope;
  // No words weigh that much: it is the photo that is too large.
  const envelope =
    response.status === 413
      ? { ...answer, fields: [{ fieldId: "photo", copyKey: "fieldError.missing.photo", params: {} }] }
      : answer;
  return { kind: "refused", status: response.status, envelope, typed: postedOf(form) };
}
