import { useEffect, useRef } from "react";
import { data, redirect, type ShouldRevalidateFunctionArgs, useLocation } from "react-router";
import { languageFrom } from "../../src/copy/languages";
import { DraftScreen, RefusedScreen } from "../components/organisms/DraftScreen";
import { Page } from "../components/organisms/Page";
import { actOnDraft, loadDraftPage } from "../lib/draftPage.server";
import type { DraftAnswer, DraftPageData } from "../lib/draftTypes";
import { type PageMetaKeys, pageMeta } from "../lib/meta";
import { isLost, LOST, withinTimeout } from "../lib/network";
import { postedOf } from "../lib/turnForm";
import type { Route } from "./+types/draft";

export const headers = () => ({ "cache-control": "private, no-store" });

// Once sent, the thanks, the question about the app and the ticket all say so. A draft that could only not be read just
// now is still being filled.
function titleOf(page: DraftPageData | undefined): Pick<PageMetaKeys, "title" | "name"> {
  if (page?.kind === "draft" && page.draft.card.kind === "sent") return { title: "page.sent.title" };
  if (page?.kind !== "refused" || page.transient) return { title: "page.draft.title" };
  return page.envelope.error.code === "draft.expired"
    ? { title: "page.home.title", name: "card.expired.title" }
    : { title: "page.draftMissing.title" };
}

export const meta = (args: Route.MetaArgs) =>
  pageMeta(args, {
    ...titleOf(args.data),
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
  const language = languageFrom(request.headers.get("cookie"));
  const acted = await actOnDraft(params.draftId, await request.formData(), context.api, language);
  if (acted.kind === "redirect") return redirect(acted.location, { status: 303, headers: acted.headers });
  return data(acted.data, { status: acted.status });
}

// With script a turn that takes over 15 s, or whose connection drops, keeps the page as it is.
export async function clientAction({ request, serverAction }: Route.ClientActionArgs): Promise<DraftAnswer> {
  const unsent = await request.clone().formData();
  const answer = await withinTimeout(serverAction());
  return isLost(answer) ? { envelope: null, posted: postedOf(unsent), unsent, ...LOST } : answer;
}

// The last draft this tab drew, so a search that does not come back keeps the conversation on screen.
// Browser only, and only the draft in view: the server keeps nothing between requests.
const lastGood = new Map<string, Extract<DraftPageData, { kind: "draft" }>>();
function keep(page: Extract<DraftPageData, { kind: "draft" }>) {
  lastGood.clear();
  lastGood.set(page.draft.draftId, page);
}

// With script a search or an area pick races the page's 15 s wait. Lost, or met with a passing refusal
// (the service failing, too many reads), the conversation on screen stays with its line in the card and
// the typed words; only a gone draft or a lost sign-in replaces the page.
export async function clientLoader({ params, request, serverLoader }: Route.ClientLoaderArgs) {
  const answer = await withinTimeout(serverLoader());
  const kept = lastGood.get(params.draftId);
  const passing = isLost(answer) || (answer.kind === "refused" && answer.transient);
  if (passing && kept !== undefined) {
    const card = kept.draft.card;
    // An area pick carries no words: the box keeps the ones it had.
    const query = new URL(request.url).searchParams.get("q");
    const typed =
      card.kind === "placeSearch" || card.kind === "regencyVillages" ? { ...card, query: query ?? card.query } : card;
    return { ...kept, draft: { ...kept.draft, card: typed }, envelope: null, searching: true, searchLost: true };
  }
  if (isLost(answer)) throw new Response(null, { status: 503 });
  if (answer.kind === "draft") keep(answer);
  return answer;
}

// A lost turn keeps this render's turn key, so the retry by hand replays instead of counting twice.
export function shouldRevalidate({ actionResult, defaultShouldRevalidate }: ShouldRevalidateFunctionArgs) {
  return isLost(actionResult) ? false : defaultShouldRevalidate;
}

// What did not go, its photo too, waits for "Kirim lagi" while the page is read again in place, for a language picked or
// a kept report that went by itself: the router drops the answer there. One that got through after all waits no more.
function useAnswer(page: DraftPageData, answer: DraftAnswer | undefined): DraftAnswer | null {
  const { key } = useLocation();
  const lost = useRef<{ readonly key: string; readonly answer: DraftAnswer } | null>(null);
  const kept = lost.current?.key === key ? lost.current.answer : null;
  const still = page.kind === "draft" && kept?.posted.revision?.[0] === String(page.draft.revision);
  const drawn = answer ?? (still ? kept : null);
  useEffect(() => {
    lost.current = isLost(drawn) ? { key, answer: drawn } : null;
  });
  return drawn;
}

export default function DraftRoute({ loaderData, actionData }: Route.ComponentProps) {
  // The page drawn from the server is the first good one a later search may fall back to; an effect,
  // so it is kept in the browser only.
  useEffect(() => {
    if (loaderData.kind === "draft" && !loaderData.searchLost && !lastGood.has(loaderData.draft.draftId))
      keep(loaderData);
  }, [loaderData]);
  const acted = useAnswer(loaderData, actionData);
  if (loaderData.kind === "refused")
    return (
      <Page texts={loaderData.texts} publicPage={false} callSheet>
        <RefusedScreen envelope={loaderData.envelope} transient={loaderData.transient} />
      </Page>
    );
  return <DraftScreen page={loaderData} acted={acted} />;
}
