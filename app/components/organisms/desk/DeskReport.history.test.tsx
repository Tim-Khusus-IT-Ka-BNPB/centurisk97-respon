import { screen, within } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import type { DeskReport } from "../../../../src/contract/desk";
import { REPORT, renderDesk, SENT, SUMMARY } from "../../../testing/desk";

const drawn = vi.hoisted(() => ({ points: [] as readonly unknown[] }));
vi.mock("../DeskMapCanvas", () => ({
  SMALL: {},
  DeskMapCanvas: (props: { label: string; points: readonly unknown[] }) => {
    drawn.points = props.points;
    return <section aria-label={props.label} />;
  },
}));

import { DeskReportView } from "./DeskReport";

const PATH = { path: "/desk/LA-241126-01" };

describe("a report on the desk", () => {
  test("the reporter's news stands out until acted on, and its history row tells what it changed", async () => {
    const change = {
      fieldId: "displacedPeople",
      from: null,
      to: {
        fieldId: "displacedPeople",
        state: "value" as const,
        value: { kind: "count" as const, count: 30 },
        origin: "quote" as const,
      },
    };
    const versions = [{ version: 2, at: SENT, madeBy: "reporter" as const, changes: [change], photos: 1, videos: 0 }];
    const history = [
      ...REPORT.history,
      {
        status: "seen" as const,
        at: { ...SENT, utc: "2026-11-24T05:00:00.000Z" },
        actor: null,
        note: null,
        forwardedTo: null,
        event: "followUp" as const,
        detail: { version: 2 },
      },
    ];
    const report = { ...REPORT, news: true, newsVersions: [2], versions, history };
    const view = await renderDesk(<DeskReportView report={report} summary={SUMMARY} />, PATH);
    const news = within(screen.getByRole("region", { name: "Kabar baru dari pelapor, versi 2" }));
    expect(news.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "Mengungsi: belum didata menjadi 30 orang",
      "1 foto baru",
    ]);
    expect(screen.getByText("Kabar baru")).toBeTruthy();
    const told = within(screen.getByRole("region", { name: "Riwayat tiket" }));
    expect(told.getByText("Kabar tambahan, versi 2")).toBeTruthy();
    expect(told.getByText("Pelapor")).toBeTruthy();
    expect(told.getByText("30 orang")).toBeTruthy();
    view.unmount();
    // A video alone is news too; news with no version of its own draws nothing.
    const video = { ...(versions[0] as (typeof versions)[0]), changes: [], photos: 0, videos: 1 };
    const second = await renderDesk(
      <DeskReportView report={{ ...report, versions: [video] }} summary={SUMMARY} />,
      PATH,
    );
    const only = within(screen.getByRole("region", { name: "Kabar baru dari pelapor, versi 2" }));
    expect(only.getByRole("listitem").textContent).toBe("1 video baru");
    second.unmount();
    await renderDesk(<DeskReportView report={{ ...report, versions: [] }} summary={SUMMARY} />, PATH);
    expect(screen.queryByRole("region", { name: /Kabar baru dari pelapor/ })).toBeNull();
  });

  test("every version the reporter made since an officer acted is told, each with its own changes and files", async () => {
    const figure = (fieldId: "displacedPeople" | "injured", from: number | null, count: number) => {
      const row = (of: number) => ({
        fieldId,
        state: "value" as const,
        value: { kind: "count" as const, count: of },
        origin: "quote" as const,
      });
      return { fieldId, from: from === null ? null : row(from), to: row(count) };
    };
    const made = { at: SENT, madeBy: "reporter" as const, changes: [], photos: 0, videos: 0 };
    const versions = [
      { ...made, version: 5, changes: [figure("injured", 2, 5)] },
      { ...made, version: 4, changes: [figure("displacedPeople", null, 30)], photos: 2, videos: 1 },
      { ...made, version: 3, madeBy: "officer" as const },
      { ...made, version: 2, photos: 1 },
    ];
    const report = { ...REPORT, news: true, newsVersions: [4, 5], versions };
    await renderDesk(<DeskReportView report={report} summary={SUMMARY} />, PATH);
    const news = within(screen.getByRole("region", { name: "2 kabar baru dari pelapor" }));
    expect(news.getAllByRole("heading", { level: 3 }).map((one) => one.textContent)).toEqual(["Versi 5", "Versi 4"]);
    // The one an officer already acted on is not told again.
    expect(news.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "Luka-luka: 2 orang menjadi 5 orang",
      "Mengungsi: belum didata menjadi 30 orang",
      "2 foto baru",
      "1 video baru",
    ]);
  });

  test("a server of an earlier version tells no news apart and counts no files: the last news is told, and no page is lost", async () => {
    const row = (count: number) => ({
      fieldId: "injured" as const,
      state: "value" as const,
      value: { kind: "count" as const, count },
      origin: "quote" as const,
    });
    const changes = [{ fieldId: "injured" as const, from: row(2), to: row(5) }];
    const made = { at: SENT, madeBy: "reporter" as const };
    const versions = [
      { ...made, version: 4, madeBy: "officer" as const, changes: [] },
      { ...made, version: 3, changes },
      { ...made, version: 2, changes: [] },
      { ...made, version: 1, changes: [] },
    ] as unknown as DeskReport["versions"];
    const { newsVersions: _none, ...earlier } = REPORT;
    const view = await renderDesk(
      <DeskReportView report={{ ...earlier, news: true, versions }} summary={SUMMARY} />,
      PATH,
    );
    const news = within(screen.getByRole("region", { name: "Kabar baru dari pelapor, versi 3" }));
    expect(news.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "Luka-luka: 2 orang menjadi 5 orang",
    ]);
    // Told again in the list of all versions.
    expect(screen.getAllByText("5 orang")).toHaveLength(2);
    view.unmount();
    await renderDesk(
      <DeskReportView report={{ ...earlier, news: true, versions: versions.slice(-1) }} summary={SUMMARY} />,
      PATH,
    );
    expect(screen.queryByRole("region", { name: /Kabar baru dari pelapor/ })).toBeNull();
  });

  test("work is told in the history, and what was done is shown with its photos", async () => {
    const event = { at: SENT, actor: "Petugas Uji", forwardedTo: null, status: "in_handling" as const };
    await renderDesk(
      <DeskReportView
        report={{
          ...REPORT,
          status: "in_handling",
          history: [
            ...REPORT.history,
            { ...event, note: null, event: "actions", detail: { actions: ["Evakuasi warga", "Sedot sumur"] } },
            {
              ...event,
              note: "Dicek ke kepala desa",
              event: "fieldCheck",
              detail: {
                result: "partly",
                changes: [
                  { fieldId: "dead", from: 3, to: 2 },
                  { fieldId: "injured", from: null, to: 1 },
                ],
              },
            },
          ],
          actions: [{ label: "Evakuasi warga", at: SENT, actor: "Petugas Uji" }],
          proofs: [
            { proofId: "p1", hasPoint: true, at: SENT, actor: "Petugas Uji", public: false, forwarded: false },
            { proofId: "p2", hasPoint: false, at: SENT, actor: "Petugas Uji", public: false, forwarded: false },
          ],
        }}
        summary={SUMMARY}
      />,
      PATH,
    );
    const history = within(screen.getByRole("region", { name: "Riwayat tiket" }));
    expect(history.getByText("Tindakan dicatat")).toBeTruthy();
    expect(history.getByText("Evakuasi warga, Sedot sumur")).toBeTruthy();
    expect(history.getByText("Pengecekan lapangan: Sebagian benar")).toBeTruthy();
    expect(history.getByText("Meninggal: 3 menjadi 2")).toBeTruthy();
    expect(history.getByText("Luka-luka: belum didata menjadi 1")).toBeTruthy();
    const handling = within(screen.getByRole("region", { name: "Penanganan" }));
    expect(handling.getByText("Evakuasi warga")).toBeTruthy();
    expect(handling.getByRole("img", { name: "Foto penanganan 1" }).getAttribute("src")).toBe("/api/desk/proofs/p1");
    expect(handling.getByText("Titik GPS petugas tersimpan")).toBeTruthy();
    expect(handling.getByText("Tanpa titik GPS")).toBeTruthy();
  });

  test("photos with no action told, and actions with no photo, are each shown alone", async () => {
    const proofs = [{ proofId: "p1", hasPoint: true, at: SENT, actor: "Petugas Uji", public: false, forwarded: false }];
    const view = await renderDesk(<DeskReportView report={{ ...REPORT, proofs }} summary={SUMMARY} />, PATH);
    expect(within(screen.getByRole("region", { name: "Penanganan" })).getAllByRole("img")).toHaveLength(1);
    view.unmount();
    const actions = [{ label: "Evakuasi warga", at: SENT, actor: "Petugas Uji" }];
    const other = await renderDesk(<DeskReportView report={{ ...REPORT, actions }} summary={SUMMARY} />, PATH);
    expect(within(screen.getByRole("region", { name: "Penanganan" })).queryByRole("img")).toBeNull();
    other.unmount();
    await renderDesk(<DeskReportView report={REPORT} summary={SUMMARY} />, PATH);
    expect(screen.queryByRole("region", { name: "Penanganan" })).toBeNull();
  });

  test("a report kept on a phone with no signal is marked; sent late it is not an emergency", async () => {
    const emergency = { kind: "oneTap" as const, victims: "yes" as const };
    await renderDesk(
      <DeskReportView report={{ ...REPORT, emergency, offline: { savedAt: null, late: true } }} summary={SUMMARY} />,
      PATH,
    );
    expect(screen.getByText("Dikirim terlambat")).toBeTruthy();
    expect(screen.queryByText("Darurat")).toBeNull();
  });

  test("a report a week in one status says so beside its status", async () => {
    await renderDesk(<DeskReportView report={{ ...REPORT, overdue: true }} summary={SUMMARY} />, PATH);
    expect(screen.getByText("Lewat seminggu").getAttribute("title")).toBe("Sudah lebih dari seminggu di status ini");
  });

  test("BNPB sees who at the BPBD to call", async () => {
    const officers = {
      items: [
        {
          profileId: "profile-a",
          name: "Uji Andi",
          position: "Pusdalops",
          agency: "BPBD Kabupaten Uji Satu",
          level: "regency" as const,
          masked: "0800****8001",
          signedInAt: null,
        },
      ],
      official: null,
    };
    await renderDesk(
      <DeskReportView
        report={{ ...REPORT, officers }}
        summary={SUMMARY}
        officer={{ profileId: "profile-a", number: "+628001108001" }}
      />,
      PATH,
    );
    const section = screen.getByRole("region", { name: "PIC BPBD setempat" });
    expect(within(section).getByRole("link", { name: "Telepon" }).getAttribute("href")).toBe("tel:+628001108001");
  });
});
