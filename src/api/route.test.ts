import { createRoute, z } from "@hono/zod-openapi";
import { describe, expect, test } from "vitest";
import { api } from "./app";
import { addRoute, createApi, jsonResponse, openApiDocument, responsesWithoutSchema } from "./route";

describe("response schemas and the OpenAPI document", () => {
  test("every response of every route declares its body, only 204 and 302 have none", () => {
    expect(responsesWithoutSchema(api)).toEqual([]);
  });

  test("a route whose response has no body schema is named", () => {
    const probe = createApi();
    addRoute(
      probe,
      "public",
      createRoute({
        method: "get",
        path: "/bare",
        responses: { 200: { description: "no schema" }, 204: { description: "empty" } },
      }),
      (c) => c.body(null, 204),
    );
    addRoute(
      probe,
      "public",
      createRoute({ method: "get", path: "/typed", responses: { 200: jsonResponse("typed", z.object({})) } }),
      (c) => c.json({}, 200),
    );
    // A shared component schema is not a route, so it is not checked.
    probe.app.openAPIRegistry.register("Empty", z.object({}));
    expect(responsesWithoutSchema(probe)).toEqual(["GET /bare 200"]);
  });

  test("the document lists every route with its shared refusals, and is written for readers", async () => {
    const document = openApiDocument(api);
    // Node's file module, named at run time: this project is typed for the Worker, not for Node.
    const files = (await import("node:fs/promises" as string)) as {
      mkdir(path: string, options: { recursive: boolean }): Promise<unknown>;
      writeFile(path: string, text: string): Promise<void>;
    };
    await files.mkdir("build", { recursive: true });
    await files.writeFile("build/openapi.json", `${JSON.stringify(document, null, 2)}\n`);
    expect(document.openapi).toBe("3.1.0");
    const paths = Object.keys(document.paths ?? {}).sort();
    expect(paths).toEqual([
      "/api/auth/callback",
      "/api/auth/sign-in",
      "/api/case-links/{token}",
      "/api/cases/{fileId}",
      "/api/cases/{fileId}/accept",
      "/api/cases/{fileId}/close",
      "/api/cases/{fileId}/fields",
      "/api/cases/{fileId}/media/{mediaId}",
      "/api/cases/{fileId}/members",
      "/api/cases/{fileId}/members/{memberId}/link",
      "/api/cases/{fileId}/members/{memberId}/remove",
      "/api/cases/{fileId}/nil",
      "/api/cases/{fileId}/records",
      "/api/cases/{fileId}/records/{recordId}",
      "/api/cases/{fileId}/records/{recordId}/cancel",
      "/api/cases/{fileId}/records/{recordId}/media",
      "/api/cases/{fileId}/records/{recordId}/reveal",
      "/api/cases/{fileId}/records/{recordId}/videos",
      "/api/cases/{fileId}/records/{recordId}/videos/{videoId}",
      "/api/cases/{fileId}/records/{recordId}/videos/{videoId}/complete",
      "/api/cases/{fileId}/records/{recordId}/videos/{videoId}/parts/{n}",
      "/api/cases/{fileId}/reopen",
      "/api/consent",
      "/api/desk/aggregates",
      "/api/desk/areas",
      "/api/desk/blocks",
      "/api/desk/cases",
      "/api/desk/emergencies",
      "/api/desk/events",
      "/api/desk/landslides",
      "/api/desk/map",
      "/api/desk/missing",
      "/api/desk/missing/{id}",
      "/api/desk/missing/{id}/photo",
      "/api/desk/missing/{id}/status",
      "/api/desk/numbers/bpbd",
      "/api/desk/numbers/facilities",
      "/api/desk/photos",
      "/api/desk/photos/{photoId}",
      "/api/desk/proofs/{proofId}",
      "/api/desk/reports",
      "/api/desk/reports/{ticketNumber}",
      "/api/desk/reports/{ticketNumber}/actions",
      "/api/desk/reports/{ticketNumber}/assignment",
      "/api/desk/reports/{ticketNumber}/case",
      "/api/desk/reports/{ticketNumber}/checks",
      "/api/desk/reports/{ticketNumber}/comment-figures/{figureId}",
      "/api/desk/reports/{ticketNumber}/comments/{commentId}",
      "/api/desk/reports/{ticketNumber}/documents",
      "/api/desk/reports/{ticketNumber}/doubt",
      "/api/desk/reports/{ticketNumber}/event/release",
      "/api/desk/reports/{ticketNumber}/identity",
      "/api/desk/reports/{ticketNumber}/officers/{profileId}/number",
      "/api/desk/reports/{ticketNumber}/proofs",
      "/api/desk/reports/{ticketNumber}/proofs/{proofId}/public",
      "/api/desk/reports/{ticketNumber}/quake",
      "/api/desk/reports/{ticketNumber}/replies",
      "/api/desk/reports/{ticketNumber}/status",
      "/api/desk/reports/{ticketNumber}/take",
      "/api/desk/reports/{ticketNumber}/tracking-link",
      "/api/desk/reports/{ticketNumber}/videos/{videoId}",
      "/api/desk/reports/{ticketNumber}/view",
      "/api/desk/response",
      "/api/desk/session",
      "/api/desk/sources",
      "/api/desk/summary",
      "/api/desk/warnings",
      "/api/drafts",
      "/api/drafts/{draftId}",
      "/api/drafts/{draftId}/emergency",
      "/api/drafts/{draftId}/land.svg",
      "/api/drafts/{draftId}/photos",
      "/api/drafts/{draftId}/photos/{photoId}",
      "/api/drafts/{draftId}/send",
      "/api/drafts/{draftId}/turns",
      "/api/drafts/{draftId}/videos",
      "/api/drafts/{draftId}/videos/{videoId}",
      "/api/drafts/{draftId}/videos/{videoId}/complete",
      "/api/drafts/{draftId}/videos/{videoId}/parts/{n}",
      "/api/education",
      "/api/emergencies",
      "/api/emergencies/start",
      "/api/emergencies/{clientId}/photos",
      "/api/feed",
      "/api/feed/cards/{cardId}",
      "/api/feed/cards/{cardId}/comments",
      "/api/feed/comments/{commentId}/report",
      "/api/feed/newest",
      "/api/feed/proofs/{proofId}",
      "/api/feed/watch",
      "/api/health",
      "/api/me",
      "/api/me/profiles/{profileId}",
      "/api/missing",
      "/api/missing/mine",
      "/api/outlook",
      "/api/outlook/contact",
      "/api/outlook/nation",
      "/api/outlook/nation.svg",
      "/api/places/at",
      "/api/places/districts/{code}/villages",
      "/api/places/regencies/{code}/map.svg",
      "/api/places/regencies/{code}/villages",
      "/api/places/search",
      "/api/preferences/language",
      "/api/preferences/theme",
      "/api/reports/{ticketNumber}",
      "/api/reports/{ticketNumber}/documents/{version}/{format}",
      "/api/reports/{ticketNumber}/follow-ups",
      "/api/reports/{ticketNumber}/news",
      "/api/reports/{ticketNumber}/proofs/{proofId}",
      "/api/reports/{ticketNumber}/rating",
      "/api/tracking",
      "/api/tracking/photos",
      "/api/warnings",
      "/api/warnings/key",
      "/api/warnings/status",
      "/api/warnings/stop",
    ]);
    const turns = document.paths?.["/api/drafts/{draftId}/turns"]?.post?.responses ?? {};
    expect(Object.keys(turns).sort()).toEqual([
      "200",
      "400",
      "401",
      "403",
      "404",
      "409",
      "410",
      "413",
      "422",
      "429",
      "503",
    ]);
    const search = document.paths?.["/api/places/search"]?.get?.responses ?? {};
    expect(Object.keys(search).sort()).toEqual(["200", "400", "404", "422", "429", "503"]);
    // Building the document takes a small machine half a minute.
  }, 60_000);
});
