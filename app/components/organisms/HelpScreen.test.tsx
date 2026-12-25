import { act, fireEvent, screen, within } from "@testing-library/react";
import { useState } from "react";
import { useLocation } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import { HAZARD_SIGNS } from "../../lib/hazardSigns";
import { HELP_TOPICS, type HelpEducation } from "../../lib/help";
import { renderPage } from "../../testing/render";
import { HelpScreen } from "./HelpScreen";
import { HelpSearch } from "./HelpSearch";

const EDUCATION: HelpEducation = {
  topics: [
    {
      id: "banjir",
      kind: "hazard",
      hazardType: "flood",
      title: "Banjir",
      summary: "Air meluap ke rumah.",
      lines: ["Siapkan tas siaga"],
      sources: ["BNPB: Buku saku"],
    },
  ],
};
const help = (props: Partial<Parameters<typeof HelpScreen>[0]> = {}) =>
  renderPage(
    <HelpScreen education={EDUCATION} query={null} open={null} {...props} onClear={props.onClear ?? vi.fn()} />,
    { path: "/help" },
  );

// The page as its route draws it, holding a term it can drop.
function Cleared() {
  const [query, setQuery] = useState<string | null>("zzqqxx");
  return <HelpScreen education={EDUCATION} query={query} open={null} onClear={() => setQuery(null)} />;
}

afterEach(() => vi.useRealTimers());

