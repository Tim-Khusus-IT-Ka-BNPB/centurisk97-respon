import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { useLocation } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import { STRAY_MS } from "../../lib/strayPress";
import { renderPage } from "../../testing/render";
import { LanguageChooser, LanguageLink, LanguagePage, LanguagePicker } from "./LanguagePicker";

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
  test("offers each language by its island, each name keeping its own", async () => {
    renderPage(<LanguageChooser back="/report?village=1108012005" onClose={<button type="button">x</button>} />, {
      path: "/report",
    });
    expect(await screen.findByRole("heading", { name: "Pilih bahasa Anda" })).toBeTruthy();
    // Each group is announced by its island's name.
    const groups = ["Nasional", "Jawa", "Sulawesi"].map((name) => screen.getByRole("group", { name }));
    expect(screen.getAllByRole("group")).toEqual(groups);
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

function Here() {
  const { pathname, search } = useLocation();
  return <output>{`${pathname}${search}`}</output>;
}
const FAILED = "Belum tersimpan. Periksa sambungan internet, lalu coba lagi.";
const busy = () => document.querySelector(".nav-progress");
const said = () => document.querySelector("p[role=status]")?.textContent;
// The page's data, read before the page is drawn anew.
const come = (status = 200) => new Response(null, { status, headers: { "X-Remix-Response": "yes" } });
const read = { asked: [] as string[], answer: () => come() };
// The service's answers to the languages posted, given when the test says so.
function service() {
  const posts: { body: string; answer: (type: string) => void; drop: () => void }[] = [];
  vi.stubGlobal("fetch", async (path: string, init: RequestInit) => {
    if (path.includes(".data")) {
      read.asked.push(path);
      return read.answer();
    }
    const { promise, resolve, reject } = Promise.withResolvers<unknown>();
    // The language before, kept again after a choice that was not: picked.test's to prove.
    if (String(init.body) === `language=${document.documentElement.lang}`) return promise;
    posts.push({
      body: String(init.body),
      answer: (type) => resolve({ type }),
      drop: () => reject(new TypeError("Load failed")),
    });
    return promise;
  });
  return posts;
}
// The header's dialog, open; the test browser has none of its own.
async function openDialog(loader = () => null as unknown, onLost?: (lost: boolean) => void, path = "/help") {
  renderPage(<LanguagePicker {...(onLost && { onLost })} />, { path, loader });
  await screen.findByRole("link", { name: /Bahasa Indonesia/ });
  const dialog = document.querySelector("dialog") as HTMLDialogElement;
  dialog.open = true;
  const close = vi.fn(() => {
    dialog.open = false;
    dialog.dispatchEvent(new Event("close"));
  });
  dialog.close = close;
  return { dialog, close, name: (name: string) => within(dialog).getByRole("button", { name }) };
}

describe("a language pressed", () => {
  afterEach(() => {
    read.asked.length = 0;
    read.answer = () => come();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  test("the dialog stays, at work and deaf to more presses, until the page behind it is read again", async () => {
    const posts = service();
    const answers = [null, Promise.withResolvers<unknown>()] as const;
    let asked = 0;
    const { close, name } = await openDialog(() => (asked++ === 0 ? answers[0] : answers[1].promise));
    vi.useFakeTimers();
    expect([busy(), name("English").getAttribute("aria-busy")]).toEqual([null, null]);
    name("English").focus();
    fireEvent.click(name("English"));
    expect(busy()?.getAttribute("aria-hidden")).toBe("true");
    expect(name("English").getAttribute("aria-busy")).toBe("true");
    fireEvent.click(name("English"));
    fireEvent.click(name("Jawa"));
    await act(async () => posts[0]?.answer("opaqueredirect"));
    expect(posts.map((post) => post.body)).toEqual(["language=en"]);
    await act(() => vi.advanceTimersByTimeAsync(5_000));
    expect([asked, close.mock.calls.length]).toEqual([2, 0]);
    expect(document.activeElement).toBe(name("English"));
    await act(async () => answers[1].resolve(null));
    expect(close).toHaveBeenCalledOnce();
    expect([busy(), said()]).toEqual([null, ""]);
  });

  test("answered at once, it still stays under the second of two quick presses", async () => {
    const posts = service();
    const { close, name } = await openDialog();
    vi.useFakeTimers();
    fireEvent.click(name("English"));
    await act(async () => posts[0]?.answer("opaqueredirect"));
    await act(() => vi.advanceTimersByTimeAsync(STRAY_MS - 1));
    fireEvent.click(name("English"));
    expect([posts.length, close.mock.calls.length]).toEqual([1, 0]);
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(close).toHaveBeenCalledOnce();
  });

  test("one that could not be kept is said in the dialog, which stays to try again and forgets it once closed", async () => {
    const posts = service();
    let asked = 0;
    const { dialog, close, name } = await openDialog(() => {
      asked++;
      return null;
    });
    fireEvent.click(name("English"));
    await act(async () => posts[0]?.drop());
    expect(await within(dialog).findByText(FAILED)).toBeTruthy();
    expect([busy(), asked, close.mock.calls.length]).toEqual([null, 1, 0]);
    // Tried again, the words go while it is on its way.
    fireEvent.click(name("English"));
    expect([posts.length, said()]).toEqual([2, ""]);
    await act(async () => posts[1]?.answer("basic"));
    expect(await within(dialog).findByText(FAILED)).toBeTruthy();
    // A press in the dialog leaves it open; one beside it falls on the dialog itself and closes it.
    fireEvent.click(within(dialog).getByRole("heading"));
    expect(close).not.toHaveBeenCalled();
    fireEvent.click(dialog);
    expect([close.mock.calls.length, said()]).toEqual([1, ""]);
  });

  test("kept, but with a page that cannot be read now, the page and the dialog stay, and it says so", async () => {
    const posts = service();
    let drawn = 0;
    const { dialog, close, name } = await openDialog(
      () => {
        drawn++;
        return null;
      },
      undefined,
      "/",
    );
    const failing: (() => Response)[] = [
      () => new Response(null, { status: 503 }),
      // The service worker's answer for a lost one.
      () => new Response(null, { status: 204, headers: { "X-Remix-Reload-Document": "true" } }),
    ];
    for (const [index, answer] of failing.entries()) {
      read.answer = answer;
      fireEvent.click(name("English"));
      await act(async () => posts[index]?.answer("opaqueredirect"));
      expect(await within(dialog).findByText(FAILED)).toBeTruthy();
    }
    expect([read.asked, drawn, close.mock.calls.length]).toEqual([["/_root.data", "/_root.data"], 1, 0]);
    // A page that says there is nothing at its address comes as any other.
    read.answer = () => come(404);
    fireEvent.click(name("English"));
    await act(async () => posts[2]?.answer("opaqueredirect"));
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
  });

  test("one not kept once its dialog was closed is said on the page", async () => {
    const posts = service();
    const onLost = vi.fn();
    const { dialog, name } = await openDialog(undefined, onLost);
    fireEvent.click(name("English"));
    fireEvent.click(dialog);
    await act(async () => posts[0]?.drop());
    expect(onLost.mock.calls).toEqual([[false], [true]]);
    // Another try takes it back.
    dialog.open = true;
    fireEvent.click(name("English"));
    expect(onLost).toHaveBeenLastCalledWith(false);
  });

  test("on the chooser's own page it goes back to where the reader was, or says there that it was not kept", async () => {
    const posts = service();
    renderPage(
      <>
        <LanguagePage back="/help?open=q-after-track" />
        <Here />
      </>,
      { path: "/:place", entry: "/language" },
    );
    const name = await screen.findByRole("button", { name: "English" });
    fireEvent.click(name);
    expect(busy()).not.toBeNull();
    await act(async () => posts[0]?.drop());
    // At the foot of the screen, however far down the list the name stands.
    expect((await screen.findByText(FAILED)).className).toMatch(/sticky .* bottom-\[/);
    expect(screen.getByText("/language")).toBeTruthy();
    // Kept, but the page to go back to cannot be read: the chooser stays and says so.
    read.answer = () => new Response(null, { status: 503 });
    fireEvent.click(name);
    await act(async () => posts[1]?.answer("opaqueredirect"));
    const line = await screen.findByText(FAILED);
    expect([screen.getByText("/language").tagName, line.className.includes("sticky")]).toEqual(["OUTPUT", true]);
    expect(name.className).toContain("scroll-mb-");
    read.answer = () => come();
    fireEvent.click(name);
    await act(async () => posts[2]?.answer("opaqueredirect"));
    expect(await screen.findByText("/help?open=q-after-track")).toBeTruthy();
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
  });

  test("it has no way to itself on the chooser's own page", async () => {
    renderPage(
      <>
        <LanguagePicker />
        <LanguagePage back="/help" />
      </>,
      { path: "/language", entry: "/language?back=%2Fhelp" },
    );
    expect(await screen.findByRole("button", { name: "English" })).toBeTruthy();
    expect(document.querySelector("a, dialog")).toBeNull();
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
