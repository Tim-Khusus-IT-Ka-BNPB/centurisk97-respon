import { screen, within } from "@testing-library/react";
import { describe, expect, test } from "vitest";
import { SAMPLE_DRAFTS } from "../../../src/testing/samples";
import { renderPage } from "../../testing/render";
import { ReportLand } from "./ReportLand";

const draft = SAMPLE_DRAFTS.choice;

describe("the land beside a report", () => {
  test("names the place and lists what is noted so far, the chronology left to its own card", async () => {
    const chronology = {
      fieldId: "chronology",
      labelKey: "field.chronology",
      state: "value" as const,
      value: { kind: "chronology" as const, text: "Air naik sejak pagi." },
    } as unknown as (typeof draft.noted)[number];
    renderPage(<ReportLand draft={{ ...draft, noted: [...draft.noted, chronology] }} />);
    const noted = within(await screen.findByRole("region", { name: "Yang sudah dicatat" }));
    expect(noted.getAllByRole("term").map((term) => term.textContent)).toEqual(["Lokasi", "Jenis bencana"]);
    expect(noted.getByText("Banjir")).toBeTruthy();
    expect(noted.getByText(/Sukamaju, Kec\. Contoh, Aceh Utara/)).toBeTruthy();
    expect(screen.getByText("Sukamaju")).toBeTruthy();
    expect(screen.queryByText("Air naik sejak pagi.")).toBeNull();
  });

  test.each([
    ["no village is known", { villageCode: null }],
    ["the place is not noted", { noted: [] }],
  ])("shows the whole country and Sigap's words while %s", async (_when, over) => {
    renderPage(<ReportLand draft={{ ...draft, ...over }} />);
    expect(await screen.findByText("Saya bantu sampai laporan lengkap")).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Yang sudah dicatat" })).toBeNull();
  });

  test("says nothing cheerful once a danger was told", async () => {
    const danger = { kind: "danger" as const, copyKey: "draft.life.note", params: {}, retryAt: null };
    renderPage(
      <>
        <p>Isi</p>
        <ReportLand draft={{ ...draft, villageCode: null, notices: [danger] }} />
      </>,
    );
    await screen.findByText("Isi");
    expect(screen.queryByText("Saya bantu sampai laporan lengkap")).toBeNull();
  });
});
