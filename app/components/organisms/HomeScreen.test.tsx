import { render, screen, waitFor, within } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import { describe, expect, test } from "vitest";
import { makeText } from "../../../src/copy/text";
import { SAMPLE_ME } from "../../../src/testing/samples";
import { TextContext } from "../../lib/text";
import { PAGE_TEXTS, pickTexts } from "../../lib/texts.server";
import { renderPage, text } from "../../testing/render";
import { HomeScreen } from "./HomeScreen";

const MISSING = [
  { id: "m1", name: "Uji Hilang", status: "open" as const, villageName: "Uji", createdAt: "2026-11-26T03:00:00.000Z" },
];

const Home = () => (
  <TextContext.Provider value={text}>
    <HomeScreen me={SAMPLE_ME} missing={[]} regency={null} />
  </TextContext.Provider>
);
// With only the words the home page is given, so a part that needs another fails here.
const Given = () => (
  <TextContext.Provider value={makeText(pickTexts(PAGE_TEXTS.home))}>
    <HomeScreen me={SAMPLE_ME} missing={MISSING} regency={null} />
  </TextContext.Provider>
);
const List = () => <p>Daftar</p>;

describe("the home", () => {
  test("how a report goes, the languages it may be told in, and the rest of the service, in that order", async () => {
    renderPage(<HomeScreen me={{ ...SAMPLE_ME, reports: [] }} missing={[]} regency={null} />, { path: "/" });
    expect((await screen.findAllByRole("heading", { level: 2 })).map((heading) => heading.textContent)).toEqual([
      "Cara kerjanya",
      "Bahasa daerah pun boleh",
      "Layanan lain",
    ]);
    // How it works, in the order the report asks: who reports first.
    const steps = within(screen.getByRole("region", { name: "Cara kerjanya" }));
    expect(steps.getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent)).toEqual([
      "Kenalkan diri",
      "Ceritakan kepada Sigap",
      "BPBD menerima",
    ]);
    // Each says which of the report's six steps it covers, one line above its name.
    expect(
      steps.getAllByRole("heading", { level: 3 }).map((heading) => heading.previousElementSibling?.textContent),
    ).toEqual(["Langkah 1", "Langkah 2 sampai 5", "Langkah 6"]);
    // The story and the ticket drawn beside them are examples, named so each time, and never read out as a report.
    for (const drawn of [...screen.getAllByText("LA-291126-07"), ...screen.getAllByText(/^Air sudah sepinggang/)]) {
      expect(drawn.closest('[aria-hidden="true"]')?.textContent).toContain("Contoh");
    }
    // Nothing sent: no summary, and no way to a list that would be empty.
    expect(screen.queryByRole("region", { name: "Laporan terbaru Anda" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Lihat semua laporan" })).toBeNull();
  });

  test("a device with reports sees the newest one and the way to all", async () => {
    renderPage(<HomeScreen me={SAMPLE_ME} missing={MISSING} regency={null} />, { path: "/" });
    const summary = await screen.findByRole("region", { name: "Laporan terbaru Anda" });
    expect(summary.id).toBe("my-reports");
    // The missing person was reported after the disaster, so it is the newest.
    expect(within(summary).getAllByRole("listitem")).toHaveLength(1);
    expect(within(summary).getByText("Uji Hilang")).toBeTruthy();
    expect(within(summary).getByText("Dicari")).toBeTruthy();
    expect(within(summary).getByRole("link", { name: "Lihat semua laporan" }).getAttribute("href")).toBe("/reports");
  });

  test("a disaster report as the newest opens its own page", async () => {
    renderPage(<HomeScreen me={SAMPLE_ME} missing={[]} regency={null} />, { path: "/" });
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
      const view = renderPage(<HomeScreen me={me} missing={missing} regency={null} />, { path: "/" });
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

  test("draws with only the words the home page is given", async () => {
    const Stub = createRoutesStub([{ path: "/", Component: Given }]);
    render(<Stub initialEntries={["/"]} />);
    expect(await screen.findByText("Langkah 2 sampai 5")).toBeTruthy();
  });
});
