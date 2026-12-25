import { data, redirect, type ShouldRevalidateFunctionArgs } from "react-router";
import { Page } from "../components/organisms/Page";
import { ReportsScreen } from "../components/organisms/ReportsScreen";
import { drawnNow } from "../components/organisms/SavedNotice";
import { pageMeta } from "../lib/meta";
import { isLost, LOST, withinTimeout } from "../lib/network";
import { loadOwnReports, ownReportsStatus, trackingToken } from "../lib/ownReports.server";
import { languageOf, PAGE_TEXTS, pickTexts } from "../lib/texts.server";
import type { Route } from "./+types/reports";

// This device's reports: kept by its own service worker only, never by a shared cache, never listed.
export const headers = () => ({ "cache-control": "private, no-store", "x-robots-tag": "noindex" });

export const meta = (args: Route.MetaArgs) =>
  pageMeta(args, {
    title: "page.reports.title",
    description: "meta.reports.description",
    path: "/reports",
    index: false,
  });

export async function loader({ request, context }: Route.LoaderArgs) {
  const own = await loadOwnReports(context.api);
  return data(
    { ...own, savedAt: drawnNow(), texts: pickTexts(PAGE_TEXTS.reports, null, languageOf(request)) },
    { status: ownReportsStatus(own) },
  );
}

// A tracking link from another device opens its report; anything else is drawn again with the error.
export async function action({ request }: Route.ActionArgs) {
  const pasted = String((await request.formData()).get("link") ?? "");
  const token = trackingToken(pasted);
  if (token !== null) return redirect(`/track#t=${token}`, 303);
  return data({ pasted }, { status: 400 });
}

// With script a link that got no answer stays in its field, which says so.
export async function clientAction({ request, serverAction }: Route.ClientActionArgs) {
  const form = await request.clone().formData();
  const answer = await withinTimeout(serverAction());
  return isLost(answer) ? { pasted: String(form.get("link")), ...LOST } : answer;
}

// A link that opened nothing changed nothing here.
export const shouldRevalidate = ({ actionResult, defaultShouldRevalidate }: ShouldRevalidateFunctionArgs) =>
  actionResult ? false : defaultShouldRevalidate;

export default function ReportsRoute({ loaderData, actionData }: Route.ComponentProps) {
  return (
    <Page texts={loaderData.texts} wide banner={{ title: "reports.title", lead: "reports.lead" }}>
      <ReportsScreen
        me={loaderData.me}
        missing={loaderData.missing}
        savedAt={loaderData.savedAt}
        pasted={actionData ?? null}
      />
    </Page>
  );
}
