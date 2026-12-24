import { data } from "react-router";
import type { Education } from "../../src/contract/education";
import { Page } from "../components/organisms/Page";
import { PrepareScreen } from "../components/organisms/PrepareScreen";
import { drawnNow } from "../components/organisms/SavedNotice";
import { pageMeta } from "../lib/meta";
import { languageOf, PAGE_TEXTS, pickTexts } from "../lib/texts.server";
import type { Route } from "./+types/prepare";

// Listed by search engines only once the advice has passed its review, never while it cannot be read;
// the version of the text shown is named in the head, so a proof says which text it shows.
export const meta = (args: Route.MetaArgs) => {
  const education = args.data?.education ?? null;
  const tags = pageMeta(args, {
    title: "page.prepare.title",
    description: "meta.prepare.description",
    path: "/prepare",
    index: education !== null && !education.awaitingReview,
  });
  return education === null ? tags : [...tags, { name: "respon-education", content: education.version }];
};

// Read on the server in the visitor's language, so the advice shows with no script. A source that
// cannot be read answers 503, on the page and on its data request alike, so the service worker keeps
// its good copy and shows that instead.
export async function loader({ request, context }: Route.LoaderArgs) {
  const language = languageOf(request);
  const texts = pickTexts(PAGE_TEXTS.prepare, null, language);
  const response = await context.api("GET", `/education?language=${language}`);
  const education = response.ok ? ((await response.json()) as Education) : null;
  return data({ education, texts, savedAt: drawnNow() }, { status: education === null ? 503 : 200 });
}

export default function PrepareRoute({ loaderData: { education, texts, savedAt } }: Route.ComponentProps) {
  return (
    <Page texts={texts} wide banner={{ title: "prepare.title", lead: "home.door.education.note" }}>
      <PrepareScreen education={education} savedAt={savedAt} />
    </Page>
  );
}