describe("the help centre", () => {
  test("a hit in Edukasi siaga wears its hazard's sign, one with no hazard only its name", async () => {
    const bag = { ...EDUCATION.topics[0], id: "tas", kind: "ready", hazardType: null, title: "Tas siaga" } as const;
    help({ education: { topics: [...EDUCATION.topics, bag] } as HelpEducation, query: "tas siaga" });
    const hit = async (name: RegExp) => (await screen.findAllByRole("link", { name }))[0] as HTMLElement;
    // Every line has its chevron, drawn on the icons' own box; a sign has the box of its drawing.
    const drawn = (link: HTMLElement) => [...link.querySelectorAll("svg")].map((svg) => svg.getAttribute("viewBox"));
    const flood = await hit(/Banjir/);
    expect(flood.getAttribute("href")).toBe("/prepare#prepare-banjir");
    expect(drawn(flood)).toEqual([HAZARD_SIGNS.flood.box, "0 0 24 24"]);
    const own = await hit(/Edukasi siaga.*Tas siaga/);
    expect(own.getAttribute("href")).toBe("/prepare#prepare-tas");
    expect(drawn(own)).toEqual(["0 0 24 24"]);
  });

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
    // Edukasi siaga's card leaves for its own page, keeps the section's old address, and says so.
    expect(cards.map((card) => card.getAttribute("href"))).toEqual(
      HELP_TOPICS.map((topic) => (topic.id === "education" ? "/prepare" : `#help-${topic.id}`)),
    );
    const education = cards.at(-1) as HTMLElement;
    expect(education.id).toBe("help-education");
    expect(education.textContent).toContain("1 topik");
    expect(education.textContent).toContain("Buka halaman Edukasi siaga");
    for (const topic of HELP_TOPICS.filter((one) => one.id !== "education")) {
      const section = document.getElementById(`help-${topic.id}`) as HTMLElement;
      const shown = section.querySelectorAll("details").length;
      const card = cards.find((link) => link.getAttribute("href") === `#help-${topic.id}`) as HTMLElement;
      expect(card.textContent, topic.id).toContain(`${shown} pertanyaan`);
    }
    // The topic text no longer repeats on help, and its section left the index.
    const index = screen.getByRole("navigation", { name: "Topik bantuan" });
    expect(within(index).queryByRole("link", { name: /Edukasi siaga/ })).toBeNull();
    expect(screen.queryByText("Siapkan tas siaga")).toBeNull();
    // The question the address named is open; its own link opens it again.
    const track = document.getElementById("q-after-track") as HTMLDetailsElement;
    expect(track.open).toBe(true);
    expect(within(track).getByRole("link", { name: "Salin tautan pertanyaan ini" }).getAttribute("href")).toBe(
      "/help?open=q-after-track#q-after-track",
    );
    // Old addresses of retired topics land on the topics that took them over.
    expect(document.getElementById("help-status")?.closest("section")?.id).toBe("help-after");
    expect(screen.getByRole("link", { name: "Baca kebijakan privasi lengkap" }).getAttribute("href")).toBe("/privacy");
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

  test("with the education file unreadable its card claims no topic", async () => {
    help({ education: null });
    const card = (await screen.findAllByRole("link")).find((link) => link.id === "help-education") as HTMLElement;
    expect(card.textContent).not.toMatch(/\d+ topik/);
  });

  test("a search lists every match with its topic and the count, marks the term, and leads back", async () => {
    help({ query: "tas siaga" });
    expect(await screen.findByRole("heading", { level: 2, name: '1 hasil untuk "tas siaga"' })).toBeTruthy();
    expect(screen.getByText("Topik: Edukasi siaga")).toBeTruthy();
    expect(screen.getByText("tas siaga", { selector: "mark" })).toBeTruthy();
    // An advice topic found is one row to the topic on /prepare, showing the line that holds the term.
    const hit = screen.getByRole("link", { name: /Banjir/ });
    expect(hit.getAttribute("href")).toBe("/prepare#prepare-banjir");
    expect(hit.textContent).toContain("Siapkan tas siaga");
    expect(hit.textContent).toContain("Lihat di halaman Edukasi siaga");
    expect(screen.queryByRole("region", { name: "Topik bantuan" })).toBeNull();
    // First on the page, right under the field: the doors come after what was asked for.
    const doors = screen.getByRole("region", { name: "Yang bisa Anda lakukan sekarang" });
    expect(hit.compareDocumentPosition(doors)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    // The count is said once more to a screen reader as the list narrows.
    expect(screen.getByRole("status").textContent).toBe('1 hasil untuk "tas siaga"');
  });

  test("a question found keeps its topic, and the way back drops the term in place, asking nothing", async () => {
    const cleared = vi.fn();
    help({ education: null, query: "foto", onClear: cleared });
    expect(await screen.findByText("Topik: Saat melapor")).toBeTruthy();
    // With script the link is not followed: no page is asked for, the page shows every question again.
    expect(fireEvent.click(screen.getByRole("link", { name: "Tampilkan semua pertanyaan" }))).toBe(false);
    expect(cleared).toHaveBeenCalledOnce();
  });

  test("the way back leads to the topics, which stand where the found ones were", async () => {
    renderPage(<Cleared />, { path: "/help" });
    fireEvent.click(await screen.findByRole("link", { name: "Tampilkan semua pertanyaan" }));
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 2, name: "Topik bantuan" }));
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

// The field with the term the page holds, which history may bring back or the page may drop.
function Searched({ searched }: { readonly searched: (typed: string) => void }) {
  const [query, setQuery] = useState<string | null>("foto");
  return (
    <>
      <HelpSearch query={query} onSearch={searched} />
      <button type="button" onClick={() => setQuery("banjir")}>
        kembali
      </button>
      <button type="button" onClick={() => setQuery(null)}>
        hapus
      </button>
      <Where />
    </>
  );
}

describe("the search field", () => {
  const field = () => screen.getByRole("searchbox", { name: "Cari pertanyaan" }) as HTMLInputElement;
  const where = () => screen.getByRole("status", { name: "alamat" }).textContent;
  const search = () => {
    const searched = vi.fn();
    return { searched, ...renderPage(<Searched searched={searched} />, { path: "/help" }) };
  };

  test("is a GET form in its banner, holding the term the page holds", async () => {
    search();
    const form = await screen.findByRole("search");
    expect([form.getAttribute("method"), form.getAttribute("action")]).toEqual(["get", "/help"]);
    expect(field().value).toBe("foto");
  });

  test("hands the page what is typed once the visitor pauses, never putting it in the address", async () => {
    const { searched } = search();
    await screen.findByRole("search");
    vi.useFakeTimers();
    fireEvent.change(field(), { target: { value: "tik" } });
    fireEvent.change(field(), { target: { value: "tiket" } });
    expect(searched).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTime(250));
    expect(searched.mock.calls).toEqual([["tiket"]]);
    fireEvent.change(field(), { target: { value: "  " } });
    await act(async () => vi.advanceTimersByTime(250));
    expect(searched).toHaveBeenLastCalledWith("  ");
    expect(where()).toBe("");
  });

  test("searches at once on submit, in the browser, with or without signal", async () => {
    const { searched, unmount } = search();
    await screen.findByRole("search");
    fireEvent.change(field(), { target: { value: "batas" } });
    expect(fireEvent.submit(screen.getByRole("search"))).toBe(false);
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    fireEvent.change(field(), { target: { value: "nomor" } });
    fireEvent.submit(screen.getByRole("search"));
    online.mockRestore();
    expect(searched.mock.calls).toEqual([["batas"], ["nomor"]]);
    expect(where()).toBe("");
    fireEvent.change(field(), { target: { value: "nanti" } });
    unmount();
  });

  test("shows a term brought back from history or dropped, unless the visitor is typing there", async () => {
    search();
    await screen.findByRole("search");
    fireEvent.click(screen.getByRole("button", { name: "kembali" }));
    expect(field().value).toBe("banjir");
    field().focus();
    fireEvent.change(field(), { target: { value: "banj" } });
    fireEvent.click(screen.getByRole("button", { name: "hapus" }));
    expect(field().value).toBe("banj");
    field().blur();
    fireEvent.click(screen.getByRole("button", { name: "kembali" }));
    expect(field().value).toBe("banjir");
  });
});
