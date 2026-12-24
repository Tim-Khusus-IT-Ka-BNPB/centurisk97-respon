import { buttonStyles, Icon } from "@centurisk97/platform/kit";
import { Link, redirect } from "react-router";
import { LanguagePage } from "../components/organisms/LanguagePicker";
import { Page } from "../components/organisms/Page";
import { pageMeta } from "../lib/meta";
import { useText } from "../lib/text";
import { languageOf, PAGE_TEXTS, pickTexts } from "../lib/texts.server";
import { safeReturn } from "../lib/theme";
import type { Route } from "./+types/language";

export const headers = () => ({ "cache-control": "private, no-store", "x-robots-tag": "noindex" });

export const meta = (args: Route.MetaArgs) =>
  pageMeta(args, {
    title: "page.language.title",
    description: "meta.report.description",
    path: "/language",
    index: false,
  });

// GET /language: the chooser as a page of its own, for a browser with no script; the page it
// came from is where it goes back to.
export function loader({ request }: Route.LoaderArgs) {
  return {
    back: safeReturn(new URL(request.url).searchParams.get("back"), request.url),
    texts: pickTexts(PAGE_TEXTS.language, null, languageOf(request)),
  };
}

// POST /language: the language picker's form. The route keeps the choice in a cookie; the page
// the reporter was on is drawn again in that language. Works with no script.
export async function action({ request, context }: Route.ActionArgs) {
  const form = await request.formData();
  const response = await context.api("POST", "/preferences/language", { language: form.get("language") });
  const headers = new Headers();
  for (const cookie of response.headers.getSetCookie()) headers.append("set-cookie", cookie);
  return redirect(safeReturn(form.get("back"), request.url), { status: 303, headers });
}

function Back({ to }: { readonly to: string }) {
  const t = useText();
  return (
    <Link to={to} className={buttonStyles({ variant: "onHero", className: "self-start md:self-end" })}>
      <Icon name="x" className="size-5" />
      {t("app.language.close")}
    </Link>
  );
}

// With no menu, as a report's page: it goes back to where the reader was. 112 stays in its header, for this is the
// first page of someone who cannot read Indonesian.
export default function LanguageRoute({ loaderData }: Route.ComponentProps) {
  return (
    <Page
      texts={loaderData.texts}
      publicPage={false}
      callSheet
      wide
      banner={{ title: "app.language.title", children: <Back to={loaderData.back} /> }}
    >
      <LanguagePage back={loaderData.back} />
    </Page>
  );
}
