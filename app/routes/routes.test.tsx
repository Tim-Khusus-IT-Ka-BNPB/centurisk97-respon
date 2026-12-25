import { colors } from "@centurisk97/platform/colors";
import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import type { ApiCall } from "../../src/api/bridge";
import { SAMPLE_FIELD_ERROR } from "../../src/testing/samples";
import { PAGE_TEXTS, pickTexts } from "../lib/texts.server";
import * as root from "../root";
import { renderPage } from "../testing/render";
import { type Args, api, json, post, routeElement, unwrap, visit } from "../testing/routes";
import * as about from "./about";
import * as draft from "./draft";
import * as draftLand from "./draftLand";
import * as help from "./help";
import * as home from "./home";
import LanguageRoute, * as language from "./language";
import * as manifest from "./manifest";
import * as map from "./map";
import NotFoundRoute, * as notFound from "./notFound";
import OfflineRoute, * as offline from "./offline";
import * as privacy from "./privacy";
import * as security from "./security";
import * as start from "./start";
import * as theme from "./theme";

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
    expect(meta(help, (await help.loader(noTopics)).data)).toEqual({ title: "Bantuan, Respon Bencana BNPB" });
    expect(meta(about, about.loader({ request: visit() } as Args))).toEqual({ title: "Tentang, Respon Bencana BNPB" });
    expect(meta(privacy, privacy.loader({ request: visit() } as Args))).toEqual({
      title: "Kebijakan privasi, Respon Bencana BNPB",
    });
    // Who reports is asked on /report for the missing person page too, under that page's name.
    const startTitle = (search: string) =>
      start.meta({ data: { texts: pickTexts(PAGE_TEXTS.start) }, matches: [], location: { search } } as Args)[0];
    expect(startTitle("?missing=1")).toEqual({ title: "Lapor orang hilang, Respon Bencana BNPB" });
    expect(startTitle("")).toEqual({ title: "Lapor bencana, Respon Bencana BNPB" });
    for (const route of [draft, start, home])
      expect(route.meta({ data: undefined, matches: [], location: { search: "" } } as Args)).toEqual([]);
  });

  test("the root hands the site's address to every page's links", () => {
    expect(
      root.loader({
        request: new Request("https://respon.example.test/", { headers: { cookie: "theme=dark" } }),
        context: { origin: "https://respon.example.test", mainOrigin: "https://main.example.test", indexable: false },
      } as Args),
    ).toEqual({
      origin: "https://respon.example.test",
      mainOrigin: "https://main.example.test",
      indexable: false,
      theme: "dark",
      language: "id",
      drawnAtMs: expect.any(Number),
    });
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
    // What a refresh asks for never holds them: the page knows the theme and the language picked on it.
    expect(root.shouldRevalidate()).toBe(false);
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
    expect(within(screen.getByRole("main")).getByRole("link", { name: "Bantuan" }).getAttribute("href")).toBe("/help");
  });

  test("the page for no signal asks for the page it stands in place of again, with no script, or leads home", async () => {
    const loaderData = offline.loader({ request: visit(), context: { nonce: "n" } } as Args);
    renderPage(routeElement(OfflineRoute, { loaderData }), { path: "/feed" });
    expect(await screen.findByRole("heading", { name: "Tidak ada sinyal" })).toBeTruthy();
    // Of an empty address, so of its own; its script asks for it with what follows a # too.
    const again = screen.getByText("Muat ulang");
    expect([again.id, again.getAttribute("href")]).toEqual(["reload", ""]);
    const script = document.querySelector("script[nonce]") as HTMLScriptElement;
    expect(script.nonce).toBe("n");
    const reload = vi.fn();
    new Function("location", script.textContent as string)({ reload });
    expect(fireEvent.click(again)).toBe(false);
    expect(reload).toHaveBeenCalledOnce();
    // Nothing else asks for it but the signal that comes back.
    dispatchEvent(new Event("offline"));
    expect(reload).toHaveBeenCalledOnce();
    dispatchEvent(new Event("online"));
    expect(reload).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("link", { name: "Ke halaman awal" }).getAttribute("href")).toBe("/");
  });

  test("the app installs with its name, the kit's colours, icons and three ways in from the home screen", async () => {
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
      theme_color: colors.hero.light,
      background_color: colors.hero.light,
    });
    expect(body.icons).toHaveLength(4);
    expect(body.icons).toContainEqual({
      src: "/icons/monochrome-512.png",
      sizes: "512x512",
      type: "image/png",
      purpose: "monochrome",
    });
    expect(body.shortcuts.map((one) => one.url)).toEqual(["/report", "/report?emergency=1", "/feed"]);
  });

  test("a map is a picture at an address of its own", async () => {
    const drawn = async () => new Response("<svg/>");
    const answer = await map.loader({
      request: visit("/map/regency.svg?code=32.01"),
      params: { name: "regency.svg" },
      context: { api: drawn },
    } as Args);
    expect([answer.headers.get("content-type"), await answer.text()]).toEqual(["image/svg+xml", "<svg/>"]);
  });

  test("the land beside a report is a picture at the report's own address, for its visitor alone", async () => {
    const asked: string[] = [];
    const drawn: ApiCall = async (_method, path) => {
      asked.push(path);
      return new Response("<svg/>");
    };
    const answer = await draftLand.loader({
      request: visit("/report/d/land?at=3"),
      params: { draftId: "d" },
      context: { api: drawn },
    } as Args);
    expect([answer.headers.get("content-type"), await answer.text()]).toEqual(["image/svg+xml", "<svg/>"]);
    expect(answer.headers.get("cache-control")).toMatch(/^private, /);
    expect(asked).toEqual(["/drafts/d/land.svg"]);
  });

  test("security.txt names BNPB's own address, the site it stands on and a day months ahead", async () => {
    vi.useFakeTimers({ now: Date.parse("2026-12-22T00:00:00.000Z") });
    try {
      const answer = security.loader({ context: { origin: "https://respon.example.test" } } as Args);
      expect(answer.headers.get("content-type")).toBe("text/plain; charset=utf-8");
      expect((await answer.text()).split("\n")).toEqual([
        "Contact: mailto:persuratan@bnpb.go.id",
        "Expires: 2027-06-22T00:00:00.000Z",
        "Preferred-Languages: id, en",
        "Canonical: https://respon.example.test/.well-known/security.txt",
        "",
      ]);
    } finally {
      vi.useRealTimers();
    }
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
    for (const away of ["https://x.test", "%2F%09%2Fx.test", "%2F%0A%2Fx.test"])
      expect(language.loader({ request: new Request(`http://x/language?back=${away}`) } as Args).back).toBe("/");
    renderPage(routeElement(LanguageRoute, { loaderData: loaded }), { path: "/language" });
    expect(await screen.findByRole("heading", { name: "Pilih bahasa Anda" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Tutup" }).getAttribute("href")).toBe("/report?village=1");
    // 112 is in reach from the first page of someone who cannot read Indonesian.
    expect(document.querySelector("header summary")).not.toBeNull();
    expect(document.querySelector('header a[href="tel:112"]')).not.toBeNull();
    // Each language stands under its island's name, and the one in use says so.
    expect(within(screen.getByRole("group", { name: "Sumatra" })).getByRole("button", { name: "Aceh" })).toBeTruthy();
    expect(
      screen
        .getAllByRole("button")
        .filter((button) => button.getAttribute("aria-current") === "true")
        .map((button) => button.textContent),
    ).toEqual(["Indonesia"]);
    const back = document.querySelector<HTMLInputElement>('main form[action="/language"] input[name="back"]');
    expect(back?.value).toBe("/report?village=1");
  });
});
