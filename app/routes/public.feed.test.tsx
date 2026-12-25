import { screen } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import type { ApiCall } from "../../src/api/bridge";
import { envelope as apiEnvelope } from "../../src/api/envelope";
import { SAMPLE_FIELD_ERROR, SAMPLE_ME } from "../../src/testing/samples";
import { PAGE_TEXTS, pickTexts } from "../lib/texts.server";
import { FEED_ENTRY, WATCH } from "../testing/feed";
import { ALL_TEXTS, renderPage } from "../testing/render";
import { type Args, api, json, post, routeElement } from "../testing/routes";
import FeedRoute, * as feed from "./feed";
import FeedCardRoute, * as feedCard from "./feedCard";

describe("public pages read on the server", () => {
  test("the public feed is read on the server with only a known hazard, and says when it cannot be", async () => {
    expect(feed.headers()).toEqual({ "cache-control": "private, no-store" });
    const asked: string[] = [];
    const answering =
      (response: () => Response): ApiCall =>
      async (_method, path) => {
        asked.push(path);
        // The country's three days, for the way to the warnings.
        return path === "/outlook/nation" ? json(null)() : response();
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
    expect(asked).toEqual(["/feed?hazard=flood", "/outlook/nation", "/feed", "/outlook/nation"]);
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
    expect(feed.meta({ data: read, matches: [] } as Args)).toContainEqual({
      title: "Situasi terkini, Respon Bencana BNPB",
    });
    expect(feed.meta({ data: watch, matches: [] } as Args)).toContainEqual({
      title: "Peringatan, Situasi terkini, Respon Bencana BNPB",
    });
    expect(feed.meta({ data: undefined, matches: [] } as Args)).toEqual([]);
    renderPage(routeElement(FeedRoute, { loaderData: read }), { path: "/feed" });
    expect(await screen.findByRole("heading", { level: 1, name: "Situasi terkini" })).toBeTruthy();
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
    ])) as unknown as { data: { typed: string; commentId: string } };
    expect(own.data).toMatchObject({ typed: "", commentId: "0123456789abcdef" });
    const noId = (await acting({ "POST /feed/comments//report": json(SAMPLE_FIELD_ERROR, 404) }, [
      ["intent", "report"],
    ])) as unknown as { init: ResponseInit };
    expect(noId.init.status).toBe(404);
    // An answer that is not the API's own, from a service that is down, still keeps the page and the words.
    const broken = (await acting(
      { [`POST /feed/cards/${card}/comments`]: () => new Response("down", { status: 502 }) },
      [["intent", "comment"]],
    )) as unknown as { data: object; init: ResponseInit };
    expect([broken.data, broken.init.status]).toEqual([{ commentId: null, typed: "", envelope: null }, 502]);

    const view = renderPage(routeElement(FeedCardRoute, { loaderData: read }), { path: `/feed/${card}` });
    expect(await screen.findByRole("heading", { level: 2, name: "Kabar warga" })).toBeTruthy();
    // The page is named by the village, with its regency and province.
    expect(screen.getByRole("heading", { level: 1, name: "Uji Satu" })).toBeTruthy();
    expect(screen.getByText("Aceh Utara, Aceh")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "Banjir bandang" })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("Kabar Anda sudah tampil di bawah.");
    view.unmount();
    const answered = renderPage(routeElement(FeedCardRoute, { loaderData: read, actionData: refused.data }), {
      path: `/feed/${card}`,
    });
    expect(((await screen.findByRole("textbox")) as HTMLTextAreaElement).value).toBe("x");
    expect(screen.queryByRole("status")).toBeNull();
    answered.unmount();
    // Every refusal has its words on this page: one it did not carry would take the page away.
    for (const [refusal, words] of [
      [null, /^Belum tersimpan\. Periksa sambungan internet/],
      [apiEnvelope("draft.notFound"), /^Laporan tidak ditemukan/],
      [apiEnvelope("request.unavailable"), /^Layanan sedang terganggu/],
      [apiEnvelope("comments.notShown"), /^Kejadian ini sudah tidak tampil/],
    ] as const) {
      const actionData = { commentId: null, typed: "Air surut", envelope: refusal };
      const told = renderPage(routeElement(FeedCardRoute, { loaderData: read, actionData }), { path: `/feed/${card}` });
      expect((await screen.findByRole("alert")).textContent).toMatch(words);
      told.unmount();
    }
    const unknown = { commentId: null, typed: "Air surut", envelope: apiEnvelope("auth.signInFirst") };
    const led = renderPage(routeElement(FeedCardRoute, { loaderData: read, actionData: unknown }), {
      path: `/feed/${card}`,
    });
    expect(await screen.findByText(/^Untuk menulis kabar, kirim laporan sekali dulu/)).toBeTruthy();
    led.unmount();
    const field = {
      fieldId: "text",
      copyKey: "fieldError.staffText.tooShort",
      params: { label: "feed.comments.title", min: 2 },
    };
    const short = apiEnvelope("request.invalidFields", { fields: [field] });
    const actionData = { commentId: null, typed: "a", envelope: short };
    const single = renderPage(routeElement(FeedCardRoute, { loaderData: read, actionData }), { path: `/feed/${card}` });
    expect(await screen.findByText("Kabar warga terlalu pendek. Tulis paling sedikit 2 huruf.")).toBeTruthy();
    single.unmount();
    const fresh = renderPage(routeElement(FeedCardRoute, { loaderData: read }), { path: `/feed/${card}` });
    expect(await screen.findByRole("heading", { level: 2, name: "Kabar warga" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Kabar warga" })).toBeNull();
    fresh.unmount();
    const goneView = renderPage(routeElement(FeedCardRoute, { loaderData: gone.data, params: { cardId: card } }), {
      path: `/feed/${card}`,
    });
    expect(
      await screen.findByRole("heading", { name: "Kejadian ini sudah tidak tampil di Situasi terkini" }),
    ).toBeTruthy();
    goneView.unmount();
    renderPage(routeElement(FeedCardRoute, { loaderData: busy.data, params: { cardId: card } }), {
      path: `/feed/${card}`,
    });
    expect(await screen.findByRole("heading", { name: "Situasi terkini belum bisa dimuat" })).toBeTruthy();
    expect(screen.getByText(/600/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Muat ulang" }).getAttribute("href")).toBe(`/feed/${card}`);
  });

  test("a post on a card that does not get through keeps the page and what was typed, and reads nothing again", async () => {
    const acting = (serverAction: () => Promise<unknown>, entries: [string, string][]) =>
      feedCard.clientAction({ request: post("http://localhost/feed/x", entries), serverAction } as Args);
    const dropped = async () => {
      throw new TypeError("Failed to fetch");
    };
    const written: [string, string][] = [
      ["intent", "comment"],
      ["text", "Air surut"],
    ];
    const lost = await acting(dropped, written);
    expect(lost).toEqual({ commentId: null, typed: "Air surut", envelope: null, networkLost: true });
    const reported = await acting(dropped, [
      ["intent", "report"],
      ["commentId", "0123456789abcdef"],
    ]);
    expect(reported).toMatchObject({ commentId: "0123456789abcdef", typed: "", envelope: null });
    const answer = { commentId: null, typed: "Air surut", envelope: SAMPLE_FIELD_ERROR };
    expect(await acting(async () => answer, written)).toBe(answer);
    const again = (actionResult: unknown) =>
      feedCard.shouldRevalidate({ actionResult, defaultShouldRevalidate: true } as Args);
    expect([again(lost), again(answer), again(undefined)]).toEqual([false, true, true]);
  });

  test("a post on a card that was taken keeps the page, and says so, though the page after it does not come", async () => {
    const card = { kind: "card", entry: FEED_ENTRY, comments: [], known: true, done: null, texts: ALL_TEXTS };
    const down = { kind: "unavailable", envelope: null, texts: ALL_TEXTS };
    const reading = (query: string, serverLoader: () => Promise<unknown>) =>
      feedCard.clientLoader({ request: new Request(`http://localhost/feed/x${query}`), serverLoader } as Args);
    const dropped = () => Promise.reject(new TypeError("Failed to fetch"));
    // Nothing on screen to keep.
    await expect(reading("?sent=1", dropped)).rejects.toThrow("Failed to fetch");
    const view = renderPage(routeElement(FeedCardRoute, { loaderData: card, params: { cardId: "x" } }), {
      path: "/feed/x",
    });
    await screen.findByRole("textbox");
    expect(await reading("?sent=1", async () => card)).toBe(card);
    expect(await reading("?sent=1", async () => down)).toEqual({ ...card, done: "sent", unread: true });
    // Any other page that does not come is not this one.
    await expect(reading("", dropped)).rejects.toThrow("Failed to fetch");
    const kept = await reading("?reported=1", dropped);
    expect(kept).toEqual({ ...card, done: "reported", unread: true });
    view.unmount();
    await expect(reading("?sent=1", dropped)).rejects.toThrow("Failed to fetch");
    renderPage(
      routeElement(FeedCardRoute, {
        loaderData: { ...kept, texts: pickTexts(PAGE_TEXTS.feedCard) },
        params: { cardId: "x" },
      }),
      {
        path: "/feed/x",
      },
    );
    expect((await screen.findByRole("status")).textContent).toMatch(/yang sudah terkirim tetap tersimpan\.$/);
  });
});
