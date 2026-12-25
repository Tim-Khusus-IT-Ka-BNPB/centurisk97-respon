import { createRoute, z } from "@hono/zod-openapi";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { signOutStaff, staffCookieName } from "../../adapters/identity/auth";
import { isSeededStaffCode, SESSION_COOKIE } from "../../adapters/identity/seeded";
import { hazardTypeSchema, photoIdSchema } from "../../contract/common";
import {
  deskEmergenciesSchema,
  deskGallerySchema,
  deskIdentitySchema,
  deskMapSchema,
  deskQueueSchema,
  deskReportSchema,
  deskSignedOutSchema,
  deskSlideWatchSchema,
  deskSourcesSchema,
  deskSummarySchema,
  deskTrackingLinkSchema,
} from "../../contract/desk";
import { ticketStatusSchema } from "../../contract/tracking";
import { DESK_HAS, DESK_LEVELS, DESK_PERIODS } from "../../domain/deskQueue";
import { isTicketNumber } from "../../domain/ticketNumber";
import type { StaffPrincipal } from "../../ports/identity";
import { assignDeskTicket, deskAreas } from "../../services/assignment";
import {
  type DeskAnswer,
  type DeskChange,
  deskEmergencies,
  deskGallery,
  deskMap,
  deskPhotoFile,
  deskQueue,
  deskSummary,
  giveTrackingLink,
  moveDeskTicket,
  readDeskReport,
  replyToReporter,
  revealIdentity,
  viewDeskReport,
} from "../../services/desk";
import { deskEvents } from "../../services/deskEvents";
import { deskSources } from "../../services/deskSources";
import { decideDoubt } from "../../services/doubtDecision";
import { checkLimits } from "../../services/limits";
import { officerNumber } from "../../services/officers";
import { tieQuake } from "../../services/quakeDecision";
import { deskSlideWatch } from "../../services/slideWatch";
import type { ApiContext } from "../context";
import { refuse } from "../envelope";
import { type Api, addRoute, jsonBody, jsonResponse, refusal } from "../route";
import { fieldErrors, jpegFile, jpegSent, limitRefused } from "./shared";

