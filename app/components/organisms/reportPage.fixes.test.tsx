import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import type { DraftBody } from "../../../src/contract/draft";
import type { ErrorEnvelope } from "../../../src/contract/errors";
import { SAMPLE_DRAFTS, SAMPLE_ME } from "../../../src/testing/samples";
import type { DraftPageData } from "../../lib/draftTypes";
import { hasFinePointer, sendsOnEnter } from "../../lib/enterSends";
import { OWN_REPORT } from "../../testing/ownReport";
import { ALL_TEXTS, never, renderPage } from "../../testing/render";
import { DraftAside } from "./DraftAside";
import { DraftScreen } from "./DraftScreen";
import { OwnReportScreen } from "./OwnReportScreen";
import { Page } from "./Page";
import { StageStepper } from "./StageStepper";

const page = (draft: DraftBody) =>
  ({ kind: "draft", draft, envelope: null, turnKey: "k-1", searching: false, texts: ALL_TEXTS }) as Extract<
    DraftPageData,
    { kind: "draft" }
  >;
const header = () => within(screen.getByRole("banner"));

describe("112 on every report step", () => {
  test("the header's call icon opens the numbers over the page: never a call itself, 112 first", async () => {
    renderPage(
      <Page texts={ALL_TEXTS} publicPage={false} callSheet>
        <p>Isi</p>
      </Page>,
    );
    const sheet = (await screen.findByRole("banner")).querySelector("details") as HTMLDetailsElement;
    const icon = sheet.querySelector("summary") as HTMLElement;
    expect(icon.closest("a")).toBeNull();
    expect(header().queryByRole("link", { name: /Nomor penting/ })).toBeNull();
    const calls = within(sheet)
      .getAllByRole("link")
      .map((link) => link.getAttribute("href"));
    expect(calls).toEqual(["tel:112", "tel:110", "tel:113", "tel:115", "tel:119", "tel:117"]);
    expect(within(sheet).getByText(/Layanan 112 belum tersedia/)).toBeTruthy();
    // The theme waits for room at 320; the language is a 44 px target.
    expect(header().getByRole("button", { name: /tema/ }).closest(".hidden")?.className).toContain("sm:block");
    expect(header().getByRole("link", { name: /Ganti bahasa/ }).className).toContain("min-w-target-min");
    // Escape, a number called and the cover each close it, focus back on the icon.
    // The sheet listens only after its first drawing, so an early key is pressed again.
    await waitFor(() => {
      sheet.open = true;
      fireEvent.keyDown(sheet, { key: "Escape" });
      expect([sheet.open, document.activeElement]).toEqual([false, icon]);
    });
    sheet.open = true;
    fireEvent.click(within(sheet).getAllByRole("link")[0] as HTMLElement);
    expect(sheet.open).toBe(false);
    sheet.open = true;
    fireEvent.click(sheet.querySelector("[data-scrim]") as HTMLElement);
    expect(sheet.open).toBe(false);
    fireEvent.keyDown(sheet, { key: "Escape" });
    fireEvent.keyDown(sheet, { key: "Enter" });
    expect(sheet.open).toBe(false);
    // A tap on the sheet's own words leaves it open.
    sheet.open = true;
    fireEvent.click(within(sheet).getByRole("heading", { name: "Nomor penting" }));
    expect(sheet.open).toBe(true);
  });

  test("a public page keeps its link to Nomor penting, and no sheet", async () => {
    renderPage(
      <Page texts={ALL_TEXTS}>
        <p>Isi</p>
      </Page>,
    );
    await screen.findByRole("banner");
    expect(header().getByRole("link", { name: "112 Nomor penting" }).getAttribute("href")).toBe("/numbers");
    expect(screen.getByRole("banner").querySelector("details")).toBeNull();
  });
});

