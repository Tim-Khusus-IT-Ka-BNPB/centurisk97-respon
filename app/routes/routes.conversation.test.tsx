import { cleanup, screen, within } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import { envelope as apiEnvelope } from "../../src/api/envelope";
import { SAMPLE_DRAFTS, SAMPLE_FIELD_ERROR, SAMPLE_ME } from "../../src/testing/samples";
import { LOST } from "../lib/network";
import { never, renderPage } from "../testing/render";
import { type Args, api, json, post, routeElement, unwrap, visit } from "../testing/routes";
import DraftRoute, * as draft from "./draft";
import EmergencyRoute, * as emergency from "./emergency";
import StartRoute, * as start from "./start";
import TrackingRoute, * as tracking from "./tracking";

const DRAFT = SAMPLE_DRAFTS.summary.draftId;

describe("route modules", () => {
  test("one tap is for a reporter known here; anyone else goes to the short conversation", async () => {
    expect(emergency.headers()).toEqual({ "cache-control": "private, no-store", "x-robots-tag": "noindex" });
    const start = { name: "Uji Satu", maskedNumber: "0800****0001", contact: { level: "national" } };
    const loaded = await emergency.loader({
      request: visit(),
      context: { api: api({ "GET /emergencies/start": json(start) }) },
    } as Args);
    const titles = emergency
      .meta({ data: loaded, matches: [] } as Args)
      .map((tag) => (tag as { title?: string }).title);
    expect(titles.find(Boolean)).toMatch(/^Darurat sekali ketuk/);
    renderPage(routeElement(EmergencyRoute, { loaderData: loaded }), { path: "/emergency" });
    expect(await screen.findByRole("heading", { level: 1, name: "Darurat sekali ketuk" })).toBeTruthy();
    const stranger = await emergency.loader({
      request: visit(),
      context: { api: api({ "GET /emergencies/start": json(SAMPLE_FIELD_ERROR, 401) }) },
    } as Args);
    expect((stranger as Response).headers.get("location")).toBe("/report?emergency=1");
    const unknownHere = await emergency.loader({
      request: visit(),
      context: { api: api({ "GET /emergencies/start": json(SAMPLE_FIELD_ERROR, 404) }) },
    } as Args);
    expect((unknownHere as Response).headers.get("location")).toBe("/report?emergency=1");
    // The service down is the page that cannot open, never a reporter led on.
    const down = emergency.loader({
      request: visit(),
      context: { api: api({ "GET /emergencies/start": () => new Response("down", { status: 503 }) }) },
    } as Args);
    await expect(down).rejects.toMatchObject({ status: 503 });
  });

  test("the tracking page is never cached or indexed, and reads its report with script", async () => {
    expect(tracking.headers()).toEqual({ "cache-control": "private, no-store", "x-robots-tag": "noindex" });
    const loaded = tracking.loader({ request: visit() } as Args);
    expect(tracking.meta({ data: loaded, matches: [] } as Args)).toContainEqual({
      title: "Lacak laporan, Respon Bencana BNPB",
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json(apiEnvelope("tracking.notFound"), { status: 404 })),
    );
    renderPage(routeElement(TrackingRoute, { loaderData: loaded }), { path: "/track" });
    expect(
      await screen.findByRole("heading", { level: 1, name: "Laporan tidak ditemukan dari alamat ini." }),
    ).toBeTruthy();
    vi.unstubAllGlobals();
  });

  test("the start step loads, posts, redirects with a 303, or draws the refusal", async () => {
    const context = {
      api: api({
        "GET /me": json(SAMPLE_ME),
        "POST /consent": () =>
          Response.json({ draftId: DRAFT }, { status: 201, headers: { "set-cookie": "device_key=x" } }),
      }),
    };
    const loaded = await start.loader({ request: new Request("http://x/report"), context } as Args);
    expect(loaded.view).toBe("list");
    // A page that needs only who reports asks for the number: a known one picked would start a report.
    for (const back of ["missing=1", `kembali=${encodeURIComponent("/reports/LA-241126-01")}`])
      expect((await start.loader({ request: new Request(`http://x/report?${back}`), context } as Args)).view).toBe(
        "form",
      );
    const moved = (await start.action({
      request: post("http://x/report?village=1108012005", [
        ["action", "consent"],
        ["role", "citizen"],
        ["name", "Uji"],
        ["number", "080000000001"],
      ]),
      context,
    } as Args)) as Response;
    expect(moved.status).toBe(303);
    expect(moved.headers.get("location")).toBe(`/report/${DRAFT}`);
    expect(moved.headers.get("set-cookie")).toBe("device_key=x");
    // Who reports is said on the way to a missing person's report, which is where it leads back,
    // with no report started.
    const consented: unknown[] = [];
    const known = {
      api: async (_method: string, _path: string, body: unknown) => {
        consented.push(body);
        return new Response(null, { status: 204, headers: { "set-cookie": "device_key=y" } });
      },
    };
    const back = (await start.action({
      request: post("http://x/report?missing=1", [
        ["action", "consent"],
        ["role", "citizen"],
        ["name", "Uji"],
        ["number", "080000000001"],
      ]),
      context: known,
    } as Args)) as Response;
    expect([back.status, back.headers.get("location"), back.headers.get("set-cookie")]).toEqual([
      303,
      "/missing",
      "device_key=y",
    ]);
    expect(consented).toEqual([expect.objectContaining({ startDraft: false })]);
    // A number registered again for a sent report leads back to that report; no other page.
    const again = (await start.action({
      request: post("http://x/report?kembali=%2Freports%2FLA-241126-01", [
        ["action", "consent"],
        ["role", "citizen"],
        ["name", "Uji"],
        ["number", "080000000001"],
      ]),
      context: known,
    } as Args)) as Response;
    expect(again.headers.get("location")).toBe("/reports/LA-241126-01");
    const elsewhere = (await start.action({
      request: post("http://x/report?kembali=https%3A%2F%2Fevil.test", [
        ["action", "consent"],
        ["role", "citizen"],
        ["name", "Uji"],
        ["number", "080000000001"],
      ]),
      context,
    } as Args)) as Response;
    expect(elsewhere.headers.get("location")).toBe(`/report/${DRAFT}`);
    const drawn = unwrap(
      await start.action({ request: post("http://x/report", [["action", "decline"]]), context } as Args),
    );
    expect(drawn.data).toMatchObject({ view: "declineConfirm" });
    renderPage(routeElement(StartRoute, { loaderData: loaded, actionData: undefined }), { path: "/report" });
    expect(await screen.findByRole("heading", { name: "Pilih pelapor" })).toBeTruthy();
    cleanup();
    // "Lapor darurat" opens the same page, saying the way is short, with 112 at hand.
    const alarmed = await start.loader({
      request: new Request("http://x/report?emergency=1"),
      context,
    } as Args);
    renderPage(routeElement(StartRoute, { loaderData: alarmed, actionData: undefined }), {
      path: "/report",
      entry: "/report?emergency=1",
    });
    expect(await screen.findByRole("heading", { level: 1, name: "Lapor darurat" })).toBeTruthy();
    expect(within(screen.getByRole("main")).getByRole("link", { name: /112/ }).getAttribute("href")).toBe("tel:112");
  });

  test("the draft page loads with its status, and a turn redirects or comes back refused", async () => {
    const context = {
      api: api({
        [`GET /drafts/${DRAFT}`]: json(SAMPLE_DRAFTS.summary),
        [`POST /drafts/${DRAFT}/turns`]: json(SAMPLE_FIELD_ERROR, 422),
        [`POST /drafts/${DRAFT}/send`]: json({ ticketNumber: "LA-231126-01" }, 201),
      }),
    };
    const loaded = unwrap(
      await draft.loader({
        params: { draftId: DRAFT },
        request: new Request(`http://x/report/${DRAFT}`),
        context,
      } as Args),
    );
    expect(loaded.data).toMatchObject({ kind: "draft", searching: false });
    const sent = (await draft.action({
      params: { draftId: DRAFT },
      request: post(`http://x/report/${DRAFT}`, [["action", "send"]]),
      context,
    } as Args)) as Response;
    expect([sent.status, sent.headers.get("X-Remix-Replace")]).toEqual([303, "true"]);
    const refused = unwrap(
      await draft.action({
        params: { draftId: DRAFT },
        request: post(`http://x/report/${DRAFT}`, [["dead", "x"]]),
        context,
      } as Args),
    );
    expect(refused.init?.status).toBe(422);
    renderPage(routeElement(DraftRoute, { loaderData: loaded.data, actionData: undefined }));
    expect(await screen.findByRole("heading", { name: "Ringkasan laporan" })).toBeTruthy();
  });

  test("a report being filled in, one that is sent and one that cannot be opened each have their title", async () => {
    const titleOf = async (sample: unknown, status = 200) => {
      const { data } = unwrap(
        await draft.loader({
          params: { draftId: DRAFT },
          request: visit(`/report/${DRAFT}`),
          context: { api: api({ [`GET /drafts/${DRAFT}`]: json(sample, status) }) },
        } as Args),
      );
      return draft.meta({ data, matches: [] } as Args)[0];
    };
    const filling = { title: "Laporan sedang diisi, Respon Bencana BNPB" };
    expect(await titleOf(SAMPLE_DRAFTS.summary)).toEqual(filling);
    expect(await titleOf(SAMPLE_DRAFTS.sent)).toEqual({ title: "Laporan terkirim, Respon Bencana BNPB" });
    // One that is not found, one that ran out, one that may open in a moment, and a page that failed before it had its
    // words.
    expect(await titleOf(apiEnvelope("draft.notFound"), 404)).toEqual({
      title: "Laporan tidak ditemukan, Respon Bencana BNPB",
    });
    expect(await titleOf(apiEnvelope("draft.expired"), 410)).toEqual({
      title: "Laporan sudah kedaluwarsa, Respon Bencana BNPB",
    });
    expect(await titleOf(apiEnvelope("request.unavailable"), 503)).toEqual(filling);
    expect(draft.meta({ data: undefined, matches: [] } as Args)).toEqual([]);
  });

  test("a draft that cannot be opened is drawn as its card", async () => {
    const context = {
      api: api({
        [`GET /drafts/${DRAFT}`]: json(
          { ...SAMPLE_FIELD_ERROR, error: { code: "draft.notFound", copyKey: "error.draft.notFound", params: {} } },
          404,
        ),
      }),
    };
    const loaded = unwrap(
      await draft.loader({
        params: { draftId: DRAFT },
        request: new Request(`http://x/report/${DRAFT}`),
        context,
      } as Args),
    );
    expect(loaded.init?.status).toBe(404);
    renderPage(routeElement(DraftRoute, { loaderData: loaded.data }));
    expect(await screen.findByRole("heading", { level: 1, name: /Laporan tidak ditemukan/ })).toBeTruthy();
  });

  test("with script a lost turn keeps the page and its turn key; any other answer passes", async () => {
    const request = post("http://x/", [["text", "air naik"]]);
    const lost = await draft.clientAction({
      request,
      serverAction: () => Promise.reject(new TypeError("offline")),
    } as Args);
    expect(lost).toMatchObject({ envelope: null, posted: { text: ["air naik"] }, networkLost: true });
    // The whole form is kept for "Kirim lagi", so a photo goes again with its file.
    const taken = new FormData();
    taken.set("photo", new File(["jpeg"], "foto.jpg", { type: "image/jpeg" }));
    const kept = await draft.clientAction({
      // This test browser cannot post a real file, so the request hands over the form itself.
      request: { clone: () => ({ formData: async () => taken }) },
      serverAction: () => Promise.reject(new TypeError("offline")),
    } as Args);
    expect(kept.unsent).toBe(taken);
    const answered = { envelope: null, posted: {}, networkLost: false };
    expect(
      await draft.clientAction({ request: post("http://x/", []), serverAction: async () => answered } as Args),
    ).toBe(answered);
    expect(draft.shouldRevalidate({ actionResult: LOST, defaultShouldRevalidate: true } as Args)).toBe(false);
    expect(draft.shouldRevalidate({ actionResult: answered, defaultShouldRevalidate: true } as Args)).toBe(true);
    expect(never).toBeTypeOf("function");
  });
});
