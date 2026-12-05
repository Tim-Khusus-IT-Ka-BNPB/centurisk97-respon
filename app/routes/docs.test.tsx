import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { createRoutesStub, useLocation } from "react-router";
import { describe, expect, test } from "vitest";
import { SAMPLE_FIELD_ERROR, SAMPLE_ME } from "../../src/testing/samples";
import { TextContext } from "../lib/text";
import { renderPage, text } from "../testing/render";
import { type Args, api, json, routeElement, visit } from "../testing/routes";
import AboutRoute, * as about from "./about";
import HelpRoute, * as help from "./help";
import * as home from "./home";
import NumbersRoute, * as numbers from "./numbers";
import PrivacyRoute, * as privacy from "./privacy";

const homeLoaderIn = (cookie: string) =>
  home.loader({
    request: visit("/", cookie),
    context: { api: api({ "GET /me": json(SAMPLE_ME), "GET /missing/mine": json([]) }) },
  } as Args);

// Help as the server draws it, with the loader's answer the test sets.
// Where the page is, and what its history entry holds.
function Where() {
  const { search, state } = useLocation();
  return <output>{`${search} ${JSON.stringify(state)}`}</output>;
}

const served: { loaderData: unknown } = { loaderData: null };
function ServedHelp() {
  return (
    <TextContext.Provider value={text}>
      {routeElement(HelpRoute, { loaderData: served.loaderData })}
    </TextContext.Provider>
  );
}

