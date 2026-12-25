import { cleanup, screen } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import type { Nation } from "../../src/contract/outlook";
import { SAMPLE_FIELD_ERROR, SAMPLE_ME } from "../../src/testing/samples";
import { FEED_ENTRY } from "../testing/feed";
import { renderPage } from "../testing/render";
import { type Args, api, json, post, routeElement, unwrap, visit } from "../testing/routes";
import HomeRoute, * as home from "./home";
import OfflineRoute, * as offline from "./offline";
import ReportsRoute, * as reports from "./reports";

const NATION: Nation = {
  madeAt: "2026-12-24T15:02:00+07:00",
  version: "2026-12-24T15:02:00+07:00 2026-12-24",
  counts: { awas: 1, siaga: 0, waspada: 0 },
  marks: [{ code: "32.01", name: "Kab. Bogor", level: 3, threats: ["LSR"], x: 611, y: 653, label: null }],
  also: { code: "35.24", name: "Kab. Lamongan", level: 3, threats: ["BNJ"], ratio: 0.9 },
};
const { id, hazardType, status, place, centre, eventTime, sentAt } = FEED_ENTRY;
const NEWEST = [{ id, hazardType, status, place, centre, eventTime, sentAt }];
// The forecast over the country and the newest events, as the home asks for them beside Laporan saya.
const forecast = { "GET /outlook/nation": json(NATION), "GET /feed/newest": json({ entries: NEWEST }) };

