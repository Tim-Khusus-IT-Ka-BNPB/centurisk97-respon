import { Icon } from "@centurisk97/platform/kit";
import { data, Link } from "react-router";
import { Page } from "../components/organisms/Page";
import { pageMeta } from "../lib/meta";
import { useText } from "../lib/text";
import { languageOf, PAGE_TEXTS, pickTexts } from "../lib/texts.server";
import type { Route } from "./+types/notFound";

export const meta = (args: Route.MetaArgs) =>
  pageMeta(args, {
    title: "page.notFound.title",
    description: "meta.notFound.description",
    path: "/",
    index: false,
  });

// Any address the app does not serve answers 404 with a way back.
export const loader = ({ request }: Route.LoaderArgs) =>
  data({ texts: pickTexts(PAGE_TEXTS.notFound, null, languageOf(request)) }, { status: 404 });

const WAYS = [
  { to: "/", label: "notFound.home" },
  { to: "/help", label: "help.title" },
] as const;

function NotFoundScreen() {
  const t = useText();
  return (
    <ul className="grid grid-cols-[minmax(0,1fr)] gap-x-10 md:grid-cols-2">
      {WAYS.map(({ to, label }) => (
        <li key={to} className="border-t border-line">
          <Link
            to={to}
            className="group flex min-h-20 items-center justify-between gap-4 py-4 text-heading text-ink no-underline"
          >
            <span className="min-w-0 underline-offset-4 group-hover:underline">{t(label)}</span>
            <Icon name="chevronRight" className="shrink-0 text-muted" />
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default function NotFoundRoute({ loaderData }: Route.ComponentProps) {
  return (
    <Page texts={loaderData.texts} wide banner={{ title: "notFound.title", lead: "notFound.body" }}>
      <NotFoundScreen />
    </Page>
  );
}