describe("help, about, privacy and Nomor penting", () => {
  test("the text pages render their content", async () => {
    const topics = {
      dataDate: "2026-11-19",
      version: "v",
      awaitingReview: true,
      language: "id",
      topics: [
        {
          id: "banjir",
          hash: "h",
          kind: "hazard",
          hazardType: "flood",
          language: "id",
          title: "Banjir",
          summary: "Air meluap.",
          lists: [{ kind: "sebelum", items: ["Siapkan tas siaga"], untranslated: [] }],
          sources: [{ organisation: "BNPB", title: "Buku saku", url: "https://bnpb.go.id/", pdf: false }],
          original: null,
        },
      ],
    };
    const asked: string[] = [];
    const answers = api({ "GET /education": json(topics), "GET /warnings/key": json({ publicKey: "k" }) });
    const loaded = (
      await help.loader({
        request: visit("/help", "bahasa=jv"),
        context: {
          api: async (...call: Parameters<typeof answers>) => {
            asked.push(call[1]);
            return answers(...call);
          },
        },
      } as Args)
    ).data;
    // Asked in the visitor's language, and only what the search needs is kept.
    expect(asked).toContain("/education?language=jv");
    expect(loaded.education?.topics[0]).toEqual({
      id: "banjir",
      kind: "hazard",
      hazardType: "flood",
      title: "Banjir",
      summary: "Air meluap.",
      lines: ["Siapkan tas siaga"],
      sources: ["BNPB: Buku saku"],
    });
    renderPage(routeElement(HelpRoute, { loaderData: loaded }), { path: "/help" });
    expect((await screen.findAllByRole("heading", { level: 2 })).length).toBeGreaterThan(1);
    // The advice itself is on /prepare: help keeps its card, never its text.
    expect(screen.queryByText("Siapkan tas siaga")).toBeNull();
    expect(document.getElementById("help-education")?.getAttribute("href")).toBe("/prepare");
    expect(screen.queryByText(/Topik edukasi siaga belum bisa dimuat/)).toBeNull();
    cleanup();
    // Topics that cannot be read: 503, so the phone keeps its good copy, and the page says so.
    const failed = await help.loader({
      request: visit(),
      context: {
        api: api({ "GET /education": json(SAMPLE_FIELD_ERROR, 503), "GET /warnings/key": json({ publicKey: null }) }),
      },
    } as Args);
    const without = failed.data;
    expect(failed.init?.status).toBe(503);
    renderPage(routeElement(HelpRoute, { loaderData: without }), { path: "/help" });
    expect(await screen.findByRole("link", { name: "Baca kebijakan privasi lengkap" })).toBeTruthy();
    expect(without.education).toBeNull();
    expect(screen.getByText(/Topik edukasi siaga belum bisa dimuat/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Baca kebijakan privasi lengkap" }).getAttribute("href")).toBe("/privacy");
    cleanup();
    renderPage(routeElement(AboutRoute, { loaderData: about.loader({ request: visit() } as Args) }), {
      path: "/about",
    });
    // Trimmed: who, promise, what happens, trust, contact, then the photo credits.
    expect(
      (await within(await screen.findByRole("main")).findAllByRole("heading", { level: 2 })).map(
        (heading) => heading.textContent,
      ),
    ).toEqual([
      "Siapa yang menjalankan",
      "Yang kami janjikan",
      "Apa yang terjadi pada laporan Anda",
      "Dasar kepercayaan",
      "Hubungi BNPB",
      "Kredit foto",
    ]);
    const aboutMain = within(screen.getByRole("main"));
    expect(aboutMain.getByRole("link", { name: "Lapor bencana" }).getAttribute("href")).toBe("/report");
    expect(aboutMain.getByRole("link", { name: "Telepon 112" }).getAttribute("href")).toBe("tel:112");
    expect(aboutMain.getByRole("link", { name: "117" }).getAttribute("href")).toBe("tel:117");
    expect(aboutMain.getByRole("link", { name: "Baca kebijakan privasi lengkap" }).getAttribute("href")).toBe(
      "/privacy",
    );
    // Old section addresses still land: the first section took over "Apa itu", contact the emergency lines.
    expect(document.getElementById("about-what")?.closest("section")?.id).toBe("about-who");
    expect(document.getElementById("about-emergency")?.closest("section")?.id).toBe("about-contact");
    // Each photo of the home is credited with its author, its licence's page and its source.
    const credits = screen.getByRole("heading", { level: 2, name: "Kredit foto" }).closest("section") as HTMLElement;
    expect(within(credits).getByText("Foto: DenY Krisbiyantoro")).toBeTruthy();
    expect(within(credits).getByText("Domain publik")).toBeTruthy();
    expect(
      within(credits)
        .getAllByRole("link")
        .map((link) => [link.textContent, link.getAttribute("href"), link.getAttribute("rel")]),
    ).toEqual([
      [
        "Sumber di Wikimedia Commons",
        "https://commons.wikimedia.org/wiki/File:Seroja_2021-04-05_0545Z.jpg",
        "noopener noreferrer",
      ],
      ["CC BY 4.0", "https://creativecommons.org/licenses/by/4.0/", "license noopener noreferrer"],
      [
        "Sumber di Wikimedia Commons",
        "https://commons.wikimedia.org/wiki/File:Rumah-rumah_warga_masih_terendam_air_paska_banjir_bandang_Gorontalo_2024.jpg",
        "noopener noreferrer",
      ],
      ["CC BY-SA 4.0", "https://creativecommons.org/licenses/by-sa/4.0/", "license noopener noreferrer"],
      [
        "Sumber di Wikimedia Commons",
        "https://commons.wikimedia.org/wiki/File:Marking_the_Fire.jpg",
        "noopener noreferrer",
      ],
    ]);
    // The privacy page has its own file: docs.privacy.test.tsx.
  });

  test("help reads its search and the question to open from the address, and sends neither on", async () => {
    const asked: string[] = [];
    const answer = await help.loader({
      request: visit("/help?q=%20Budi%200812%20&open=q-after-track"),
      context: {
        api: async (_method: string, path: string) => {
          asked.push(path);
          return Response.json(SAMPLE_FIELD_ERROR, { status: 503 });
        },
      },
    } as Args);
    const loaded = answer.data;
    // The page of a typed search is stored by no browser, and what it asks for after it names only the
    // site in its referrer; the bare page may be stored.
    const sent = help.headers({ loaderHeaders: new Headers(answer.init?.headers) } as Args);
    expect([sent.get("cache-control"), sent.get("referrer-policy")]).toEqual(["private, no-store", "strict-origin"]);
    const bare = await help.loader({ request: visit("/help"), context: { api: async () => Response.error() } } as Args);
    const plain = help.headers({ loaderHeaders: new Headers(bare.init?.headers) } as Args);
    expect([plain.has("cache-control"), plain.has("referrer-policy")]).toEqual([false, false]);
    expect([loaded.query, loaded.open, loaded.warnings, asked]).toEqual([
      "Budi 0812",
      "q-after-track",
      false,
      ["/education?language=id", "/warnings/key"],
    ]);
    const robots = (data: unknown) =>
      help
        .meta({ data, matches: [{ id: "root", data: { indexable: true } }] } as Args)
        .find((tag) => "name" in tag && tag.name === "robots");
    expect(robots(loaded)).toEqual({ name: "robots", content: "noindex, nofollow" });
    expect(robots({ ...loaded, query: null })).toEqual({ name: "robots", content: "index, follow" });
    renderPage(routeElement(HelpRoute, { loaderData: loaded }), { path: "/help", entry: "/help?q=Budi%200812" });
    expect(await screen.findByRole("heading", { level: 2, name: 'Tidak ada hasil untuk "Budi 0812"' })).toBeTruthy();
  });

  test("help searched with script narrows in the browser and never asks the server again", async () => {
    const loaded = (
      await help.loader({
        request: visit("/help"),
        context: {
          api: api({ "GET /education": json(SAMPLE_FIELD_ERROR, 503), "GET /warnings/key": json({ publicKey: null }) }),
        },
      } as Args)
    ).data;
    // Opened at a search's address (a copy kept for no signal included), the page searches it itself,
    // and the term leaves the address at once, for the history entry's state.
    renderPage(
      <>
        {routeElement(HelpRoute, { loaderData: loaded })}
        <Where />
      </>,
      { path: "/help", entry: "/help?q=foto&open=q-after-track" },
    );
    expect(await screen.findByRole("heading", { level: 2, name: /hasil untuk "foto"/ })).toBeTruthy();
    expect(await screen.findByText('?open=q-after-track {"q":"foto"}')).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: /hasil untuk "foto"/ })).toBeTruthy();
    // The way back to every question drops the term where it stands, the address untouched.
    fireEvent.click(screen.getByRole("link", { name: "Tampilkan semua pertanyaan" }));
    expect(await screen.findByRole("region", { name: "Topik bantuan" })).toBeTruthy();
    expect(screen.getByText(/^\?open=q-after-track /)).toBeTruthy();
    const at = (search: string) => new URL(`http://x/help${search}`);
    const again = (current: string, next: string, formAction?: string) =>
      help.shouldRevalidate({
        currentUrl: at(current),
        nextUrl: at(next),
        formAction,
        defaultShouldRevalidate: true,
      } as Args);
    expect(again("", "?q=foto")).toBe(false);
    expect(again("?q=foto", "?q=tiket")).toBe(false);
    expect(again("?q=foto", "?open=q-after-track")).toBe(true);
    // With no term, the same address (the failed page's reload) asks again; with one, nothing ever does, so
    // a refresh the visitor did not ask for (the theme's, a kept report's) never sends the term.
    expect(again("", "")).toBe(true);
    expect(again("?q=foto", "?q=foto")).toBe(false);
    expect(again("?open=q-after-track", "?open=q-after-track&q=foto")).toBe(false);
    expect(again("?q=foto", "")).toBe(false);
    // A language picked mid-search comes back without the term and asks for the page in that language.
    expect(again("?q=foto", "", "/language")).toBe(true);
    // Drawn on the server (as the copy kept for no signal was), the page holds the server's term, so
    // the browser takes it over without a mismatch.
    served.loaderData = loaded;
    const Stub = createRoutesStub([{ path: "/help", Component: ServedHelp }]);
    const html = renderToString(<Stub initialEntries={["/help?q=foto"]} />);
    expect(html).not.toContain("hasil untuk");
    expect(html).toContain("Topik bantuan");
  });

  test("Nomor penting lists the national numbers, leads to the BPBD's, and BNPB's own", async () => {
    const loaded = numbers.loader({ request: visit() } as Args);
    expect(numbers.meta({ data: loaded, matches: [] } as Args)[0]).toEqual({
      title: "Nomor penting, Respon Bencana BNPB",
    });
    renderPage(routeElement(NumbersRoute, { loaderData: loaded }), { path: "/numbers" });
    expect(await screen.findByRole("heading", { level: 1, name: "Nomor penting" })).toBeTruthy();
    // The emergency numbers, 112 first, then what to know of them, then the information lines.
    const call = screen.getByRole("region", { name: "Telepon sekarang" });
    expect(
      within(call)
        .getAllByRole("link")
        .map((link) => link.getAttribute("href")),
    ).toEqual(["tel:112", "tel:110", "tel:113", "tel:115", "tel:119", "tel:117", "tel:196", "tel:1500567"]);
    expect(within(call).getByText(/Layanan 112 belum tersedia di semua kabupaten/)).toBeTruthy();
    expect(within(call).getByText(/119 diteruskan ke rumah sakit terdekat/)).toBeTruthy();
    expect(
      within(call)
        .getAllByRole("heading")
        .map((heading) => heading.textContent),
    ).toEqual(["Telepon sekarang", "Layanan informasi"]);
    expect(within(call).getByRole("link", { name: /Halo Kemenkes/ }).textContent).toContain("1500-567");
    expect(screen.getByRole("link", { name: "Cari di Info daerah" }).getAttribute("href")).toBe("/info");
    // On a phone Sigap stays out of the band, so 112 is on the first screen above the bottom bar.
    expect(screen.getByRole("button", { name: "Sapa Sigap" }).closest(".hidden")?.className).toContain("md:block");
  });

  test("a public page is in the visitor's language, and the privacy text says the Indonesian one binds", async () => {
    const english = privacy.loader({ request: visit("/privacy", "bahasa=en") } as Args);
    expect(english.texts["app.lang"]).toBe("en");
    expect(english.texts["privacy.title"]).not.toBe(
      privacy.loader({ request: visit() } as Args).texts["privacy.title"],
    );
    renderPage(routeElement(PrivacyRoute, { loaderData: english }), { path: "/privacy" });
    expect(await screen.findByText(english.texts["privacy.translationNote"] as string)).toBeTruthy();
    const home = await homeLoaderIn("bahasa=jv");
    expect(home.data.texts["app.lang"]).toBe("jv");
  });
});
