import { data } from "react-router";
import { HomeHero } from "../components/organisms/HomeHero";
import { HomeScreen } from "../components/organisms/HomeScreen";
import { Page } from "../components/templates/Page";
import { pageMeta } from "../lib/meta";
import { loadOwnReports, ownReportsStatus } from "../lib/ownReports.server";
import { languageOf, PAGE_TEXTS, pickTexts } from "../lib/texts.server";
import type { Route } from "./+types/home";

export const headers = () => ({ "cache-control": "private, no-store" });

export const meta = (args: Route.MetaArgs) =>
  pageMeta(args, { title: "page.home.title", description: "meta.home.description", path: "/" });

// Laporan saya's summary is read on the server, from the same reads as its own page.
export async function loader({ request, context }: Route.LoaderArgs) {
  const own = await loadOwnReports(context.api);
  return data(
    { ...own, texts: pickTexts(PAGE_TEXTS.home, null, languageOf(request)) },
    { status: ownReportsStatus(own) },
  );
}

export default function HomeRoute({ loaderData: { me, missing, texts } }: Route.ComponentProps) {
  const sent = Boolean(me?.reports.length) || Boolean(missing?.length);
  return (
    <Page texts={texts} wide hero={<HomeHero sent={sent} />}>
      <HomeScreen me={me} missing={missing} />
    </Page>
  );
}
