import { useEffect, useRef } from "react";
import { data, redirect, type ShouldRevalidateFunctionArgs, useLocation } from "react-router";
import { languageFrom } from "../../src/copy/languages";
import { Page } from "../components/organisms/Page";
import { StartFrame, StartScreen } from "../components/organisms/StartScreen";
import { pageMeta } from "../lib/meta";
import { isLost, LOST, type Lost, withinTimeout } from "../lib/network";
import { actOnStart, isEmergency, knownOnlyBack, loadStartPage, posterVillageCode } from "../lib/startPage.server";
import type { StartActionData, StartAnswer, StartPageData } from "../lib/startTypes";
import { postedOf, postedValue } from "../lib/turnForm";
import type { Route } from "./+types/start";

export const headers = () => ({ "cache-control": "private, no-store" });

export const meta = (args: Route.MetaArgs) =>
  pageMeta(args, {
    title: new URLSearchParams(args.location.search).has("missing") ? "page.missing.title" : "page.report.title",
    description: "meta.report.description",
    path: "/report",
  });

export async function loader({ request, context }: Route.LoaderArgs) {
  return loadStartPage(new URL(request.url), context.api, languageFrom(request.headers.get("cookie")));
}

export async function action({ request, context }: Route.ActionArgs) {
  const url = new URL(request.url);
  const back = knownOnlyBack(url);
  const acted = await actOnStart(await request.formData(), context.api, isEmergency(url), posterVillageCode(url), back);
  // Who reports is known now, with no report started: back to the page that asked.
  const location = acted.kind === "redirect" ? back : null;
  if (acted.kind === "redirect") return redirect(location ?? acted.location, { status: 303, headers: acted.headers });
  return data(acted.data, { status: acted.status });
}

type Unsent = Lost & { readonly unsent: FormData };

// With script a step that takes over 15 s, or whose connection drops, keeps the page as it is.
export async function clientAction({
  request,
  serverAction,
}: Route.ClientActionArgs): Promise<StartActionData | Unsent> {
  const unsent = await request.clone().formData();
  const answer = await withinTimeout(serverAction());
  return isLost(answer) ? { unsent, ...LOST } : answer;
}

// Most steps only draw the form again. The numbers known here are read anew when they are drawn again, or when an open
// report this page did not know of stands in the way; not in between, where a dropped connection would take what was
// typed.
export function shouldRevalidate({
  actionResult,
  currentUrl,
  nextUrl,
  defaultShouldRevalidate,
}: ShouldRevalidateFunctionArgs) {
  // What was just told leaves the address, and nothing else changes.
  const told = new URL(currentUrl);
  told.searchParams.delete("discarded");
  if (told.search !== currentUrl.search && told.search === nextUrl.search) return false;
  if (!actionResult) return defaultShouldRevalidate;
  return !isLost(actionResult) && (actionResult.view === "list" || actionResult.view === "replaceConfirm");
}

// A step that did not go leaves the page at the step it was, with what was just typed. A page read again in place, for
// a language picked or a kept report that went by itself, stays at its step too: the router drops the answer there,
// under the same key, where a step, a link or Back brings another.
function useAnswer(page: StartPageData, answer: StartActionData | Unsent | undefined): StartAnswer | null {
  const { key } = useLocation();
  const last = useRef<{ readonly key: string; readonly drawn: StartAnswer | null }>({ key, drawn: null });
  const kept = last.current.key === key ? last.current.drawn : null;
  const drawn = isLost(answer) ? stayed(page, last.current.drawn, answer.unsent) : (answer ?? kept);
  useEffect(() => {
    last.current = { key, drawn };
  });
  return drawn;
}

function stayed(page: StartPageData, last: StartAnswer | null, unsent: FormData): StartAnswer {
  const posted = postedOf(unsent);
  const typed = (name: string) => postedValue(posted, name, null);
  return {
    view: last?.view ?? page.view,
    profileId: last?.profileId ?? page.profileId,
    editing: last?.editing ?? page.editing,
    readBack: last?.readBack ?? null,
    values: {
      role: typed("role"),
      name: typed("name"),
      number: typed("number"),
      officerRegency: typed("officerRegency"),
      officerPosition: typed("officerPosition"),
    },
    envelope: null,
    removed: null,
    removedSender: null,
    removeFailed: null,
    focusNumber: false,
    unsent,
  };
}

export default function StartRoute({ loaderData, actionData }: Route.ComponentProps) {
  const acted = useAnswer(loaderData, actionData);
  return (
    <Page texts={loaderData.texts} publicPage={false} callSheet report>
      <StartFrame page={loaderData} acted={acted}>
        <StartScreen page={loaderData} acted={acted} />
      </StartFrame>
    </Page>
  );
}
