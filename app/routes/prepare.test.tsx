import { cleanup, screen, within } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import type { Education } from "../../src/contract/education";
import { PAGE_TEXTS, pickTexts } from "../lib/texts.server";
import { renderPage } from "../testing/render";
import { type Args, api, json, routeElement, visit } from "../testing/routes";
import PrepareRoute, * as prepare from "./prepare";

type Topic = Education["topics"][number];
const SOURCES: Topic["sources"] = [
  { organisation: "BNPB", title: "Buku saku", url: "https://bnpb.go.id/buku.pdf", pdf: true },
  { organisation: "BMKG", title: "Gempa", url: "https://bmkg.go.id/", pdf: false },
  { organisation: "Pemda", title: "Lama", url: null, pdf: false },
];
const topic = (id: string, over: Partial<Topic> = {}): Topic => ({
  id,
  hash: `h-${id}`,
  kind: "hazard",
  hazardType: "earthquake",
  language: "id",
  title: `Judul ${id}`,
  summary: `Ringkas ${id}`,
  lists: [
    { kind: "tanda", items: [`Tanda ${id}`], untranslated: [] },
    { kind: "sebelum", items: [`Sebelum ${id}`], untranslated: [] },
    { kind: "saat", items: [`Saat ${id}`], untranslated: [] },
    { kind: "sesudah", items: [`Sesudah ${id}`], untranslated: [] },
  ],
  sources: SOURCES,
  original: null,
  ...over,
});
const READY = topic("tas-siaga", {
  kind: "ready",
  hazardType: null,
  lists: [{ kind: "butir", items: ["Air minum", "Senter"], untranslated: [] }],
});
const EDUCATION: Education = {
  dataDate: "2026-11-19",
  version: "540580034d14d2ac",
  awaitingReview: true,
  language: "id",
  topics: [topic("gempa"), topic("asing", { hazardType: null }), READY],
};

const load = async (body: unknown, status = 200, cookie = "") => {
  const asked: string[] = [];
  const answer = await prepare.loader({
    request: visit("/prepare", cookie),
    context: {
      api: async (...call: Parameters<ReturnType<typeof api>>) => {
        asked.push(call[1]);
        return api({ "GET /education": json(body, status) })(...call);
      },
    },
  } as Args);
  return { ...answer, asked };
};
const draw = (education: Education | null, savedAt = { utc: "2026-11-19T03:00:00.000Z", zone: "WIB" as const }) =>
  renderPage(routeElement(PrepareRoute, { loaderData: { education, texts: pickTexts(PAGE_TEXTS.prepare), savedAt } }), {
    path: "/prepare",
  });

describe("/prepare", () => {
  test("reads the advice in the visitor's language, and a source that fails answers 503", async () => {
    const good = await load(EDUCATION, 200, "bahasa=jv");
    expect([good.init?.status, good.asked]).toEqual([200, ["/education?language=jv"]]);
    expect(good.data.texts["prepare.title"]).toBeTruthy();
    const failed = await load({ error: "x" }, 503);
    expect([failed.init?.status, failed.data.education]).toEqual([503, null]);
  });

  test("is listed only once reviewed and readable, and names the text version it shows", async () => {
    const tags = (data: unknown) =>
      prepare.meta({ data, matches: [{ id: "root", data: { indexable: true } }] } as Args);
    const robots = (data: unknown) => tags(data).find((tag) => "name" in tag && tag.name === "robots");
    const { data } = await load(EDUCATION);
    expect(robots(data)).toEqual({ name: "robots", content: "noindex, nofollow" });
    expect(tags(data)).toContainEqual({ name: "respon-education", content: "540580034d14d2ac" });
    const reviewed = { ...data, education: { ...EDUCATION, awaitingReview: false } };
    expect(robots(reviewed)).toEqual({ name: "robots", content: "index, follow" });
    const failed = { ...data, education: null };
    expect(robots(failed)).toEqual({ name: "robots", content: "noindex, nofollow" });
    expect(tags(failed).some((tag) => "name" in tag && tag.name === "respon-education")).toBe(false);
  });
});

