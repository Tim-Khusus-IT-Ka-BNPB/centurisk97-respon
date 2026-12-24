import { Page } from "../components/organisms/Page";
import { drawnNow } from "../components/organisms/SavedNotice";
import { TrackingScreen } from "../components/organisms/TrackingScreen";
import { pageMeta } from "../lib/meta";
import { languageOf, PAGE_TEXTS, pickTexts } from "../lib/texts.server";
import type { Route } from "./+types/tracking";

export const headers = () => ({ "cache-control": "private, no-store", "x-robots-tag": "noindex" });

export const meta = (args: Route.MetaArgs) =>
  pageMeta(args, {
    title: "page.tracking.title",
    description: "meta.tracking.description",
    path: "/track",
    index: false,
  });

export const loader = ({ request }: Route.LoaderArgs) => ({
  texts: pickTexts(PAGE_TEXTS.tracking, null, languageOf(request)),
  savedAt: drawnNow(),
});

export default function TrackingRoute({ loaderData }: Route.ComponentProps) {
  return (
    <Page texts={loaderData.texts} bleed>
      <TrackingScreen savedAt={loaderData.savedAt} />
    </Page>
  );
}
