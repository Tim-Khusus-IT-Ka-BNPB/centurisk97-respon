import { data, redirect, type ShouldRevalidateFunctionArgs, useRouteLoaderData } from "react-router";
import { RefusedScreen } from "../components/organisms/DraftScreen";
import { OwnReportScreen } from "../components/organisms/OwnReportScreen";
import { Page } from "../components/organisms/Page";
import { pageMeta } from "../lib/meta";
import { isLost, LOST, withinTimeout } from "../lib/network";
import { actOnOwnReport, loadOwnReport } from "../lib/ownReportPage.server";
import { languageOf } from "../lib/texts.server";
import type { Route } from "./+types/ownReport";

export const headers = () => ({ "cache-control": "private, no-store", "x-robots-tag": "noindex" });

export const meta = (args: Route.MetaArgs) =>
  pageMeta(args, {
    title: "page.ownReport.title",
    description: "meta.ownReport.description",
    path: "/",
    index: false,
  });

export async function loader({ params, request, context }: Route.LoaderArgs) {
  const load = await loadOwnReport(params.ticketNumber, context.api, languageOf(request));
  return data(load, { status: load.kind === "refused" ? load.status : 200 });
}

export async function action({ params, request, context }: Route.ActionArgs) {
  const form = await request.formData();
  const acted = await actOnOwnReport(params.ticketNumber, form, context.api);
  if (acted.kind === "redirect") return redirect(acted.location, 303);
  if (acted.kind === "done") return null;
  return data({ action: String(form.get("action")), envelope: acted.envelope }, { status: acted.status });
}

// With script an act that gets no answer keeps the page, which says so over its button.
export async function clientAction({ request, serverAction }: Route.ClientActionArgs) {
  const form = await request.clone().formData();
  const answer = await withinTimeout(serverAction());
  return isLost(answer) ? { action: String(form.get("action")), envelope: null, ...LOST } : answer;
}

// News marked as read keeps its marks on the page it was read on; an act that got no answer changed nothing here.
export const shouldRevalidate = ({ formData, actionResult, defaultShouldRevalidate }: ShouldRevalidateFunctionArgs) =>
  formData?.get("action") === "newsRead" || isLost(actionResult) ? false : defaultShouldRevalidate;

export default function OwnReportRoute({ loaderData, actionData }: Route.ComponentProps) {
  const root = useRouteLoaderData<{ origin: string }>("root");
  return (
    <Page texts={loaderData.texts} bleed={loaderData.kind === "report"}>
      {loaderData.kind === "report" ? (
        <OwnReportScreen report={loaderData.report} origin={root?.origin ?? ""} refusal={actionData ?? null} />
      ) : (
        <RefusedScreen
          envelope={loaderData.envelope}
          transient={loaderData.status >= 500 || loaderData.status === 429}
        />
      )}
    </Page>
  );
}
