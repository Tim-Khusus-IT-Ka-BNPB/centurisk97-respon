import { fireEvent, screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import { makeText } from "../../../src/copy/text";
import type { NamedRegency } from "../../lib/maps.server";
import { TextContext } from "../../lib/text";
import { PAGE_TEXTS, pickTexts } from "../../lib/texts.server";
import { renderPage } from "../../testing/render";
import { HomeServices } from "./HomeServices";

const LAHAT: NamedRegency = { code: "16.04", name: "Kab. Lahat", level: 3, threats: ["LSR", "BNJ"], ratio: 1.1 };

// Only the words the home page is given, so a part that needs another fails here.
const draw = (regency: Parameters<typeof HomeServices>[0]["regency"]) =>
  renderPage(
    <TextContext.Provider value={makeText(pickTexts(PAGE_TEXTS.home))}>
      <HomeServices regency={regency} />
    </TextContext.Provider>,
    { path: "/" },
  );

test("each service has one door by its name, with the id the tour points at", async () => {
  draw(null);
  const more = within(await screen.findByRole("region", { name: "Layanan lain" }));
  const doors = more.getAllByRole("heading", { level: 3 }).map((heading) => heading.querySelector("a"));
  expect(doors.map((door) => [door?.textContent, door?.getAttribute("href"), door?.firstElementChild?.id])).toEqual([
    ["Info daerah", "/info", "door-info"],
    ["Situasi terkini", "/feed", "door-feed"],
    ["Nomor penting", "/numbers", "door-numbers"],
    ["Edukasi siaga", "/prepare", "door-education"],
  ]);
});

test("the place search is a plain form to Info daerah, named by its own label", async () => {
  draw(null);
  const field = (await screen.findByLabelText("Kabupaten, kota, kecamatan, atau desa")) as HTMLInputElement;
  expect([field.name, field.form?.getAttribute("action"), field.form?.method]).toEqual(["q", "/info", "get"]);
  expect(within(field.form as HTMLElement).getByRole("button", { name: "Cari" })).toBeTruthy();
  // The browser sends it, never the router: from the kept home with no signal the service worker can answer.
  fireEvent.change(field, { target: { value: "bogor" } });
  expect(fireEvent.submit(field.form as HTMLFormElement)).toBe(true);
});

test("Info daerah shows the regency the forecast names first, and leads to it; with none, the country at rest", async () => {
  const page = draw(LAHAT);
  const way = await screen.findByRole("link", { name: "Kab. Lahat Awas, Longsor, Banjir" });
  expect(way.getAttribute("href")).toBe("/info?regency=16.04");
  expect(page.container.querySelector('use[href^="/map/regency.svg?code=16.04"]')).toBeTruthy();
  expect(page.container.querySelector(".nation-dots")).toBeNull();
  page.unmount();
  const none = draw(null);
  await screen.findByRole("region", { name: "Layanan lain" });
  expect(none.container.querySelector('use[href^="/map/regency.svg"]')).toBeNull();
  expect(none.container.querySelector('a[href^="/info?"]')).toBeNull();
  expect(none.container.querySelector(".nation-dots")).toBeTruthy();
});

test("the numbers to ring are calls with their names, 112 first and the only one in red", async () => {
  draw(null);
  const calls = (await screen.findAllByRole("link")).filter((link) => link.getAttribute("href")?.startsWith("tel:"));
  expect(calls.map((call) => [call.getAttribute("href"), call.textContent])).toEqual([
    ["tel:112", "112 Panggilan darurat"],
    ["tel:110", "110 Polisi"],
    ["tel:113", "113 Pemadam kebakaran"],
    ["tel:115", "115 Basarnas, pencarian dan pertolongan"],
    ["tel:119", "119 Ambulans dan layanan gawat darurat"],
    ["tel:117", "117 BNPB"],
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
