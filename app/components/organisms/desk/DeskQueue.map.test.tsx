import { screen, within } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import { FILTERS, list, queue, renderDesk, SENT, SUMMARY } from "../../../testing/desk";

vi.mock("../DeskMapCanvas", () => ({
  DeskMapCanvas: ({ label }: { label: string }) => <section aria-label={label} />,
}));

import { DeskQueueView } from "./DeskQueue";

const PHOTO = {
  photoId: "11111111-1111-4111-8111-111111111111",
  ticketNumber: "LA-241126-01",
  badge: "deviceGps" as const,
  far: true,
  takenAt: SENT,
  receivedAt: SENT,
  doubts: ["zone" as const, "jump" as const],
};

const POINT = {
  ticketNumber: "LA-241126-01",
  status: "seen" as const,
  hazardType: "flood",
  villageName: "Sukamaju",
  precision: "villageLevel" as const,
  emergency: false,
  lat: 5.1,
  lon: 97.123456,
};

describe("the map and the gallery", () => {
  test("the map view fills the window beside the menu; a gallery within its limit carries no notice", async () => {
    const view = await renderDesk(
      <DeskQueueView
        shown={{
          view: "map",
          map: { account: { label: "Petugas Uji" }, home: null, points: [POINT], cut: false },
          queue: queue({ account: { label: "Petugas Uji" } }),
        }}
        summary={null}
        filters={{ ...FILTERS, view: "map" }}
        envelope={null}
      />,
      { path: "/desk" },
    );
    expect(screen.getByRole("heading", { level: 1, name: "Peta laporan" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "Peta laporan" })).toBeTruthy();
    expect(screen.getByRole("main").parentElement?.className).toContain("lg:h-dvh");
    expect(screen.getAllByText("Petugas Uji")).toHaveLength(2);
    // One for a phone, one beside the map.
    const tabs = within(screen.getAllByRole("navigation", { name: "Tampilan laporan" })[0] as HTMLElement);
    expect(tabs.getByRole("link", { name: "Peta" }).getAttribute("aria-current")).toBe("true");
    view.unmount();
    await renderDesk(
      <DeskQueueView
        shown={{ view: "gallery", gallery: { account: { label: "Petugas Galeri" }, photos: [PHOTO], cut: false } }}
        summary={null}
        filters={{ ...FILTERS, view: "gallery" }}
        envelope={null}
      />,
      { path: "/desk" },
    );
    expect(screen.queryByText(/Galeri menampilkan/)).toBeNull();
    expect(screen.getAllByText("Petugas Galeri")).toHaveLength(2);
  });

  test("a refused search on the map keeps the map and the field, with no list", async () => {
    await renderDesk(
      <DeskQueueView
        shown={null}
        summary={null}
        filters={{ ...FILTERS, view: "map", ticket: "0800" }}
        envelope={null}
      />,
      { path: "/desk" },
    );
    expect(screen.getByRole("region", { name: "Peta laporan" })).toBeTruthy();
    expect((screen.getByLabelText("Nomor tiket") as HTMLInputElement).value).toBe("0800");
    expect(screen.queryByText(/laporan$/, { selector: "p" })).toBeNull();
  });

  test("the gallery: each photo with its report, badges and time, and a notice when cut", async () => {
    const gallery = {
      account: { label: "Petugas Uji" },
      photos: [PHOTO, { ...PHOTO, photoId: "2", badge: "none" as const, far: false, doubts: [] }],
      cut: true,
    };
    await renderDesk(
      <DeskQueueView
        shown={{ view: "gallery", gallery }}
        summary={SUMMARY}
        filters={{ ...FILTERS, view: "gallery" }}
        envelope={null}
      />,
      { path: "/desk" },
    );
    expect(screen.getByText("2 foto")).toBeTruthy();
    expect(screen.getByText(/Galeri menampilkan 2 foto terbaru/)).toBeTruthy();
    expect(screen.getAllByRole("img", { name: "Foto laporan LA-241126-01" })[0]?.getAttribute("src")).toBe(
      `/api/desk/photos/${PHOTO.photoId}`,
    );
    expect(screen.getByText("Lokasi GPS perangkat")).toBeTruthy();
    expect(screen.getByText("Tanpa lokasi")).toBeTruthy();
    expect(screen.getAllByText("Jauh dari lokasi kejadian")).toHaveLength(1);
    // A doubted GPS is marked, with the reasons on the mark.
    expect(screen.getByText("GPS janggal").closest("span")?.getAttribute("title")).toMatch(
      /^Jam HP memakai zona waktu lain.+melompat/,
    );
  });

  test("an empty gallery says so", async () => {
    await renderDesk(
      <DeskQueueView
        shown={{ view: "gallery", gallery: { account: { label: "Petugas Uji" }, photos: [], cut: false } }}
        summary={SUMMARY}
        filters={{ ...FILTERS, view: "gallery" }}
        envelope={null}
      />,
      { path: "/desk" },
    );
    expect(screen.getByText("Belum ada foto masuk. Foto pelapor tampil di sini setelah dikirim.")).toBeTruthy();
  });

  test("with a filter on, an empty list or gallery says so and leads back to everything", async () => {
    const filtered = { ...FILTERS, hazardType: "flood" };
    const view = await renderDesk(
      <DeskQueueView
        shown={list(queue({ items: [], total: 0 }))}
        summary={SUMMARY}
        filters={filtered}
        envelope={null}
      />,
      { path: "/desk" },
    );
    expect(screen.getByText(/Tidak ada laporan yang cocok dengan saringan ini/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Tampilkan semua" }).getAttribute("href")).toBe("/desk?view=list");
    view.unmount();
    await renderDesk(
      <DeskQueueView
        shown={{ view: "gallery", gallery: { account: { label: "Petugas Uji" }, photos: [], cut: false } }}
        summary={SUMMARY}
        filters={{ ...filtered, view: "gallery" }}
        envelope={null}
      />,
      { path: "/desk" },
    );
    expect(screen.getByText(/Tidak ada foto yang cocok dengan saringan ini/)).toBeTruthy();
  });
});
