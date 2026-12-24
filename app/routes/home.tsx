import { data } from "react-router";
import { HomeHero } from "../components/organisms/HomeHero";
import { HomeScreen } from "../components/organisms/HomeScreen";
import { Page } from "../components/organisms/Page";
import { loadNation } from "../lib/maps.server";
import { pageMeta } from "../lib/meta";
import { loadNewest } from "../lib/newest.server";
import { loadOwnReports, ownReportsStatus } from "../lib/ownReports.server";
import { languageOf, PAGE_TEXTS, pickTexts } from "../lib/texts.server";
import type { Route } from "./+types/home";

export const headers = () => ({ "cache-control": "private, no-store" });

export const meta = (args: Route.MetaArgs) =>
  pageMeta(args, { title: "page.home.title", description: "meta.home.description", path: "/" });

// Read on the server, so the page is whole with no script: Laporan saya's summary, from the same reads as its own
// page, the forecast over the country, and the newest events.
export async function loader({ request, context }: Route.LoaderArgs) {
  const [own, nation, newest] = await Promise.all([
    loadOwnReports(context.api),
    loadNation(context.api),
    loadNewest(context.api),
  ]);
  return data(
    { ...own, nation, newest, texts: pickTexts(PAGE_TEXTS.home, null, languageOf(request)) },
    { status: ownReportsStatus(own) },
  );
}

export default function HomeRoute({ loaderData: { me, missing, nation, newest, texts } }: Route.ComponentProps) {
  return (
    <Page texts={texts} wide hero={<HomeHero nation={nation} />}>
      <HomeScreen me={me} missing={missing} regency={nation?.also} newest={newest} />
    </Page>
  );
}
