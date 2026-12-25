import { createRoute, z } from "@hono/zod-openapi";
import { nationSchema, outlookSchema } from "../../contract/outlook";
import { contactSchema } from "../../contract/tracking";
import { nationOutlook } from "../../services/maps";
import { outlookFor, regencyContact } from "../../services/outlook";
import { refuse } from "../envelope";
import { type Api, addRoute, jsonResponse, refusal } from "../route";
import { svgFile, svgSent } from "./shared";

const outlookQuery = z.strictObject({ regency: z.string().regex(/^\d{2}\.\d{2}$/) });

export function addOutlookRoutes(api: Api): void {
  addRoute(
    api,
    "public",
    createRoute({
      method: "get",
      path: "/outlook",
      request: { query: outlookQuery },
      responses: {
        200: jsonResponse("A regency's three days and its BPBD to call", outlookSchema),
        400: refusal("No regency, or not a regency's code"),
        404: refusal("The outlook has no such regency"),
        503: refusal("No outlook can be read"),
      },
    }),
    async (c) => {
      const answer = await outlookFor(c.env, c.req.valid("query").regency);
      if (answer.kind === "unavailable") return refuse(c, 503, "request.unavailable");
      if (answer.kind === "notFound") return refuse(c, 404, "outlook.regencyNotFound");
      return c.json(answer.outlook, 200);
    },
  );

  // The regency's own number stands whatever becomes of its outlook.
  addRoute(
    api,
    "public",
    createRoute({
      method: "get",
      path: "/outlook/contact",
      request: { query: outlookQuery },
      responses: {
        200: jsonResponse("The BPBD of a regency to call, with or without an outlook", contactSchema),
        400: refusal("No regency, or not a regency's code"),
        404: refusal("There is no such regency"),
      },
    }),
    async (c) => {
      const contact = await regencyContact(c.env, c.req.valid("query").regency);
      return contact === null ? refuse(c, 404, "outlook.regencyNotFound") : c.json(contact, 200);
    },
  );

  // The same for everyone.
  addRoute(
    api,
    "public",
    createRoute({
      method: "get",
      path: "/outlook/nation",
      responses: {
        200: jsonResponse(
          "The outlook over the whole country, for its map; null when none can be read",
          nationSchema.nullable(),
        ),
      },
    }),
    async (c) => c.json((await nationOutlook(c.env))?.nation ?? null, 200),
  );

  addRoute(
    api,
    "public",
    createRoute({
      method: "get",
      path: "/outlook/nation.svg",
      responses: {
        200: svgFile("The regencies at Siaga and Awas, for the nation's map to show through its dots"),
        404: refusal("No outlook can be read"),
      },
    }),
    async (c) => {
      const found = await nationOutlook(c.env);
      if (found === null) return refuse(c, 404, "request.refused");
      // Which one it is, so its page address may be kept for good (app/lib/maps.server.ts).
      c.header("x-version", found.nation.version);
      return svgSent(c, found.svg);
    },
  );
}
