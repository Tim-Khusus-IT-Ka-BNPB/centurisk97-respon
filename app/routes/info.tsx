import { data, redirect } from "react-router";
import type { PlaceResults } from "../../src/contract/card";
import type { ErrorEnvelope } from "../../src/contract/errors";
import type { OutlookView } from "../../src/contract/outlook";
import { type InfoLoad, InfoScreen, type Located, type Regency } from "../components/organisms/InfoScreen";
import { Page } from "../components/organisms/Page";
import { drawnNow } from "../components/organisms/SavedNotice";
import { loadNation } from "../lib/maps.server";
import { pageMeta, typedSearchHeaders } from "../lib/meta";
import { languageOf, PAGE_TEXTS, pickTexts } from "../lib/texts.server";
import type { Route } from "./+types/info";

export const meta = (args: Route.MetaArgs) =>
  pageMeta(args, { title: "page.info.title", description: "meta.info.description", path: "/info" });

const REGENCY = /^\d{2}\.\d{2}$/;

export const headers = ({ loaderHeaders }: Route.HeadersArgs) => loaderHeaders;

// "Kab. Bogor" beside "Kota Bogor": a city's code ends in 71 or more. Kotabaru and Kotawaringin are regencies.
const nameOf = (code: string, name: string) =>
  code.slice(3) >= "71" || name.startsWith("Kab. ") ? name : `Kab. ${name}`;

// Each place found stands for its regency, once. When regencies bear the name, only those; else each with the
// district or village that matched, as the search lists them: districts first.
const regenciesOf = (items: PlaceResults["items"]): Regency[] => {
  const named = items.filter((item) => item.level === "regency");
  const regencies = new Map<string, Regency>();
  for (const { level, code: placeCode, name, regencyName, provinceName } of named.length > 0 ? named : items) {
    const code = placeCode.slice(0, 5);
    if (regencies.has(code)) continue;
    const via = level === "regency" ? null : { level, name };
    regencies.set(code, { code, name: nameOf(code, regencyName), provinceName, via });
  }
  return [...regencies.values()];
};

// Read on the server, so it opens with no script: a search, or a regency's outlook.
export async function loader({ request, context }: Route.LoaderArgs) {
  const search = new URL(request.url).searchParams;
  const regency = search.get("regency") ?? "";
  const query = (search.get("q") ?? "").trim();
  const texts = pickTexts(PAGE_TEXTS.info, null, languageOf(request));
  let load: InfoLoad = { kind: "start", query };
  if (REGENCY.test(regency)) {
    const response = await context.api("GET", `/outlook?regency=${regency}`);
    load = response.ok
      ? { kind: "outlook", code: regency, outlook: (await response.json()) as OutlookView }
      : { kind: response.status === 404 ? "none" : "unavailable", query };
  } else if (query.length >= 3) {
    const response = await context.api("GET", `/places/search?q=${encodeURIComponent(query)}`);
    // Too many searches from this network says when to try again; any other failure, that the search
    // cannot be reached now.
    if (response.ok) {
      const found = (await response.json()) as PlaceResults;
      const regencies = regenciesOf(found.items);
      // One regency of the name as typed is the one meant, and opens at once.
      if (regencies.length === 1 && regencies[0]?.via === null && !found.similar && !found.suggestion?.listed)
        throw redirect(`/info?regency=${regencies[0].code}`, { status: 303, headers: typedSearchHeaders(search) });
      load = { kind: "results", query, regencies };
    } else
      load =
        response.status === 429
          ? { kind: "limit", query, envelope: (await response.json()) as ErrorEnvelope }
          : { kind: "unreachable", query };
  } else if (query.length > 0) load = { kind: "short", query };
  // A read that failed answers 503, so the service worker keeps its good copy and shows that instead.
  const failed = load.kind === "unavailable" || load.kind === "unreachable" || load.kind === "limit";
  // The country's map stands beside the search; a regency's page draws its own land.
  const nation = load.kind === "outlook" ? null : await loadNation(context.api);
  return data(
    { load, nation, texts, savedAt: drawnNow() },
    { status: failed ? 503 : 200, headers: typedSearchHeaders(search) },
  );
}

// POST /info: the phone's reading, as its regency's three days. The reading is read and dropped.
export async function action({ request, context }: Route.ActionArgs): Promise<{ readonly located: Located }> {
  const form = await request.formData();
  const number = (name: string) => Number(form.get(name));
  const response = await context.api("POST", "/places/at", {
    lat: number("lat"),
    lon: number("lon"),
    accuracyM: number("accuracy"),
  });
  if (response.ok) {
    const { regency } = (await response.json()) as { readonly regency: { readonly code: string } };
    throw redirect(`/info?regency=${regency.code}`, 303);
  }
  return { located: response.status === 404 || response.status === 400 ? "none" : "unavailable" };
}

export default function InfoRoute({ loaderData: { load, nation, texts, savedAt }, actionData }: Route.ComponentProps) {
  return (
    <Page texts={texts} bleed>
      <InfoScreen load={load} nation={nation} located={actionData?.located ?? null} savedAt={savedAt} />
    </Page>
  );
}