describe("Sigap beside the conversation", () => {
  const lifeLine = { kind: "lifeLine", copyKey: "notice.lifeLine", params: {}, retryAt: null } as const;
  const resumed = { ...lifeLine, kind: "resumed", copyKey: "notice.resumed" } as const;
  const danger = { ...lifeLine, kind: "danger", copyKey: "chronology.landslide.step5.danger" } as const;
  const victims: DraftBody["noted"][number] = {
    fieldId: "victims",
    state: "value",
    value: { kind: "options", optionIds: ["yes"], otherText: null },
    origin: "tappedOption",
  };
  const told = SAMPLE_DRAFTS.choice.transcript.concat({
    speaker: "reporter",
    textMasked: "Ada yang terjebak",
    at: SAMPLE_DRAFTS.choice.keptUntil,
  });

  test.each([
    ["the first card, before anything is told", { transcript: [], notices: [lifeLine] }, false],
    ["a life at risk told", { transcript: told, notices: [lifeLine] }, true],
    ["a danger the steps found", { transcript: told, notices: [danger] }, true],
    ["a report opened again", { transcript: told, notices: [lifeLine, resumed] }, false],
    ["the summary", { transcript: told, notices: [lifeLine], card: SAMPLE_DRAFTS.summary.card }, false],
    [
      "the summary of a report with victims",
      { transcript: told, noted: [victims], card: SAMPLE_DRAFTS.summary.card },
      true,
    ],
  ])("is sorry only for a danger told: %s", async (_when, over, sorry) => {
    renderPage(<DraftAside draft={{ ...SAMPLE_DRAFTS.choice, ...over }} />);
    await screen.findByRole("link", { name: "Telepon 112" });
    expect(screen.queryByText("Turut prihatin") !== null).toBe(sorry);
  });

  test("the words that work in the box come into sight when opened, above the 112 line", async () => {
    renderPage(<DraftAside draft={SAMPLE_DRAFTS.choice} />);
    const part = (await screen.findByText("Kata yang bisa Anda ketik")).closest("details") as HTMLDetailsElement;
    const seen = vi.spyOn(part, "scrollIntoView").mockImplementation(() => {});
    part.open = true;
    fireEvent(part, new Event("toggle"));
    expect(seen).toHaveBeenCalledTimes(1);
  });
});

// The step's words are one line with its name in bold.
const stepLine = () =>
  [...document.querySelectorAll("p")]
    .map((line) => line.textContent)
    .find((line) => /^Langkah \d dari/.test(line ?? ""));

describe("one progress language", () => {
  test("a report tells its step of six above the conversation and beside it, with 112 beside it", async () => {
    renderPage(<DraftScreen page={page({ ...SAMPLE_DRAFTS.placeSearch, notices: [] })} acted={null} />);
    const steps = within(await screen.findByRole("list", { name: "Langkah melapor" }));
    expect(stepLine()).toBe("Langkah 2 dari 6: Cari lokasi");
    expect(screen.getByText("Laporan Anda tersimpan di sini. Bila nyawa terancam, telepon 112 dulu.")).toBeTruthy();
    expect(steps.getAllByRole("listitem")).toHaveLength(6);
    expect(steps.getByText("Cari lokasi").closest("li")?.getAttribute("aria-current")).toBe("step");
    expect(screen.queryByText(/% lengkap/)).toBeNull();
  });

  test("an emergency counts its own five; news counts none and names its report", async () => {
    const emergency = {
      ...SAMPLE_DRAFTS.choice,
      flow: "emergency" as const,
      step: { key: "hazard" as const, n: 3, total: 5 },
    };
    const view = renderPage(<DraftScreen page={page(emergency)} acted={null} />);
    await screen.findByRole("main");
    expect(stepLine()).toBe("Langkah 3 dari 5: Kejadian");
    // It keeps the name its start gave it.
    expect(screen.getByRole("heading", { level: 1, name: "Lapor darurat" })).toBeTruthy();
    view.unmount();
    const news = { ...SAMPLE_DRAFTS.numberForm, flow: "news" as const, step: null, followUpOf: "LA-231126-01" };
    renderPage(<DraftScreen page={page(news)} acted={null} />);
    expect((await screen.findAllByText(/LA-231126-01/)).length).toBeGreaterThan(0);
    expect(stepLine()).toBeUndefined();
  });
});

