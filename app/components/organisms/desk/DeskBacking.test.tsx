import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import type { DeskQuake, DeskReport } from "../../../../src/contract/desk";
import { REPORT, renderDesk, SENT } from "../../../testing/desk";
import { never } from "../../../testing/render";

vi.mock("../DeskMapCanvas", () => ({ SMALL: {}, DeskMapCanvas: () => null }));

import { DeskReportView } from "./DeskReport";

const PATH = { path: "/desk/LA-241126-01" };
type Backing = NonNullable<DeskReport["backing"]>;
type Item = Backing["items"][number];

const BACKING: Backing = {
  state: "none",
  checkedAt: SENT,
  otherPhones: false,
  freshPhoto: false,
  items: [],
  asked: ["BMKG", "Centurisk97"],
  silent: [],
};
const item = (over: Partial<Item> = {}): Item => ({
  strength: "danger",
  kind: "warning",
  credit: "BMKG",
  at: SENT,
  until: null,
  km: null,
  more: 0,
  value: { event: "Hujan Lebat dan Petir" },
  ...over,
});
const draw = async (backing: Partial<Backing> | null) => {
  const view = await renderDesk(
    <DeskReportView report={{ ...REPORT, backing: backing && { ...BACKING, ...backing } }} summary={null} />,
    PATH,
  );
  return { view, card: within(screen.getByRole("region", { name: "Data pendukung" })) };
};

describe("what stands behind a report", () => {
  test("before the first look it says it is being checked", async () => {
    const { card } = await draw(null);
    expect(card.getByText("Data pendukung sedang dicek. Muat ulang halaman sebentar lagi.")).toBeTruthy();
  });

  test("one label says it at a glance: data first, then people, then a danger near", async () => {
    const said = async (backing: Partial<Backing>) => {
      const { view, card } = await draw(backing);
      const label = [
        "Didukung data",
        "Didukung warga",
        "Bahaya di sekitar",
        "Belum ada data",
        "Belum bisa dicek",
        "Tidak bisa dicek dengan data",
      ].filter((one) => card.queryByText(one));
      view.unmount();
      return label;
    };
    expect(await said({ state: "data", otherPhones: true })).toEqual(["Didukung data"]);
    expect(await said({ state: "danger", otherPhones: true })).toEqual(["Didukung warga"]);
    expect(await said({ state: "none", freshPhoto: true })).toEqual(["Didukung warga"]);
    expect(await said({ state: "danger" })).toEqual(["Bahaya di sekitar"]);
    expect(await said({ state: "none" })).toEqual(["Belum ada data"]);
    expect(await said({ state: "unchecked" })).toEqual(["Belum bisa dicek"]);
    expect(await said({ state: "unseeable" })).toEqual(["Tidak bisa dicek dengan data"]);
  });

  test("with nothing, whose data was asked, and when", async () => {
    const { card } = await draw({});
    expect(card.getByText(/tidak mencatat apa pun di tempat dan waktu itu/)).toBeTruthy();
    expect(card.getByText("Sumber yang ditanya: BMKG; Centurisk97.")).toBeTruthy();
    expect(card.getByText("Dicek 24 November 2026, pukul 09.30 WIB. Data membantu menilai, bukan bukti.")).toBeTruthy();
    expect(card.queryByRole("list")).toBeNull();
    expect(card.queryByText(/Tidak terbaca/)).toBeNull();
  });

  test("whose data could not be read is named while it decides, not beside data that was found", async () => {
    const { view, card } = await draw({ state: "unchecked", silent: ["Centurisk97"] });
    expect(card.getByText("Tidak terbaca untuk waktu itu: Centurisk97.")).toBeTruthy();
    view.unmount();
    const unnamed = await draw({ state: "unchecked", silent: [] });
    expect(unnamed.card.queryByText(/Tidak terbaca/)).toBeNull();
    unnamed.view.unmount();
    const found = await draw({ state: "danger", silent: ["Centurisk97"], items: [item()] });
    expect(found.card.queryByText(/Tidak terbaca/)).toBeNull();
  });

  test("a kind no data sees names no source", async () => {
    const { card } = await draw({ state: "unseeable", asked: [] });
    expect(card.queryByText(/Sumber yang ditanya/)).toBeNull();
    expect(card.queryByText(/Tidak terbaca/)).toBeNull();
  });

  test("each thing seen says what, when, how far and who saw it", async () => {
    const { card } = await draw({
      state: "data",
      otherPhones: true,
      freshPhoto: true,
      items: [
        item({ kind: "quake", km: 34.2, value: { magnitude: 5, place: "Laut selatan Pacitan" }, credit: "BMKG, USGS" }),
        item({ until: { utc: "2026-11-24T05:30:00.000Z", zone: "WIB" } }),
        item({ kind: "floodLevel", value: { level: 2 } }),
        item({ kind: "hotspot", strength: "data", km: 3.24, more: 4, value: { satellite: "N20" } }),
        item({ kind: "hotspot", strength: "danger", value: {} }),
        item({ kind: "volcano", value: { volcano: "Merapi", level: 3 } }),
        item({ kind: "eruption", value: { volcano: "Semeru" } }),
        item({
          kind: "record",
          strength: "data",
          value: { hazard: "flood", label: "Banjir" },
          credit: "Pusdalops BNPB",
        }),
        item({ kind: "record", strength: "danger", value: { hazard: "flood", label: "Banjir" }, credit: "DIBI BNPB" }),
        item({ kind: "riverLevel", km: 4, value: { post: "Katulampa", level: 2 } }),
        item({ kind: "rain", km: 5, value: { post: "Kranggan", mmDay: 93.52, mmHour: 12 } }),
      ],
    });
    const lines = card.getAllByRole("listitem").map((one) => one.textContent);
    expect(lines).toEqual([
      "Gempa magnitudo 5,0. Laut selatan Pacitan.24 November 2026, pukul 09.30 WIB, 34 km dari lokasi laporanSumber: BMKG, USGS",
      "Peringatan dini BMKG untuk kecamatan ini: Hujan Lebat dan Petir.24 November 2026, pukul 09.30 WIB sampai 24 November 2026, pukul 12.30 WIBSumber: BMKG",
      "Tingkat banjir kabupaten atau kota ini: Siaga.24 November 2026, pukul 09.30 WIBSumber: BMKG",
      "Titik panas di kecamatan ini.24 November 2026, pukul 09.30 WIB, 3,2 km dari lokasi laporan, dan 4 lainnyaSumber: BMKG",
      "Titik panas di kabupaten atau kota ini.24 November 2026, pukul 09.30 WIBSumber: BMKG",
      "Gunung Merapi, status Siaga.24 November 2026, pukul 09.30 WIBSumber: BMKG",
      "Gunung Semeru tercatat meletus.24 November 2026, pukul 09.30 WIBSumber: BMKG",
      "Banjir tercatat di kecamatan ini.24 November 2026, pukul 09.30 WIBSumber: Pusdalops BNPB",
      "Banjir tercatat di kabupaten atau kota ini.24 November 2026, pukul 09.30 WIBSumber: DIBI BNPB",
      "Pos air Katulampa: Siaga 2.24 November 2026, pukul 09.30 WIB, 4 km dari lokasi laporanSumber: BMKG",
      "Hujan lebat di pos Kranggan: 94 mm hari itu.24 November 2026, pukul 09.30 WIB, 5 km dari lokasi laporanSumber: BMKG",
      "Ponsel lain melaporkan bencana yang sama di kecamatan ini dalam 24 jam.",
      "Ada foto yang diambil di tempat itu, dalam 3 jam dari laporan.",
    ]);
  });
});

