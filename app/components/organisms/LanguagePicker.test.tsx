import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import { renderPage } from "../../testing/render";
import { LanguageChooser, LanguageLink, LanguagePicker } from "./LanguagePicker";

const offered = vi.hoisted(() => ({
  list: [
    ["id", "Bahasa Indonesia"],
    ["en", "English"],
    ["jv", "Bahasa Jawa"],
    ["su", "Bahasa Sunda"],
    ["mad", "Bahasa Madura"],
    ["bug", "Bahasa Bugis"],
    ["mak", "Bahasa Makassar"],
    ["sda", "Bahasa Toraja"],
    ["gor", "Bahasa Gorontalo"],
  ] as [string, string][],
}));
vi.mock("../../../src/copy/languages", async (actual) => ({
  ...(await actual<typeof import("../../../src/copy/languages")>()),
  get OFFERED() {
    return offered.list;
  },
}));

describe("the language chooser", () => {
  test("offers each language by its island, in as many columns as fit it, each tile keeping its own", async () => {
    renderPage(<LanguageChooser back="/report?village=1108012005" onClose={<button type="button">x</button>} />, {
      path: "/report",
    });
    expect(await screen.findByRole("heading", { name: "Pilih bahasa Anda" })).toBeTruthy();
    const groups = [...document.querySelectorAll("fieldset")];
    expect(groups.map((group) => group.querySelector("legend")?.textContent)).toEqual(["Nasional", "Jawa", "Sulawesi"]);
    expect(groups.map((group) => (group.querySelector("div") as HTMLElement).className)).toEqual([
      expect.not.stringContaining("sm:grid-cols"),
      expect.stringContaining("sm:grid-cols-3"),
      expect.stringContaining("sm:grid-cols-4"),
    ]);
    const tiles = within(groups[0] as HTMLElement).getAllByRole("button") as HTMLButtonElement[];
    expect(tiles.map((tile) => [tile.name, tile.value, tile.type, tile.lang, tile.textContent])).toEqual([
      ["language", "id", "submit", "id", "Indonesia"],
      ["language", "en", "submit", "en", "English"],
    ]);
    expect(tiles.map((tile) => tile.getAttribute("aria-current"))).toEqual(["true", null]);
    const form = tiles[0]?.closest("form") as HTMLFormElement;
    expect([form.method, form.getAttribute("action")]).toEqual(["post", "/language"]);
    expect((form.elements.namedItem("back") as HTMLInputElement).value).toBe("/report?village=1108012005");
    expect(screen.queryByRole("button", { name: /Lanjut|Pakai/ })).toBeNull();
  });
});

describe("the language picker", () => {
  test("says the language in use and opens the chooser in a dialog, or as its page with no dialog", async () => {
    renderPage(<LanguagePicker />, { path: "/report", entry: "/report?village=1108012005" });
    const open = await screen.findByRole("link", { name: /Bahasa Indonesia/ });
    expect(open.getAttribute("href")).toBe("/language?back=%2Freport%3Fvillage%3D1108012005");
    const dialog = document.querySelector("dialog") as HTMLDialogElement;
    // jsdom has no dialog: the link is followed as it is.
    expect(fireEvent.click(open)).toBe(true);
    const shown = vi.fn();
    dialog.showModal = shown;
    expect(fireEvent.click(open)).toBe(false);
    expect(shown).toHaveBeenCalledOnce();
    expect(
      within(dialog).getByRole("button", { name: "Tutup", hidden: true }).closest("form")?.getAttribute("method"),
    ).toBe("dialog");
    // The page is drawn again behind the dialog in the language picked, so a tap closes it too.
    const close = vi.fn();
    dialog.close = close;
    within(dialog)
      .getByRole("button", { name: "English", hidden: true })
      .closest("form")
      ?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    expect(close).toHaveBeenCalledOnce();
  });

  test("in a phone's menu it is the Bahasa row with the language in use, opening the chooser as its page", async () => {
    renderPage(<LanguageLink className="menu" />, { path: "/feed" });
    const open = await screen.findByRole("link", { name: "Bahasa: Bahasa Indonesia. Ganti bahasa" });
    // Named Bahasa, with the language in use under it.
    expect([open.getAttribute("href"), open.textContent]).toEqual(["/language?back=%2Ffeed", "BahasaBahasa Indonesia"]);
  });

  test("a help search's term goes neither in the link nor in the form, so it never reaches the server", async () => {
    const entry = "/help?q=kerbaulima&open=q-after-track";
    const view = renderPage(<LanguagePicker />, { path: "/help", entry });
    const open = await screen.findByRole("link", { name: /Bahasa Indonesia/ });
    expect(open.getAttribute("href")).toBe("/language?back=%2Fhelp%3Fopen%3Dq-after-track");
    const back = (document.querySelector("dialog") as HTMLDialogElement).querySelector('input[name="back"]');
    expect((back as HTMLInputElement).value).toBe("/help?open=q-after-track");
    view.unmount();
    renderPage(<LanguageLink className="menu" />, { path: "/help", entry });
    const row = await screen.findByRole("link", { name: "Bahasa: Bahasa Indonesia. Ganti bahasa" });
    expect(row.getAttribute("href")).toBe("/language?back=%2Fhelp%3Fopen%3Dq-after-track");
    expect(document.body.innerHTML).not.toContain("kerbaulima");
  });

  test("with only Indonesian there is nothing to pick", async () => {
    offered.list = [["id", "Bahasa Indonesia"]];
    for (const picker of [<LanguagePicker key="bar" />, <LanguageLink key="menu" className="menu" />]) {
      // Drawn beside a mark, so the page is known to be drawn before nothing is found in it.
      const view = renderPage(
        <>
          {picker}
          <p>digambar</p>
        </>,
        { path: "/report" },
      );
      await screen.findByText("digambar");
      expect(view.container.querySelector("a")).toBeNull();
      view.unmount();
    }
  });
});
