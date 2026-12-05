import { act, fireEvent, screen, within } from "@testing-library/react";
import { useLocation } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import { type Education, HELP_TOPICS } from "../../lib/help";
import { renderPage } from "../../testing/render";
import { HelpSearch } from "../molecules/HelpSearch";
import { HelpScreen } from "./HelpScreen";

const EDUCATION: Education = {
  dataDate: "2026-11-19",
  topics: [
    {
      id: "banjir",
      title: "Banjir",
      summary: "Air meluap ke rumah.",
      lists: [{ kind: "sebelum", items: ["Siapkan tas siaga"] }],
      sources: [{ organisation: "BNPB", title: "Buku saku", url: "https://bnpb.go.id/" }],
    },
  ],
};
const help = (props: Partial<Parameters<typeof HelpScreen>[0]> = {}) =>
  renderPage(<HelpScreen education={EDUCATION} query={null} open={null} {...props} />, {
    path: "/help",
  });

afterEach(() => vi.useRealTimers());

describe("the help centre", () => {
  test("opens with the life in danger door first, then three doors, each going where it says", async () => {
    help();
    const doors = await screen.findByRole("region", { name: "Yang bisa Anda lakukan sekarang" });
    expect(
      within(doors)
        .getAllByRole("heading", { level: 3 })
        .map((heading) => heading.textContent),
    ).toEqual(["Nyawa terancam sekarang"]);
    expect(
      within(doors)
        .getAllByRole("link")
        .map((link) => link.getAttribute("href")),
    ).toEqual(["tel:112", "/emergency", "/report", "/reports", "/missing"]);
    expect(within(doors).getByRole("link", { name: "Cek laporan saya" }).getAttribute("aria-describedby")).toBe(
      "help-door-reports",
    );
  });

  test("shows each topic as a card whose count is the questions under it, and a section nav", async () => {
    help({ open: "q-after-track" });
    const cards = within(await screen.findByRole("region", { name: "Topik bantuan" })).getAllByRole("link");
    expect(cards.map((card) => card.getAttribute("href"))).toEqual(HELP_TOPICS.map((topic) => `#help-${topic.id}`));
    for (const topic of HELP_TOPICS) {
      const section = document.getElementById(`help-${topic.id}`) as HTMLElement;
      const shown = section.querySelectorAll("details").length;
      const card = cards.find((link) => link.getAttribute("href") === `#help-${topic.id}`) as HTMLElement;
      expect(card.textContent, topic.id).toContain(
        topic.id === "education" ? `${shown} jenis bencana` : `${shown} pertanyaan`,
      );
    }
    expect(screen.getByRole("navigation", { name: "Topik bantuan" })).toBeTruthy();
    // The question the address named is open; its own link opens it again.
    const track = document.getElementById("q-after-track") as HTMLDetailsElement;
    expect(track.open).toBe(true);
    expect(within(track).getByRole("link", { name: "Tautan ke pertanyaan ini" }).getAttribute("href")).toBe(
      "/help?open=q-after-track#q-after-track",
    );
    // Old addresses of retired topics land on the topics that took them over.
    expect(document.getElementById("help-status")?.closest("section")?.id).toBe("help-after");
    expect(screen.getByRole("link", { name: "Baca kebijakan privasi lengkap" }).getAttribute("href")).toBe("/privacy");
    expect(screen.getByText("Siapkan tas siaga")).toBeTruthy();
    expect(screen.getByText("Topik per 19 November 2026.")).toBeTruthy();
  });

  test("where warnings cannot be sent, their question is gone and the count follows", async () => {
    help({ warnings: false });
    const info = (await screen.findAllByRole("link")).find((link) => link.getAttribute("href") === "#help-info");
    expect(info?.textContent).toContain("2 pertanyaan");
    // Its purpose line no longer promises warnings to the phone.
    expect(info?.textContent).toContain("Prakiraan tiga hari dan nomor yang bisa ditelepon.");
    expect(document.getElementById("q-info-warnings")).toBeNull();
  });

  test("ends with a desk to call: 112, 117, BNPB's address, Lapor bencana and Nomor penting", async () => {
    help();
    const closing = await screen.findByRole("region", { name: "Masih butuh bantuan?" });
    expect(
      within(closing)
        .getAllByRole("link")
        .map((link) => link.getAttribute("href")),
    ).toEqual(["tel:112", "tel:117", "mailto:persuratan@bnpb.go.id", "/report", "/numbers"]);
  });

  test("with the education file unreadable says so, and no count claims a hazard", async () => {
    help({ education: null });
    expect(await screen.findByText(/Topik edukasi siaga belum bisa dimuat/)).toBeTruthy();
    expect(screen.queryByText(/^\d+ jenis bencana$/)).toBeNull();
  });

  test("a search lists every match with its topic and the count, marks the term, and leads back", async () => {
    help({ query: "tas siaga", open: "q-education-banjir" });
    expect(await screen.findByRole("heading", { level: 2, name: '1 hasil untuk "tas siaga"' })).toBeTruthy();
    expect(screen.getByText("Topik: Edukasi siaga")).toBeTruthy();
    expect(screen.getByText("tas siaga", { selector: "mark" })).toBeTruthy();
    expect((document.getElementById("q-education-banjir") as HTMLDetailsElement).open).toBe(true);
    expect(screen.queryByRole("region", { name: "Topik bantuan" })).toBeNull();
    // The count is said once more to a screen reader as the list narrows.
    expect(screen.getByRole("status").textContent).toBe('1 hasil untuk "tas siaga"');
  });

  test("a question found keeps its topic, and the way back empties the field", async () => {
    renderPage(
      <>
        <input id="help-q" defaultValue="foto" aria-label="Cari pertanyaan" />
        <HelpScreen education={null} query="foto" open={null} />
      </>,
      { path: "/help" },
    );
    expect(await screen.findByText("Topik: Saat melapor")).toBeTruthy();
    fireEvent.click(screen.getByRole("link", { name: "Tampilkan semua pertanyaan" }));
    expect((screen.getByLabelText("Cari pertanyaan") as HTMLInputElement).value).toBe("");
  });

  test("no match is no dead end: 112, 117, the report and the way back", async () => {
    help({ query: "help.title" });
    // A term that happens to be a catalogue key stays the visitor's own words.
    const none = await screen.findByRole("region", { name: 'Tidak ada hasil untuk "help.title"' });
    expect(
      within(none)
        .getAllByRole("link")
        .map((link) => link.getAttribute("href")),
    ).toEqual(["tel:112", "tel:117", "/report", "/help"]);
    fireEvent.click(within(none).getByRole("link", { name: "Tampilkan semua pertanyaan" }));
  });

  test("the numbers to call lead to Nomor penting", async () => {
    help({ open: "q-info-numbers" });
    const numbers = (await screen.findAllByRole("link", { name: "Lihat Nomor penting" })).find((link) =>
      link.closest("#q-info-numbers"),
    );
    expect(numbers?.getAttribute("href")).toBe("/numbers");
  });

  test("a term that holds replacement marks is shown as typed", async () => {
    help({ query: "$&" });
    expect(await screen.findByRole("heading", { level: 2, name: 'Tidak ada hasil untuk "$&"' })).toBeTruthy();
  });
});

