import { cleanup, screen } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { envelope as apiEnvelope } from "../../src/api/envelope";
import { PAGE_TEXTS, pickTexts } from "../lib/texts.server";
import { SUMMARY } from "../testing/desk";
import { renderPage } from "../testing/render";
import { type Args, api, json, post, routeElement, unwrap } from "../testing/routes";
import DeskRoute, * as desk from "./desk";
import * as deskAggregates from "./deskAggregates";
import DeskBlocksRoute, * as deskBlocks from "./deskBlocks";
import DeskCasesRoute, * as deskCases from "./deskCases";
import DeskMissingRoute, * as deskMissing from "./deskMissing";
import DeskNumbersRoute, * as deskNumbers from "./deskNumbers";
import DeskReportRoute, * as deskReport from "./deskReport";
import DeskResponseRoute, * as deskResponse from "./deskResponse";
import DeskSlidesRoute, * as deskSlides from "./deskSlides";
import DeskSourcesRoute, * as deskSources from "./deskSources";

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

  test("the response figures, the sign-in form, and a refusal with its status", async () => {
    expect(deskResponse.headers()).toEqual({ "cache-control": "private, no-store", "x-robots-tag": "noindex" });
    expect(deskResponse.meta({ data: { texts: pickTexts(PAGE_TEXTS.desk) }, matches: [] } as Args)[0]).toEqual({
      title: "Meja laporan, Respon Bencana BNPB",
    });
    const load = async (answer: () => Response) =>
      unwrap(
        await deskResponse.loader({
          request: new Request("http://x/desk/response?month=2026-11"),
          context: {
            api: api({
              "GET /desk/response": answer,
              "GET /desk/summary": json(SUMMARY),
              "GET /desk/warnings": json({ open: true, paused: false, by: null, at: null, phones: 3 }),
            }),
          },
        } as Args),
      );
    const show = (loaderData: unknown) =>
      renderPage(routeElement(DeskResponseRoute, { loaderData }), { path: "/desk/response" });
    show((await load(json({ account: { label: "Petugas Uji" }, month: "2026-11", agencies: [] }))).data);
    expect(await screen.findByRole("heading", { level: 1, name: "Respons BPBD" })).toBeTruthy();
    cleanup();
    show((await load(json(signInFirst, 401))).data);
    expect(await screen.findByRole("heading", { name: "Masuk meja laporan" })).toBeTruthy();
    cleanup();
    const refused = await load(json(notAllowed, 403));
    expect(refused.init?.status).toBe(403);
    show(refused.data);
    expect(await screen.findByRole("heading", { name: "Meja laporan belum bisa dibuka" })).toBeTruthy();
    const csv = () => new Response("minggu\n", { headers: { "content-type": "text/csv" } });
    const file = await deskAggregates.action({ context: { api: api({ "POST /desk/aggregates": csv }) } } as Args);
    expect(await file.text()).toBe("minggu\n");
    const barred = await deskAggregates.action({
      context: { api: api({ "POST /desk/aggregates": json(notAllowed, 403) }) },
    } as Args);
    expect([barred.status, barred.headers.get("location")]).toEqual([303, "/desk/response?refused=aggregates"]);
    const pause = async (answer: () => Response, url: string) => {
      const body = new FormData();
      body.set("paused", "1");
      const done = (await deskResponse.action({
        request: new Request(url, { method: "POST", body }),
        context: { api: api({ "POST /desk/warnings": answer }) },
      } as Args)) as Response;
      return [done.status, done.headers.get("location")];
    };
    expect(await pause(json({}), "http://x/desk/response?month=2026-10&refused=warnings")).toEqual([
      303,
      "/desk/response?month=2026-10",
    ]);
    expect(await pause(json(notAllowed, 403), "http://x/desk/response")).toEqual([
      303,
      "/desk/response?refused=warnings",
    ]);
  });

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

  test("numbers: either list by the address, the sign-in form, a refusal, and each edit sent and led back", async () => {
    expect(deskNumbers.headers()).toEqual({ "cache-control": "private, no-store", "x-robots-tag": "noindex" });
    expect(deskNumbers.meta({ data: { texts: pickTexts(PAGE_TEXTS.desk) }, matches: [] } as Args)[0]).toEqual({
      title: "Meja laporan, Respon Bencana BNPB",
    });
    const list = { checksum: "abc", total: 0, page: 1, pages: 1, changes: [] };
    const asked: string[] = [];
    const load = async (url: string, answer: () => Response) =>
      unwrap(
        await deskNumbers.loader({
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
      renderPage(routeElement(DeskNumbersRoute, { loaderData, actionData }), { path: "/desk/numbers" });
    const areas = await load("http://x/desk/numbers?q=aceh&empty=1&page=2&saved=changed", json({ ...list, areas: [] }));
    expect(areas.data).toMatchObject({
      kind: "numbers",
      saved: "changed",
      view: { tab: "bpbd", search: { q: "aceh", empty: true } },
    });
    const places = await load(
      `http://x/desk/numbers?tab=facilities&kind=polisi&page=x&saved=gone&q=${"a".repeat(70)}`,
      json({ ...list, facilities: [] }),
    );
    expect(places.data).toMatchObject({ saved: null, view: { tab: "facilities", search: { kind: "polisi" } } });
    await load("http://x/desk/numbers?tab=facilities&kind=klinik&page=-3", json({ ...list, facilities: [] }));
    expect(asked.filter((path) => path !== "/desk/summary")).toEqual([
      "/desk/numbers/bpbd?q=aceh&page=2&empty=1",
      `/desk/numbers/facilities?q=${"a".repeat(60)}&page=1&kind=polisi`,
      "/desk/numbers/facilities?q=&page=1",
    ]);
    show(areas.data);
    expect(await screen.findByRole("heading", { level: 1, name: "Nomor BPBD dan fasilitas" })).toBeTruthy();
    cleanup();
    show((await load("http://x/desk/numbers", json(signInFirst, 401))).data);
    expect(await screen.findByRole("heading", { name: "Masuk meja laporan" })).toBeTruthy();
    cleanup();
    const refused = await load("http://x/desk/numbers", json(notAllowed, 403));
    expect(refused.init?.status).toBe(403);
    show(refused.data);
    expect(await screen.findByRole("heading", { name: "Meja laporan belum bisa dibuka" })).toBeTruthy();
    cleanup();
    const sent: unknown[] = [];
    const act = (url: string, entries: [string, string][], answer: () => Response = json({ checksum: "new" })) =>
      deskNumbers.action({
        request: post(url, entries),
        context: {
          api: async (_method: string, path: string, body: unknown) => {
            sent.push([path, body]);
            return answer();
          },
        },
      } as Args);
    const at = async (done: unknown) => {
      const response = done as Response;
      return [response.status, response.headers.get("location")];
    };
    const number: [string, string][] = [
      ["nomor", "0811 2222 3333"],
      ["jenis", "wa"],
      ["url", ""],
    ];
    expect(
      await at(
        await act("http://x/desk/numbers?q=aceh&empty=1&page=2", [
          ["tab", "bpbd"],
          ["edit", "change"],
          ["checksum", "abc"],
          ["code", "1108"],
          ["index", "1"],
          ["lama", "on"],
          ...number,
        ]),
      ),
    ).toEqual([303, "/desk/numbers?q=aceh&empty=1&page=2&saved=changed#wilayah-1108"]);
    expect(
      await at(
        await act("http://x/desk/numbers", [
          ["tab", "bpbd"],
          ["edit", "add"],
          ["checksum", ""],
          ["code", "11"],
          ...number,
        ]),
      ),
    ).toEqual([303, "/desk/numbers?saved=added#wilayah-11"]);
    expect(
      await at(
        await act("http://x/desk/numbers?tab=facilities&kind=rs", [
          ["tab", "facilities"],
          ["edit", "add"],
          ["checksum", "abc"],
          ["kind", "rs"],
          ["name", " RSUD Uji "],
          ["phone", "0651 22222"],
          ["lat", "4,1"],
          ["lon", "96.1"],
        ]),
      ),
    ).toEqual([303, "/desk/numbers?tab=facilities&q=RSUD+Uji&saved=added"]);
    expect(
      await at(
        await act("http://x/desk/numbers?tab=facilities&kind=rs&page=3", [
          ["tab", "facilities"],
          ["edit", "remove"],
          ["checksum", "abc"],
          ["index", "7"],
        ]),
      ),
    ).toEqual([303, "/desk/numbers?tab=facilities&kind=rs&page=3&saved=removed"]);
    expect(sent).toEqual([
      [
        "/desk/numbers/bpbd",
        {
          checksum: "abc",
          edit: {
            kind: "change",
            code: "1108",
            index: 1,
            number: { nomor: "0811 2222 3333", jenis: "wa", url: "", lama: true },
          },
        },
      ],
      [
        "/desk/numbers/bpbd",
        {
          checksum: null,
          edit: { kind: "add", code: "11", number: { nomor: "0811 2222 3333", jenis: "wa", url: "", lama: false } },
        },
      ],
      [
        "/desk/numbers/facilities",
        {
          checksum: "abc",
          edit: {
            kind: "add",
            facility: { kind: "rs", name: " RSUD Uji ", phone: "0651 22222", lat: "4,1", lon: "96.1" },
          },
        },
      ],
      ["/desk/numbers/facilities", { checksum: "abc", edit: { kind: "remove", index: 7 } }],
    ]);
    const again = unwrap(
      await act(
        "http://x/desk/numbers",
        [["tab", "bpbd"], ["form", "add-11"], ["edit", "add"], ["code", "11"], ...number],
        json(apiEnvelope("numbers.changed"), 409),
      ),
    );
    expect(again.init?.status).toBe(409);
    expect(again.data).toMatchObject({ typed: { values: { form: "add-11", nomor: "0811 2222 3333" } } });
    show(areas.data, again.data);
    expect(await screen.findByText(/^Data nomor sudah diubah petugas lain/)).toBeTruthy();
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
      backing: null,
      quake: null,
      slideNote: null,
      triage: { tier: "sedang", score: 50, reasons: ["searched", "modelLikely"] },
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
