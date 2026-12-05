import { cleanup, screen } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { PAGE_TEXTS, pickTexts } from "../lib/texts.server";
import { SUMMARY } from "../testing/desk";
import { renderPage } from "../testing/render";
import { type Args, json, post, routeElement, unwrap } from "../testing/routes";
import DeskBlocksRoute, * as deskBlocks from "./deskBlocks";
import DeskCasesRoute, * as deskCases from "./deskCases";
import DeskMissingRoute, * as deskMissing from "./deskMissing";
import DeskSlidesRoute, * as deskSlides from "./deskSlides";
import DeskSourcesRoute, * as deskSources from "./deskSources";

describe("desk routes", () => {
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

  test("follow-up files: the list, one status of it, the sign-in form and a refusal", async () => {
    expect(deskCases.headers()).toEqual({ "cache-control": "private, no-store", "x-robots-tag": "noindex" });
    expect(deskCases.meta({ data: { texts: pickTexts(PAGE_TEXTS.desk) }, matches: [] } as Args)[0]).toEqual({
      title: "Meja laporan, Respon Bencana BNPB",
    });
    const opened = { utc: "2026-11-26T03:00:00.000Z", zone: "WIB" };
    const files = [
      {
        id: "a".repeat(16),
        ticketNumber: "LA-261126-01",
        regencyCode: "11.08",
        regencyName: "Aceh Utara",
        status: "proposed",
        openedAt: opened,
      },
      {
        id: "b".repeat(16),
        ticketNumber: "LA-261126-02",
        regencyCode: "11.08",
        regencyName: "Aceh Utara",
        status: "open",
        openedAt: opened,
      },
    ];
    const asked: string[] = [];
    const load = async (url: string, answer: () => Response) =>
      unwrap(
        await deskCases.loader({
          request: new Request(url),
          context: {
            api: async (_m: string, path: string) => {
              asked.push(path);
              return path === "/desk/summary" ? json(SUMMARY)() : answer();
            },
          },
        } as Args),
      );
    const show = (loaderData: unknown) =>
      renderPage(routeElement(DeskCasesRoute, { loaderData }), { path: "/desk/cases" });
    const waiting = await load("http://x/desk/cases?status=proposed", json({ files: [files[0]] }));
    expect(waiting.data).toMatchObject({ kind: "cases", status: "proposed", files: [files[0]] });
    expect((await load("http://x/desk/cases?status=gone", json({ files }))).data).toMatchObject({
      status: null,
      files,
    });
    // The state is read by the API, not picked from a page of it.
    expect(asked.filter((path) => path !== "/desk/summary")).toEqual(["/desk/cases?status=proposed", "/desk/cases"]);
    show(waiting.data);
    expect(await screen.findByRole("heading", { level: 1, name: "Berkas data lanjutan" })).toBeTruthy();
    cleanup();
    show((await load("http://x/desk/cases", json(signInFirst, 401))).data);
    expect(await screen.findByRole("heading", { name: "Masuk meja laporan" })).toBeTruthy();
    cleanup();
    const refused = await load("http://x/desk/cases", json(notAllowed, 403));
    expect(refused.init?.status).toBe(403);
    show(refused.data);
    expect(await screen.findByRole("heading", { name: "Meja laporan belum bisa dibuka" })).toBeTruthy();
    cleanup();
  });

  test("missing persons: the list by status, the sign-in form, a refusal, and a move", async () => {
    expect(deskMissing.headers()).toEqual({ "cache-control": "private, no-store", "x-robots-tag": "noindex" });
    expect(deskMissing.meta({ data: { texts: pickTexts(PAGE_TEXTS.desk) }, matches: [] } as Args)[0]).toEqual({
      title: "Meja laporan, Respon Bencana BNPB",
    });
    const asked: string[] = [];
    const load = async (url: string, answer: () => Response) =>
      unwrap(
        await deskMissing.loader({
          request: new Request(url),
          context: {
            api: async (_method: string, path: string) => {
              asked.push(path);
              return path === "/desk/summary" ? json(SUMMARY)() : answer();
            },
          },
        } as Args),
      );
    const show = (loaderData: unknown, actionData?: unknown) =>
      renderPage(routeElement(DeskMissingRoute, { loaderData, actionData }), { path: "/desk/missing" });
    const listed = await load("http://x/desk/missing?status=toSar&saved=1", json({ items: [] }));
    expect(listed.data).toMatchObject({ kind: "missing", status: "toSar", saved: true, items: [] });
    expect((await load("http://x/desk/missing?status=gone", json({ items: [] }))).data).toMatchObject({
      status: null,
      saved: false,
    });
    expect(asked.filter((path) => path !== "/desk/summary")).toEqual(["/desk/missing?status=toSar", "/desk/missing"]);
    show(listed.data);
    expect(await screen.findByRole("heading", { level: 1, name: "Orang dicari" })).toBeTruthy();
    cleanup();
    show((await load("http://x/desk/missing", json(signInFirst, 401))).data);
    expect(await screen.findByRole("heading", { name: "Masuk meja laporan" })).toBeTruthy();
    cleanup();
    const refused = await load("http://x/desk/missing", json(notAllowed, 403));
    expect(refused.init?.status).toBe(403);
    show(refused.data);
    expect(await screen.findByRole("heading", { name: "Meja laporan belum bisa dibuka" })).toBeTruthy();
    cleanup();
    const sent: unknown[] = [];
    const moved = (url: string, answer: () => Response) =>
      deskMissing.action({
        request: post(url, [
          ["id", "abc"],
          ["to", "foundSafe"],
          ["note", "Di posko"],
        ]),
        context: {
          api: async (_method: string, path: string, body: unknown) => {
            sent.push([path, body]);
            return answer();
          },
        },
      } as Args);
    const done = (await moved("http://x/desk/missing?status=open", json({}))) as Response;
    expect([done.status, done.headers.get("location")]).toEqual([303, "/desk/missing?status=open&saved=1#orang-abc"]);
    const plain = (await moved("http://x/desk/missing", json({}))) as Response;
    expect(plain.headers.get("location")).toBe("/desk/missing?saved=1#orang-abc");
    expect(sent[0]).toEqual(["/desk/missing/abc/status", { to: "foundSafe", note: "Di posko" }]);
    const again = unwrap(await moved("http://x/desk/missing", json(notAllowed, 409)));
    expect(again.init?.status).toBe(409);
    show(listed.data, again.data);
    expect(await screen.findByText(/^Akun ini belum berhak/)).toBeTruthy();
  });

  test("Rawan longsor: the list, the sign-in form and a refusal", async () => {
    expect(deskSlides.headers()).toEqual({ "cache-control": "private, no-store", "x-robots-tag": "noindex" });
    expect(deskSlides.meta({ data: { texts: pickTexts(PAGE_TEXTS.desk) }, matches: [] } as Args)[0]).toEqual({
      title: "Meja laporan, Respon Bencana BNPB",
    });
    const load = async (answer: () => Response) =>
      unwrap(
        await deskSlides.loader({
          context: {
            api: async (_method: string, path: string) => (path === "/desk/summary" ? json(SUMMARY)() : answer()),
          },
        } as Args),
      );
    const show = (loaderData: unknown) =>
      renderPage(routeElement(DeskSlidesRoute, { loaderData }), { path: "/desk/landslides" });
    const listed = await load(json({ account: { label: "Pusdalops" }, levelsRead: true, regencies: [] }));
    show(listed.data);
    expect(await screen.findByRole("heading", { level: 1, name: "Rawan longsor" })).toBeTruthy();
    cleanup();
    show((await load(json(signInFirst, 401))).data);
    expect(await screen.findByRole("heading", { name: "Masuk meja laporan" })).toBeTruthy();
    cleanup();
    const refused = await load(json(notAllowed, 403));
    expect(refused.init?.status).toBe(403);
    show(refused.data);
    expect(await screen.findByRole("heading", { name: "Meja laporan belum bisa dibuka" })).toBeTruthy();
  });

  test("Sumber data: the list, the sign-in form and a refusal", async () => {
    expect(deskSources.headers()).toEqual({ "cache-control": "private, no-store", "x-robots-tag": "noindex" });
    expect(deskSources.meta({ data: { texts: pickTexts(PAGE_TEXTS.desk) }, matches: [] } as Args)[0]).toEqual({
      title: "Meja laporan, Respon Bencana BNPB",
    });
    const load = async (answer: () => Response) =>
      unwrap(
        await deskSources.loader({
          context: {
            api: async (_method: string, path: string) => (path === "/desk/summary" ? json(SUMMARY)() : answer()),
          },
        } as Args),
      );
    const show = (loaderData: unknown) =>
      renderPage(routeElement(DeskSourcesRoute, { loaderData }), { path: "/desk/sources" });
    const listed = await load(json({ account: { label: "Pusdalops" }, away: null, sources: [] }));
    show(listed.data);
    expect(await screen.findByRole("heading", { level: 1, name: "Sumber data" })).toBeTruthy();
    cleanup();
    show((await load(json(signInFirst, 401))).data);
    expect(await screen.findByRole("heading", { name: "Masuk meja laporan" })).toBeTruthy();
    cleanup();
    const refused = await load(json(notAllowed, 403));
    expect(refused.init?.status).toBe(403);
    show(refused.data);
    expect(await screen.findByRole("heading", { name: "Meja laporan belum bisa dibuka" })).toBeTruthy();
  });

  test("chat blocks: the list and page asked, the sign-in form, a refusal, a lift and a device blocked on the same page", async () => {
    expect(deskBlocks.headers()).toEqual({ "cache-control": "private, no-store", "x-robots-tag": "noindex" });
    expect(deskBlocks.meta({ data: { texts: pickTexts(PAGE_TEXTS.desk) }, matches: [] } as Args)[0]).toEqual({
      title: "Meja laporan, Respon Bencana BNPB",
    });
    const view = {
      list: "blocked",
      counts: { blocked: 0, flagged: 0 },
      page: 1,
      pageCount: 0,
      blocks: [],
      flagged: [],
    };
    const asked: string[] = [];
    const load = async (url: string, answer: () => Response) =>
      unwrap(
        await deskBlocks.loader({
          request: new Request(url),
          context: {
            api: async (_method: string, path: string) => {
              asked.push(path);
              return path === "/desk/summary" ? json(SUMMARY)() : answer();
            },
          },
        } as Args),
      );
    const show = (loaderData: unknown, actionData?: unknown) =>
      renderPage(routeElement(DeskBlocksRoute, { loaderData, actionData }), { path: "/desk/blocks" });
    const listed = await load("http://x/desk/blocks?saved=lifted", json(view));
    expect(listed.data).toMatchObject({ kind: "blocks", saved: "lifted", view });
    expect((await load("http://x/desk/blocks?saved=blocked", json(view))).data).toMatchObject({ saved: "blocked" });
    expect((await load("http://x/desk/blocks?saved=x", json(view))).data).toMatchObject({ saved: null });
    await load("http://x/desk/blocks?list=flagged&page=2&saved=x", json(view));
    expect(asked.filter((path) => path !== "/desk/summary")).toEqual([
      "/desk/blocks",
      "/desk/blocks",
      "/desk/blocks",
      "/desk/blocks?list=flagged&page=2",
    ]);
    show(listed.data);
    expect(await screen.findByRole("heading", { level: 1, name: "Obrolan diblokir" })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("Blokir dibuka");
    cleanup();
    show((await load("http://x/desk/blocks", json(signInFirst, 401))).data);
    expect(await screen.findByRole("heading", { name: "Masuk meja laporan" })).toBeTruthy();
    cleanup();
    const refused = await load("http://x/desk/blocks", json(notAllowed, 403));
    expect(refused.init?.status).toBe(403);
    show(refused.data);
    expect(await screen.findByRole("heading", { name: "Meja laporan belum bisa dibuka" })).toBeTruthy();
    cleanup();
    const sent: unknown[] = [];
    const acted = (entries: [string, string][], answer: () => Response, url = "http://x/desk/blocks") =>
      deskBlocks.action({
        request: post(url, entries),
        context: {
          api: async (_method: string, path: string, body: unknown) => {
            sent.push([path, body]);
            return answer();
          },
        },
      } as Args);
    const lifted = (await acted(
      [
        ["action", "lift"],
        ["id", "b-1"],
      ],
      json({}),
    )) as Response;
    expect([lifted.status, lifted.headers.get("location")]).toEqual([303, "/desk/blocks?saved=lifted"]);
    const blocked = (await acted(
      [
        ["action", "block"],
        ["subject", "device"],
        ["key", "d-1"],
      ],
      json({}),
      "http://x/desk/blocks?list=flagged&page=3&saved=lifted",
    )) as Response;
    expect(blocked.headers.get("location")).toBe("/desk/blocks?list=flagged&page=3&saved=blocked");
    expect(sent).toEqual([
      ["/desk/blocks", { action: "lift", id: "b-1" }],
      ["/desk/blocks", { action: "block", subject: "device", key: "d-1" }],
    ]);
    const again = unwrap(await acted([["action", "lift"]], json(notAllowed, 403)));
    expect(again.init?.status).toBe(403);
    show(listed.data, again.data);
    expect(await screen.findByText(/^Akun ini belum berhak/)).toBeTruthy();
  });
});
