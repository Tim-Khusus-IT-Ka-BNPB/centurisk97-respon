import { useEffect, useState } from "react";
import { HelpSearch } from "../components/molecules/HelpSearch";
import { HelpScreen } from "../components/organisms/HelpScreen";
import { Page } from "../components/templates/Page";
import { type Education, openOf, queryOf } from "../lib/help";
import { pageMeta } from "../lib/meta";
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

// The topics come from the imported file; help still opens when they cannot be read. The search term
// stays in the address: it is searched here, in the page's own words, never sent on or written down.
export async function loader({ request, context }: Route.LoaderArgs) {
  const url = new URL(request.url);
  const [response, key] = await Promise.all([context.api("GET", "/education"), context.api("GET", "/warnings/key")]);
  const education = response.ok ? ((await response.json()) as Education) : null;
  // Warnings to phones are offered only where this service can send them.
  const warnings = key.ok && ((await key.json()) as { publicKey: string | null }).publicKey !== null;
  return {
    texts: pickTexts(PAGE_TEXTS.help, null, languageOf(request)),
    education,
    query: queryOf(url),
    open: openOf(url),
    warnings,
  };
}

export default function HelpRoute({ loaderData }: Route.ComponentProps) {
  const { texts, education, query, open, warnings } = loaderData;
  const [offline, setOffline] = useState(false);
  // The copy kept for no signal answers a search's address with the whole page: say so.
  useEffect(() => {
    if (query === null && new URL(location.href).searchParams.get("q")?.trim()) setOffline(true);
  }, [query]);
  return (
    <Page
      texts={texts}
      wide
      banner={{
        title: "help.title",
        lead: "help.lead",
        children: <HelpSearch query={query} onSignal={(reached) => setOffline(!reached)} />,
      }}
    >
      <HelpScreen education={education} query={query} open={open} offline={offline} warnings={warnings} />
    </Page>
  );
}
