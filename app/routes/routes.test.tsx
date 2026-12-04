import { cleanup, screen } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import type { ApiCall } from "../../src/api/bridge";
import { envelope as apiEnvelope } from "../../src/api/envelope";
import { SAMPLE_DRAFTS, SAMPLE_FIELD_ERROR, SAMPLE_ME } from "../../src/testing/samples";
import { LOST } from "../lib/network";
import { PAGE_TEXTS, pickTexts } from "../lib/texts.server";
import * as root from "../root";
import { CASE_VIEW } from "../testing/cases";
import { FEED_ENTRY, WATCH } from "../testing/feed";
import { OUTLOOK } from "../testing/outlook";
import { OWN_REPORT } from "../testing/ownReport";
import { never, renderPage } from "../testing/render";
import { type Args, api, json, post, routeElement, unwrap, visit } from "../testing/routes";
import * as about from "./about";
import CaseFileRoute, * as caseFile from "./caseFile";
import CaseJoinRoute, * as caseJoin from "./caseJoin";
import * as deskDocument from "./deskDocument";
import DraftRoute, * as draft from "./draft";
import EmergencyRoute, * as emergency from "./emergency";
import FeedRoute, * as feed from "./feed";
import FeedCardRoute, * as feedCard from "./feedCard";
import * as help from "./help";
import * as home from "./home";
import InfoRoute, * as info from "./info";
import LanguageRoute, * as language from "./language";
import * as manifest from "./manifest";
import MissingRoute, * as missing from "./missing";
import NotFoundRoute, * as notFound from "./notFound";
import * as ownDocument from "./ownDocument";
import OwnReportRoute, * as ownReport from "./ownReport";
import PosterRoute, * as poster from "./poster";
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
      ).load;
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
    expect(await load("?regency=11.08", json(OUTLOOK))).toEqual({ kind: "outlook", query: "", outlook: OUTLOOK });
    expect(await load("?regency=99.99", json({}, 404))).toEqual({ kind: "none", query: "" });
    expect(await load("?regency=11.08", json({}, 503))).toEqual({ kind: "unavailable", query: "" });
    expect(asked).toEqual([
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
    const read = await feed.loader({
      request: new Request("http://localhost/feed?hazard=flood"),
      context: { api: answering(json({ entries: [FEED_ENTRY] })) },
    } as Args);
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
    expect(refused.load).toEqual({ kind: "unavailable", envelope: limited });
    const broken = await feed.loader({
      request: new Request("http://localhost/feed"),
      context: { api: answering(() => new Response("down", { status: 503 })) },
    } as Args);
    expect(broken.load).toEqual({ kind: "unavailable", envelope: null });
    // The Peringatan view reads what is on watch instead.
    const watch = await feed.loader({
      request: new Request("http://localhost/feed?mode=peringatan"),
      context: { api: answering(json(WATCH)) },
    } as Args);
    expect(watch).toMatchObject({ mode: "watch", watch: { kind: "watch", watch: WATCH } });
    const watchDown = await feed.loader({
      request: new Request("http://localhost/feed?mode=peringatan"),
      context: { api: answering(() => new Response("down", { status: 503 })) },
    } as Args);
    expect(watchDown).toMatchObject({ watch: { kind: "unavailable", envelope: null } });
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
