import { act, render, screen, within } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { DraftBody } from "../../../src/contract/draft";
import { SAMPLE_DRAFTS } from "../../../src/testing/samples";
import { TextContext } from "../../lib/text";
import { renderPage, text } from "../../testing/render";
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
    ["a server put back sends none noted", { noted: undefined }],
  ])("shows the whole country and Sigap's words while %s", async (_when, over) => {
    renderPage(<ReportLand draft={{ ...draft, ...over } as DraftBody} />);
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

describe("the map of that land", () => {
  afterEach(() => vi.unstubAllGlobals());
  const screenOf = (width: number) => {
    const now = { width };
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(min-width: 64rem)" && now.width >= 1024 }));
    return now;
  };
  const land = (over: Partial<DraftBody> = {}) => (
    <TextContext value={text}>
      <ReportLand draft={{ ...draft, draftId: "d", revision: 4, ...over }} />
    </TextContext>
  );
  const asked = () => [...document.querySelectorAll("use")].map((use) => use.getAttribute("href"));
  const drawn = (at: number) =>
    ["land", "district", "lines", "village"].map((part) => `/report/d/land?at=${at}#${part}`);

  test("is asked for at the draft's own address, anew for another village alone, and never names it", () => {
    screenOf(1440);
    const { rerender } = render(land());
    expect(asked()).toEqual(drawn(4));
    rerender(land({ revision: 5 }));
    expect(asked()).toEqual(drawn(4));
    rerender(land({ revision: 6, villageCode: "32.01.01.1001" }));
    expect(asked()).toEqual(drawn(6));
  });

  test("is never asked for by a phone, or by the first HTML; a window made wide asks for it", () => {
    const now = screenOf(390);
    expect(renderToString(land())).not.toContain("/land?at=");
    render(land());
    expect(asked()).toEqual([]);
    now.width = 1440;
    act(() => {
      dispatchEvent(new Event("resize"));
    });
    expect(asked()).toEqual(drawn(4));
  });
});
