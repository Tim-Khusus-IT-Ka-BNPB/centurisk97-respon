import { data } from "react-router";
import { DeskRefused, DeskSignIn } from "../components/organisms/desk/DeskSignIn";
import { DeskSourcesView } from "../components/organisms/desk/DeskSources";
import { Page, WithTexts } from "../components/organisms/Page";
import { loadDeskSources } from "../lib/deskPage.server";
import { pageMeta } from "../lib/meta";
import type { Route } from "./+types/deskSources";

export const headers = () => ({ "cache-control": "private, no-store", "x-robots-tag": "noindex" });

export const meta = (args: Route.MetaArgs) =>
  pageMeta(args, { title: "page.desk.title", description: "meta.desk.description", path: "/desk", index: false });

export async function loader({ context }: Route.LoaderArgs) {
  const load = await loadDeskSources(context.api);
  return data(load, { status: load.kind === "refused" ? load.status : 200 });
}

export default function DeskSourcesRoute({ loaderData }: Route.ComponentProps) {
  const load = loaderData;
  if (load.kind === "sources")
    return (
      <WithTexts texts={load.texts}>
        <DeskSourcesView data={load.data} summary={load.summary} />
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