describe("what else the SI read for its estimate", () => {
  type Shown = NonNullable<DeskReport["estimate"]>["shown"];
  const NONE: Shown = { quake: null, rainForecast: null, lightning: null, history: null };
  const QUAKE = { at: SENT, magnitude: 5.4, km: 61.46, shaking: "weak", credit: "BMKG" } as const;
  const HISTORY = { month: 11, inMonth: 14, inAll: 1204, fromYear: 2011, toYear: 2026, credit: "Pusdalops BNPB" };
  const RAIN = { day: "2026-11-24", mm: 86.4, credit: "Centurisk97" };
  const LIGHTNING = { day: "2026-11-23", strikes: 1312, credit: "BMKG" };
  const drawShown = async (shown: Partial<Shown>, over: Partial<DeskReport> = {}) => {
    const estimate = { percent: 88, reason: null, at: SENT, renewed: true, shown: { ...NONE, ...shown } };
    const view = await renderDesk(
      <DeskReportView report={{ ...REPORT, backing: BACKING, estimate, ...over }} summary={null} />,
      PATH,
    );
    return { view, card: within(screen.getByRole("region", { name: "Data pendukung" })) };
  };
  const heading = { name: "Juga dibaca SI" };

  test("names each source with its day, the quake as felt there, the rain as a forecast and the history in words", async () => {
    const { card } = await drawShown({ quake: QUAKE, rainForecast: RAIN, lightning: LIGHTNING, history: HISTORY });
    // Under its title, that it tells of the area and is no sign of the event.
    expect(card.getByRole("heading", heading).nextElementSibling?.textContent).toBe(
      "Gambaran umum wilayah ini, bukan tanda kejadiannya.",
    );
    expect(card.getAllByRole("listitem").map((one) => one.textContent)).toEqual([
      "Gempa terkuat di sekitar waktu itu: magnitudo 5,4, terasa lemah di sini.24 November 2026, pukul 09.30 WIB, 61 km dari lokasi laporanSumber: BMKG",
      "Prakiraan model cuaca: sampai 86 mm hujan dalam 3 hari di kabupaten atau kota ini.24 November 2026Sumber: Centurisk97",
      "1.312 sambaran petir tercatat di kabupaten atau kota ini.23 November 2026Sumber: BMKG",
      "Banjir tercatat 14 kali pada bulan November dan 1.204 kali sepanjang 2011 sampai 2026 di kabupaten atau kota ini.Sumber: Pusdalops BNPB",
    ]);
  });

  test("stands after what backs the report and before whose data was asked", async () => {
    const { card } = await drawShown(
      { rainForecast: { ...RAIN, mm: 3.25 } },
      { backing: { ...BACKING, items: [item()] } },
    );
    const text = card.getByRole("heading", heading).closest("section")?.textContent ?? "";
    const places = ["Hujan Lebat dan Petir", "Juga dibaca SI", "sampai 3,3 mm hujan", "Sumber yang ditanya"].map(
      (one) => text.indexOf(one),
    );
    expect(places).not.toContain(-1);
    expect(places).toEqual(places.toSorted((a, b) => a - b));
  });

  test("only what the SI was given has a line", async () => {
    const given: Partial<Shown>[] = [
      { quake: QUAKE },
      { rainForecast: RAIN },
      { lightning: LIGHTNING },
      { history: HISTORY },
    ];
    for (const shown of given) {
      const { view, card } = await drawShown(shown);
      expect(card.getAllByRole("listitem"), Object.keys(shown)[0]).toHaveLength(1);
      view.unmount();
    }
  });

  test("a quake says how it would feel there", async () => {
    const said = {
      strong: "terasa kuat",
      clear: "terasa jelas",
      weak: "terasa lemah",
      none: "terlalu lemah untuk terasa",
    } as const;
    for (const shaking of ["strong", "clear", "weak", "none"] as const) {
      const { view, card } = await drawShown({ quake: { ...QUAKE, shaking } });
      expect(card.getByText(new RegExp(`magnitudo 5,4, ${said[shaking]} di sini\\.$`)), shaking).toBeTruthy();
      view.unmount();
    }
  });

  test("a hazard with no history there has no sentence that says so: the log has gaps", async () => {
    const { card } = await drawShown({ rainForecast: RAIN, history: null }, { hazardType: "volcanicEruption" });
    expect(card.getAllByRole("listitem")).toHaveLength(1);
    expect(card.queryByText(/tercatat|Erupsi/)).toBeNull();
  });

  test("with no estimate, nothing more given, or the first look still to come, it is not there", async () => {
    const { view, card } = await draw({});
    expect(card.queryByRole("heading", heading)).toBeNull();
    view.unmount();
    const nothing = await drawShown({});
    expect(nothing.card.queryByRole("heading", heading)).toBeNull();
    nothing.view.unmount();
    const pending = await drawShown({ rainForecast: RAIN }, { backing: null });
    expect(pending.card.queryByRole("heading", heading)).toBeNull();
    expect(pending.card.getByText(/sedang dicek/)).toBeTruthy();
  });
});

