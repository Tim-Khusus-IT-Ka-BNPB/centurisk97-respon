import { data } from "react-router";
import { DeskCasesView } from "../components/organisms/desk/DeskCases";
import { DeskRefused, DeskSignIn } from "../components/organisms/desk/DeskSignIn";
import { Page, WithTexts } from "../components/organisms/Page";
import { loadDeskCases } from "../lib/deskPage.server";
import { pageMeta } from "../lib/meta";
import type { Route } from "./+types/deskCases";

export const headers = () => ({ "cache-control": "private, no-store", "x-robots-tag": "noindex" });

export const meta = (args: Route.MetaArgs) =>
  pageMeta(args, { title: "page.desk.title", description: "meta.desk.description", path: "/desk", index: false });

export async function loader({ request, context }: Route.LoaderArgs) {
  const load = await loadDeskCases(new URL(request.url), context.api);
  return data(load, { status: load.kind === "refused" ? load.status : 200 });
}

export default function DeskCasesRoute({ loaderData: load }: Route.ComponentProps) {
  if (load.kind === "cases")
    return (
      <WithTexts texts={load.texts}>
        <DeskCasesView files={load.files} status={load.status} summary={load.summary} />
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