function Where() {
  return <output aria-label="alamat">{useLocation().search}</output>;
}

describe("the search field", () => {
  const field = () => screen.getByRole("searchbox", { name: "Cari pertanyaan" });
  const where = () => screen.getByRole("status", { name: "alamat" }).textContent;
  const search = () =>
    renderPage(
      <>
        <HelpSearch query="foto" />
        <Where />
      </>,
      { path: "/help", entry: "/help?q=foto" },
    );

  test("is a GET form in its banner, holding the term of the address", async () => {
    search();
    const form = await screen.findByRole("search");
    expect([form.getAttribute("method"), form.getAttribute("action")]).toEqual(["get", "/help"]);
    expect((field() as HTMLInputElement).value).toBe("foto");
  });

  test("narrows as the visitor types, once they pause, and an emptied field shows everything", async () => {
    search();
    await screen.findByRole("search");
    vi.useFakeTimers();
    fireEvent.change(field(), { target: { value: "tik" } });
    fireEvent.change(field(), { target: { value: "tiket" } });
    expect(where()).toBe("?q=foto");
    await act(async () => vi.advanceTimersByTime(250));
    expect(where()).toBe("?q=tiket");
    fireEvent.change(field(), { target: { value: "  " } });
    await act(async () => vi.advanceTimersByTime(250));
    expect(where()).toBe("");
  });

  test("searches at once on submit, in the browser, with or without signal", async () => {
    const { unmount } = search();
    await screen.findByRole("search");
    fireEvent.change(field(), { target: { value: "batas" } });
    fireEvent.submit(screen.getByRole("search"));
    expect(await screen.findByText("?q=batas")).toBeTruthy();
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    fireEvent.change(field(), { target: { value: "nomor" } });
    fireEvent.submit(screen.getByRole("search"));
    expect(await screen.findByText("?q=nomor")).toBeTruthy();
    online.mockRestore();
    fireEvent.change(field(), { target: { value: "nanti" } });
    unmount();
  });
});
