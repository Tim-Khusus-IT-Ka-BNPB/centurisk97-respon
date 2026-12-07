import { redirect } from "react-router";
import type { OneTapStart } from "../../src/contract/emergency";
import { OneTapScreen } from "../components/organisms/OneTapScreen";
import { Page } from "../components/organisms/Page";
import { pageMeta } from "../lib/meta";
import { languageOf, PAGE_TEXTS, pickTexts } from "../lib/texts.server";
import type { Route } from "./+types/emergency";

export const headers = () => ({ "cache-control": "private, no-store", "x-robots-tag": "noindex" });

export const meta = (args: Route.MetaArgs) =>
  pageMeta(args, {
    title: "page.emergency.title",
    description: "meta.emergency.description",
    path: "/emergency",
    index: false,
  });

// One tap is for a reporter known on this phone; anyone else is led to the short conversation. Any
// other failure is the page that cannot open, so a copy kept for no signal is never taken for a
// reporter no longer known.
export async function loader({ request, context }: Route.LoaderArgs) {
  const response = await context.api("GET", "/emergencies/start");
  if (response.status === 401 || response.status === 404) return redirect("/report?emergency=1");
  if (!response.ok) throw response;
  return {
    start: (await response.json()) as OneTapStart,
    texts: pickTexts(PAGE_TEXTS.emergency, null, languageOf(request)),
  };
}

export default function EmergencyRoute({ loaderData }: Route.ComponentProps) {
  return (
    <Page texts={loaderData.texts} publicPage={false} callSheet>
      <OneTapScreen start={loaderData.start} />
    </Page>
  );
}
