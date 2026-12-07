import { data, type ShouldRevalidateFunctionArgs } from "react-router";
import type { Education } from "../../src/contract/education";
import { HelpScreen } from "../components/organisms/HelpScreen";
import { HelpSearch } from "../components/organisms/HelpSearch";
import { Page } from "../components/organisms/Page";
import { backHere, helpEducation, openOf, queryOf } from "../lib/help";
import { useHelpTerm } from "../lib/helpTerm";
import { pageMeta, typedSearchHeaders } from "../lib/meta";
import { languageOf, PAGE_TEXTS, pickTexts } from "../lib/texts.server";
import type { Route } from "./+types/help";

// A search's address is never listed by search engines: the term is the visitor's own.
export const meta = (args: Route.MetaArgs) =>
  pageMeta(args, {
    title: "page.help.title",
    description: "meta.help.description",
    path: "/help",
    index: !args.data?.query,
  });

// The topics come from the imported file; help still opens when they cannot be read, answering 503 then,
// on the page and its data alike, so the phone's kept copy with its topics stays and is shown instead. A
// search with no script arrives here as a GET: the term is searched in the page's own words, never sent on
// or written down.
export async function loader({ request, context }: Route.LoaderArgs) {
  const url = new URL(request.url);
  const language = languageOf(request);
  const [response, key] = await Promise.all([
    context.api("GET", `/education?language=${language}`),
    context.api("GET", "/warnings/key"),
  ]);
  // Only what the search needs of Edukasi siaga, in the visitor's language: the advice is on /prepare.
  const education = response.ok ? helpEducation((await response.json()) as Education) : null;
  // Warnings to phones are offered only where this service can send them.
  const warnings = key.ok && ((await key.json()) as { publicKey: string | null }).publicKey !== null;
  return data(
    {
      texts: pickTexts(PAGE_TEXTS.help, null, language),
      education,
      query: queryOf(url.searchParams),
      open: openOf(url),
      warnings,
    },
    { status: education === null ? 503 : 200, headers: typedSearchHeaders(url.searchParams) },
  );
}

export const headers = ({ loaderHeaders }: Route.HeadersArgs) => loaderHeaders;

// A search with script is done in the browser on the page's own words and kept out of the address
// (lib/helpTerm), so no refresh carries it. While an address still holds one (a shared search arriving)
// nothing asks the server, and its leaving the address asks nothing either. A theme or language picked
// asks as any page does, so the words come in that language; so does the failed page's reload.
export function shouldRevalidate({
  currentUrl,
  nextUrl,
  formAction,
  defaultShouldRevalidate,
}: ShouldRevalidateFunctionArgs) {
  if (nextUrl.searchParams.has("q")) return false;
  const termOnly =
    formAction === undefined && currentUrl.href !== nextUrl.href && backHere(currentUrl) === backHere(nextUrl);
  return termOnly ? false : defaultShouldRevalidate;
}

export default function HelpRoute({ loaderData }: Route.ComponentProps) {
  const { texts, education, open, warnings } = loaderData;
  // A copy kept for no signal is searched the same way, in the browser.
  const [query, search] = useHelpTerm(loaderData.query);
  return (
    <Page
      texts={texts}
      wide
      banner={{ title: "help.title", lead: "help.lead", children: <HelpSearch query={query} onSearch={search} /> }}
    >
      <HelpScreen education={education} query={query} open={open} warnings={warnings} onClear={() => search("")} />
    </Page>
  );
}