const queueQuery = z.object({
  status: ticketStatusSchema.optional(),
  hazardType: hazardTypeSchema.optional(),
  period: z.enum(DESK_PERIODS).default("all"),
  // Any text, so a wrong number is answered on its field, not as a malformed request.
  ticket: z.string().max(40).optional(),
  has: z.enum(DESK_HAS).optional(),
  level: z.enum(DESK_LEVELS).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

// Any length a person could type, so a text too long is answered on its field.
export const staffText = z.string().max(20_000);

export const ticketParams = z.object({ ticketNumber: z.string().max(20) });

// The map and the gallery share the queue's filters, with no paging.
const filterQuery = queueQuery.omit({ page: true });

const ticketRefused = (c: ApiContext) =>
  refuse(c, 422, "request.invalidFields", {
    fields: fieldErrors([{ fieldId: "ticket", rule: "ticketNumber.format", params: {} }]),
  });

// The searched ticket number in capitals, null for none, or "invalid" for text that is not one.
function searchedTicket(text: string | undefined): string | null | "invalid" {
  const ticket = text?.trim().toUpperCase() ?? "";
  if (ticket === "") return null;
  return isTicketNumber(ticket) ? ticket : "invalid";
}

export function answered<T>(c: ApiContext, answer: DeskAnswer<T>): Response {
  if (answer.kind === "ok") return c.json(answer.body as object, 200);
  if (answer.kind === "notAllowed") return refuse(c, 403, "desk.notAllowed");
  if (answer.kind === "notFound") return refuse(c, 404, "desk.reportNotFound");
  return limitRefused(c, answer.refusal, null);
}

// A change to a ticket: refused on a field, as a move not offered, or because another was first.
export function changeAnswered(c: ApiContext, change: DeskChange): Response {
  if (change.kind === "invalid")
    return refuse(c, 422, "request.invalidFields", { fields: fieldErrors([change.error]) });
  if (change.kind === "transitionRefused") return refuse(c, 409, "ticket.transitionRefused");
  if (change.kind === "doubted") return refuse(c, 409, "ticket.doubted");
  if (change.kind === "changed")
    return refuse(c, 409, "ticket.changed", { params: { status: `stage.short.${change.status}` } });
  if (change.kind === "taken") return refuse(c, 409, "ticket.taken", { params: { taker: change.label } });
  return answered(c, change);
}

export const staffOf = (c: ApiContext) => c.var.principal as StaffPrincipal;

export function addDeskRoutes(api: Api): void {
  addRoute(
    api,
    "staff",
    createRoute({
      method: "get",
      path: "/desk/reports",
      request: { query: queueQuery },
      responses: {
        200: jsonResponse("One page of sent reports, newest first", deskQueueSchema),
        422: refusal("The ticket number searched is not one, on field ticket"),
      },
    }),
    async (c) => {
      const query = c.req.valid("query");
      const ticketNumber = searchedTicket(query.ticket);
      if (ticketNumber === "invalid") return ticketRefused(c);
      const answer = await deskQueue(c.env, staffOf(c), {
        status: query.status ?? null,
        hazardType: query.hazardType ?? null,
        period: query.period,
        ticketNumber,
        has: query.has ?? null,
        level: query.level ?? null,
        page: query.page,
      });
      c.header("x-robots-tag", "noindex");
      return answered(c, answer);
    },
  );

  addRoute(
    api,
    "staff",
    createRoute({
      method: "get",
      path: "/desk/reports/{ticketNumber}",
      request: { params: ticketParams },
      responses: { 200: jsonResponse("The report with every value and where it came from", deskReportSchema) },
    }),
    async (c) => {
      c.header("x-robots-tag", "noindex");
      return answered(c, await readDeskReport(c.env, staffOf(c), c.req.valid("param").ticketNumber));
    },
  );

  addRoute(
    api,
    "staff",
    createRoute({
      method: "post",
      path: "/desk/reports/{ticketNumber}/view",
      request: { params: ticketParams },
      responses: { 200: jsonResponse("Logged; a new ticket is now seen", deskReportSchema) },
    }),
    async (c) => {
      c.header("x-robots-tag", "noindex");
      return answered(c, await viewDeskReport(c.env, staffOf(c), c.req.valid("param").ticketNumber));
    },
  );

  addRoute(
    api,
    "staff",
    createRoute({
      method: "post",
      path: "/desk/reports/{ticketNumber}/identity",
      request: { params: ticketParams },
      responses: { 200: jsonResponse("Logged; who reported", deskIdentitySchema) },
    }),
    async (c) => {
      c.header("x-robots-tag", "noindex");
      c.header("cache-control", "no-store");
      return answered(c, await revealIdentity(c.env, staffOf(c), c.req.valid("param").ticketNumber));
    },
  );

  addRoute(
    api,
    "staff",
    createRoute({
      method: "post",
      path: "/desk/reports/{ticketNumber}/tracking-link",
      request: { params: ticketParams },
      responses: { 200: jsonResponse("Logged; the report's tracking link", deskTrackingLinkSchema) },
    }),
    async (c) => {
      c.header("x-robots-tag", "noindex");
      c.header("cache-control", "no-store");
      return answered(c, await giveTrackingLink(c.env, staffOf(c), c.req.valid("param").ticketNumber));
    },
  );

  addRoute(
    api,
    "staff",
    createRoute({
      method: "post",
      path: "/desk/reports/{ticketNumber}/officers/{profileId}/number",
      request: { params: ticketParams.extend({ profileId: z.string().min(1).max(100) }) },
      responses: {
        200: jsonResponse("Logged; the officer's full number", z.object({ profileId: z.string(), number: z.string() })),
      },
    }),
    async (c) => {
      c.header("x-robots-tag", "noindex");
      c.header("cache-control", "no-store");
      const { ticketNumber, profileId } = c.req.valid("param");
      return answered(c, await officerNumber(c.env, staffOf(c), ticketNumber, profileId));
    },
  );

  addRoute(
    api,
    "staff",
    createRoute({
      method: "post",
      path: "/desk/reports/{ticketNumber}/status",
      request: {
        params: ticketParams,
        body: jsonBody(
          z.object({
            to: ticketStatusSchema,
            note: staffText.default(""),
            revision: z.number().int().nonnegative(),
            actions: z.array(z.string().max(60)).max(60).default([]),
            otherAction: staffText.default(""),
          }),
        ),
      },
      responses: {
        200: jsonResponse("Moved, with its history row", deskReportSchema),
        409: refusal("Not a move from here, or another officer changed the ticket first"),
        422: refusal("The note or the actions are missing or too long, on fields note, actions or otherAction"),
      },
    }),
    async (c) => {
      c.header("x-robots-tag", "noindex");
      const { ticketNumber } = c.req.valid("param");
      return changeAnswered(c, await moveDeskTicket(c.env, staffOf(c), ticketNumber, c.req.valid("json")));
    },
  );

  addRoute(
    api,
    "staff",
    createRoute({
      method: "post",
      path: "/desk/reports/{ticketNumber}/replies",
      request: { params: ticketParams, body: jsonBody(z.object({ text: staffText })) },
      responses: {
        200: jsonResponse("Kept; a ticket not yet under review now is", deskReportSchema),
        422: refusal("The reply is empty or too long, on field reply"),
      },
    }),
    async (c) => {
      c.header("x-robots-tag", "noindex");
      const { ticketNumber } = c.req.valid("param");
      return changeAnswered(c, await replyToReporter(c.env, staffOf(c), ticketNumber, c.req.valid("json").text));
    },
  );

  addRoute(
    api,
    "staff",
    createRoute({
      method: "post",
      path: "/desk/reports/{ticketNumber}/assignment",
      request: {
        params: ticketParams,
        body: jsonBody(z.object({ area: z.string().max(10), revision: z.number().int().nonnegative() })),
      },
      responses: {
        200: jsonResponse("Given to the area's BPBD, with its history row", deskReportSchema),
        409: refusal("The ticket is closed, or another officer changed it first"),
        422: refusal("No province or regency has this code, on field area"),
      },
    }),
    async (c) => {
      c.header("x-robots-tag", "noindex");
      const { ticketNumber } = c.req.valid("param");
      return changeAnswered(c, await assignDeskTicket(c.env, staffOf(c), ticketNumber, c.req.valid("json")));
    },
  );

  addRoute(
    api,
    "staff",
    createRoute({
      method: "post",
      path: "/desk/reports/{ticketNumber}/quake",
      request: {
        params: ticketParams,
        // No source and no key takes the tie off.
        body: jsonBody(z.object({ source: z.string().max(40).default(""), key: z.string().max(120).default("") })),
      },
      responses: {
        200: jsonResponse("Tied to that quake, or to none", deskReportSchema),
        409: refusal("It is not of an earthquake, or no such quake is known"),
      },
    }),
    async (c) => {
      c.header("x-robots-tag", "noindex");
      const { source, key } = c.req.valid("json");
      const picked = source === "" ? null : { source, key };
      const { ticketNumber } = c.req.valid("param");
      return changeAnswered(c, await tieQuake(c.env, staffOf(c), ticketNumber, picked));
    },
  );

  addRoute(
    api,
    "staff",
    createRoute({
      method: "post",
      path: "/desk/reports/{ticketNumber}/doubt",
      request: {
        params: ticketParams,
        body: jsonBody(
          z.object({
            decision: z.enum(["real", "notTrue"]),
            reason: z.string().max(30),
            note: staffText.default(""),
            revision: z.number().int().nonnegative(),
          }),
        ),
      },
      responses: {
        200: jsonResponse("Decided: a new report from now, or not true", deskReportSchema),
        409: refusal("It is not in the folder, or another officer changed it first"),
        422: refusal("The reason or the note is missing or too long, on fields reason or note"),
      },
    }),
    async (c) => {
      c.header("x-robots-tag", "noindex");
      const { ticketNumber } = c.req.valid("param");
      return changeAnswered(c, await decideDoubt(c.env, staffOf(c), ticketNumber, c.req.valid("json")));
    },
  );

  addRoute(
    api,
    "staff",
    createRoute({
      method: "get",
      path: "/desk/areas",
      responses: {
        200: jsonResponse(
          "Every province and regency a ticket can be given to, each province before its regencies",
          z.object({
            areas: z.array(z.object({ area: z.string(), name: z.string(), level: z.enum(["province", "regency"]) })),
          }),
        ),
      },
    }),
    async (c) => {
      c.header("x-robots-tag", "noindex");
      return answered(c, await deskAreas(c.env, staffOf(c)));
    },
  );

  // Read by every open desk page every 20 seconds, so it is counted apart from the desk's reads.
  addRoute(
    api,
    "staff",
    createRoute({
      method: "get",
      path: "/desk/emergencies",
      responses: {
        200: jsonResponse("What rings and nobody has opened yet, a life at risk first", deskEmergenciesSchema),
      },
    }),
    async (c) => {
      c.header("x-robots-tag", "noindex");
      return answered(c, await deskEmergencies(c.env, staffOf(c)));
    },
  );

  addRoute(
    api,
    "staff",
    createRoute({
      method: "get",
      path: "/desk/events",
      responses: {
        200: {
          description: "That something in the account's region changed, as it does (server-sent events)",
          content: { "text/event-stream": { schema: z.string() } },
        },
      },
    }),
    async (c) => {
      const staff = staffOf(c);
      const known = JSON.stringify(staff);
      const still = async () => JSON.stringify(await c.env.identity.resolve(c.req.raw.headers)) === known;
      const answer = await deskEvents(c.env, staff, still);
      if (answer.kind === "full") return refuse(c, 503, "request.unavailable");
      if (answer.kind !== "ok") return answered(c, answer);
      return c.body(answer.body, 200, {
        "content-type": "text/event-stream; charset=utf-8",
        "x-accel-buffering": "no",
        "x-robots-tag": "noindex",
      });
    },
  );

  addRoute(
    api,
    "staff",
    createRoute({
      method: "get",
      path: "/desk/landslides",
      responses: { 200: jsonResponse("Regencies where a landslide is likelier now, and why", deskSlideWatchSchema) },
    }),
    async (c) => {
      c.header("x-robots-tag", "noindex");
      return answered(c, await deskSlideWatch(c.env, staffOf(c)));
    },
  );

  addRoute(
    api,
    "staff",
    createRoute({
      method: "get",
      path: "/desk/sources",
      responses: { 200: jsonResponse("The outside data reports are judged with, and what stopped", deskSourcesSchema) },
    }),
    async (c) => {
      c.header("x-robots-tag", "noindex");
      return answered(c, await deskSources(c.env, staffOf(c)));
    },
  );

  for (const [path, schema, read, description] of [
    ["/desk/map", deskMapSchema, deskMap, "The filtered reports as points, newest first"],
    ["/desk/photos", deskGallerySchema, deskGallery, "Photos of the filtered reports, newest first"],
    ["/desk/summary", deskSummarySchema, deskSummary, "Counts per status queue, hazard chip and holding"],
  ] as const)
    addRoute(
      api,
      "staff",
      createRoute({
        method: "get",
        path,
        request: { query: filterQuery },
        responses: {
          200: jsonResponse(description, schema),
          422: refusal("The ticket number searched is not one, on field ticket"),
        },
      }),
      async (c) => {
        const query = c.req.valid("query");
        const ticketNumber = searchedTicket(query.ticket);
        if (ticketNumber === "invalid") return ticketRefused(c);
        c.header("x-robots-tag", "noindex");
        return answered<object>(
          c,
          await read(c.env, staffOf(c), {
            status: query.status ?? null,
            hazardType: query.hazardType ?? null,
            period: query.period,
            ticketNumber,
            has: query.has ?? null,
            level: query.level ?? null,
          }),
        );
      },
    );

  addRoute(
    api,
    "staff",
    createRoute({
      method: "get",
      path: "/desk/photos/{photoId}",
      request: { params: z.object({ photoId: photoIdSchema }) },
      responses: {
        200: jpegFile("A sent report's photo, metadata stripped"),
      },
    }),
    async (c) => {
      const file = await deskPhotoFile(c.env, staffOf(c), c.req.valid("param").photoId);
      if (file.kind !== "file") return answered(c, file);
      return jpegSent(c, file.bytes);
    },
  );

  // Local, test and staging sign staff in with seeded codes. Where auth signs them in (production),
  // this route does not exist.
  addRoute(
    api,
    "public",
    createRoute({
      method: "post",
      path: "/desk/session",
      request: { body: jsonBody(z.object({ code: z.string().max(200) })) },
      responses: {
        204: { description: "Signed in; the session cookie is set" },
        404: refusal("No seeded sign-in here"),
        422: refusal("The code is not a staff code, on field code"),
        429: refusal("Too many sign-ins from this address"),
      },
    }),
    async (c) => {
      if (c.env.settings.identityAdapter !== "seeded") return refuse(c, 404, "request.refused");
      const refusal = await checkLimits(c.env, [["address.staffSignIn", { kind: "address", bucket: c.var.address }]]);
      if (refusal) return limitRefused(c, refusal, null);
      const code = c.req.valid("json").code.trim();
      if (!(await isSeededStaffCode(c.env.db, code)))
        return refuse(c, 422, "request.invalidFields", {
          fields: fieldErrors([{ fieldId: "code", rule: "staffCode.unknown", params: {} }]),
        });
      setCookie(c, SESSION_COOKIE, code, {
        httpOnly: true,
        secure: new URL(c.req.url).protocol === "https:",
        sameSite: "Lax",
        path: "/",
      });
      return c.body(null, 204);
    },
  );

  addRoute(
    api,
    "public",
    createRoute({
      method: "delete",
      path: "/desk/session",
      responses: {
        200: jsonResponse("Signed out here; on to auth's end-session page, where auth signs out", deskSignedOutSchema),
        204: { description: "Signed out" },
      },
    }),
    async (c) => {
      const secure = new URL(c.req.url).protocol === "https:";
      const token = getCookie(c, staffCookieName(secure));
      const idToken = token ? await signOutStaff(c.env.db, token) : null;
      deleteCookie(c, staffCookieName(secure), { path: "/", secure });
      deleteCookie(c, SESSION_COOKIE, { path: "/", secure });
      // Where auth signs staff in, it signs them out too, and sends them back to the site's start.
      const next = c.env.signIn === null ? null : await c.env.signIn.endUrl(idToken, `${c.env.settings.appOrigin}/`);
      return next === null ? c.body(null, 204) : c.json({ next }, 200);
    },
  );
}