describe("Laporan saya and the home", () => {
  test("the home reads the open drafts on the server, and survives when it cannot", async () => {
    const sought = [
      { id: "m1", name: "Uji Hilang", status: "open", villageName: "Uji", createdAt: "2026-11-26T03:00:00.000Z" },
    ];
    const answered = await home.loader({
      request: visit(),
      context: { api: api({ ...forecast, "GET /me": json(SAMPLE_ME), "GET /missing/mine": json(sought) }) },
    } as Args);
    const read = answered.data;
    expect(answered.init?.status).toBe(200);
    expect(read.me).toEqual(SAMPLE_ME);
    expect(read.missing).toEqual(sought);
    expect(read.nation).toEqual(NATION);
    expect(read.newest).toEqual(NEWEST);
    const failed = await home.loader({
      request: visit(),
      context: {
        api: api({
          "GET /outlook/nation": json(SAMPLE_FIELD_ERROR, 503),
          "GET /me": json(SAMPLE_FIELD_ERROR, 503),
          "GET /missing/mine": json(SAMPLE_FIELD_ERROR, 429),
        }),
      },
    } as Args);
    const down = failed.data;
    expect([down.me, down.nation, down.newest]).toEqual([null, null, []]);
    // Any answer that is not a list is a read that failed, never "none"; the page answers 503 so the
    // worker keeps its good copy.
    expect(down.missing).toBeNull();
    expect(failed.init?.status).toBe(503);
    const stranger = await home.loader({
      request: visit(),
      context: {
        api: api({ ...forecast, "GET /me": json(SAMPLE_ME), "GET /missing/mine": json(SAMPLE_FIELD_ERROR, 401) }),
      },
    } as Args);
    // A device that never said who reports has no missing persons.
    expect([stranger.data.missing, stranger.init?.status]).toEqual([[], 200]);
    const missingDown = await home.loader({
      request: visit(),
      context: {
        api: api({
          "GET /outlook/nation": json(null),
          "GET /me": json(SAMPLE_ME),
          "GET /missing/mine": json(SAMPLE_FIELD_ERROR, 503),
        }),
      },
    } as Args);
    expect(missingDown.data.missing).toBeNull();
    expect(missingDown.init?.status).toBe(503);
    // A forecast that cannot be read never makes the home a failed page.
    const quiet = await home.loader({
      request: visit(),
      context: {
        api: api({ "GET /outlook/nation": json(null, 503), "GET /me": json(SAMPLE_ME), "GET /missing/mine": json([]) }),
      },
    } as Args);
    expect([quiet.data.nation, quiet.init?.status]).toEqual([null, 200]);
    renderPage(routeElement(HomeRoute, { loaderData: read }), { path: "/" });
    expect((await screen.findAllByRole("link", { name: "Lapor bencana" })).length).toBeGreaterThan(0);
    // The hero's door, beside the menus' own way to the emergency page.
    expect(screen.getAllByRole("link", { name: "Lapor darurat" }).map((link) => link.getAttribute("href"))).toContain(
      "/report?emergency=1",
    );
    // Under it, a regency the map leaves out and the newest event.
    expect(screen.getByRole("link", { name: "Kab. Lamongan Awas, Banjir" })).toBeTruthy();
    expect(screen.getByText("Uji Satu, Aceh Utara")).toBeTruthy();
    // One tap is no longer offered on the home page, even where a reporter is known.
    expect(screen.queryByRole("link", { name: "Darurat sekali ketuk" })).toBeNull();
    cleanup();
    renderPage(routeElement(HomeRoute, { loaderData: down }), { path: "/" });
    expect((await screen.findAllByRole("link", { name: "Lapor darurat" })).length).toBeGreaterThan(0);
    expect(screen.queryByRole("link", { name: "Darurat sekali ketuk" })).toBeNull();
    expect(screen.getByText("Laporan Anda belum bisa dimuat sekarang. Coba lagi dari Laporan saya.")).toBeTruthy();
    cleanup();
    // A missing person reported, and no report sent: the summary leads to where it is listed.
    renderPage(routeElement(HomeRoute, { loaderData: { ...read, me: { ...SAMPLE_ME, reports: [] } } }), { path: "/" });
    expect((await screen.findByRole("link", { name: "Lihat semua laporan" })).getAttribute("href")).toBe("/reports");
  });

  test("Laporan saya is read on the server, private, and opens a tracking link from another device", async () => {
    expect(reports.headers()).toEqual({ "cache-control": "private, no-store", "x-robots-tag": "noindex" });
    const read = (
      await reports.loader({
        request: visit("/reports"),
        context: { api: api({ "GET /me": json(SAMPLE_ME), "GET /missing/mine": json([]) }) },
      } as Args)
    ).data;
    expect(read.me).toEqual(SAMPLE_ME);
    expect(read.missing).toEqual([]);
    expect(read.savedAt.zone).toBe("WIB");
    const head = reports.meta({ data: read, matches: [] } as Args);
    expect(head).toContainEqual({ title: "Laporan saya, Respon Bencana BNPB" });
    expect(head).toContainEqual({ name: "robots", content: "noindex, nofollow" });
    const token = "0123456789abcdef0123456789abcdef";
    const opened = (await reports.action({
      request: post("http://x/reports", [["link", `https://lapor.example/track#t=${token}`]]),
    } as Args)) as Response;
    expect(opened.status).toBe(303);
    expect(opened.headers.get("location")).toBe(`/track#t=${token}`);
    // A ticket number alone, another page's link, or a token no link carries opens nothing.
    for (const pasted of [
      "LA-231126-01",
      `https://lapor.example/reports#t=${token}`,
      "/track#t=x",
      "/track",
      "http://[",
      "",
    ]) {
      const refused = unwrap(await reports.action({ request: post("http://x/reports", [["link", pasted]]) } as Args));
      expect([refused.data, refused.init?.status]).toEqual([{ pasted }, 400]);
    }
    const blank = unwrap(await reports.action({ request: post("http://x/reports", []) } as Args));
    expect(blank.data).toEqual({ pasted: "" });
    // One that got no answer stays in its field, which says so, and the list is not read again.
    const own = (serverAction: () => Promise<unknown>) =>
      reports.clientAction({ request: post("http://x/reports", [["link", "/track#t=x"]]), serverAction } as Args);
    const lost = await own(() => Promise.reject(new TypeError("Failed to fetch")));
    expect(lost).toEqual({ pasted: "/track#t=x", networkLost: true });
    expect(await own(async () => ({ pasted: "x" }))).toEqual({ pasted: "x" });
    const again = (actionResult: unknown) =>
      reports.shouldRevalidate({ actionResult, defaultShouldRevalidate: true } as Args);
    expect([again(lost), again(undefined)]).toEqual([false, true]);
    const stays = renderPage(routeElement(ReportsRoute, { loaderData: read, actionData: lost }), { path: "/reports" });
    expect(await screen.findByText("Perlu sinyal untuk melanjutkan")).toBeTruthy();
    expect(screen.getByDisplayValue("/track#t=x")).toBeTruthy();
    stays.unmount();
    renderPage(routeElement(ReportsRoute, { loaderData: read, actionData: undefined }), { path: "/reports" });
    expect(await screen.findByRole("heading", { level: 1, name: "Laporan saya" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /LA-231126-01/ }).getAttribute("href")).toBe("/reports/LA-231126-01");
  });

  test("the no-signal page offers the call and the way home, runs no script, and is never listed", async () => {
    expect(offline.handle).toEqual({ script: false });
    expect(offline.headers()).toEqual({ "cache-control": "no-store", "x-robots-tag": "noindex" });
    const loaded = offline.loader({ request: visit("/offline"), context: {} } as Args);
    expect(offline.meta({ data: loaded, matches: [] } as Args)).toEqual([
      { title: "Tidak ada sinyal, Respon Bencana BNPB" },
      { name: "robots", content: "noindex, nofollow" },
    ]);
    renderPage(routeElement(OfflineRoute, { loaderData: loaded }), { path: "/offline" });
    expect(await screen.findByRole("heading", { level: 1, name: "Tidak ada sinyal" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /112/ }).getAttribute("href")).toBe("tel:112");
    expect(screen.getByRole("link", { name: "Ke halaman awal" }).getAttribute("href")).toBe("/");
    // No switch that needs the service, and no menu whose pages may not be kept.
    expect(screen.queryByRole("navigation")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
