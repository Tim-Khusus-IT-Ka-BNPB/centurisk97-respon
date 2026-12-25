import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import type { Newest } from "../../../src/contract/publicFeed";
import { makeText } from "../../../src/copy/text";
import { TextContext } from "../../lib/text";
import { PAGE_TEXTS, pickTexts } from "../../lib/texts.server";
import { FEED_ALONE, FEED_ENTRY } from "../../testing/feed";
import { renderPage } from "../../testing/render";
import { HomeServices } from "./HomeServices";

afterEach(() => vi.restoreAllMocks());

const LAHAT = { code: "16.04", name: "Kab. Lahat", level: 3 as const, threats: ["LSR", "BNJ"], ratio: 1.1 };

// Only the words the home page is given, so a part that needs another fails here.
const draw = (regency?: typeof LAHAT, newest: Newest["entries"] = []) =>
  renderPage(
    <TextContext.Provider value={makeText(pickTexts(PAGE_TEXTS.home))}>
      <HomeServices regency={regency} newest={newest} />
    </TextContext.Provider>,
    { path: "/" },
  );

test("each service has one door by its name, with the id the tour points at", async () => {
  draw();
  const more = within(await screen.findByRole("region", { name: "Layanan lain" }));
  const doors = more.getAllByRole("heading", { level: 3 }).map((heading) => heading.querySelector("a"));
  expect(doors.map((door) => [door?.textContent, door?.getAttribute("href"), door?.firstElementChild?.id])).toEqual([
    ["Info daerah", "/info", "door-info"],
    ["Situasi terkini", "/feed", "door-feed"],
    ["Nomor penting", "/numbers", "door-numbers"],
    ["Edukasi siaga", "/prepare", "door-education"],
  ]);
});

test("the hazard signs beside Edukasi siaga lead there too, under the door's own cover", async () => {
  draw();
  const door = await screen.findByRole("link", { name: "Edukasi siaga" });
  expect(door.className).toContain("after:absolute after:inset-0");
  const signs = door.closest(".relative")?.querySelector('[aria-hidden="true"].grid') as HTMLElement;
  expect(signs.children).toHaveLength(10);
  expect(signs.classList).toContain("pointer-events-none");
});

test("the place search is a plain form to Info daerah, named by its own label", async () => {
  draw();
  const field = (await screen.findByLabelText("Kabupaten, kota, kecamatan, atau desa")) as HTMLInputElement;
  expect([field.name, field.form?.getAttribute("action"), field.form?.method]).toEqual(["q", "/info", "get"]);
  expect(within(field.form as HTMLElement).getByRole("button", { name: "Cari" })).toBeTruthy();
  // The browser sends it, never the router: from the kept home with no signal the service worker can answer.
  fireEvent.change(field, { target: { value: "bogor" } });
  expect(fireEvent.submit(field.form as HTMLFormElement)).toBe(true);
  // Until its page comes the button says so, and takes no second press; put right meanwhile, the word goes anew.
  const waiting = () => within(field.form as HTMLElement).queryByRole("button", { name: "Memuat..." })?.ariaDisabled;
  expect(waiting()).toBe("true");
  fireEvent.change(field, { target: { value: "bogor kota" } });
  expect(waiting()).toBeUndefined();
  fireEvent.submit(field.form as HTMLFormElement);
  expect(waiting()).toBe("true");
});

test("a word too short, or one asked for with no signal, is told about under its field, which keeps it", async () => {
  // jsdom scrolls nothing.
  const scrolled = vi.fn();
  Element.prototype.scrollIntoView = function (this: Element, options) {
    scrolled(this.id, options);
  };
  const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(true);
  draw();
  const field = (await screen.findByRole("searchbox")) as HTMLInputElement;
  const button = screen.getByRole("button", { name: "Cari" });
  // Whether the browser goes, and what is said of it.
  const send = (value: string) => {
    fireEvent.change(field, { target: { value } });
    button.focus();
    const goes = fireEvent.submit(field.form as HTMLFormElement);
    expect(screen.queryByRole("alert")?.id ?? null).toBe(field.getAttribute("aria-describedby"));
    return [goes, screen.queryByRole("alert")?.textContent, field.value];
  };
  const short = "Ketik paling sedikit 3 huruf.";
  for (const [times, value] of ["", "   ", " ab "].entries()) {
    expect(send(value)).toEqual([false, short, value]);
    expect(document.activeElement).toBe(field);
    // Each press brings the words into view, over the phone's bar.
    expect(scrolled).toHaveBeenCalledTimes(times + 1);
  }
  expect(scrolled).toHaveBeenLastCalledWith("home-q-told", { block: "nearest" });
  // Said only for as long as it is so.
  fireEvent.change(field, { target: { value: "bo" } });
  expect(screen.getByRole("alert").textContent).toBe(short);
  fireEvent.change(field, { target: { value: "bog" } });
  expect([screen.queryByRole("alert"), field.getAttribute("aria-describedby")]).toEqual([null, null]);
  online.mockReturnValue(false);
  expect(send("bogor")).toEqual([false, expect.stringMatching(/^Pencarian wilayah belum bisa dijangkau/), "bogor"]);
  expect(button.textContent).toBe("Cari");
  // The signal back, the same word goes.
  online.mockReturnValue(true);
  expect(send("bogor")).toEqual([true, undefined, "bogor"]);
  expect(button.textContent).toBe("Memuat...");
});

