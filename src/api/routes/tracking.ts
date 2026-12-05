import { createRoute, z } from "@hono/zod-openapi";
import { educationQuerySchema, educationSchema } from "../../contract/education";
import { trackedSchema } from "../../contract/tracking";
import { educationIn } from "../../services/education";
import { rateOwnReport, trackedProof, trackReport } from "../../services/tracking";
import { refuse } from "../envelope";
import { type Api, addRoute, jsonBody, jsonResponse, refusal } from "../route";
import { fieldErrors, jpegFile, limitRefused } from "./shared";

// The token travels in the body: the page reads it from the link's fragment, so it never sits in
// an address a log or a referrer could keep.
const trackBody = z.object({ token: z.string().max(64) });

const rateParams = z.object({ ticketNumber: z.string().max(20) });
// Any number, so a refused value is answered with the allowed range, not as a malformed body.
const rateBody = z.object({ rating: z.number() });

export function addTrackingRoutes(api: Api): void {
  // The preparedness topics (K28) for the page of their own and for help's search, in the language
  // asked for where a translation of the text in use exists.
  addRoute(
    api,
    "public",
    createRoute({
      method: "get",
      path: "/education",
      request: { query: educationQuerySchema },
      responses: {
        200: jsonResponse("The preparedness topics, their versions and whether they await review", educationSchema),
        503: refusal("No topic can be shown"),
      },
    }),
    async (c) => {
      const education = await educationIn(c.env.db, c.req.valid("query").language);
      return education === null ? refuse(c, 503, "request.unavailable") : c.json(education, 200);
    },
  );

  addRoute(
    api,
    "public",
    createRoute({
      method: "post",
      path: "/tracking",
      request: { body: jsonBody(trackBody) },
      responses: {
        200: jsonResponse("The report as anyone with its link sees it, with staff's replies", trackedSchema),
        404: refusal("No report has this link"),
        429: refusal("Too many opens from this address"),
      },
    }),
    async (c) => {
      const answer = await trackReport(c.env, c.var.address, c.req.valid("json").token);
      if (answer.kind === "limit") return limitRefused(c, answer.refusal, null);
      if (answer.kind === "notFound") return refuse(c, 404, "tracking.notFound");
      c.header("x-robots-tag", "noindex");
      return c.json(answer.tracking, 200);
    },
  );

  // The token travels in the body here too, so a photo has no address of its own to share.
  addRoute(
    api,
    "public",
    createRoute({
      method: "post",
      path: "/tracking/photos",
      request: { body: jsonBody(trackBody.extend({ proofId: z.uuid() })) },
      responses: {
        200: jpegFile("A photo of the work on this closed report"),
        404: refusal("No such photo for this link"),
        429: refusal("Too many opens from this address"),
      },
    }),
    async (c) => {
      const { token, proofId } = c.req.valid("json");
      const answer = await trackedProof(c.env, c.var.address, token, proofId);
      if (answer.kind === "limit") return limitRefused(c, answer.refusal, null);
      if (answer.kind === "notFound") return refuse(c, 404, "tracking.notFound");
      return c.body(new Uint8Array(answer.bytes), 200, {
        "content-type": "image/jpeg",
        "x-content-type-options": "nosniff",
        "x-robots-tag": "noindex",
        "cache-control": "private, no-store",
      });
    },
  );

  addRoute(
    api,
    "reporter",
    createRoute({
      method: "post",
      path: "/reports/{ticketNumber}/rating",
      request: { params: rateParams, body: jsonBody(rateBody) },
      responses: {
        204: { description: "Stored; a new rating replaces the old one" },
        422: refusal("Not a whole number from 1 to 5, on field rating"),
        429: refusal("Too many ratings from this number"),
      },
    }),
    async (c) => {
      const answer = await rateOwnReport(
        c.env,
        c.var.principal,
        c.req.valid("param").ticketNumber,
        c.req.valid("json").rating,
      );
      if (answer.kind === "limit") return limitRefused(c, answer.refusal, null);
      if (answer.kind === "notFound") return refuse(c, 404, "report.notFound");
      if (answer.kind === "invalid")
        return refuse(c, 422, "request.invalidFields", { fields: fieldErrors(answer.errors) });
      return c.body(null, 204);
    },
  );
}
