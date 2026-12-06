import { describe, expect, test } from "vitest";
import type { ApiCall } from "../../src/api/bridge";
import { envelope } from "../../src/api/envelope";
import {
  actOnDesk,
  actOnDeskReport,
  filtersOf,
  loadDeskQueue,
  loadDeskReport,
  loadDeskResponse,
  loadDeskSlides,
  pauseWarnings,
  queueQuery,
} from "./deskPage.server";
import { PAGE_TEXTS, pickTexts } from "./texts.server";

type Call = { method: string; path: string; body: unknown };

function fakeApi(answer: (method: string, path: string) => Response) {
  const calls: Call[] = [];
  const api: ApiCall = async (method, path, body) => {
    calls.push({ method, path, body });
    return answer(method, path);
  };
  return { api, calls };
}

const QUEUE = { account: { label: "Petugas" }, items: [], total: 0, page: 1, pageCount: 0 };

const form = (entries: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(entries)) data.append(name, value);
  return data;
};

describe("the desk queue page", () => {
  test("filters travel from the address to the API, empty ones left out", async () => {
    const { api, calls } = fakeApi(() => Response.json(QUEUE));
    const load = await loadDeskQueue(
      new URL("http://x/desk?view=list&status=seen&hazardType=&ticket=LA-1&has=victims&page=2"),
      api,
    );
    expect(calls[1]?.path).toBe("/desk/reports?status=seen&period=all&ticket=LA-1&has=victims&page=2");
    expect(load).toMatchObject({
      kind: "queue",
      shown: { view: "list", queue: QUEUE },
      envelope: null,
      filters: { view: "list", status: "seen", page: 2 },
    });
    expect(queueQuery(filtersOf(new URLSearchParams("")))).toBe("?period=all");
    expect(filtersOf(new URLSearchParams("page=0")).page).toBe(1);
    expect(filtersOf(new URLSearchParams("page=x")).page).toBe(1);
    expect(
      queueQuery({ view: "map", status: "", hazardType: "", period: "", ticket: "", has: "", level: "", page: 1 }),
    ).toBe("");
  });

  test("the folder of doubted reports is a list, whatever view the address asks", async () => {
    for (const view of ["", "view=map&", "view=gallery&"]) {
      const { api, calls } = fakeApi(() => Response.json(QUEUE));
      const load = await loadDeskQueue(new URL(`http://x/desk?${view}has=doubted`), api);
      expect(load).toMatchObject({ kind: "queue", shown: { view: "list" }, filters: { view: "list", has: "doubted" } });
      expect(calls.map((one) => one.path)).toEqual([
        "/desk/summary?period=all&has=doubted",
        "/desk/reports?period=all&has=doubted",
      ]);
    }
  });

  test("the list of one level is asked for by its name; the folder holds one level alone", async () => {
    const { api, calls } = fakeApi(() => Response.json(QUEUE));
    const load = await loadDeskQueue(new URL("http://x/desk?view=list&level=diragukan"), api);
    expect(load).toMatchObject({ kind: "queue", filters: { view: "list", level: "diragukan" } });
    expect(calls.map((one) => one.path)).toEqual([
      "/desk/summary?period=all&level=diragukan",
      "/desk/reports?period=all&level=diragukan",
    ]);
    expect(filtersOf(new URLSearchParams("has=doubted&level=diragukan"))).toMatchObject({ has: "doubted", level: "" });
    expect(filtersOf(new URLSearchParams("")).level).toBe("");
  });

  test("a refused search keeps the filters and says why; no staff account asks to sign in; others refuse", async () => {
    const field = envelope("request.invalidFields");
    const searched = await loadDeskQueue(
      new URL("http://x/desk?ticket=1"),
      fakeApi(() => Response.json(field, { status: 422 })).api,
    );
    expect(searched).toMatchObject({ kind: "queue", shown: null, envelope: field, summary: null });
    // The menu's counts and the alarm are read again without the search.
    const summary = { total: 3 };
    const counted = await loadDeskQueue(
      new URL("http://x/desk?ticket=1&status=new"),
      fakeApi((_method, path) =>
        path === "/desk/summary?status=new&period=all" ? Response.json(summary) : Response.json(field, { status: 422 }),
      ).api,
    );
    expect(counted).toMatchObject({ shown: null, envelope: field, summary });
    const signIn = await loadDeskQueue(
      new URL("http://x/desk"),
      fakeApi(() => Response.json(envelope("auth.staffSignInFirst"), { status: 401 })).api,
    );
    expect(signIn).toMatchObject({ kind: "signIn", envelope: null, signInUrl: null });
    const throughAuth = await loadDeskQueue(
      new URL("http://x/desk"),
      fakeApi(() =>
        Response.json(envelope("auth.staffSignInFirst"), {
          status: 401,
          headers: { "x-sign-in": "/api/auth/sign-in" },
        }),
      ).api,
    );
    expect(throughAuth).toMatchObject({ kind: "signIn", signInUrl: "/api/auth/sign-in" });
    const refused = await loadDeskQueue(
      new URL("http://x/desk"),
      fakeApi(() => Response.json(envelope("desk.notAllowed"), { status: 403 })).api,
    );
    expect(refused).toMatchObject({ kind: "refused", status: 403, envelope: { error: { code: "desk.notAllowed" } } });
  });
});

