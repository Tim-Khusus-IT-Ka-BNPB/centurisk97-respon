import { createRoute, z } from "@hono/zod-openapi";
import { describe, expect, test } from "vitest";
import type { Principal } from "../ports/identity";
import { fromBrowser, jsonWrite, testBindings } from "../testing/api";
import { api } from "./app";
import { addRoute, createApi } from "./route";

function probeApi(principal?: Principal) {
  const probe = createApi();
  if (principal) {
    probe.app.use("*", async (c, next) => {
      c.set("principal", principal);
      await next();
    });
  }
  addRoute(
    probe,
    "reporter",
    createRoute({
      method: "post",
      path: "/drafts/{draftId}/turns",
      request: {
        params: z.object({ draftId: z.string() }),
        body: { content: { "application/json": { schema: z.object({ text: z.string() }) } } },
      },
      responses: {
        200: { description: "ok", content: { "application/json": { schema: z.object({ echo: z.string() }) } } },
      },
    }),
    (c) => c.json({ echo: `${c.req.valid("param").draftId}:${c.req.valid("json").text}:${c.var.address}` }, 200),
  );
  addRoute(
    probe,
    "public",
    createRoute({ method: "get", path: "/boom", responses: { 200: { description: "never" } } }),
    () => {
      throw new Error("database said Uji Satu");
    },
  );
  return probe;
}

const post = (body: unknown, headers: Record<string, string> = jsonWrite) =>
  new Request("http://localhost/api/drafts/d1/turns", { method: "POST", headers, body: JSON.stringify(body) });

async function call(principal: Principal | undefined, request: Request, overrides: Record<string, string> = {}) {
  const { bindings, lines } = testBindings(overrides);
  const response = await probeApi(principal).app.fetch(request, bindings);
  return { response, lines, json: (await response.json().catch(() => null)) as Record<string, unknown> | null };
}

describe("policy, origin, address and size checks", () => {
  test("a reporter route runs for a device or session principal", async () => {
    for (const principal of [
      { kind: "device", deviceId: "dev1" },
      { kind: "session", reporterId: "r1" },
    ] as const) {
      const { response, json } = await call(principal, post({ text: "air" }));
      expect(response.status).toBe(200);
      expect(json).toEqual({ echo: "d1:air:198.51.100.2" });
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    }
  });

  test("no principal or an anonymous one gets 401 with the sign-in copy", async () => {
    for (const principal of [undefined, { kind: "anonymous" } as const]) {
      const { response, json } = await call(principal, post({ text: "air" }));
      expect(response.status).toBe(401);
      expect(json).toEqual({
        error: { code: "auth.signInFirst", copyKey: "error.auth.signInFirst", params: {} },
        fields: [],
        retryAt: null,
        draft: null,
      });
    }
  });

  test("staff gets 404 like a draft that does not exist", async () => {
    const { response, json } = await call(
      {
        kind: "staff",
        staffId: "staff-desk-1",
        role: "deskOfficer",
        label: "Petugas Uji",
        scope: { level: "national" },
        profile: null,
      },
      post({ text: "air" }),
    );
    expect(response.status).toBe(404);
    expect(json?.error).toEqual({ code: "draft.notFound", copyKey: "error.draft.notFound", params: {} });
  });

  test("a write from another origin, with no origin or without the client header is refused", async () => {
    const device = { kind: "device", deviceId: "dev1" } as const;
    const { "x-respon-client": _, ...noClientHeader } = jsonWrite;
    const { origin: __, ...noOrigin } = jsonWrite;
    for (const headers of [{ ...jsonWrite, origin: "https://evil.example.test" }, noOrigin, noClientHeader]) {
      const { response, json } = await call(device, post({ text: "air" }, headers));
      expect(response.status).toBe(403);
      expect(json?.error).toEqual({ code: "request.refused", copyKey: "error.request.refused", params: {} });
    }
  });

  test("a request with no x-client-address is refused, a spoofed x-forwarded-for is ignored", async () => {
    const { "x-client-address": _, ...noAddress } = jsonWrite;
    const refused = await call(
      { kind: "device", deviceId: "dev1" },
      post({ text: "air" }, { ...noAddress, "x-forwarded-for": "10.0.0.1" }),
    );
    expect(refused.response.status).toBe(400);
    const fallback = await call({ kind: "device", deviceId: "dev1" }, post({ text: "air" }, noAddress), {
      ADDRESS_FALLBACK: "loopback",
    });
    expect(fallback.json).toEqual({ echo: "d1:air:loopback" });
  });

  test("a body that does not match the schema is malformed", async () => {
    const { response, json } = await call({ kind: "device", deviceId: "dev1" }, post({ text: 3 }));
    expect(response.status).toBe(400);
    expect(json?.error).toMatchObject({ code: "request.refused" });
  });

  test("a body over 16 KB is refused before it is read", async () => {
    const atLimit = await call({ kind: "device", deviceId: "dev1" }, post({ text: "a".repeat(16 * 1024 - 11) }));
    expect(atLimit.response.status).toBe(200);
    const over = await call({ kind: "device", deviceId: "dev1" }, post({ text: "a".repeat(16 * 1024 - 10) }));
    expect(over.response.status).toBe(413);
    expect(over.json?.error).toMatchObject({ code: "request.tooLarge", copyKey: "error.request.tooLarge" });
  });

  test("an unknown address answers the envelope", async () => {
    const { response, json } = await call(
      undefined,
      new Request("http://localhost/api/nothing", { headers: fromBrowser }),
    );
    expect(response.status).toBe(404);
    expect(json?.error).toMatchObject({ code: "request.refused" });
  });

  test("an unexpected error answers 503 and logs no detail", async () => {
    const { response, json, lines } = await call(
      undefined,
      new Request("http://localhost/api/boom", { headers: fromBrowser }),
    );
    expect(response.status).toBe(503);
    expect(json?.error).toMatchObject({ code: "request.unavailable", copyKey: "error.request.unavailable" });
    expect(lines).toContainEqual({ event: "request.failed", errorCode: "unexpected" });
    expect(JSON.stringify(lines)).not.toContain("Uji");
  });

  test("each request is logged with its route, method, status and duration only", async () => {
    const { lines } = await call({ kind: "device", deviceId: "dev1" }, post({ text: "Uji Satu 0800 0000 0001" }));
    expect(lines).toEqual([
      {
        event: "request",
        routeId: "POST /api/drafts/:draftId/turns",
        method: "POST",
        status: 200,
        durationMs: expect.any(Number),
      },
    ]);
  });
});

describe("the health route", () => {
  test("answers ok to anyone", async () => {
    const { bindings } = testBindings();
    const response = await api.app.fetch(
      new Request("http://localhost/api/health", { headers: fromBrowser }),
      bindings,
    );
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("ok");
  });
});
