import { data } from "react-router";
import type { ErrorEnvelope } from "../../src/contract/errors";
import type { Feed, Watch } from "../../src/contract/publicFeed";
import { FEED_PERIODS } from "../../src/domain/feedPeriod";
import { SELECTABLE_HAZARD_TYPES } from "../../src/domain/hazards";
import { feedQuery } from "../components/organisms/FeedFilters";
import { type FeedLoad, FeedScreen } from "../components/organisms/FeedScreen";
import { Page } from "../components/organisms/Page";
import { drawnNow } from "../components/organisms/SavedNotice";
import { type WatchLoad, WatchScreen } from "../components/organisms/WatchScreen";
import { pageMeta } from "../lib/meta";
import { languageOf, PAGE_TEXTS, pickTexts } from "../lib/texts.server";
import type { Route } from "./+types/feed";

export const headers = () => ({ "cache-control": "private, no-store" });

export const meta = (args: Route.MetaArgs) =>
  pageMeta(args, { title: "page.feed.title", description: "meta.feed.description", path: "/feed" });

// A read that failed answers 503, so the service worker keeps its good copy and shows that instead.
const statusOf = (kind: string) => (kind === "unavailable" ? 503 : 200);

// Read on the server, so the list shows with no script; an unknown filter shows every hazard.
export async function loader({ request, context }: Route.LoaderArgs) {
  const search = new URL(request.url).searchParams;
  const texts = pickTexts(PAGE_TEXTS.feed, null, languageOf(request));
  // The Peringatan view (DP-11): what is on watch rather than what happened.
  if (search.get("mode") === "peringatan") {
    const response = await context.api("GET", "/feed/watch");
    const watch: WatchLoad = response.ok
      ? { kind: "watch", watch: (await response.json()) as Watch }
      : { kind: "unavailable", envelope: (await response.json().catch(() => null)) as ErrorEnvelope | null };
    return data({ mode: "watch" as const, watch, texts, savedAt: drawnNow() }, { status: statusOf(watch.kind) });
  }
  const asked = search.get("hazard");
  const hazard = SELECTABLE_HAZARD_TYPES.find((id) => id === asked) ?? null;
  const period = FEED_PERIODS.find((id) => id === search.get("period")) ?? "all";
  const response = await context.api("GET", `/feed${feedQuery(hazard, period)}`);
  const load: FeedLoad = response.ok
    ? { kind: "feed", feed: (await response.json()) as Feed }
    : { kind: "unavailable", envelope: (await response.json().catch(() => null)) as ErrorEnvelope | null };
  return data(
    { mode: "events" as const, load, hazard, period, texts, savedAt: drawnNow() },
    { status: statusOf(load.kind) },
  );
}

// The same title band as every public page; Sigap's word follows the view.
export default function FeedRoute({ loaderData }: Route.ComponentProps) {
  const watch = loaderData.mode === "watch";
  return (
    <Page
      texts={loaderData.texts}
      wide
      banner={{
        title: "feed.title",
        lead: watch ? "watch.lead" : "feed.lead",
        sigap: watch ? { scene: "warning", copy: "sigap.watch" } : { scene: "info", copy: "sigap.feed" },
      }}
    >
      {loaderData.mode === "watch" ? (
        <WatchScreen load={loaderData.watch} savedAt={loaderData.savedAt} />
      ) : (
        <FeedScreen
          load={loaderData.load}
          hazard={loaderData.hazard}
          period={loaderData.period}
          savedAt={loaderData.savedAt}
        />
      )}
    </Page>
  );
}
