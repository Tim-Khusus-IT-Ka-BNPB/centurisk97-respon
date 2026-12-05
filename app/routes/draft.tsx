import { data, redirect, type ShouldRevalidateFunctionArgs } from "react-router";
import { languageFrom } from "../../src/copy/languages";
import { DraftScreen, RefusedScreen } from "../components/organisms/DraftScreen";
import { Page } from "../components/templates/Page";
import { actOnDraft, loadDraftPage } from "../lib/draftPage.server";
import type { DraftActionData, DraftPageData } from "../lib/draftTypes";
import { pageMeta } from "../lib/meta";
import { isLost, LOST, withinTimeout } from "../lib/network";
import { postedOf } from "../lib/turnForm";
import type { Route } from "./+types/draft";

export const headers = () => ({ "cache-control": "private, no-store" });

export const meta = (args: Route.MetaArgs) =>
  pageMeta(args, {
    title: "page.draft.title",
    description: "meta.draft.description",
    path: "/report",
    index: false,
  });

export async function loader({ params, request, context }: Route.LoaderArgs) {
  const page = await loadDraftPage(
    params.draftId,
    new URL(request.url),
    context.api,
    () => crypto.randomUUID(),
    languageFrom(request.headers.get("cookie")),
  );
  const card = page.data.kind === "draft" ? page.data.draft.card : null;
  // News that is sent or dropped is told on its report's own page.
  if (card?.kind === "followUpEnded") throw redirect(`/reports/${card.ticketNumber}?saved=${card.outcome}`, 303);
  return data(page.data, { status: page.status });
}

export async function action({ params, request, context }: Route.ActionArgs) {
  const acted = await actOnDraft(params.draftId, await request.formData(), context.api);
  if (acted.kind === "redirect") return redirect(acted.location, { status: 303, headers: acted.headers });
  return data(acted.data, { status: acted.status });
}

// With script a turn that takes over 15 s, or whose connection drops, keeps the page as it is.
export async function clientAction({ request, serverAction }: Route.ClientActionArgs): Promise<DraftActionData> {
  const posted = postedOf(await request.clone().formData());
  const answer = await withinTimeout(serverAction());
  return isLost(answer) ? { envelope: null, posted, ...LOST } : answer;
}

// The last draft each page drew, so a search that does not come back keeps the conversation on screen.
const lastGood = new Map<string, Extract<DraftPageData, { kind: "draft" }>>();

// With script a search or an area pick races the page's 15 s wait. Lost, or met with a passing refusal
// (the service failing, too many reads), the conversation on screen stays with its line in the card and
// the typed words; only a gone draft or a lost sign-in replaces the page.
export async function clientLoader({ params, request, serverLoader }: Route.ClientLoaderArgs) {
  const answer = await withinTimeout(serverLoader());
  const kept = lastGood.get(params.draftId);
  const passing = isLost(answer) || (answer.kind === "refused" && answer.transient);
  if (passing && kept !== undefined) {
    const query = new URL(request.url).searchParams.get("q");
    const card = kept.draft.card;
    const typed = card.kind === "placeSearch" || card.kind === "regencyVillages" ? { ...card, query } : card;
    return { ...kept, draft: { ...kept.draft, card: typed }, envelope: null, searching: true, searchLost: true };
  }
  if (isLost(answer)) throw new Response(null, { status: 503 });
  if (answer.kind === "draft") lastGood.set(params.draftId, answer);
  return answer;
}

// A lost turn keeps this render's turn key, so the retry by hand replays instead of counting twice.
export function shouldRevalidate({ actionResult, defaultShouldRevalidate }: ShouldRevalidateFunctionArgs) {
  return isLost(actionResult) ? false : defaultShouldRevalidate;
}

export default function DraftRoute({ loaderData, actionData }: Route.ComponentProps) {
  // The page drawn from the server is the first good one a later search may fall back to.
  if (loaderData.kind === "draft" && !loaderData.searchLost && !lastGood.has(loaderData.draft.draftId))
    lastGood.set(loaderData.draft.draftId, loaderData);
  if (loaderData.kind === "refused")
    return (
      <Page texts={loaderData.texts} publicPage={false} callSheet>
        <RefusedScreen envelope={loaderData.envelope} />
      </Page>
    );
  return <DraftScreen page={loaderData} acted={actionData ?? null} />;
}
