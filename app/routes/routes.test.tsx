import { cleanup, screen } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import type { ApiCall } from "../../src/api/bridge";
import { envelope as apiEnvelope } from "../../src/api/envelope";
import { SAMPLE_DRAFTS, SAMPLE_FIELD_ERROR, SAMPLE_ME } from "../../src/testing/samples";
import { LOST } from "../lib/network";
import { PAGE_TEXTS, pickTexts } from "../lib/texts.server";
import * as root from "../root";
import { CASE_VIEW } from "../testing/cases";
import { OWN_REPORT } from "../testing/ownReport";
import { never, renderPage } from "../testing/render";
import { type Args, api, json, post, routeElement, unwrap, visit } from "../testing/routes";
import * as about from "./about";
import CaseFileRoute, * as caseFile from "./caseFile";
import CaseJoinRoute, * as caseJoin from "./caseJoin";
import * as deskDocument from "./deskDocument";
import DraftRoute, * as draft from "./draft";
import EmergencyRoute, * as emergency from "./emergency";
import * as help from "./help";
import * as home from "./home";
import LanguageRoute, * as language from "./language";
import * as manifest from "./manifest";
import NotFoundRoute, * as notFound from "./notFound";
import * as ownDocument from "./ownDocument";
import OwnReportRoute, * as ownReport from "./ownReport";
import * as privacy from "./privacy";
import StartRoute, * as start from "./start";
import * as theme from "./theme";
import TrackingRoute, * as tracking from "./tracking";

const DRAFT = SAMPLE_DRAFTS.summary.draftId;