describe("the quake an earthquake report tells of", () => {
  const quake = (key: string, over: Partial<DeskQuake> = {}): DeskQuake => ({
    source: "quakes",
    key,
    at: SENT,
    magnitude: 4.1,
    depthKm: 10,
    place: "20 km barat laut Lombok Barat",
    km: 12,
    ...over,
  });
  type Quake = NonNullable<DeskReport["quake"]>;
  const tie = (over: Partial<NonNullable<Quake["tie"]>> = {}) => ({
    madeBy: "rule" as const,
    sure: true,
    quake: quake("a"),
    answer: null,
    by: null,
    at: SENT,
    ...over,
  });
  const drawQuake = async (over: Partial<Quake>, report: Partial<DeskReport> = {}, action?: () => Promise<never>) => {
    const view = await renderDesk(
      <DeskReportView report={{ ...REPORT, quake: { tie: null, choices: [], ...over }, ...report }} summary={null} />,
      action ? { ...PATH, action } : PATH,
    );
    return { view, card: within(screen.getByRole("region", { name: "Gempa yang dirasakan" })) };
  };

  // What the button posted; opening the page posts too.
  const sent = async (action: ReturnType<typeof vi.fn>) => {
    const forms = () =>
      Promise.all(
        action.mock.calls.map(async ([call]) =>
          Object.fromEntries(await (call as { request: Request }).request.clone().formData()),
        ),
      );
    await waitFor(async () => expect((await forms()).some((form) => form.action === "quake")).toBe(true));
    return (await forms()).find((form) => form.action === "quake");
  };

  test("is there only for an earthquake", async () => {
    await renderDesk(<DeskReportView report={REPORT} summary={null} />, PATH);
    expect(screen.queryByRole("region", { name: "Gempa yang dirasakan" })).toBeNull();
  });

  test("says which, and how that is known", async () => {
    const said = async (over: Parameters<typeof tie>[0] | null) => {
      const { view, card } = await drawQuake({ tie: over && tie(over) });
      const text = [
        "Dipilih pelapor",
        "Cocok menurut waktu dan tempat",
        "Mungkin yang ini, menurut waktu dan tempat",
        "Ditetapkan Pusdalops BNPB",
        "Pelapor: gempa lain, tidak ada di daftar.",
        "Pelapor tidak yakin gempa yang mana.",
        "Belum terkait gempa mana pun.",
        "Tidak terkait gempa mana pun. Ditetapkan Pusdalops BNPB.",
      ].filter((one) => card.queryByText(one));
      const named = card.queryByText("Magnitudo 4,1, 24 November 2026 pukul 09.30 WIB") !== null;
      view.unmount();
      return [...text, named];
    };
    expect(await said(null)).toEqual(["Belum terkait gempa mana pun.", false]);
    expect(await said({})).toEqual(["Cocok menurut waktu dan tempat", true]);
    expect(await said({ sure: false })).toEqual(["Mungkin yang ini, menurut waktu dan tempat", true]);
    expect(await said({ madeBy: "reporter" })).toEqual(["Dipilih pelapor", true]);
    expect(await said({ madeBy: "reporter", quake: null, answer: "other" })).toEqual([
      "Pelapor: gempa lain, tidak ada di daftar.",
      false,
    ]);
    expect(await said({ madeBy: "reporter", quake: null, answer: "unsure" })).toEqual([
      "Pelapor tidak yakin gempa yang mana.",
      false,
    ]);
    expect(await said({ madeBy: "officer", by: "Pusdalops BNPB" })).toEqual(["Ditetapkan Pusdalops BNPB", true]);
    expect(await said({ madeBy: "officer", by: "Pusdalops BNPB", quake: null })).toEqual([
      "Tidak terkait gempa mana pun. Ditetapkan Pusdalops BNPB.",
      false,
    ]);
  });

  test("an officer ties it to another, or lets it go", async () => {
    const action = vi.fn(never);
    const choices = [quake("a"), quake("b", { km: null, place: "Laut Banda" }), quake("a", { source: "emsc" })];
    const { card } = await drawQuake({ tie: tie(), choices }, {}, action);
    expect(card.getAllByText("20 km barat laut Lombok Barat, 12 km dari lokasi laporan")).toHaveLength(2);
    expect(card.getByText("Laut Banda")).toBeTruthy();
    // The one it is tied to is not offered again; the same key of another list is another quake.
    const others = card.getAllByRole("button", { name: "Kaitkan" });
    expect(others).toHaveLength(2);
    fireEvent.click(others[0] as HTMLElement);
    expect(await sent(action)).toEqual({ action: "quake", source: "quakes", key: "b" });
    expect(card.getByRole("button", { name: "Menyimpan..." })).toBeTruthy();
  });

  test("letting go names no quake", async () => {
    const action = vi.fn(never);
    const { card } = await drawQuake({ tie: tie() }, {}, action);
    expect(card.queryByText("Gempa yang bisa terasa di sana")).toBeNull();
    fireEvent.click(card.getByRole("button", { name: "Lepas kaitan" }));
    expect(await sent(action)).toEqual({ action: "quake", source: "", key: "" });
  });

  test("in Diragukan nothing is tied: it is decided first", async () => {
    const doubt = { enteredAt: SENT, decideBy: SENT, late: false, fresh: [] };
    const { card } = await drawQuake({ tie: tie(), choices: [quake("b")] }, { doubt });
    expect(card.queryByRole("button")).toBeNull();
  });
});
