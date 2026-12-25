import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { expect, test } from "vitest";
import type { Nation } from "../../../src/contract/outlook";
import { copy } from "../../../src/copy";
import { makeText, textFrom } from "../../../src/copy/text";
import { TRANSLATIONS } from "../../../src/copy/translations";
import { MAP_FILL } from "../../../src/domain/nationMap";
import { TextContext } from "../../lib/text";
import { NationLegend } from "./NationLegend";
import { NationMap } from "./NationMap";
import { RegencyMap } from "./RegencyMap";

const NATION: Nation = {
  madeAt: "2026-12-24T15:02:00+07:00",
  version: "2026-12-24T15:02:00+07:00 2026-12-24",
  counts: { awas: 30, siaga: 155, waspada: 201 },
  marks: [
    {
      code: "32.01",
      name: "Kab. Bogor",
      level: 3,
      threats: ["LSR", "BNJ"],
      x: 611,
      y: 653,
      label: { x: 658, y: 574, side: "right", up: true },
    },
    {
      code: "73.17",
      name: "Kab. Luwu",
      level: 2,
      threats: ["CEX"],
      x: 1287,
      y: 489,
      label: { x: 1218, y: 628, side: "left", up: false },
    },
  ],
};
const draw = (ui: React.ReactNode, t = textFrom(copy)) => {
  cleanup();
  return render(
    <MemoryRouter>
      <TextContext value={t}>{ui}</TextContext>
    </MemoryRouter>,
  ).container;
};

test("the named regencies stand on the map in words: name, level and threats; a phone's one is the first", () => {
  const map = draw(<NationMap nation={NATION} />);
  expect(screen.getAllByText("Kab. Luwu")).toHaveLength(1);
  const [wide, phone] = screen.getAllByText("Kab. Bogor").map((name) => name.closest("p") as HTMLElement);
  for (const words of [wide, phone]) expect(words?.textContent).toBe("Kab. Bogor Awas, Longsor, Banjir");
  expect(screen.getByText("Kab. Luwu").closest("p")?.textContent).toBe("Kab. Luwu Siaga, Angin kencang");
  // The colours under the dots are this outlook's own picture.
  expect(map.querySelector("img")?.getAttribute("src")).toBe(
    "/map/nation.svg?made=2026-12-24T15%3A02%3A00%2B07%3A00%202026-12-24",
  );
  expect(within(map).queryByRole("img")).toBeNull();
});

test("on the map a level goes by its name alone, in a language that says elsewhere how high it is too", () => {
  const english = makeText(TRANSLATIONS.get("en") ?? {});
  expect(english("info.level.2")).toBe("Siaga (high)");
  draw(<NationMap nation={NATION} />, english);
  expect(screen.getByText("Kab. Luwu").closest("p")?.textContent).toBe("Kab. Luwu Siaga, Strong wind");
});

test("a named regency leads to its own three days, by all of its words and a little around them", () => {
  draw(<NationMap nation={NATION} />);
  const ways = screen.getAllByRole("link");
  expect(ways.map((way) => [way.textContent, way.getAttribute("href")])).toEqual([
    ["Kab. Bogor Awas, Longsor, Banjir", "/info?regency=32.01"],
    ["Kab. Luwu Siaga, Angin kencang", "/info?regency=73.17"],
    ["Kab. Bogor Awas, Longsor, Banjir", "/info?regency=32.01"],
  ]);
  // The room around the words is given back, so that they stand where their line ends.
  for (const way of ways) for (const look of ["inline-block", "p-1", "-m-1"]) expect(way.classList).toContain(look);
});

test("a phone's words stand left of their line when the regency is far to the east", () => {
  const [first, second] = NATION.marks as [Nation["marks"][number], Nation["marks"][number]];
  const foot = (nation: Nation) =>
    [...draw(<NationMap nation={nation} />).querySelectorAll("p")].at(-1)?.parentElement as HTMLElement;
  expect(foot(NATION).style.marginLeft).toBe("26%");
  const east = foot({ ...NATION, marks: [{ ...second, x: 1880 }, first] });
  expect([east.style.marginLeft, east.style.marginRight]).toEqual(["", "20%"]);
});

test("a regency with no room on the map is named below it at any width, and one with room there on a phone alone", () => {
  const [first] = NATION.marks as [Nation["marks"][number]];
  const foot = () => screen.getAllByText("Kab. Bogor").at(-1)?.closest("div");
  draw(<NationMap nation={{ ...NATION, marks: [first] }} />);
  expect(screen.getAllByText("Kab. Bogor")).toHaveLength(2);
  expect(foot()?.className).toContain("hidden");
  draw(<NationMap nation={{ ...NATION, marks: [{ ...first, label: null }] }} />);
  expect(screen.getAllByText("Kab. Bogor")).toHaveLength(1);
  expect(foot()?.className).not.toContain("hidden");
});

test("with no forecast the dots stay quiet: no colours, no names, and what the page lays over them", () => {
  const map = draw(
    <NationMap ground="page">
      <p>Bahasa Jawa</p>
    </NationMap>,
  );
  expect(map.querySelector("img")).toBeNull();
  expect(map.textContent).toBe("Bahasa Jawa");
  draw(<NationMap nation={{ ...NATION, marks: [] }} />);
  expect(screen.queryByText("Kab. Bogor")).toBeNull();
});

test("the counts say their level in words, and when the outlook was made", () => {
  draw(<NationLegend nation={NATION} />);
  expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
    "30 daerah Awas",
    "155 daerah Siaga",
  ]);
  expect(screen.getByText("Prakiraan dibuat 24 Desember 2026, 15.02 WIB")).toBeDefined();
});

test("Awas and Siaga are one colour each in the page and in the picture under the dots", () => {
  const css = readFileSync(join(process.cwd(), "app/app.css"), "utf8");
  expect(css).toContain(`--map-siaga: ${MAP_FILL[2]};`);
  expect(css).toContain(`--map-awas: ${MAP_FILL[3]};`);
});

test("a regency keeps its room, and is drawn from the server's picture", () => {
  const parts = (ui: React.ReactNode) => [...draw(ui).querySelectorAll("use")].map((use) => use.getAttribute("href"));
  const map = "/map/regency.svg?code=32.01";
  const regency = <RegencyMap code="32.01" ratio={1.681} level={3} />;
  expect(parts(regency)).toEqual([`${map}#land`, `${map}#lines`, `${map}#land`, `${map}#dots`]);
  expect(draw(regency).querySelector("svg")?.getAttribute("viewBox")).toBe("0 0 1681 1000");
});