describe("the map and the gallery", () => {
  test("each view reads its own route with the filters and no page; an unknown view is the map", async () => {
    const { api, calls } = fakeApi(() =>
      Response.json({ account: { label: "Petugas" }, points: [], photos: [], cut: false }),
    );
    const map = await loadDeskQueue(new URL("http://x/desk?view=map&status=new&page=3"), api);
    expect(map).toMatchObject({ kind: "queue", shown: { view: "map", map: { points: [] } } });
    const gallery = await loadDeskQueue(new URL("http://x/desk?view=gallery"), api);
    expect(gallery).toMatchObject({ kind: "queue", shown: { view: "gallery", gallery: { photos: [] } } });
    await loadDeskQueue(new URL("http://x/desk?view=nope"), api);
    // Each view reads its route and the side menu's counts under the same filters.
    expect(calls.map((call) => call.path)).toEqual([
      "/desk/summary?status=new&period=all",
      "/desk/map?status=new&period=all",
      "/desk/reports?status=new&period=all",
      "/desk/summary?period=all",
      "/desk/photos?period=all",
      "/desk/summary?period=all",
      "/desk/map?period=all",
      "/desk/reports?period=all",
    ]);
  });
});

describe("the side menu's counts", () => {
  test("come with the page when they can be read, and are left out when they cannot", async () => {
    const SUMMARY = { account: { label: "Petugas" }, total: 1, byStatus: {}, byHazard: {} };
    const read = fakeApi((_method, path) =>
      path.startsWith("/desk/summary") ? Response.json(SUMMARY) : Response.json({ items: [] }),
    );
    expect(await loadDeskQueue(new URL("http://x/desk"), read.api)).toMatchObject({ summary: SUMMARY });
    const limited = fakeApi((_method, path) => {
      if (path.startsWith("/desk/summary")) return Response.json(envelope("limit.desk.read"), { status: 429 });
      // A BPBD's account may not give a report on, so it gets no list of BPBDs.
      if (path === "/desk/areas") return Response.json(envelope("desk.notAllowed"), { status: 403 });
      return Response.json({ ticketNumber: "LA-1" });
    });
    expect(await loadDeskReport("LA-1", limited.api)).toMatchObject({ kind: "report", summary: null, areas: null });
    const AREAS = [{ area: "11", name: "Aceh", level: "province" }];
    const pusdalops = fakeApi((_method, path) =>
      path === "/desk/areas" ? Response.json({ areas: AREAS }) : Response.json({ ticketNumber: "LA-1" }),
    );
    expect(await loadDeskReport("LA-1", pusdalops.api)).toMatchObject({ kind: "report", areas: AREAS });
  });
});

describe("a report on the desk", () => {
  test("is read by its ticket number, and an open is posted then shown again", async () => {
    const { api, calls } = fakeApi((method) =>
      method === "GET" ? Response.json({ ticketNumber: "LA-241126-01" }) : Response.json({}, { status: 200 }),
    );
    expect(await loadDeskReport("LA-241126-01", api)).toMatchObject({
      kind: "report",
      report: { ticketNumber: "LA-241126-01" },
    });
    expect(await actOnDeskReport("LA-241126-01", new FormData(), api)).toMatchObject({
      kind: "redirect",
      location: "/desk/LA-241126-01",
    });
    expect(calls.map((call) => `${call.method} ${call.path}`)).toEqual([
      "GET /desk/reports/LA-241126-01",
      "GET /desk/summary",
      "GET /desk/areas",
      "POST /desk/reports/LA-241126-01/view",
    ]);
    const refused = await actOnDeskReport(
      "LA-241126-01",
      new FormData(),
      fakeApi(() => Response.json(envelope("desk.notAllowed"), { status: 403 })).api,
    );
    expect(refused).toMatchObject({ kind: "render", status: 403 });
    const missing = await loadDeskReport(
      "LA-1",
      fakeApi(() => Response.json(envelope("desk.reportNotFound"), { status: 404 })).api,
    );
    expect(missing).toMatchObject({ kind: "refused", status: 404 });
  });
});

