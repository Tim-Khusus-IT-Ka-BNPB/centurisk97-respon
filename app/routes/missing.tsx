import { useEffect } from "react";
import { data, redirect, type ShouldRevalidateFunctionArgs } from "react-router";
import { MissingAside, MissingScreen } from "../components/organisms/MissingScreen";
import { Page } from "../components/organisms/Page";
import { pageMeta } from "../lib/meta";
import { actOnMissing, loadMissingPage } from "../lib/missingPage.server";
import type { MissingLoad } from "../lib/missingTypes";
import { isLost, LOST, withinTimeout } from "../lib/network";
import { languageOf } from "../lib/texts.server";
import { postedOf } from "../lib/turnForm";
import type { Route } from "./+types/missing";

export const headers = () => ({ "cache-control": "private, no-store", "x-robots-tag": "noindex" });

export const meta = (args: Route.MetaArgs) =>
  pageMeta(args, {
    title: "page.missing.title",
    description: "meta.missing.description",
    path: "/missing",
    index: false,
  });

export async function loader({ request, context }: Route.LoaderArgs) {
  return loadMissingPage(new URL(request.url), context.api, languageOf(request));
}

export async function action({ request, context }: Route.ActionArgs) {
  const acted = await actOnMissing(await request.formData(), context.api);
  if (acted.kind === "sent") return redirect("/missing?sent=1", 303);
  return data({ envelope: acted.envelope, typed: acted.typed }, { status: acted.status });
}

// A photo of 5 MB takes its time on a weak signal.
const SEND_TIMEOUT_MS = 60_000;

// With script a report that does not get through keeps the form as it is, and the page says so by the button.
export async function clientAction({ request, serverAction }: Route.ClientActionArgs) {
  const typed = postedOf(await request.clone().formData());
  const answer = await withinTimeout(serverAction(), SEND_TIMEOUT_MS);
  return isLost(answer) ? { envelope: null, typed, ...LOST } : answer;
}

// Nothing is read again for a report that did not get through: with no signal that would take the page away.
export const shouldRevalidate = ({ actionResult, defaultShouldRevalidate }: ShouldRevalidateFunctionArgs) =>
  isLost(actionResult) ? false : defaultShouldRevalidate;

// The form on screen, in the browser only: a search that does not come back leaves it there, with all typed in it.
let shown: Extract<MissingLoad, { kind: "form" }> | null = null;

export async function clientLoader({ request, serverLoader }: Route.ClientLoaderArgs): Promise<MissingLoad> {
  const kept = shown;
  if (kept === null) return serverLoader();
  // The service worker answers a lost read with an order to load the page whole, which is no answer here.
  const answer = await withinTimeout(serverLoader().catch(() => LOST));
  if (!isLost(answer)) return answer;
  const asked = new URL(request.url).searchParams;
  const query = asked.get("q");
  return {
    ...kept,
    query: query ?? "",
    search: { kind: query === null ? "start" : "unavailable" },
    // The report was taken, though the page after it did not come.
    sent: asked.has("sent"),
  };
}

export default function MissingRoute({ loaderData, actionData }: Route.ComponentProps) {
  useEffect(() => {
    shown = loaderData.kind === "form" ? loaderData : null;
    return () => {
      shown = null;
    };
  }, [loaderData]);
  return (
    <Page texts={loaderData.texts} banner={{ title: "missing.title", lead: "missing.lead" }} aside={<MissingAside />}>
      <MissingScreen
        load={loaderData}
        envelope={actionData?.envelope ?? null}
        typed={actionData?.typed}
        lost={isLost(actionData)}
      />
    </Page>
  );
}