describe("Enter in the message box", () => {
  const key = (over: Partial<Parameters<typeof sendsOnEnter>[0]> = {}) => ({
    key: "Enter",
    shiftKey: false,
    isComposing: false,
    keyCode: 13,
    ...over,
  });
  test("sends on a fine pointer, never with Shift, mid-composition or on touch", () => {
    expect(sendsOnEnter(key(), true)).toBe(true);
    expect(sendsOnEnter(key({ shiftKey: true }), true)).toBe(false);
    expect(sendsOnEnter(key({ isComposing: true }), true)).toBe(false);
    expect(sendsOnEnter(key({ keyCode: 229 }), true)).toBe(false);
    expect(sendsOnEnter(key({ key: "a" }), true)).toBe(false);
    expect(sendsOnEnter(key(), false)).toBe(false);
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("pointer: fine") }));
    expect(hasFinePointer()).toBe(true);
    vi.stubGlobal("matchMedia", undefined);
    expect(hasFinePointer()).toBe(false);
    vi.unstubAllGlobals();
  });

  test("Enter on a desktop sends the message by its button, once; on touch it adds a line", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("pointer: fine") }));
    renderPage(<DraftScreen page={page(SAMPLE_DRAFTS.placeSearch)} acted={null} />, { action: never });
    const box = (await screen.findByRole("textbox", { name: "Pesan" })) as HTMLTextAreaElement;
    const sent = vi.fn((event: SubmitEvent) => event.preventDefault());
    box.form?.addEventListener("submit", sent);
    fireEvent.keyDown(box, { key: "Enter" });
    expect(sent).toHaveBeenCalledTimes(1);
    const submitted = sent.mock.calls[0]?.[0] as SubmitEvent;
    expect(submitted.submitter?.getAttribute("value")).toBe("message");
    fireEvent.keyDown(box, { key: "Enter", shiftKey: true });
    expect(sent).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  test("while the chat waits out its limit Enter sends nothing", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("pointer: fine") }));
    const limit = {
      error: { code: "limit.message.minute", copyKey: "limit.message.minute", params: { limit: 20 } },
      fields: [],
      retryAt: { utc: new Date(Date.now() + 60_000).toISOString(), zone: "WIB" as const },
      draft: null,
    } as ErrorEnvelope;
    renderPage(<DraftScreen page={{ ...page(SAMPLE_DRAFTS.placeSearch), envelope: limit }} acted={null} />, {
      action: never,
    });
    const box = (await screen.findByRole("textbox", { name: "Pesan" })) as HTMLTextAreaElement;
    const sent = vi.fn((event: SubmitEvent) => event.preventDefault());
    box.form?.addEventListener("submit", sent);
    fireEvent.keyDown(box, { key: "Enter" });
    expect(sent).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

describe("the ticket card's stages", () => {
  test("the last stage reached is the current one; none ahead of it looks reached", async () => {
    const view = renderPage(
      <StageStepper
        label="Status"
        stages={[
          { status: "new", reached: true },
          { status: "seen", reached: true },
          { status: "in_handling", reached: false },
        ]}
      />,
    );
    await screen.findByRole("list", { name: "Status" });
    const marks = [...view.container.querySelectorAll("li > span:first-child")].map((mark) => mark.className);
    // Reached before: filled and ticked; the last reached: ringed; ahead: empty and waiting.
    expect(marks[0]).toContain("bg-primary");
    expect(marks[1]).toContain("border-primary");
    expect(marks[1]).not.toContain("bg-primary");
    expect(marks[2]).toContain("text-muted");
    expect(marks[2]).not.toContain("bg-primary");
  });
});

describe("Tambah kabar", () => {
  const opened = (openDraft: object | null) =>
    ({ ...OWN_REPORT, followUp: { ...OWN_REPORT.followUp, openDraft } }) as typeof OWN_REPORT;
  const at = { utc: "2026-11-23T03:04:00.000Z", zone: "WIB" as const };
  const draw = (report: typeof OWN_REPORT) =>
    renderPage(<OwnReportScreen report={report} origin="https://x" />, {
      path: "/reports/LA-231126-01",
      action: never,
    });

  test("this report's own news open: it goes on with it", async () => {
    draw(opened({ draftId: "d-1", kind: "news", followUpOf: "LA-231126-01", lastActedAt: at }));
    expect((await screen.findByRole("link", { name: "Lanjutkan kabar" })).getAttribute("href")).toBe("/report/d-1");
  });

  test("another draft open: the button says why, names the draft, and leads to it; a tap moves to the reason", async () => {
    draw(opened({ draftId: "d-2", kind: "news", followUpOf: "LA-221126-09", lastActedAt: at }));
    const button = await screen.findByRole("button", { name: "Tambah kabar" });
    expect(button.getAttribute("aria-disabled")).toBe("true");
    const reason = document.getElementById(button.getAttribute("aria-describedby") as string) as HTMLElement;
    expect(reason.textContent).toContain("kabar untuk LA-221126-09 dari nomor 0800****0001");
    expect(reason.textContent).toContain("10.04 WIB");
    fireEvent.click(button);
    expect(document.activeElement).toBe(reason);
    expect(screen.getByRole("link", { name: "Buka laporan yang belum selesai" }).getAttribute("href")).toBe(
      "/report/d-2",
    );
  });

  test("a report draft of a number since removed is named without its number", async () => {
    draw({ ...opened({ draftId: "d-3", kind: "report", followUpOf: null, lastActedAt: at }), maskedNumber: null });
    const reason = await screen.findByText(/laporan bencana dari nomor ,/);
    expect(reason).toBeTruthy();
  });

  test("no draft open: news starts as before", async () => {
    draw(opened(null));
    expect((await screen.findByRole("button", { name: "Tambah kabar" })).getAttribute("aria-disabled")).toBeNull();
    expect(SAMPLE_ME.knownReporters[0]?.openDraft?.kind).toBe("report");
  });
});