describe("taking a report and the response figures", () => {
  test("taking is posted to its route and named on the page after", async () => {
    const { api, calls } = fakeApi(() => Response.json({}));
    expect(await actOnDeskReport("LA-241126-01", form({ action: "take" }), api)).toMatchObject({
      location: "/desk/LA-241126-01?saved=take",
    });
    expect(calls[0]?.path).toBe("/desk/reports/LA-241126-01/take");
  });

  test("the landslide list is read with the menu's counts, and a refusal is kept", async () => {
    const { api, calls } = fakeApi(() => Response.json({ levelsRead: true, regencies: [] }));
    expect(await loadDeskSlides(api)).toMatchObject({ kind: "slides", watch: { regencies: [] } });
    expect(calls.map((call) => call.path)).toEqual(["/desk/landslides", "/desk/summary"]);
    const refused = fakeApi(() => Response.json(envelope("desk.notAllowed"), { status: 403 }));
    expect(await loadDeskSlides(refused.api)).toMatchObject({ kind: "refused", status: 403 });
  });

  test("the figures are read for the month asked, or this one, with the menu's counts", async () => {
    const control = { open: true, paused: false, by: null, at: null, phones: 0 };
    const { api, calls } = fakeApi((_method, path) =>
      Response.json(path === "/desk/warnings" ? control : { month: "2026-11", agencies: [] }),
    );
    expect(await loadDeskResponse("2026-10", api)).toMatchObject({
      kind: "response",
      response: { agencies: [] },
      warnings: control,
    });
    await loadDeskResponse(null, api);
    expect(calls.map((call) => call.path)).toEqual([
      "/desk/response?month=2026-10",
      "/desk/summary",
      "/desk/warnings",
      "/desk/response",
      "/desk/summary",
      "/desk/warnings",
    ]);
    const noWarnings = fakeApi((_method, path) =>
      path === "/desk/warnings"
        ? Response.json(envelope("desk.notAllowed"), { status: 403 })
        : Response.json({ month: "2026-11", agencies: [] }),
    );
    expect(await loadDeskResponse(null, noWarnings.api)).toMatchObject({ kind: "response", warnings: null });
    const refused = fakeApi(() => Response.json(envelope("desk.notAllowed"), { status: 403 }));
    expect(await loadDeskResponse(null, refused.api)).toMatchObject({ kind: "refused", status: 403 });
  });
});

describe("pausing the warnings", () => {
  test("the pause and the resume are posted as a flag, and a refusal is told", async () => {
    const { api, calls } = fakeApi(() => Response.json({}));
    expect(await pauseWarnings(form({ paused: "1" }), api)).toBe(true);
    expect(await pauseWarnings(form({ paused: "0" }), api)).toBe(true);
    expect(calls.map((call) => [call.method, call.path, call.body])).toEqual([
      ["POST", "/desk/warnings", { paused: true }],
      ["POST", "/desk/warnings", { paused: false }],
    ]);
    const refused = fakeApi(() => Response.json(envelope("desk.notAllowed"), { status: 403 }));
    expect(await pauseWarnings(form({}), refused.api)).toBe(false);
  });
});

describe("signing in and out", () => {
  test("a code is posted and the cookie goes on with the redirect; a refused code renders", async () => {
    const signed = fakeApi(
      () => new Response(null, { status: 204, headers: { "set-cookie": "seeded_session=a; Path=/" } }),
    );
    const acted = await actOnDesk(form({ action: "signIn", code: "abc" }), signed.api);
    expect(signed.calls[0]).toEqual({ method: "POST", path: "/desk/session", body: { code: "abc" } });
    expect(acted.kind === "redirect" && acted.headers.get("set-cookie")).toBe("seeded_session=a; Path=/");
    const out = fakeApi(() => new Response(null, { status: 204 }));
    expect(await actOnDesk(form({ action: "signOut" }), out.api)).toMatchObject({ location: "/desk" });
    expect(out.calls[0]?.method).toBe("DELETE");
    // From the report start the way out leads back to it, and to no other place.
    expect(await actOnDesk(form({ action: "signOut", next: "/report" }), out.api)).toMatchObject({
      location: "/report",
    });
    expect(await actOnDesk(form({ action: "signOut", next: "https://elsewhere.test" }), out.api)).toMatchObject({
      location: "/desk",
    });
    // Where auth signs staff in, on to auth's end-session page as the server names it, cookie and all.
    const viaAuth = fakeApi(() =>
      Response.json(
        { next: "https://auth.test/session/end?id_token_hint=t" },
        { headers: { "set-cookie": "respon_staff=; Max-Age=0; Path=/" } },
      ),
    );
    const ended = await actOnDesk(form({ action: "signOut", next: "/report" }), viaAuth.api);
    expect(ended).toMatchObject({ kind: "redirect", location: "https://auth.test/session/end?id_token_hint=t" });
    expect(ended.kind === "redirect" && ended.headers.get("set-cookie")).toBe("respon_staff=; Max-Age=0; Path=/");
    const refused = await actOnDesk(
      new FormData(),
      fakeApi(() => Response.json(envelope("request.invalidFields"), { status: 422 })).api,
    );
    expect(refused).toMatchObject({ kind: "render", status: 422 });
  });
});

describe("the desk's copy", () => {
  test("holds every key a report's rows are drawn with", () => {
    const texts = pickTexts(PAGE_TEXTS.desk);
    for (const key of [
      "card.summary.row",
      "card.placeSearch.rowVillage",
      "card.placeSearch.rowPlace",
      "card.placeConfirm.accuracy",
      "field.dead.label",
      "unit.people",
      "value.eventTime.dateOnly",
      "state.none",
      "desk.origin.quote",
      "stage.long.seen",
    ])
      expect(texts[key], key).toBeDefined();
  });
});