describe("route modules", () => {
  test("report pages are never cached", () => {
    for (const route of [draft, start, home]) expect(route.headers()).toEqual({ "cache-control": "private, no-store" });
  });

  test("titles come from the catalogue with the app's name", async () => {
    const meta = (route: { meta: (args: Args) => unknown[] }, loaded: unknown) =>
      route.meta({ data: loaded, matches: [] } as Args)[0];
    const noTopics = {
      request: visit(),
      context: {
        api: api({ "GET /education": json(SAMPLE_FIELD_ERROR, 503), "GET /warnings/key": json({ publicKey: null }) }),
      },
    } as Args;
    expect(meta(help, await help.loader(noTopics))).toEqual({ title: "Bantuan, Respon Bencana BNPB" });
    expect(meta(about, about.loader({ request: visit() } as Args))).toEqual({ title: "Tentang, Respon Bencana BNPB" });
    expect(meta(privacy, privacy.loader({ request: visit() } as Args))).toEqual({
      title: "Kebijakan privasi, Respon Bencana BNPB",
    });
    for (const route of [draft, start, home]) expect(route.meta({ data: undefined, matches: [] } as Args)).toEqual([]);
  });

  test("the root hands the site's address to every page's links", () => {
    expect(
      root.loader({
        request: new Request("https://respon.example.test/", { headers: { cookie: "theme=dark" } }),
        context: { origin: "https://respon.example.test" },
      } as Args),
    ).toEqual({ origin: "https://respon.example.test", theme: "dark", language: "id" });
    // The language picked is the public pages' own; the desk stays Indonesian.
    for (const [path, language] of [
      ["/info", "jv"],
      ["/desk/LA-261126-01", "id"],
    ] as const)
      expect(
        root.loader({
          request: new Request(`https://respon.example.test${path}`, { headers: { cookie: "bahasa=jv" } }),
          context: { origin: "https://respon.example.test" },
        } as Args).language,
      ).toBe(language);
    expect(root.shouldRevalidate({ formAction: "/language" } as Args)).toBe(true);
    expect(root.shouldRevalidate({ formAction: "/theme" } as Args)).toBe(true);
    expect(root.shouldRevalidate({ formAction: "/report" } as Args)).toBe(false);
    expect(root.links().map((link) => (link as { href: string }).href)).toEqual([
      "/favicon-32.png",
      "/apple-touch-icon.png",
      "/manifest.webmanifest",
    ]);
  });

  test("an unknown address answers 404, is not indexed, and leads back home", async () => {
    const loaded = unwrap(notFound.loader({ request: visit() } as Args));
    expect(loaded.init?.status).toBe(404);
    expect(notFound.meta({ data: loaded.data, matches: [] } as Args)).toContainEqual({
      name: "robots",
      content: "noindex, nofollow",
    });
    renderPage(routeElement(NotFoundRoute, { loaderData: loaded.data }), { path: "/nowhere" });
    expect(await screen.findByRole("heading", { name: "Halaman tidak ditemukan" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Ke halaman awal" }).getAttribute("href")).toBe("/");
  });

  test("the app installs with its name, icons and three ways in from the home screen", async () => {
    const answer = manifest.loader();
    expect(answer.headers.get("content-type")).toBe("application/manifest+json");
    const body = (await answer.json()) as {
      name: string;
      start_url: string;
      icons: unknown[];
      shortcuts: { url: string }[];
    };
    expect(body).toMatchObject({
      name: "Respon Bencana BNPB",
      short_name: "Respon Bencana",
      start_url: "/",
      display: "standalone",
    });
    expect(body.icons).toHaveLength(3);
    expect(body.shortcuts.map((one) => one.url)).toEqual(["/report", "/report?emergency=1", "/feed"]);
  });

  test("a follow-up file is read for its reader, its forms answered on it, and a member's link posted for", async () => {
    expect(caseFile.headers()).toEqual({ "cache-control": "private, no-store", "x-robots-tag": "noindex" });
    const FILE = CASE_VIEW.file.id;
    const args = (answers: Record<string, () => Response>, url = `http://localhost/cases/${FILE}`) =>
      ({ request: new Request(url), params: { fileId: FILE }, context: { api: api(answers) } }) as Args;
    const read = unwrap(await caseFile.loader(args({ [`GET /cases/${FILE}`]: json(CASE_VIEW) })));
    expect(read).toMatchObject({ data: { kind: "file", view: CASE_VIEW }, init: { status: 200 } });
    const signIn = unwrap(await caseFile.loader(args({ [`GET /cases/${FILE}`]: json(SAMPLE_FIELD_ERROR, 401) })));
    expect(signIn).toMatchObject({ data: { kind: "signIn" }, init: { status: 401 } });
    // Staff signed out are offered auth's sign-in, back to this file.
    const shown = renderPage(
      routeElement(CaseFileRoute, {
        loaderData: { ...(signIn as { data: object }).data, signInUrl: "/api/auth/sign-in" },
      }),
      { path: `/cases/${FILE}` },
    );
    expect((await screen.findByRole("link", { name: "Masuk dengan akun petugas" })).getAttribute("href")).toBe(
      `/api/auth/sign-in?back=${encodeURIComponent(`/cases/${FILE}`)}`,
    );
    shown.unmount();
    const refused = unwrap(await caseFile.loader(args({ [`GET /cases/${FILE}`]: json(SAMPLE_FIELD_ERROR, 404) })));
    expect(refused).toMatchObject({ data: { kind: "refused" }, init: { status: 404 } });
    expect(caseFile.meta({ data: (read as { data: unknown }).data, matches: [] } as Args)).toContainEqual({
      title: "Data lanjutan BPBD, Respon Bencana BNPB",
    });
    const acting = (answers: Record<string, () => Response>, entries: [string, string][]) =>
      caseFile.action({
        request: post(`http://localhost/cases/${FILE}`, entries),
        params: { fileId: FILE },
        context: { api: api(answers) },
      } as Args);
    const kept = (await acting({ [`POST /cases/${FILE}/records`]: json({ recordId: "x" }) }, [
      ["intent", "record"],
      ["kind", "house"],
    ])) as Response;
    expect(kept.headers.get("location")).toBe(`/cases/${FILE}?kind=house&saved=record`);
    expect(
      await acting({ [`POST /cases/${FILE}/members`]: json({ link: "http://x/abc" }) }, [
        ["intent", "member"],
        ["name", "Uji"],
      ]),
    ).toEqual({ envelope: null, typed: null, link: { link: "http://x/abc", name: "Uji" }, revealed: null });
    expect(
      await acting({ [`POST /cases/${FILE}/records/c1/reveal`]: json({ personal: { name: "Uji" } }) }, [
        ["intent", "reveal"],
        ["recordId", "c1"],
      ]),
    ).toEqual({ envelope: null, typed: null, link: null, revealed: { recordId: "c1", personal: { name: "Uji" } } });
    const failed = unwrap(
      await acting({ [`POST /cases/${FILE}/nil`]: json(SAMPLE_FIELD_ERROR, 409) }, [["intent", "nil"]]),
    );
    expect(failed).toMatchObject({ init: { status: 409 }, data: { envelope: SAMPLE_FIELD_ERROR } });
    const view = renderPage(routeElement(CaseFileRoute, { loaderData: (read as { data: unknown }).data }), {
      path: "/cases/:fileId",
      entry: `/cases/${FILE}`,
    });
    expect(await screen.findByRole("heading", { level: 1, name: "Data lanjutan BPBD" })).toBeTruthy();
    view.unmount();
    const out = renderPage(routeElement(CaseFileRoute, { loaderData: (signIn as { data: unknown }).data }), {
      path: "/cases/x",
    });
    expect(await screen.findByText(/Buka tautan dari petugas BPBD/)).toBeTruthy();
    out.unmount();
    const denied = renderPage(routeElement(CaseFileRoute, { loaderData: (refused as { data: unknown }).data }), {
      path: "/cases/x",
    });
    expect(await screen.findByRole("alert")).toBeTruthy();
    denied.unmount();

    expect(caseJoin.headers()).toEqual({ "cache-control": "private, no-store", "x-robots-tag": "noindex" });
    expect(caseJoin.meta({ data: caseJoin.loader(), matches: [] } as Args)).toContainEqual({
      title: "Data lanjutan BPBD, Respon Bencana BNPB",
    });
    const joined = (await caseJoin.action({
      params: { token: "abc" },
      context: {
        api: api({
          "POST /case-links/abc": () =>
            new Response(JSON.stringify({ fileId: FILE }), { headers: { "set-cookie": "case_access=x; Path=/" } }),
        }),
      },
    } as Args)) as Response;
    expect([joined.status, joined.headers.get("location"), joined.headers.get("set-cookie")]).toEqual([
      303,
      `/cases/${FILE}`,
      "case_access=x; Path=/",
    ]);
    const used = unwrap(
      await caseJoin.action({
        params: { token: "abc" },
        context: { api: api({ "POST /case-links/abc": json(SAMPLE_FIELD_ERROR, 404) }) },
      } as Args),
    );
    expect(used).toMatchObject({ init: { status: 404 } });
    const page = renderPage(routeElement(CaseJoinRoute, { loaderData: caseJoin.loader() }), {
      path: "/cases/join/abc",
    });
    expect(await screen.findByRole("button", { name: "Masuk" })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    page.unmount();
    renderPage(
      routeElement(CaseJoinRoute, { loaderData: caseJoin.loader(), actionData: (used as { data: unknown }).data }),
      {
        path: "/cases/join/abc",
      },
    );
    expect((await screen.findByRole("alert")).textContent).toMatch(/sudah dipakai/);
  });

  test("a report's own page is read on the server, private; a refused one answers with its status", async () => {
    expect(ownReport.headers()).toEqual({ "cache-control": "private, no-store", "x-robots-tag": "noindex" });
    const params = { ticketNumber: "LA-231126-01" };
    const path = "/reports/LA-231126-01";
    const loaded = unwrap(
      await ownReport.loader({
        params,
        request: visit(),
        context: { api: api({ [`GET ${path}`]: json(OWN_REPORT) }) },
      } as Args),
    );
    expect(loaded.init?.status).toBe(200);
    expect(ownReport.meta({ data: loaded.data, matches: [] } as Args)).toContainEqual({
      title: "Laporan saya, Respon Bencana BNPB",
    });
    renderPage(routeElement(OwnReportRoute, { loaderData: loaded.data }), { path: "/reports/LA-231126-01" });
    expect(await screen.findByRole("heading", { level: 1, name: "LA-231126-01" })).toBeTruthy();
    cleanup();

    const missing = json(apiEnvelope("report.notFound"), 404);
    const refused = unwrap(
      await ownReport.loader({ params, request: visit(), context: { api: api({ [`GET ${path}`]: missing }) } } as Args),
    );
    expect(refused.init?.status).toBe(404);
    renderPage(routeElement(OwnReportRoute, { loaderData: refused.data }), { path: "/reports/LA-231126-01" });
    expect(await screen.findByRole("heading", { level: 1, name: "Laporan tidak ditemukan" })).toBeTruthy();
  });

  test("news is started by a post that leads to its draft, or drawn with its refusal", async () => {
    const params = { ticketNumber: "LA-231126-01" };
    const path = "POST /reports/LA-231126-01/follow-ups";
    const request = (action: string) => post("http://localhost/reports/LA-231126-01", [["action", action]]);
    const act = (answer: () => Response) =>
      ownReport.action({ params, request: request("followUp"), context: { api: api({ [path]: answer }) } } as Args);
    const read = () => new Response(null, { status: 204 });
    expect(
      await ownReport.action({
        params,
        request: request("newsRead"),
        context: { api: api({ "POST /reports/LA-231126-01/news": read }) },
      } as Args),
    ).toBeNull();
    // Read news keeps its marks for this visit; any other act reads the page again.
    const revalidates = (action: string | null) => {
      const formData = new FormData();
      if (action !== null) formData.set("action", action);
      return ownReport.shouldRevalidate({
        formData: action === null ? undefined : formData,
        defaultShouldRevalidate: true,
      } as Args);
    };
    expect([revalidates("newsRead"), revalidates("newsStop"), revalidates(null)]).toEqual([false, true, true]);
    const started = (await act(json({ draftId: "d-9" }, 201))) as Response;
    expect([started.status, started.headers.get("location")]).toEqual([303, "/report/d-9"]);
    const closed = apiEnvelope("followUp.closed", { params: { reason: "followUp.closed.tooLate" } });
    const refused = unwrap(await act(json(closed, 409)));
    expect(refused.init?.status).toBe(409);
    const loaded = unwrap(
      await ownReport.loader({
        params,
        request: visit(),
        context: { api: api({ "GET /reports/LA-231126-01": json(OWN_REPORT) }) },
      } as Args),
    );
    renderPage(routeElement(OwnReportRoute, { loaderData: loaded.data, actionData: refused.data }), {
      path: "/reports/LA-231126-01",
    });
    expect((await screen.findByRole("alert")).textContent).toContain("72 jam");
  });

  test("a draft of news that is over leads back to its report", async () => {
    const ended = SAMPLE_DRAFTS.followUpEnded;
    const answer = draft.loader({
      params: { draftId: ended.draftId },
      request: new Request(`http://localhost/report/${ended.draftId}`),
      context: { api: api({ [`GET /drafts/${ended.draftId}`]: json(ended) }) },
    } as Args);
    const thrown = (await answer.catch((response: unknown) => response)) as Response;
    expect([thrown.status, thrown.headers.get("location")]).toEqual([303, "/reports/LA-231126-01?saved=sent"]);
  });

  test("documents are files, read by the reporter and posted for by staff", async () => {
    const file = () => new Response("isi");
    const own = await ownDocument.loader({
      params: { ticketNumber: "LA-1", file: "v1.pdf" },
      context: { api: api({ "GET /reports/LA-1/documents/1/pdf": file }) },
    } as Args);
    expect(await own.text()).toBe("isi");
    const staff = await deskDocument.action({
      params: { ticketNumber: "LA-1" },
      request: post("http://localhost/desk/LA-1/documents", [
        ["version", "1"],
        ["format", "docx"],
      ]),
      context: { api: api({ "POST /desk/reports/LA-1/documents": file }) },
    } as Args);
    expect(await staff.text()).toBe("isi");
  });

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
    expect(screen.getByRole("link", { name: /112/ }).getAttribute("href")).toBe("tel:112");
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
    expect(lost).toEqual({ envelope: null, posted: { text: ["air naik"] }, networkLost: true });
    const answered = { envelope: null, posted: {}, networkLost: false };
    expect(
      await draft.clientAction({ request: post("http://x/", []), serverAction: async () => answered } as Args),
    ).toBe(answered);
    expect(draft.shouldRevalidate({ actionResult: LOST, defaultShouldRevalidate: true } as Args)).toBe(false);
    expect(draft.shouldRevalidate({ actionResult: answered, defaultShouldRevalidate: true } as Args)).toBe(true);
    expect(never).toBeTypeOf("function");
  });
});

describe("theme route", () => {
  test("keeps the choice through the API and returns to the page; a strange return goes home", async () => {
    const calls: unknown[] = [];
    const answer: ApiCall = async (_method, path, body) => {
      calls.push([path, body]);
      return new Response(null, { status: 204, headers: { "set-cookie": "theme=dark; Path=/" } });
    };
    const done = (await theme.action({
      request: post("http://x/theme", [
        ["theme", "dark"],
        ["back", "/desk?view=map"],
      ]),
      context: { api: answer },
    } as Args)) as Response;
    expect(calls).toEqual([["/preferences/theme", { theme: "dark" }]]);
    expect(done.status).toBe(303);
    expect(done.headers.get("location")).toBe("/desk?view=map");
    expect(done.headers.get("set-cookie")).toBe("theme=dark; Path=/");
    const away = (await theme.action({
      request: post("http://x/theme", [
        ["theme", "dark"],
        ["back", "https://evil.example"],
      ]),
      context: { api: answer },
    } as Args)) as Response;
    expect(away.headers.get("location")).toBe("/");
  });
});

describe("language route", () => {
  test("keeps the choice through the API and returns to the report page", async () => {
    const calls: unknown[] = [];
    const answer: ApiCall = async (_method, path, body) => {
      calls.push([path, body]);
      return new Response(null, { status: 204, headers: { "set-cookie": "bahasa=ace; Path=/" } });
    };
    const done = (await language.action({
      request: post("http://x/language", [
        ["language", "ace"],
        ["back", "/report?village=1108012005"],
      ]),
      context: { api: answer },
    } as Args)) as Response;
    expect(calls).toEqual([["/preferences/language", { language: "ace" }]]);
    expect([done.status, done.headers.get("location"), done.headers.get("set-cookie")]).toEqual([
      303,
      "/report?village=1108012005",
      "bahasa=ace; Path=/",
    ]);
  });

  test("with no script, the chooser is a page of its own that goes back where it came from", async () => {
    expect(language.headers()).toEqual({ "cache-control": "private, no-store", "x-robots-tag": "noindex" });
    expect(language.meta({ data: { texts: pickTexts(PAGE_TEXTS.language) }, matches: [] } as Args)[0]).toEqual({
      title: "Pilih bahasa, Respon Bencana BNPB",
    });
    const loaded = language.loader({
      request: new Request("http://x/language?back=%2Freport%3Fvillage%3D1"),
    } as Args);
    expect(loaded.back).toBe("/report?village=1");
    expect(language.loader({ request: new Request("http://x/language?back=https://x.test") } as Args).back).toBe("/");
    renderPage(routeElement(LanguageRoute, { loaderData: loaded }), { path: "/language" });
    expect(await screen.findByRole("heading", { name: "Pilih bahasa Anda" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Tutup" }).getAttribute("href")).toBe("/report?village=1");
  });
});
