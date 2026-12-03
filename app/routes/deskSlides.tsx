import { data } from "react-router";
import { DeskRefused, DeskSignIn } from "../components/organisms/desk/DeskSignIn";
import { DeskSlidesView } from "../components/organisms/desk/DeskSlides";
import { Page, WithTexts } from "../components/templates/Page";
import { loadDeskSlides } from "../lib/deskPage.server";
import { pageMeta } from "../lib/meta";
import type { Route } from "./+types/deskSlides";

export const headers = () => ({ "cache-control": "private, no-store", "x-robots-tag": "noindex" });

export const meta = (args: Route.MetaArgs) =>
  pageMeta(args, { title: "page.desk.title", description: "meta.desk.description", path: "/desk", index: false });

export async function loader({ context }: Route.LoaderArgs) {
  const load = await loadDeskSlides(context.api);
  return data(load, { status: load.kind === "refused" ? load.status : 200 });
}

export default function DeskSlidesRoute({ loaderData }: Route.ComponentProps) {
  const load = loaderData;
  if (load.kind === "slides")
    return (
      <WithTexts texts={load.texts}>
        <DeskSlidesView watch={load.watch} summary={load.summary} />
      </WithTexts>
    );
  return (
    <Page texts={load.texts} publicPage={false} wide>
      {load.kind === "refused" ? (
        <DeskRefused envelope={load.envelope} />
      ) : (
        <DeskSignIn envelope={null} signInUrl={load.signInUrl} />
      )}
    </Page>
  );
}
