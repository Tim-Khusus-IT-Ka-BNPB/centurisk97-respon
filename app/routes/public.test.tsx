import { cleanup, screen } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import type { ApiCall } from "../../src/api/bridge";
import { envelope as apiEnvelope } from "../../src/api/envelope";
import { SAMPLE_FIELD_ERROR, SAMPLE_ME } from "../../src/testing/samples";
import { PAGE_TEXTS, pickTexts } from "../lib/texts.server";
import { FEED_ENTRY, WATCH } from "../testing/feed";
import { OUTLOOK } from "../testing/outlook";
import { renderPage } from "../testing/render";
import { type Args, api, json, post, routeElement, unwrap } from "../testing/routes";
import FeedRoute, * as feed from "./feed";
import FeedCardRoute, * as feedCard from "./feedCard";
import InfoRoute, * as info from "./info";
import MissingRoute, * as missing from "./missing";
import PosterRoute, * as poster from "./poster";

describe("public pages read on the server", () => {
  test("the village posters: a search, a district, one village of it, and a list that cannot be read", async () => {
    expect(poster.headers()).toEqual({ "cache-control": "private, no-store", "x-robots-tag": "noindex" });
    expect(poster.meta({ data: { texts: pickTexts(PAGE_TEXTS.poster) }, matches: [] } as Args)[0]).toEqual({
      title: "Poster QR desa, Respon Bencana BNPB",
    });
    const area = {
      items: [
        {
          level: "village",
          code: "11.08.01.2001",
          name: "Uji Satu",
          districtName: "Baktiya",
          regencyName: "Aceh Utara",
          provinceName: "Aceh",
        },
      ],
      total: 1,
      cut: false,
      dataDate: "2026-11-01",
      area: { level: "district", code: "11.08.01", name: "Baktiya", regencyName: "Aceh Utara", provinceName: "Aceh" },
    };
    const asked: string[] = [];
    const answering =
      (response: () => Response): ApiCall =>
      async (_method, path) => {
        asked.push(path);
        return response();
      };
    const load = (query: string, response: () => Response = json(area)) =>
      poster.loader({
        request: new Request(`http://localhost/poster${query}`),
        context: { api: answering(response) },
      } as Args);
    expect((await load("")).load).toEqual({ kind: "start", query: "" });
    expect((await load("?q=ab")).load).toEqual({ kind: "short", query: "ab" });
    expect((await load("?q=baktiya")).load).toMatchObject({ kind: "results", query: "baktiya" });
    expect((await load("?q=baktiya", json({}, 503))).load).toEqual({ kind: "unavailable", query: "baktiya" });
    expect((await load("?district=11.08.01")).load).toMatchObject({ kind: "sheets", one: false, cut: false });
    expect((await load("?district=11.08.01&village=11.08.01.2001")).load).toMatchObject({ kind: "sheets", one: true });
    expect((await load("?district=11.08.01&village=11.08.01.9999")).load).toMatchObject({ kind: "sheets", one: false });
    expect((await load("?district=11.08.01", json({}, 503))).load).toEqual({ kind: "unavailable", query: "" });
    expect(asked).toContain("/places/search?q=baktiya");
    expect(asked).toContain("/places/districts/11.08.01/villages?q=");
    const shown = await load("?district=11.08.01");
    renderPage(routeElement(PosterRoute, { loaderData: shown }), { path: "/poster" });
    expect(await screen.findByRole("heading", { level: 1, name: "Poster QR desa" })).toBeTruthy();
    expect(screen.getAllByRole("article")).toHaveLength(1);
  });

  test("the regional outlook: a search by regency, an outlook, one the file has not, and one that cannot be read", async () => {
    expect(info.meta({ data: { texts: pickTexts(PAGE_TEXTS.info) }, matches: [] } as Args)[0]).toEqual({
      title: "Info daerah, Respon Bencana BNPB",
    });
    const place = (level: string, code: string, name: string) => ({
      level,
      code,
      name,
      districtName: level === "regency" ? null : "Baktiya",
      regencyName: "Aceh Utara",
      provinceName: "Aceh",
    });
    const found = {
      items: [
        place("regency", "11.08", "Aceh Utara"),
        place("district", "11.08.01", "Baktiya"),
        place("village", "11.06.01.2001", "Uji"),
      ],
      total: 3,
      cut: false,
      dataDate: "2026-11-01",
    };
    const asked: string[] = [];
    const load = async (query: string, response: () => Response) =>
      (
        await info.loader({
          request: new Request(`http://localhost/info${query}`),
          context: {
            api: async (_method: string, path: string) => {
              asked.push(path);
              return response();
            },
          },
        } as Args)
      ).data.load;
    const none = json({}, 500);
    expect(await load("", none)).toEqual({ kind: "start", query: "" });
    expect(await load("?regency=1108", none)).toEqual({ kind: "start", query: "" });
    expect(await load("?q=ab", none)).toEqual({ kind: "short", query: "ab" });
    expect(await load("?q=aceh", json(found))).toEqual({
      kind: "results",
      query: "aceh",
      regencies: [
        { code: "11.08", name: "Aceh Utara", provinceName: "Aceh" },
        { code: "11.06", name: "Aceh Utara", provinceName: "Aceh" },
      ],
    });
    expect(await load("?q=aceh", json({}, 503))).toEqual({ kind: "unreachable", query: "aceh" });
    const busy = apiEnvelope("limit.address.searches", { params: { limit: 60 } });
    expect(await load("?q=aceh", json(busy, 429))).toEqual({ kind: "limit", query: "aceh", envelope: busy });
    expect(await load("?regency=11.08", json(OUTLOOK))).toEqual({ kind: "outlook", query: "", outlook: OUTLOOK });
    expect(await load("?regency=99.99", json({}, 404))).toEqual({ kind: "none", query: "" });
    expect(await load("?regency=11.08", json({}, 503))).toEqual({ kind: "unavailable", query: "" });
    expect(asked).toEqual([
      "/places/search?q=aceh",
      "/places/search?q=aceh",
      "/places/search?q=aceh",
      "/outlook?regency=11.08",
      "/outlook?regency=99.99",
      "/outlook?regency=11.08",
    ]);
    renderPage(
      routeElement(InfoRoute, {
        loaderData: {
          load: { kind: "start", query: "" },
          texts: pickTexts(PAGE_TEXTS.info),
          savedAt: { utc: new Date().toISOString(), zone: "WIB" },
        },
      }),
      {
        path: "/info",
      },
    );
    expect(await screen.findByRole("heading", { level: 1, name: "Info daerah" })).toBeTruthy();
    // The phone's reading, posted: its regency's page, or what went wrong.
    const located = async (response: () => Response) => {
      const posted: unknown[] = [];
      const form = new FormData();
      for (const [name, value] of Object.entries({ action: "locate", lat: "5.14705", lon: "97.0482", accuracy: "12" }))
        form.set(name, value);
      const run = info.action({
        request: new Request("http://localhost/info", { method: "POST", body: form }),
        context: {
          api: async (_method: string, path: string, body: unknown) => {
            posted.push([path, body]);
            return response();
          },
        },
      } as Args);
      return { outcome: await run.catch((thrown: unknown) => thrown), posted };
    };
    const regency = await located(json({ regency: { code: "11.08" } }));
    expect((regency.outcome as Response).headers.get("location")).toBe("/info?regency=11.08");
    expect(regency.posted).toEqual([["/places/at", { lat: 5.14705, lon: 97.0482, accuracyM: 12 }]]);
    expect((await located(json({}, 404))).outcome).toEqual({ located: "none" });
    expect((await located(json({}, 400))).outcome).toEqual({ located: "none" });
    expect((await located(json({}, 503))).outcome).toEqual({ located: "unavailable" });
  });

  test("a missing person: who reports first, a village search, the form, and what was sent", async () => {
    expect(missing.headers()).toEqual({ "cache-control": "private, no-store", "x-robots-tag": "noindex" });
    expect(missing.meta({ data: { texts: pickTexts(PAGE_TEXTS.missing) }, matches: [] } as Args)[0]).toEqual({
      title: "Lapor orang hilang, Respon Bencana BNPB",
    });
    const village = (level: string, code: string) => ({
      level,
      code,
      name: "Uji",
      districtName: level === "regency" ? null : "Baktiya",
      regencyName: "Aceh Utara",
      provinceName: "Aceh",
    });
    const found = {
      items: [
        village("district", "11.08.01"),
        village("village", "11.08.01.2001"),
        { ...village("village", "11.08.01.2002"), districtName: null },
      ],
      total: 3,
      cut: false,
      dataDate: "2026-11-01",
    };
    const load = async (query: string, answers: Record<string, () => Response>) =>
      missing.loader({
        request: new Request(`http://x/orang-hilang${query}`),
        context: { api: api(answers) },
      } as Args);
    const mine = json([]);
    expect(await load("", { "GET /missing/mine": json(apiEnvelope("auth.signInFirst"), 401) })).toMatchObject({
      kind: "whoFirst",
    });
    expect(await load("", { "GET /missing/mine": mine })).toMatchObject({ kind: "form", search: { kind: "start" } });
    expect(await load("?q=ab", { "GET /missing/mine": mine })).toMatchObject({ search: { kind: "short" } });
    expect(await load("?q=uji", { "GET /missing/mine": mine, "GET /places/search": json({}, 503) })).toMatchObject({
      search: { kind: "unavailable" },
    });
    expect(
      await load("?q=uji", { "GET /missing/mine": mine, "GET /places/search": json({ ...found, items: [] }) }),
    ).toMatchObject({ search: { kind: "none" } });
    const results = await load("?q=uji&sent=1", { "GET /missing/mine": mine, "GET /places/search": json(found) });
    expect(results).toMatchObject({
      sent: true,
      search: {
        kind: "results",
        villages: [
          { code: "11.08.01.2001", name: "Uji", districtName: "Baktiya", regencyName: "Aceh Utara" },
          { code: "11.08.01.2002", name: "Uji", districtName: "", regencyName: "Aceh Utara" },
        ],
      },
    });
    const posted = (answer: () => Response) => {
      return missing.action({
        // The photo goes on to the service and is not drawn again.
        request: {
          formData: async () => {
            const body = new FormData();
            body.set("name", "Uji");
            body.set("villageCode", "11.08.01.2001");
            body.set("photo", new File([new Uint8Array(3)], "foto.jpg"));
            return body;
          },
        },
        context: { api: api({ "POST /missing": answer }) },
      } as Args);
    };
    const done = (await posted(json({ id: "x" }, 201))) as Response;
    expect([done.status, done.headers.get("location")]).toEqual([303, "/missing?sent=1"]);
    const wrongName = {
      ...apiEnvelope("request.invalidFields"),
      fields: [{ fieldId: "name", copyKey: "fieldError.missing.name", params: {} }],
    };
    const refused = unwrap(await posted(json(wrongName, 422)));
    expect(refused.init?.status).toBe(422);
    expect(refused.data).toMatchObject({ typed: { name: "Uji", villageCode: "11.08.01.2001" } });
    renderPage(routeElement(MissingRoute, { loaderData: results, actionData: refused.data }), {
      path: "/missing",
    });
    expect(await screen.findByRole("heading", { level: 1, name: "Lapor orang hilang" })).toBeTruthy();
    expect((screen.getByLabelText("Nama lengkap") as HTMLInputElement).value).toBe("Uji");
    cleanup();
    renderPage(routeElement(MissingRoute, { loaderData: results }), { path: "/missing" });
    expect(await screen.findByRole("heading", { name: "Laporan orang hilang terkirim" })).toBeTruthy();
  });

  test("the public feed is read on the server with only a known hazard, and says when it cannot be", async () => {
    expect(feed.headers()).toEqual({ "cache-control": "private, no-store" });
    const asked: string[] = [];
    const answering =
      (response: () => Response): ApiCall =>
      async (_method, path) => {
        asked.push(path);
        return response();
      };
    const answered = await feed.loader({
      request: new Request("http://localhost/feed?hazard=flood"),
      context: { api: answering(json({ entries: [FEED_ENTRY] })) },
    } as Args);
    const read = answered.data;
    expect(answered.init?.status).toBe(200);
    expect(read).toMatchObject({ load: { kind: "feed", feed: { entries: [FEED_ENTRY] } }, hazard: "flood" });
    await feed.loader({
      request: new Request("http://localhost/feed?hazard=other"),
      context: { api: answering(json({ entries: [] })) },
    } as Args);
    expect(asked).toEqual(["/feed?hazard=flood", "/feed"]);
    const limited = apiEnvelope("limit.address.feed", { params: { limit: 600 } });
    const refused = await feed.loader({
      request: new Request("http://localhost/feed"),
      context: { api: answering(json(limited, 429)) },
    } as Args);
    // A read that failed answers 503, so the worker keeps its good copy.
    expect([refused.data, refused.init?.status]).toMatchObject([
      { load: { kind: "unavailable", envelope: limited } },
      503,
    ]);
    const broken = await feed.loader({
      request: new Request("http://localhost/feed"),
      context: { api: answering(() => new Response("down", { status: 503 })) },
    } as Args);
    expect(broken.data).toMatchObject({ load: { kind: "unavailable", envelope: null } });
    // The Peringatan view reads what is on watch instead.
    const watch = (
      await feed.loader({
        request: new Request("http://localhost/feed?mode=peringatan"),
        context: { api: answering(json(WATCH)) },
      } as Args)
    ).data;
    expect(watch).toMatchObject({ mode: "watch", watch: { kind: "watch", watch: WATCH } });
    const watchDown = await feed.loader({
      request: new Request("http://localhost/feed?mode=peringatan"),
      context: { api: answering(() => new Response("down", { status: 503 })) },
    } as Args);
    expect([watchDown.data, watchDown.init?.status]).toMatchObject([
      { watch: { kind: "unavailable", envelope: null } },
      503,
    ]);
    const watchView = renderPage(routeElement(FeedRoute, { loaderData: watch }), { path: "/feed" });
    expect(await screen.findByRole("heading", { name: "Status gunung api" })).toBeTruthy();
    watchView.unmount();
    expect(feed.meta({ data: read, matches: [] } as Args)).toContainEqual({ title: "Alun-alun, Respon Bencana BNPB" });
    renderPage(routeElement(FeedRoute, { loaderData: read }), { path: "/feed" });
    expect(await screen.findByRole("heading", { level: 1, name: "Alun-alun" })).toBeTruthy();
  });

  test("a card's page reads the card, its news and whether this phone may write; posts are answered on it", async () => {
    expect(feedCard.headers()).toEqual({ "cache-control": "private, no-store" });
    const card = FEED_ENTRY.id;
    const comments = { comments: [{ id: "0123456789abcdef", text: "Air surut", at: FEED_ENTRY.sentAt }] };
    const reading = (me: () => Response, list = json(comments)) =>
      api({ [`GET /feed/cards/${card}`]: json(FEED_ENTRY), [`GET /feed/cards/${card}/comments`]: list, "GET /me": me });
    const args = (url: string, answers: ApiCall) =>
      ({ request: new Request(url), params: { cardId: card }, context: { api: answers } }) as Args;
    const read = await feedCard.loader(args(`http://localhost/feed/${card}?sent=1`, reading(json(SAMPLE_ME))));
    expect(read).toMatchObject({
      kind: "card",
      entry: FEED_ENTRY,
      comments: comments.comments,
      known: true,
      done: "sent",
    });
    expect(
      await feedCard.loader(args(`http://localhost/feed/${card}?reported=1`, reading(json(SAMPLE_FIELD_ERROR, 401)))),
    ).toMatchObject({ known: false, done: "reported" });
    expect(await feedCard.loader(args(`http://localhost/feed/${card}`, reading(json(SAMPLE_ME))))).toMatchObject({
      done: null,
    });
    type Loaded = { data: { kind: string; envelope?: unknown }; init: ResponseInit };
    const cardAnswer = (answer: () => Response) =>
      feedCard.loader(
        args(
          `http://localhost/feed/${card}`,
          api({
            [`GET /feed/cards/${card}`]: answer,
            [`GET /feed/cards/${card}/comments`]: json(comments),
            "GET /me": json(SAMPLE_ME),
          }),
        ),
      ) as unknown as Promise<Loaded>;
    // Only a card the feed no longer shows is gone; a refused or failed read is said as such.
    const gone = await cardAnswer(json(apiEnvelope("comments.notShown"), 404));
    expect([gone.data.kind, gone.init.status]).toEqual(["gone", 404]);
    expect((await cardAnswer(json(SAMPLE_FIELD_ERROR, 400))).data.kind).toBe("gone");
    const limited = apiEnvelope("limit.address.feed", { params: { limit: 600 } });
    const busy = (await feedCard.loader(
      args(`http://localhost/feed/${card}`, reading(json(SAMPLE_ME), json(limited, 429))),
    )) as unknown as Loaded;
    expect([busy.data.kind, busy.data.envelope, busy.init.status]).toEqual(["unavailable", limited, 429]);
    const down = await cardAnswer(() => new Response("down", { status: 503 }));
    expect([down.data.kind, down.data.envelope, down.init.status]).toEqual(["unavailable", null, 503]);
    expect(feedCard.meta({ data: read, matches: [], params: { cardId: card } } as Args)).toContainEqual({
      title: "Kabar warga, Respon Bencana BNPB",
    });

    const acting = (answers: Record<string, () => Response>, entries: [string, string][]) =>
      feedCard.action({
        request: post(`http://localhost/feed/${card}`, entries),
        params: { cardId: card },
        context: { api: api(answers) },
      } as Args);
    const sent = (await acting({ [`POST /feed/cards/${card}/comments`]: json({}, 201) }, [
      ["intent", "comment"],
      ["text", "Air surut"],
    ])) as Response;
    expect(sent.headers.get("location")).toBe(`/feed/${card}?sent=1#news`);
    const reported = (await acting({ "POST /feed/comments/0123456789abcdef/report": json({ counted: true }) }, [
      ["intent", "report"],
      ["commentId", "0123456789abcdef"],
    ])) as Response;
    expect(reported.headers.get("location")).toBe(`/feed/${card}?reported=1#news`);
    const refused = (await acting({ [`POST /feed/cards/${card}/comments`]: json(SAMPLE_FIELD_ERROR, 422) }, [
      ["intent", "comment"],
      ["text", "x"],
    ])) as unknown as { data: { typed: string }; init: ResponseInit };
    expect([refused.data.typed, refused.init.status]).toEqual(["x", 422]);
    const own = (await acting({ "POST /feed/comments/0123456789abcdef/report": json(SAMPLE_FIELD_ERROR, 400) }, [
      ["intent", "report"],
      ["commentId", "0123456789abcdef"],
    ])) as unknown as { data: { typed: string } };
    expect(own.data.typed).toBe("");
    const noId = (await acting({ "POST /feed/comments//report": json(SAMPLE_FIELD_ERROR, 404) }, [
      ["intent", "report"],
    ])) as unknown as { init: ResponseInit };
    expect(noId.init.status).toBe(404);

    const view = renderPage(routeElement(FeedCardRoute, { loaderData: read }), { path: `/feed/${card}` });
    expect(await screen.findByRole("heading", { level: 2, name: "Kabar warga" })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("Kabar Anda sudah tampil di bawah.");
    view.unmount();
    const answered = renderPage(routeElement(FeedCardRoute, { loaderData: read, actionData: refused.data }), {
      path: `/feed/${card}`,
    });
    expect(((await screen.findByRole("textbox")) as HTMLTextAreaElement).value).toBe("x");
    expect(screen.queryByRole("status")).toBeNull();
    answered.unmount();
    const fresh = renderPage(routeElement(FeedCardRoute, { loaderData: read }), { path: `/feed/${card}` });
    expect(await screen.findByRole("heading", { level: 2, name: "Kabar warga" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Kabar warga" })).toBeNull();
    fresh.unmount();
    const goneView = renderPage(routeElement(FeedCardRoute, { loaderData: gone.data, params: { cardId: card } }), {
      path: `/feed/${card}`,
    });
    expect(await screen.findByRole("heading", { name: "Kejadian ini sudah tidak tampil di Alun-alun" })).toBeTruthy();
    goneView.unmount();
    renderPage(routeElement(FeedCardRoute, { loaderData: busy.data, params: { cardId: card } }), {
      path: `/feed/${card}`,
    });
    expect(await screen.findByRole("heading", { name: "Alun-alun belum bisa dimuat" })).toBeTruthy();
    expect(screen.getByText(/600/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Muat ulang" }).getAttribute("href")).toBe(`/feed/${card}`);
  });
});
