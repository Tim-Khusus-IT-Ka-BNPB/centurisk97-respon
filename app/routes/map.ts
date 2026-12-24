import { loadMap } from "../lib/maps.server";
import type { Route } from "./+types/map";

// A picture, not a page.
export const loader = ({ request, params, context }: Route.LoaderArgs) => loadMap(request, params.name, context.api);
