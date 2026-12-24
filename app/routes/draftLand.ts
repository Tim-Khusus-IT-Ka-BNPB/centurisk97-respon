import { loadDraftLand } from "../lib/maps.server";
import type { Route } from "./+types/draftLand";

// A picture, not a page.
export const loader = ({ request, params, context }: Route.LoaderArgs) =>
  loadDraftLand(request, params.draftId, context.api);
