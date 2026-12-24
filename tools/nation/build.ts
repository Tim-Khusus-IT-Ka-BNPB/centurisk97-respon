import { writeFile } from "node:fs/promises";
import { chromium } from "@playwright/test";
import { localDatabase } from "../../scripts/db/local.ts";
import { insideRings, type Ring } from "../../src/domain/geo.ts";
import { NATION, onNation } from "../../src/domain/nationProjection.ts";
import { boxRatio, regencyBox } from "../../src/domain/regencyMap.ts";
import { rows, sql } from "../../src/platform/database.ts";
import { bordersOf, type Dot } from "./shapes.ts";

// pnpm nation:build: draws the nation's map from the active place snapshot at DATABASE_URL, which must hold the whole
// country, not the seed: the dots, one a village (public/map/nation-*.webp), and the regencies they belong to
// (db/reference/nation-shapes.json). Run by hand after a new snapshot goes live, and commit what it writes, with VERSION
// in public/sw.js raised: a phone keeps the pictures under their names until then.

// A cell of the shapes' grid, and of the coarse grid of land, in the map's own units.
const CELLS = 4;
const LAND = 10;
// Each picture's width and the radius of a dot on it, in pixels. The small one is a phone's, and the one kept for no
// signal (public/sw.js).
const PICTURES = [
  { width: 1410, radius: 0.78 },
  { width: 2820, radius: 1.5 },
] as const;
// Steps of see-through in a picture: more is no smoother to the eye, and twice the bytes.
const STEPS = 15;

const { db, close } = await localDatabase();
type Row = { regency: string; lat: number; lon: number; west: number; south: number; east: number; north: number };
const villages = await rows<Row & { rings: Ring[] }>(
  db,
  sql`select v.regency_code as regency, s.centre_lat as lat, s.centre_lon as lon, s.min_lon as west,
      s.min_lat as south, s.max_lon as east, s.max_lat as north, s.rings
    from place_village_shape s join place_snapshot p on p.id = s.snapshot_id and p.active
    join place_village v on v.snapshot_id = s.snapshot_id and v.code = s.code
    order by s.code`,
).finally(close);
const codes = [...new Set(villages.map((one) => one.regency))].sort();
if (codes.length < 500) throw new Error(`Only ${codes.length} regencies: not the whole country`);
const points = villages.map(({ lon, lat }) => onNation(lon, lat));

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage();
for (const { width, radius } of PICTURES) {
  const scale = width / NATION.width;
  const drawn = await page.evaluate(
    async ({ points, width, height, scale, radius, steps }) => {
      const canvas = new OffscreenCanvas(width, height);
      const pen = canvas.getContext("2d", { willReadFrequently: true }) as OffscreenCanvasRenderingContext2D;
      for (const { x, y } of points) {
        pen.beginPath();
        pen.arc(x * scale, y * scale, radius, 0, 2 * Math.PI);
        pen.fill();
      }
      const image = pen.getImageData(0, 0, width, height);
      for (let at = 3; at < image.data.length; at += 4)
        image.data[at] = (Math.round(((image.data[at] as number) / 255) * steps) / steps) * 255;
      pen.putImageData(image, 0, 0);
      const file = await canvas.convertToBlob({ type: "image/webp", quality: 0.8 });
      return (new Uint8Array(await file.arrayBuffer()) as unknown as { toBase64: () => string }).toBase64();
    },
    { points, width, height: Math.round(NATION.height * scale), scale, radius, steps: STEPS },
  );
  const file = Buffer.from(drawn, "base64");
  await writeFile(`public/map/nation-${width}.webp`, file);
  console.log(`public/map/nation-${width}.webp ${Math.round(file.length / 1024)} KB`);
}
await browser.close();

const median = (values: readonly number[]) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)] as number;

// A regency is marked at its village nearest to the middle of them all, so a mark always sits on a dot of its own.
const regencies = Object.fromEntries(
  codes.map((code) => {
    const own = points.filter((_, index) => villages[index]?.regency === code);
    const [x, y] = [median(own.map((one) => one.x)), median(own.map((one) => one.y))];
    const [mark] = own.toSorted((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y));
    const ratio = boxRatio(
      regencyBox(villages.filter((one) => one.regency === code).map((one) => ({ centre: one, box: one }))),
    );
    return [code, [Math.round(mark?.x as number), Math.round(mark?.y as number), own.length, Number(ratio.toFixed(3))]];
  }),
);

const owners = new Map(codes.map((code, index) => [code, index]));
const dots: Dot[] = points.map(({ x, y }, index) => ({
  x: x * CELLS,
  y: y * CELLS,
  owner: owners.get(villages[index]?.regency as string) as number,
}));
const borders = bordersOf(dots, NATION.width * CELLS, NATION.height * CELLS).map(({ left, right, corners }) => {
  const steps = corners.flatMap(([x, y], index) => {
    const [fromX, fromY] = corners[index - 1] ?? [0, 0];
    return [x - fromX, y - fromY];
  });
  return [left, right, ...steps].join(" ");
});

// Land where any village's outline covers the middle of a cell, or has a corner in it.
const [across, along] = [NATION.width / LAND, NATION.height / LAND];
const land = Array.from({ length: along }, () => new Uint8Array(across));
for (const { rings } of villages) {
  const cells = rings.flat().map(([lon, lat]) => {
    const { x, y } = onNation(lon, lat);
    return [Math.floor(x / LAND), Math.floor(y / LAND)] as const;
  });
  for (const [x, y] of cells) (land[y] as Uint8Array)[x] = 1;
  const [xs, ys] = [cells.map(([x]) => x), cells.map(([, y]) => y)];
  for (let y = Math.min(...ys); y <= Math.max(...ys); y += 1)
    for (let x = Math.min(...xs); x <= Math.max(...xs); x += 1) {
      const middle = {
        lon: NATION.west + ((x + 0.5) * LAND) / NATION.degree,
        lat: NATION.north - ((y + 0.5) * LAND) / NATION.degree,
      };
      if (insideRings(middle, rings)) (land[y] as Uint8Array)[x] = 1;
    }
}

const file = { cells: CELLS, land: { size: LAND, rows: land.map((row) => row.join("")) }, regencies, borders };
// A list of numbers on one line, as the formatter keeps it.
const text = JSON.stringify(file, null, 2).replace(
  /\[\s+([\d.,\s]+?)\s+\]/g,
  (_, numbers: string) => `[${numbers.replace(/\s+/g, " ")}]`,
);
await writeFile("db/reference/nation-shapes.json", `${text}\n`);
console.log(`db/reference/nation-shapes.json ${codes.length} regencies, ${borders.length} borders`);
console.log("Now raise VERSION in public/sw.js: a phone keeps the old drawing until then");