test("Info daerah shows a regency on its own land, and leads to it; with none, the country at rest", async () => {
  const page = draw(LAHAT);
  const way = await screen.findByRole("link", { name: "Kab. Lahat Awas, Longsor, Banjir" });
  expect(way.getAttribute("href")).toBe("/info?regency=16.04");
  // Its land leads there too, though it is read out and reached by keyboard once.
  const land = page.container.querySelector('use[href^="/map/regency.svg?code=16.04"]')?.closest("a");
  expect(["href", "aria-hidden", "tabindex"].map((name) => land?.getAttribute(name))).toEqual([
    "/info?regency=16.04",
    "true",
    "-1",
  ]);
  expect(page.container.querySelectorAll(".nation-dots")).toHaveLength(1);
  page.unmount();
  const none = draw();
  await screen.findByRole("region", { name: "Layanan lain" });
  expect(none.container.querySelector('use[href^="/map/regency.svg"]')).toBeNull();
  expect(none.container.querySelector('a[href^="/info?"]')).toBeNull();
  expect(none.container.querySelectorAll(".nation-dots")).toHaveLength(2);
});

test("Situasi terkini names the newest events and their day, each the way to its own, and marks where it is; with none, the country at rest", async () => {
  const eventTime = { kind: "olderThan30Days" as const };
  const old = { ...FEED_ALONE, id: "0000000000000000", hazardType: "other" as const, eventTime };
  const page = draw(undefined, [FEED_ENTRY, FEED_ALONE, old]);
  const tile = (await screen.findByRole("link", { name: "Situasi terkini" })).closest("article") as HTMLElement;
  expect(
    within(tile)
      .getAllByRole("listitem")
      .map((one) => [one.textContent, one.querySelector("a")?.getAttribute("href")]),
  ).toEqual([
    ["Banjir Uji Satu, Aceh Utara Kejadian 24 Nov 2026 Selesai ditangani", `/feed/${FEED_ENTRY.id}`],
    ["Gempa bumi Uji Satu, Aceh Utara Dilaporkan 24 Nov 2026 Sedang ditangani", `/feed/${FEED_ALONE.id}`],
    [
      expect.stringMatching(/Uji Satu, Aceh Utara Kejadian Sudah lebih dari 30 hari Sedang ditangani$/),
      `/feed/${old.id}`,
    ],
  ]);
  // Each is pressed over the tile's own cover, which leads to all of them.
  for (const way of within(tile).getAllByRole("link").slice(1))
    for (const look of ["relative", "z-1"]) expect(way.classList).toContain(look);
  // One whose village has no centre is named and has no spot.
  expect(tile.querySelectorAll(".bg-map-here")).toHaveLength(1);
  page.unmount();
  const none = draw();
  await screen.findByRole("link", { name: "Situasi terkini" });
  expect(none.container.querySelector("article ul")).toBeNull();
  expect(none.container.querySelector(".bg-map-here")).toBeNull();
});

test("the numbers to ring are calls with their names, 112 first and the only one in red", async () => {
  draw();
  const calls = (await screen.findAllByRole("link")).filter((link) => link.getAttribute("href")?.startsWith("tel:"));
  expect(calls.map((call) => [call.getAttribute("href"), call.textContent])).toEqual([
    ["tel:112", "112 Panggilan darurat"],
    ["tel:110", "110 Polisi"],
    ["tel:113", "113 Pemadam kebakaran"],
    ["tel:115", "115 Basarnas, pencarian dan pertolongan"],
    ["tel:119", "119 Ambulans dan layanan gawat darurat"],
    ["tel:117", "117 Call center BNPB"],
  ]);
  expect(calls.map((call) => call.querySelector("b")?.classList.contains("text-signal-ink"))).toEqual([
    true,
    false,
    false,
    false,
    false,
    false,
  ]);
});
