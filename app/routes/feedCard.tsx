import { buttonStyles, Icon } from "@centurisk97/platform/kit";
import { useEffect } from "react";
import { data, Link, redirect, type ShouldRevalidateFunctionArgs } from "react-router";
import type { Comments } from "../../src/contract/comments";
import type { MeResponse } from "../../src/contract/draft";
import type { ErrorEnvelope } from "../../src/contract/errors";
import type { FeedEntry } from "../../src/contract/publicFeed";
import { AtlasStage } from "../components/organisms/AtlasStage";
import { CardComments } from "../components/organisms/CardComments";
import { EntriesMap, FeedCard, Unavailable } from "../components/organisms/FeedScreen";
import { Page } from "../components/organisms/Page";
import { pageMeta } from "../lib/meta";
import { isLost, LOST, withinTimeout } from "../lib/network";
import { useText } from "../lib/text";
import { languageOf, PAGE_TEXTS, pickTexts } from "../lib/texts.server";
import type { Route } from "./+types/feedCard";

export const headers = () => ({ "cache-control": "private, no-store" });

export const meta = (args: Route.MetaArgs) =>
  pageMeta(args, {
    title: "page.feedCard.title",
    description: "meta.feedCard.description",
    path: `/feed/${args.params.cardId}`,
    index: false,
  });

// What was just posted, as the address says after it.
const doneOf = (search: URLSearchParams) =>
  search.has("sent") ? ("sent" as const) : search.has("reported") ? ("reported" as const) : null;

// One card of the Alun-alun with the residents' news on it (row 30), read on the server. A card no
// longer shown answers 404; one that could not be read now says so and offers to try again.
export async function loader({ request, params, context }: Route.LoaderArgs) {
  const texts = pickTexts(PAGE_TEXTS.feedCard, null, languageOf(request));
  const done = doneOf(new URL(request.url).searchParams);
  const card = encodeURIComponent(params.cardId);
  const [found, comments, me] = await Promise.all([
    context.api("GET", `/feed/cards/${card}`),
    context.api("GET", `/feed/cards/${card}/comments`),
    context.api("GET", "/me"),
  ]);
  if (found.status === 404 || found.status === 400) return data({ kind: "gone" as const, texts }, { status: 404 });
  if (!found.ok || !comments.ok) {
    const failed = found.ok ? comments : found;
    const envelope = (await failed.json().catch(() => null)) as ErrorEnvelope | null;
    return data({ kind: "unavailable" as const, envelope, texts }, { status: failed.status });
  }
  const entry = (await found.json()) as FeedEntry;
  const known = me.ok ? ((await me.json()) as MeResponse).knownReporters.length > 0 : false;
  return { kind: "card" as const, entry, comments: ((await comments.json()) as Comments).comments, known, done, texts };
}

type Loaded = Awaited<ReturnType<Route.ClientLoaderArgs["serverLoader"]>>;
type Shown = Extract<Loaded, { kind: "card" }>;
// The event on screen, in the browser only: a post that was taken keeps it, though the page after it does not come.
let shown: Shown | null = null;

export async function clientLoader({
  request,
  serverLoader,
}: Route.ClientLoaderArgs): Promise<Loaded | (Shown & { readonly unread: true })> {
  const kept = shown;
  const done = doneOf(new URL(request.url).searchParams);
  if (kept === null || done === null) return serverLoader();
  // The service worker answers a lost read with an order to load the page whole, which is no answer here.
  const answer = await withinTimeout(serverLoader().catch(() => LOST));
  return isLost(answer) || answer.kind === "unavailable" ? { ...kept, done, unread: true } : answer;
}

// The comment a post reports, or null and the words of one written.
const postOf = (form: FormData) =>
  form.get("intent") === "comment"
    ? { commentId: null, typed: String(form.get("text") ?? "") }
    : { commentId: String(form.get("commentId") ?? ""), typed: "" };

// A comment written, or one reported; either is answered on the page after.
export async function action({ request, params, context }: Route.ActionArgs) {
  const posted = postOf(await request.formData());
  const card = encodeURIComponent(params.cardId);
  const response =
    posted.commentId === null
      ? await context.api("POST", `/feed/cards/${card}/comments`, { text: posted.typed })
      : await context.api("POST", `/feed/comments/${encodeURIComponent(posted.commentId)}/report`);
  if (response.ok) return redirect(`/feed/${card}?${posted.commentId === null ? "sent" : "reported"}=1#news`, 303);
  const envelope = (await response.json().catch(() => null)) as ErrorEnvelope | null;
  return data({ ...posted, envelope }, { status: response.status });
}

// With script a post that takes over 15 s, or whose connection drops, keeps the page and the typed words.
export async function clientAction({ request, serverAction }: Route.ClientActionArgs) {
  const posted = postOf(await request.clone().formData());
  const answer = await withinTimeout(serverAction());
  return isLost(answer) ? { ...posted, envelope: null, ...LOST } : answer;
}

// A lost post reads nothing again: that read would be lost too, and the page with it.
export function shouldRevalidate({ actionResult, defaultShouldRevalidate }: ShouldRevalidateFunctionArgs) {
  return isLost(actionResult) ? false : defaultShouldRevalidate;
}

function Gone() {
  const t = useText();
  return (
    <section className="flex flex-col items-start gap-4 py-4">
      <h2 className="text-balance text-heading">{t("feed.card.gone")}</h2>
      <Link to="/feed" className={buttonStyles({ variant: "secondary" })}>
        {t("feed.card.back")}
      </Link>
    </section>
  );
}

// One event, or why it cannot be shown, on the same stage as the list it came from: its village by name, and where
// it is on the map.
function Card({ loaderData, actionData, params }: Pick<Route.ComponentProps, "loaderData" | "actionData" | "params">) {
  const t = useText();
  if (loaderData.kind !== "card")
    return (
      <AtlasStage title={t("feed.comments.title")} lead={t("feed.card.lead")} map={<EntriesMap entries={[]} />}>
        {loaderData.kind === "gone" ? (
          <Gone />
        ) : (
          <Unavailable envelope={loaderData.envelope} retry={`/feed/${encodeURIComponent(params.cardId)}`} />
        )}
      </AtlasStage>
    );
  const { entry } = loaderData;
  return (
    <AtlasStage
      title={entry.place.villageName}
      lead={`${entry.place.regencyName}, ${entry.place.provinceName}`}
      map={<EntriesMap entries={[entry]} />}
    >
      <Link to="/feed" className={buttonStyles({ variant: "link", size: "min", className: "-ms-2 self-start" })}>
        <Icon name="arrowLeft" className="size-4" />
        {t("feed.card.back")}
      </Link>
      <ul className="-mt-4">
        <FeedCard entry={entry} follow={null} commentsLink={false} />
      </ul>
      <CardComments
        comments={loaderData.comments}
        mayComment={loaderData.known}
        refused={actionData ?? null}
        done={actionData ? null : loaderData.done}
        unread={"unread" in loaderData}
      />
    </AtlasStage>
  );
}

export default function FeedCardRoute({ loaderData, actionData, params }: Route.ComponentProps) {
  useEffect(() => {
    shown = loaderData.kind === "card" ? loaderData : null;
    return () => {
      shown = null;
    };
  }, [loaderData]);
  return (
    <Page texts={loaderData.texts} bleed>
      <Card loaderData={loaderData} actionData={actionData} params={params} />
    </Page>
  );
}
