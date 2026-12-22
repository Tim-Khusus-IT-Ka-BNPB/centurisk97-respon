import { screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import { envelope as apiEnvelope } from "../../../src/api/envelope";
import { WATCH } from "../../testing/feed";
import { renderPage } from "../../testing/render";
import { WatchScreen } from "./WatchScreen";

const draw = (load: Parameters<typeof WatchScreen>[0]["load"]) =>
  renderPage(<WatchScreen load={load} savedAt={{ utc: new Date().toISOString(), zone: "WIB" }} />, {
    path: "/feed",
    entry: "/feed?mode=peringatan",
  });

test("the regencies on watch with their level and threats, and volcanoes by level with how far to keep away", async () => {
  draw({ kind: "watch", watch: WATCH });
  const forecast = within((await screen.findByRole("region", { name: "Status prakiraan 3 hari" })) as HTMLElement);
  const regency = forecast.getByRole("link", { name: /Kab\. Aceh Utara/ });
  expect(regency.getAttribute("href")).toBe("/info?regency=11.08");
  expect(regency.textContent).toContain("Siaga");
  expect(regency.textContent).toContain("Banjir, Longsor");
  const volcanoes = within(screen.getByRole("region", { name: "Status gunung api" }));
  expect(
    volcanoes
      .getAllByRole("listitem")
      .slice(0, 4)
      .map((one) => one.textContent),
  ).toEqual(["42Normal", "24Waspada", "2Siaga", "1Awas"]);
  expect(volcanoes.getByText("Gunung Uji")).toBeTruthy();
  expect(volcanoes.getByText(/Jauhi radius 7 km dari kawah/)).toBeTruthy();
  expect(volcanoes.getByText(/Ikuti imbauan petugas setempat/)).toBeTruthy();
  expect(volcanoes.getAllByRole("link").map((one) => one.getAttribute("href"))).toEqual([
    "https://magma.esdm.go.id/v1/x",
  ]);
  // The view's own link is marked as the one open.
  expect(screen.getByRole("link", { name: "Peringatan" }).getAttribute("aria-current")).toBe("true");
  expect(screen.getByRole("link", { name: "Kejadian" }).getAttribute("href")).toBe("/feed");
});

test("PVMBG's own advice opens as its points, one sentence to a line, and a farther reach than the radius is told", async () => {
  draw({ kind: "watch", watch: WATCH });
  const volcanoes = within(await screen.findByRole("region", { name: "Status gunung api" }));
  const rows = volcanoes.getAllByRole("listitem").filter((one) => /^(?:Awas|Siaga)Gunung/.test(one.textContent ?? ""));
  const [far, plain, none] = rows as [HTMLElement, HTMLElement, HTMLElement];
  expect(within(far).getByText(/jaraknya lebih jauh/)).toBeTruthy();
  expect(far.querySelector("summary")?.getAttribute("aria-label")).toBe("Baca anjuran lengkap PVMBG, Gunung Uji");
  const points = far.querySelectorAll("ol > li");
  expect([...points].map((point) => [...point.querySelectorAll("p")].map((line) => line.textContent))).toEqual([
    ["Jauhi radius 7 km.", "Pada sektor selatan jauhi sejauh 13 km."],
    ["Waspada hujan abu."],
  ]);
  expect([...far.querySelectorAll("strong")].map((one) => one.textContent)).toEqual(["7 km", "13 km"]);
  expect(far.querySelector("ol")?.lang).toBe("id");
  // One point needs no number.
  expect(plain.querySelector("ol")?.textContent).toBe("Ikuti arahan petugas.");
  expect(within(plain).queryByText(/jaraknya lebih jauh/)).toBeNull();
  expect(none.querySelector("details")).toBeNull();
});

test("nothing on watch says so; a file not read says it cannot be known", async () => {
  draw({
    kind: "watch",
    watch: {
      forecast: { madeAt: WATCH.forecast?.madeAt as string, regencies: [] },
      volcanoes: { ...(WATCH.volcanoes as NonNullable<typeof WATCH.volcanoes>), raised: [] },
    },
  });
  expect(await screen.findByText(/Tidak ada kabupaten atau kota/)).toBeTruthy();
  expect(screen.getByText("Tidak ada gunung api berstatus Siaga atau Awas.")).toBeTruthy();
});

test("files not read, a limit, or the service down: each said", async () => {
  const view = draw({ kind: "watch", watch: { forecast: null, volcanoes: null } });
  expect(await screen.findByText(/Prakiraan belum bisa dibaca/)).toBeTruthy();
  expect(screen.getByText("Status gunung api belum bisa dibaca.")).toBeTruthy();
  view.unmount();
  const limited = draw({
    kind: "unavailable",
    envelope: apiEnvelope("limit.address.feed", { params: { limit: 600 } }),
  });
  expect(await screen.findByText(/600/)).toBeTruthy();
  limited.unmount();
  draw({ kind: "unavailable", envelope: null });
  expect(await screen.findByText("Peringatan belum bisa dimuat. Coba lagi sebentar lagi.")).toBeTruthy();
});
