import { cleanup, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { PAGE_TEXTS, pickTexts } from "../lib/texts.server";
import { SUMMARY } from "../testing/desk";
import { renderPage } from "../testing/render";
import { type Args, api, json, post, routeElement, unwrap } from "../testing/routes";
import DeskRoute, * as desk from "./desk";
import DeskReportRoute, * as deskReport from "./deskReport";

afterEach(() => vi.unstubAllGlobals());

describe("desk routes", () => {
  const QUEUE = { account: { label: "Petugas Uji" }, items: [], total: 0, page: 1, pageCount: 0 };
  const signInFirst = {
    error: { code: "auth.staffSignInFirst", copyKey: "error.auth.staffSignInFirst", params: {} },
    fields: [],
    retryAt: null,
    draft: null,
  };
  const notAllowed = {
    ...signInFirst,
    error: { code: "desk.notAllowed", copyKey: "error.desk.notAllowed", params: {} },
  };

  test("desk pages are private, not indexed, and titled from the catalogue", () => {
    for (const route of [desk, deskReport])
      expect(route.headers()).toEqual({ "cache-control": "private, no-store", "x-robots-tag": "noindex" });
    expect(desk.meta({ data: { texts: pickTexts(PAGE_TEXTS.desk) }, matches: [] } as Args)[0]).toEqual({
      title: "Meja laporan, Respon Bencana BNPB",
    });
    expect(deskReport.meta({ data: { texts: pickTexts(PAGE_TEXTS.desk) }, matches: [] } as Args)[0]).toEqual({
      title: "Meja laporan, Respon Bencana BNPB",
    });
  });

  test("the queue, the sign-in form, and a refusal with its status", async () => {
    const load = async (answer: () => Response) =>
      unwrap(
        await desk.loader({
          request: new Request("http://x/desk?view=list"),
          context: { api: api({ "GET /desk/reports": answer, "GET /desk/summary": json(SUMMARY) }) },
        } as Args),
      );
    const queue = await load(json(QUEUE));
    expect(queue.init?.status).toBe(200);
    renderPage(routeElement(DeskRoute, { loaderData: queue.data, actionData: undefined }), { path: "/desk" });
    expect(await screen.findAllByText("Pusdalops BNPB, Petugas Uji")).toHaveLength(2);
    cleanup();
    const signIn = await load(json(signInFirst, 401));
    renderPage(routeElement(DeskRoute, { loaderData: signIn.data, actionData: undefined }), { path: "/desk" });
    expect(await screen.findByRole("heading", { name: "Masuk meja laporan" })).toBeTruthy();
    cleanup();
    const refused = await load(json(notAllowed, 403));
    expect(refused.init?.status).toBe(403);
    renderPage(routeElement(DeskRoute, { loaderData: refused.data, actionData: undefined }), { path: "/desk" });
    expect(await screen.findByRole("heading", { name: "Meja laporan belum bisa dibuka" })).toBeTruthy();
  });

  test("a filter the service does not know opens the desk without it, once", async () => {
    const replace = vi.fn();
    vi.stubGlobal("location", { replace });
    const texts = pickTexts(PAGE_TEXTS.desk);
    for (const [entry, status, times] of [
      ["/desk?view=list&has=ringing", 400, 1],
      ["/desk?view=list", 400, 0],
      ["/desk?view=list&has=ringing", 503, 0],
    ] as const) {
      const loaderData = { kind: "refused", status, texts, envelope: notAllowed };
      renderPage(routeElement(DeskRoute, { loaderData, actionData: undefined }), { path: "/desk", entry });
      await screen.findByRole("heading", { name: "Meja laporan belum bisa dibuka" });
      expect(replace.mock.calls).toEqual(Array(times).fill(["/desk?view=list"]));
      replace.mockClear();
      cleanup();
    }
  });

  test("signing in redirects with the cookie; a refused code renders with its status", async () => {
    const signed = await desk.action({
      request: post("http://x/desk", [["code", "abc"]]),
      context: {
        api: api({ "POST /desk/session": () => new Response(null, { status: 204, headers: { "set-cookie": "s=1" } }) }),
      },
    } as Args);
    expect((signed as Response).status).toBe(303);
    expect((signed as Response).headers.get("set-cookie")).toBe("s=1");
    const refused = unwrap(
      await desk.action({
        request: post("http://x/desk", [["code", "x"]]),
        context: { api: api({ "POST /desk/session": json(signInFirst, 422) }) },
      } as Args),
    );
    expect(refused.init?.status).toBe(422);
  });

  test("a report, the sign-in form, a refusal, and an open posted then redirected", async () => {
    const REPORT = {
      ticketNumber: "LA-241126-01",
      status: "seen",
      hazardType: "flood",
      hazardSubtype: "unknown",
      place: { villageName: "A", districtName: "B", regencyName: "C" },
      eventTime: { kind: "olderThan30Days" },
      sentAt: { utc: "2026-11-24T02:30:00.000Z", zone: "WIB" },
      completePercent: 50,
      cluster: null,
      photoCount: 0,
      numberUnverified: false,
      emergency: null,
      alarm: null,
      offline: null,
      taker: null,
      account: { label: "Petugas Uji" },
      reporter: {
        role: "citizen",
        identity: { name: "Uji Satu", number: "+6280000000001", officerRegency: null, officerPosition: null },
      },
      groups: [],
      history: [],
      reporterWords: [],
      photos: [],
      videos: [],
      event: null,
      officers: null,
      comments: null,
      caseFile: null,
      nextStatuses: [],
      revision: 0,
      mayTake: false,
      point: null,
      revisable: [],
      offeredActions: [],
      actions: [],
      proofs: [],
      replies: [],
      versions: [],
      impact: { dead: null, missing: null, injured: null, displaced: null, houses: null },
      assignment: { area: "11.08", name: "Aceh Utara" },
      doubt: null,
      confirmed: false,
      doubtCase: null,
      estimate: null,
      backing: null,
      quake: null,
      slideNote: null,
      triage: { tier: "sedang", score: 50, reasons: ["searched", "modelLikely"] },
      level: "belumTerkonfirmasi",
      evidence: { supports: [], against: [], missing: ["noReading"], said: null },
    };
    const load = async (answer: () => Response) =>
      unwrap(
        await deskReport.loader({
          params: { ticketNumber: "LA-241126-01" },
          context: {
            api: api({
              "GET /desk/reports/LA-241126-01": answer,
              "GET /desk/summary": json(SUMMARY),
              "GET /desk/areas": json({ areas: [] }),
            }),
          },
        } as Args),
      );
    const read = await load(json(REPORT));
    renderPage(routeElement(DeskReportRoute, { loaderData: read.data, actionData: undefined }), {
      path: "/desk/x",
    });
    expect(await screen.findByRole("heading", { name: "LA-241126-01" })).toBeTruthy();
    expect(deskReport.meta({ data: read.data, matches: [] } as Args)[0]).toEqual({
      title: "LA-241126-01, Meja laporan, Respon Bencana BNPB",
    });
    expect(deskReport.meta({ data: undefined, matches: [] } as Args)).toEqual([]);
    cleanup();
    const signIn = await load(json(signInFirst, 401));
    renderPage(routeElement(DeskReportRoute, { loaderData: signIn.data, actionData: undefined }), {
      path: "/desk/x",
    });
    expect(await screen.findByRole("heading", { name: "Masuk meja laporan" })).toBeTruthy();
    cleanup();
    const refused = await load(json(notAllowed, 404));
    expect(refused.init?.status).toBe(404);
    renderPage(routeElement(DeskReportRoute, { loaderData: refused.data, actionData: undefined }), {
      path: "/desk/x",
    });
    expect(await screen.findByRole("heading", { name: "Meja laporan belum bisa dibuka" })).toBeTruthy();
    cleanup();
    const missing = await load(
      json({ ...notAllowed, error: { ...notAllowed.error, code: "desk.reportNotFound" } }, 404),
    );
    renderPage(routeElement(DeskReportRoute, { loaderData: missing.data, actionData: undefined }), {
      path: "/desk/x",
    });
    expect(await screen.findByRole("heading", { name: "Laporan tidak ditemukan" })).toBeTruthy();
    cleanup();
    // A refused open shows above the report it was for.
    renderPage(
      routeElement(DeskReportRoute, {
        loaderData: read.data,
        actionData: { envelope: notAllowed, typed: null, identity: null, officer: null, trackingLink: null },
      }),
      {
        path: "/desk/LA-241126-01",
      },
    );
    expect((await screen.findByRole("alert")).textContent).toContain("belum berhak");
    const viewed = await deskReport.action({
      params: { ticketNumber: "LA-241126-01" },
      request: post("http://x/desk/LA-241126-01", []),
      context: { api: api({ "POST /desk/reports/LA-241126-01/view": json(REPORT) }) },
    } as Args);
    expect((viewed as Response).headers.get("location")).toBe("/desk/LA-241126-01");
    const opened = await deskReport.action({
      params: { ticketNumber: "LA-241126-01" },
      request: post("http://x/desk/LA-241126-01", [["action", "opened"]]),
      context: { api: api({ "POST /desk/reports/LA-241126-01/view": json(REPORT) }) },
    } as Args);
    expect(opened).toBeNull();
    const who = { name: "Uji Satu", number: "+6280000000001", officerRegency: null, officerPosition: null };
    const asked = unwrap(
      await deskReport.action({
        params: { ticketNumber: "LA-241126-01" },
        request: post("http://x/desk/LA-241126-01", [["action", "identity"]]),
        context: { api: api({ "POST /desk/reports/LA-241126-01/identity": json(who) }) },
      } as Args),
    );
    expect(asked.data).toEqual({ envelope: null, typed: null, identity: who, officer: null, trackingLink: null });
    const number = { profileId: "profile-a", number: "+628001108001" };
    const opened2 = unwrap(
      await deskReport.action({
        params: { ticketNumber: "LA-241126-01" },
        request: post("http://x/desk/LA-241126-01", [
          ["action", "officerNumber"],
          ["profileId", "profile-a"],
        ]),
        context: { api: api({ "POST /desk/reports/LA-241126-01/officers/profile-a/number": json(number) }) },
      } as Args),
    );
    expect(opened2.data).toEqual({ envelope: null, typed: null, identity: null, officer: number, trackingLink: null });
    const link = "https://respon.example/track#t=00112233445566778899aabbccddeeff";
    const given = unwrap(
      await deskReport.action({
        params: { ticketNumber: "LA-241126-01" },
        request: post("http://x/desk/LA-241126-01", [["action", "trackingLink"]]),
        context: { api: api({ "POST /desk/reports/LA-241126-01/tracking-link": json({ link }) }) },
      } as Args),
    );
    expect(given.data).toEqual({ envelope: null, typed: null, identity: null, officer: null, trackingLink: link });
    const limited = unwrap(
      await deskReport.action({
        params: { ticketNumber: "LA-241126-01" },
        request: post("http://x/desk/LA-241126-01", []),
        context: { api: api({ "POST /desk/reports/LA-241126-01/view": json(notAllowed, 403) }) },
      } as Args),
    );
    expect(limited.init?.status).toBe(403);
  });
});
