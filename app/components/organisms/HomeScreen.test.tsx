import { render, screen, waitFor, within } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import { describe, expect, test } from "vitest";
import { makeText } from "../../../src/copy/text";
import { SAMPLE_ME } from "../../../src/testing/samples";
import { TextContext } from "../../lib/text";
import { PAGE_TEXTS, pickTexts } from "../../lib/texts.server";
import { renderPage, text } from "../../testing/render";
import { HomeFlow } from "./HomeFlow";
import { HomeHero } from "./HomeHero";
import { HomeScreen } from "./HomeScreen";

const MISSING = [
  { id: "m1", name: "Uji Hilang", status: "open" as const, villageName: "Uji", createdAt: "2026-11-26T03:00:00.000Z" },
];

const Home = () => (
  <TextContext.Provider value={text}>
    <HomeScreen me={SAMPLE_ME} missing={[]} />
  </TextContext.Provider>
);
const List = () => <p>Daftar</p>;

describe("the home", () => {
  test("one way to report, the example, how it works, and the other services on credited photos", async () => {
    renderPage(
      <>
        <HomeHero sent={false} />
        <HomeScreen me={{ ...SAMPLE_ME, reports: [] }} missing={[]} />
      </>,
      { path: "/" },
    );
    expect(await screen.findByRole("heading", { level: 1, name: "Ada bencana di sekitar Anda?" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Lapor bencana" }).getAttribute("href")).toBe("/report");
    expect(screen.getByRole("link", { name: "112 Darurat terpadu" }).getAttribute("href")).toBe("tel:112");
    expect(screen.getByRole("link", { name: "Lapor darurat" }).getAttribute("href")).toBe("/report?emergency=1");
    expect(screen.getByRole("link", { name: "Lapor orang hilang" }).getAttribute("href")).toBe("/missing");
    expect(screen.getByRole("link", { name: "117 Call center BNPB" }).getAttribute("href")).toBe("tel:117");
    expect(screen.getByRole("link", { name: "Lihat cara kerjanya" }).getAttribute("href")).toBe("/#steps");
    const demo = within(screen.getByRole("figure", { name: "Contoh" }));
    expect(demo.getByText("Banyu wis tekan dengkul, 20 omah kebanjiran.").getAttribute("lang")).toBe("jv");
    expect(demo.getByText("Tinggi air: Selutut")).toBeTruthy();
    // How it works, in the order the report asks: who reports first.
    const steps = within(screen.getByRole("region", { name: "Cara kerjanya" }));
    expect(steps.getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent)).toEqual([
      "Kenalkan diri",
      "Ceritakan kepada Sigap",
      "BPBD menerima",
    ]);
    // Each names the report's own steps it covers: the six of /report, in its order, the same count as Help.
    const covered = steps.getAllByRole("listitem").filter((item) => item.querySelector("h3") === null);
    expect(covered.map((item) => item.textContent)).toEqual([
      "1Kenalkan diri",
      "2Cari lokasi",
      "3Pilih jenis bencana",
      "4Ceritakan kejadiannya",
      "5Korban dan kebutuhan",
      "6Kirim laporan",
    ]);
    // BNPB's contacts live in the footer, not again at the end of home.
    expect(screen.queryByRole("link", { name: "021 2982 7793" })).toBeNull();
    const more = within(screen.getByRole("navigation", { name: "Layanan lain" }));
    expect(more.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
      "/info",
      "/help#help-education",
      "/numbers",
    ]);
    expect(more.getByText("Foto: DenY Krisbiyantoro, CC BY-SA 4.0")).toBeTruthy();
    // Nothing sent: no summary, and no way to a list that would be empty.
    expect(screen.queryByRole("region", { name: "Laporan terbaru Anda" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Cek status laporan" })).toBeNull();
  });

  test("a device with reports sees the newest one and the way to all; Cek status laporan leads there", async () => {
    renderPage(
      <>
        <HomeHero sent />
        <HomeScreen me={SAMPLE_ME} missing={MISSING} />
      </>,
      { path: "/" },
    );
    const summary = await screen.findByRole("region", { name: "Laporan terbaru Anda" });
    expect(summary.id).toBe("my-reports");
    // The missing person was reported after the disaster, so it is the newest.
    expect(within(summary).getAllByRole("listitem")).toHaveLength(1);
    expect(within(summary).getByText("Uji Hilang")).toBeTruthy();
    expect(within(summary).getByText("Dicari")).toBeTruthy();
    expect(within(summary).getByRole("link", { name: "Lihat semua laporan" }).getAttribute("href")).toBe("/reports");
    expect(screen.getByRole("link", { name: "Cek status laporan" }).getAttribute("href")).toBe("/reports");
  });

  test("a disaster report as the newest opens its own page", async () => {
    renderPage(<HomeScreen me={SAMPLE_ME} missing={[]} />, { path: "/" });
    const summary = await screen.findByRole("region", { name: "Laporan terbaru Anda" });
    expect(
      within(summary)
        .getByRole("link", { name: /LA-231126-01/ })
        .getAttribute("href"),
    ).toBe("/reports/LA-231126-01");
  });

  test("a service that did not answer is said to have failed, never to have no reports", async () => {
    for (const [me, missing] of [
      [null, []],
      [SAMPLE_ME, null],
    ] as const) {
      const view = renderPage(<HomeScreen me={me} missing={missing} />, { path: "/" });
      expect(
        await screen.findByText("Laporan Anda belum bisa dimuat sekarang. Coba lagi dari Laporan saya."),
      ).toBeTruthy();
      expect(screen.queryByRole("region", { name: "Laporan terbaru Anda" })).toBeNull();
      view.unmount();
    }
  });

  test("an old link to the home's list opens Laporan saya", async () => {
    const Stub = createRoutesStub([
      { path: "/", Component: Home },
      { path: "/reports", Component: List },
    ]);
    render(<Stub initialEntries={["/#my-reports"]} />);
    await waitFor(() => expect(screen.getByText("Daftar")).toBeTruthy());
  });

  test("how it works draws with only the words the home page is given", () => {
    render(
      <TextContext.Provider value={makeText(pickTexts(PAGE_TEXTS.home))}>
        <HomeFlow />
      </TextContext.Provider>,
    );
    expect(screen.getByText("Kirim laporan")).toBeTruthy();
  });
});
