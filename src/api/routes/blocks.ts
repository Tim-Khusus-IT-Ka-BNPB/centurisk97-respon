import { createRoute, z } from "@hono/zod-openapi";
import { BLOCK_LISTS, blockActionSchema, deskBlocksSchema } from "../../contract/blocks";
import { actOnBlocks, deskBlocks } from "../../services/blocks";
import { type Api, addRoute, jsonBody, jsonResponse, refusal } from "../route";
import { answered, staffOf } from "./desk";

const blocksQuery = z.object({
  list: z.enum(BLOCK_LISTS).default("blocked"),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

// BNPB sees the devices and numbers kept from Sigap's chat by their strikes, lifts a block, or
// blocks a number struck this week.
export function addBlockRoutes(api: Api): void {
  addRoute(
    api,
    "staff",
    createRoute({
      method: "get",
      path: "/desk/blocks",
      request: { query: blocksQuery },
      responses: {
        200: jsonResponse(
          "One page of the chat blocks holding now, or of the devices and accounts struck this week",
          deskBlocksSchema,
        ),
      },
    }),
    async (c) => answered(c, await deskBlocks(c.env, staffOf(c), c.req.valid("query"))),
  );

  addRoute(
    api,
    "staff",
    createRoute({
      method: "post",
      path: "/desk/blocks",
      request: { body: jsonBody(blockActionSchema) },
      responses: {
        200: jsonResponse("Lifted, or the number blocked; nothing changes when it already was", z.object({})),
        404: refusal("No strike this week under that number"),
      },
    }),
    async (c) => answered(c, await actOnBlocks(c.env, staffOf(c), c.req.valid("json"))),
  );
}