describe("the page", () => {
  test("puts the life line first, then the review line, then two groups of safety cards", async () => {
    const { data } = await load(EDUCATION);
    renderPage(routeElement(PrepareRoute, { loaderData: data }), { path: "/prepare" });
    const main = await screen.findByRole("main");
    const links = within(main).getAllByRole("link");
    expect(links[0]?.getAttribute("href")).toBe("tel:112");
    // Nomor penting is a whole page load, so it opens the copy kept at install.
    expect(links[1]?.getAttribute("href")).toBe("/numbers");
    expect(within(main).getByText(/menunggu tinjauan resmi BNPB/)).toBeTruthy();
    expect(within(main).queryByText(/diterjemahkan oleh mesin/)).toBeNull();
    expect(
      within(main)
        .getAllByRole("heading", { level: 2 })
        .map((h) => h.textContent),
    ).toEqual(["Bila nyawa terancam sekarang", "Jenis bencana", "Bersiap sebelum bencana"]);
    expect(within(main).getByText("2 topik")).toBeTruthy();
    // Each hazard is picked from its sign and each getting-ready topic by its name, only those there are.
    const picks = [...main.querySelectorAll<HTMLAnchorElement>("ul a[href^='#prepare-']")].filter(
      (link) => link.closest("nav") === null,
    );
    expect(picks.map((link) => [link.getAttribute("href"), link.textContent])).toEqual([
      ["#prepare-gempa", "Judul gempa"],
      ["#prepare-asing", "Judul asing"],
      ["#prepare-tas-siaga", "Judul tas-siaga"],
    ]);
    // The jump list names both groups, the first chip of each describing its group.
    const nav = within(main).getByRole("navigation", { name: "Topik Edukasi siaga" });
    expect(
      within(nav)
        .getByRole("link", { name: /Judul tas-siaga/ })
        .getAttribute("aria-describedby"),
    ).toBe("prepare-tas-siaga-group");
    // A hazard: signs, then its stages numbered as shown, their names kept.
    const quake = within(main).getByRole("region", { name: "Judul gempa" });
    expect(
      within(quake)
        .getAllByRole("heading", { level: 4 })
        .map((h) => h.textContent),
    ).toEqual(["Tanda bahaya", "Sebelum", "Saat kejadian", "Sesudah", "Sumber"]);
    expect(quake.querySelectorAll("ol > li > span")[1]?.textContent).toBe("2");
    // Sources: a PDF says so, one with no https address is named as text.
    expect(
      within(quake)
        .getByRole("link", { name: /BNPB, Buku saku.*membuka berkas PDF/ })
        .getAttribute("href"),
    ).toBe("https://bnpb.go.id/buku.pdf");
    expect(within(quake).queryByRole("link", { name: /Pemda/ })).toBeNull();
    expect(within(quake).getByText(/tautan tidak tersedia/)).toBeTruthy();
    expect(within(quake).getByRole("link", { name: "Kembali ke daftar topik" }).getAttribute("href")).toBe(
      "#prepare-nav",
    );
    // A getting-ready card: its points as a checklist.
    const bag = within(main).getByRole("region", { name: "Judul tas-siaga" });
    expect(
      within(bag)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toContain("Senter");
    // After the last topic: the date, who answers, and the mail for an error.
    expect(within(main).getByText("Topik per 19 November 2026.")).toBeTruthy();
    expect(within(main).getByRole("link", { name: "Laporkan kesalahan" }).getAttribute("href")).toBe(
      "mailto:persuratan@bnpb.go.id?subject=Kekeliruan%20di%20Edukasi%20siaga",
    );
  });

  test("in another language: the machine line, Indonesian marked, and the original one tap away", async () => {
    const translated = topic("gempa", {
      language: "en",
      title: "Earthquake",
      lists: [{ kind: "tanda", items: ["Shaking", "Retakan"], untranslated: [1] }],
      original: { title: "Gempa bumi", summary: "Ringkas", lists: [{ kind: "tanda", items: ["Guncangan"] }] },
    });
    const { data } = await load({ ...EDUCATION, language: "en", topics: [translated, topic("banjir")] });
    renderPage(routeElement(PrepareRoute, { loaderData: data }), { path: "/prepare" });
    const main = await screen.findByRole("main");
    expect(within(main).getByText(/diterjemahkan oleh mesin/)).toBeTruthy();
    expect(within(main).getByText("Retakan").getAttribute("lang")).toBe("id");
    expect(within(main).getByText("Shaking").getAttribute("lang")).toBeNull();
    const original = within(main).getByText("Baca teks asli bahasa Indonesia").closest("details") as HTMLElement;
    expect(original.hasAttribute("open")).toBe(false);
    expect(within(original).getByText("Gempa bumi").closest("[lang]")?.getAttribute("lang")).toBe("id");
    // A topic with no translation yet shows in Indonesian and says so.
    const flood = within(main).getByRole("region", { name: "Judul banjir" });
    expect(within(flood).getByRole("heading", { level: 3 }).getAttribute("lang")).toBe("id");
    expect(within(flood).getByText("Sebelum banjir").getAttribute("lang")).toBe("id");
    expect(within(flood).getByText(/terjemahannya belum siap/)).toBeTruthy();
  });

  test("the topic list is built from what the page draws: its order, and no jump to a topic not drawn", async () => {
    // A getting-ready topic first in the source, and one of a kind this page does not know (a newer API).
    const unknown = { ...topic("baru"), kind: "lain" } as unknown as Topic;
    draw({ ...EDUCATION, topics: [READY, topic("gempa"), unknown, topic("banjir")] });
    const main = await screen.findByRole("main");
    const nav = within(main).getByRole("navigation", { name: "Topik Edukasi siaga" });
    const jumps = within(nav)
      .getAllByRole("link")
      .map((link) => link.getAttribute("href"));
    const drawn = [...main.querySelectorAll('section[id^="prepare-"]')].map((part) => `#${part.id}`);
    expect(jumps).toEqual(["#prepare-gempa", "#prepare-banjir", "#prepare-tas-siaga"]);
    expect(drawn).toEqual(jumps);
    expect(main.querySelector("#prepare-baru")).toBeNull();
    // Each group's name starts at its first drawn topic.
    expect(
      within(nav)
        .getByRole("link", { name: /Judul gempa/ })
        .getAttribute("aria-describedby"),
    ).toBe("prepare-gempa-group");
    // Not one topic the page can draw: the page says the topics cannot be shown, as for a failed source.
    cleanup();
    draw({ ...EDUCATION, topics: [unknown] });
    expect(
      await screen.findByRole("heading", { level: 2, name: "Topik belum bisa ditampilkan sekarang" }),
    ).toBeTruthy();
    expect(screen.queryByText("Topik per 19 November 2026.")).toBeNull();
  });

  test("one topic needs no list; a source that failed keeps the life line and offers a way on", async () => {
    draw({ ...EDUCATION, awaitingReview: false, topics: [READY] });
    expect(await screen.findByRole("region", { name: "Judul tas-siaga" })).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: "Topik Edukasi siaga" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Kembali ke daftar topik" })).toBeNull();
    expect(screen.queryByText(/menunggu tinjauan/)).toBeNull();
    cleanup();
    draw(null);
    const main = await screen.findByRole("main");
    expect(within(main).getByRole("link", { name: /112/ }).getAttribute("href")).toBe("tel:112");
    expect(screen.getByRole("heading", { level: 2, name: "Topik belum bisa ditampilkan sekarang" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Muat ulang/ }).getAttribute("href")).toBe("/prepare");
    expect(screen.getByRole("link", { name: "Buka Bantuan" }).getAttribute("href")).toBe("/help");
  });
});
