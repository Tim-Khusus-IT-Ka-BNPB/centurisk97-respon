import { cleanup, screen } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { envelope as apiEnvelope } from "../../src/api/envelope";
import { SAMPLE_DRAFTS, SAMPLE_FIELD_ERROR } from "../../src/testing/samples";
import { CASE_VIEW } from "../testing/cases";
import { OWN_REPORT } from "../testing/ownReport";
import { renderPage } from "../testing/render";
import { type Args, api, json, post, routeElement, unwrap, visit } from "../testing/routes";
import CaseFileRoute, * as caseFile from "./caseFile";
import CaseJoinRoute, * as caseJoin from "./caseJoin";
import * as deskDocument from "./deskDocument";
import * as draft from "./draft";
import * as ownDocument from "./ownDocument";
import OwnReportRoute, * as ownReport from "./ownReport";

describe("route modules", () => {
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
      title: "LA-231126-01, Laporan saya, Respon Bencana BNPB",
    });
    expect(ownReport.meta({ data: undefined, matches: [] } as Args)).toEqual([]);
    renderPage(routeElement(OwnReportRoute, { loaderData: loaded.data }), { path: "/reports/LA-231126-01" });
    expect(await screen.findByRole("heading", { level: 1, name: "LA-231126-01" })).toBeTruthy();
    cleanup();

    const refused = async (code: Parameters<typeof apiEnvelope>[0], status: number) => {
      const answer = json(apiEnvelope(code), status);
      const load = unwrap(
        await ownReport.loader({
          params,
          request: visit(),
          context: { api: api({ [`GET ${path}`]: answer }) },
        } as Args),
      );
      expect(load.init?.status).toBe(status);
      const [title] = ownReport.meta({ data: load.data, matches: [] } as Args);
      expect(title).toEqual({
        title: `${status < 500 ? "Laporan tidak ditemukan" : "Laporan saya"}, Respon Bencana BNPB`,
      });
      return renderPage(routeElement(OwnReportRoute, { loaderData: load.data }), { path });
    };
    // Not this device's, or a device with no report at all: the way on is a tracking link, pasted in Laporan saya.
    for (const [code, status] of [
      ["report.notFound", 404],
      ["auth.signInFirst", 401],
    ] as const) {
      const page = await refused(code, status);
      expect(await screen.findByRole("heading", { level: 1, name: "Laporan tidak ditemukan" })).toBeTruthy();
      expect(screen.getByText(/lewat tautan lacak\.$/)).toBeTruthy();
      const way = screen.getByRole("link", { name: "Laporan dari perangkat lain" });
      expect(way.getAttribute("href")).toBe("/reports#reports-link");
      expect(screen.queryByRole("link", { name: "Muat ulang" })).toBeNull();
      page.unmount();
    }
    // A service that fails for a moment: the same address again.
    await refused("request.unavailable", 503);
    expect((await screen.findByRole("link", { name: "Muat ulang" })).getAttribute("href")).toBe(path);
    expect(screen.queryByRole("link", { name: "Laporan dari perangkat lain" })).toBeNull();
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
    cleanup();

    // With script, an act that got no answer keeps the page as it is and says so by its button.
    const acted = (action: string, serverAction: () => Promise<unknown>) =>
      ownReport.clientAction({ request: request(action), serverAction } as Args);
    const offline = () => Promise.reject(new TypeError("Failed to fetch"));
    expect(await acted("newsStop", async () => refused.data)).toBe(refused.data);
    // Refused, nothing changed, so the page is not read again under the button that was pressed.
    expect(ownReport.shouldRevalidate({ actionResult: refused.data, defaultShouldRevalidate: true } as Args)).toBe(
      false,
    );
    for (const [action, region, words] of [
      ["newsStop", "Kabar petugas", /^Belum tersimpan\./],
      ["followUp", "Tambah kabar", /^Sambungan internet mungkin terputus/],
    ] as const) {
      const lost = await acted(action, offline);
      expect(ownReport.shouldRevalidate({ actionResult: lost, defaultShouldRevalidate: true } as Args)).toBe(false);
      renderPage(routeElement(OwnReportRoute, { loaderData: loaded.data, actionData: lost }), {
        path: "/reports/LA-231126-01",
      });
      const told = await screen.findByRole("alert");
      expect(told.textContent).toMatch(words);
      expect(screen.getByRole("region", { name: region }).contains(told)).toBe(true);
      cleanup();
    }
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
      request: new Request("http://localhost/reports/LA-1/v1.pdf"),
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
});
