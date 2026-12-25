import { fireEvent, screen, waitFor } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { createRoutesStub, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { envelope } from "../../../src/api/envelope";
import { TextContext } from "../../lib/text";
import { renderPage, text } from "../../testing/render";
import { FileRefused, FileWords, useReportFiles } from "./ReportFile";

const PATH = "/reports/LA-231126-01";
const REFUSED = "Dokumen belum bisa diunduh.";

function Page() {
  const files = useReportFiles();
  return (
    <>
      {["pdf", "docx"].map((format) => (
        <a key={format} href={`${PATH}/v1.${format}`} {...files.button(format)}>
          <FileWords busy={files.busy(format)}>{format}</FileWords>
        </a>
      ))}
      <form method="post" action="/desk/LA-231126-01/documents">
        <input type="hidden" name="version" value="2" />
        <button type="submit" name="format" value="docx" {...files.button("posted")}>
          <FileWords busy={files.busy("posted")}>posted</FileWords>
        </button>
      </form>
      {files.refused ? <FileRefused id="files" refused={files.refused} words={REFUSED} /> : null}
      <p data-testid="search">{useLocation().search}</p>
    </>
  );
}

// What the service answers a press with, one after another; a function is asked, anything thrown is a line that dropped.
const answers: (() => Response | Promise<Response>)[] = [];
const asked = vi.fn(async (_address: string, _init?: RequestInit) => (answers.shift() as () => Response)());

const file = () =>
  new Response("isi", {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": 'attachment; filename="Laporan LA-231126-01 versi 1.pdf"',
    },
  });
// A page the service led the fetch on to.
const led = (status: number) => {
  const response = new Response("<html>", { status });
  Object.defineProperties(response, {
    redirected: { value: true },
    url: { value: `http://localhost${PATH}?refused=document` },
  });
  return response;
};

// What the browser was handed to save, by name.
const saved: { name: string; href: string }[] = [];
const made = vi.fn((_file: File) => "blob:file");
const revoked = vi.fn();

beforeEach(() => {
  answers.length = 0;
  saved.length = 0;
  vi.clearAllMocks();
  vi.stubGlobal("fetch", asked);
  Object.assign(URL, { createObjectURL: made, revokeObjectURL: revoked });
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    saved.push({ name: this.download, href: this.href });
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const draw = () => renderPage(<Page />, { path: PATH });
const press = async (name: string) => fireEvent.click(await screen.findByRole("link", { name }));

describe("a report's file, fetched by its button", () => {
  test("the press says it is on its way, a second one asks nothing more, and the file is saved under its name", async () => {
    let come: (response: Response) => void = () => {};
    answers.push(() => new Promise((resolve) => (come = resolve)));
    draw();
    // The page itself goes nowhere.
    const link = await screen.findByRole("link", { name: "pdf" });
    expect(fireEvent.click(link)).toBe(false);
    // The words before stay in their room, unseen and unread, so nothing beside the button moves.
    expect(link.textContent).toBe("pdfMemuat...");
    expect(screen.getByRole("link", { name: "Memuat..." })).toBe(link);
    expect(screen.getByText("pdf").className).toContain("invisible");
    expect(link.getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByRole("link", { name: "docx" })).toBeTruthy();
    expect(fireEvent.click(link)).toBe(false);
    expect(asked).toHaveBeenCalledTimes(1);
    expect(asked.mock.calls[0]).toEqual([
      `http://localhost:3000${PATH}/v1.pdf`,
      { headers: { "x-respon-client": "1" } },
    ]);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    come(file());
    await waitFor(() => expect(screen.getByRole("link", { name: "pdf" })).toBe(link));
    expect(link.getAttribute("aria-disabled")).toBeNull();
    expect(saved).toEqual([{ name: "Laporan LA-231126-01 versi 1.pdf", href: "blob:file" }]);
    expect(made.mock.calls[0]?.[0]).toMatchObject({ type: "application/pdf", size: 3 });
    expect(screen.queryByRole("alert")).toBeNull();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(revoked).toHaveBeenCalledWith("blob:file");
  });

  test("a form's button posts its form, as the desk's downloads are", async () => {
    answers.push(file);
    draw();
    expect(fireEvent.click(await screen.findByRole("button", { name: "posted" }))).toBe(false);
    await waitFor(() => expect(saved).toHaveLength(1));
    const [address, init] = asked.mock.calls[0] ?? [];
    expect([address, init?.method]).toEqual(["http://localhost:3000/desk/LA-231126-01/documents", "POST"]);
    expect(Object.fromEntries(init?.body as FormData)).toEqual({ version: "2", format: "docx" });
  });

  test("a browser that knows no button in a form's data sends its value all the same", async () => {
    const Known = FormData;
    // As in Safari before 16.4: the second argument is passed over.
    vi.stubGlobal("FormData", function (this: unknown, form?: HTMLFormElement) {
      return new Known(form);
    });
    answers.push(file);
    draw();
    fireEvent.click(await screen.findByRole("button", { name: "posted" }));
    await waitFor(() => expect(saved).toHaveLength(1));
    const [, init] = asked.mock.calls[0] ?? [];
    expect(Object.fromEntries(init?.body as FormData)).toEqual({ version: "2", format: "docx" });
  });

  test.each([
    ["the line drops", () => Promise.reject(new TypeError("Failed to fetch"))],
    ["the service fails", () => new Response(null, { status: 503 })],
    ["the page it leads to fails", () => led(502)],
    ["a page comes in place of a file", () => new Response("<html>")],
  ])("when %s it is said beside the buttons, the page stays, and the next press fetches again", async (_, answer) => {
    const shown = vi.fn();
    Object.assign(HTMLElement.prototype, { scrollIntoView: shown });
    answers.push(answer, answer, file);
    draw();
    await press("pdf");
    expect((await screen.findByRole("alert")).textContent).toBe(REFUSED);
    expect(shown).toHaveBeenCalledWith({ block: "nearest" });
    expect(screen.getByRole("link", { name: "pdf" })).toBeTruthy();
    // Both files refused are told once.
    await press("docx");
    await waitFor(() => expect(screen.getByRole("link", { name: "docx" })).toBeTruthy());
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(screen.getByTestId("search").textContent).toBe("");
    expect(saved).toEqual([]);
    await press("pdf");
    await waitFor(() => expect(saved).toHaveLength(1));
    Reflect.deleteProperty(HTMLElement.prototype, "scrollIntoView");
  });

  test("a limit reached is told in its own words, and a file that comes takes the line away", async () => {
    const limit = envelope("limit.document.hour", {
      params: { limit: 120 },
      retryAt: { utc: new Date(Date.now() + 60_000).toISOString(), zone: "WIB" },
    });
    answers.push(() => Response.json(limit, { status: 429 }), file);
    draw();
    await press("pdf");
    expect((await screen.findByRole("alert")).textContent).toMatch(
      /^Batas unduhan tercapai: paling banyak 120 dokumen/,
    );
    expect(screen.getByTestId("search").textContent).toBe("");
    await press("docx");
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("what kept one file is still told when another, asked for right after, has come", async () => {
    const [lost, came] = [Promise.withResolvers<Response>(), Promise.withResolvers<Response>()];
    answers.push(
      () => lost.promise,
      () => came.promise,
    );
    draw();
    await press("pdf");
    await press("docx");
    lost.reject(new TypeError("dropped"));
    expect((await screen.findByRole("alert")).textContent).toBe(REFUSED);
    came.resolve(file());
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(screen.getByRole("alert").textContent).toBe(REFUSED);
  });

  test("no answer at all is told after half a minute", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    answers.push(() => new Promise(() => undefined));
    draw();
    await press("pdf");
    await vi.advanceTimersByTimeAsync(30_000);
    expect((await screen.findByRole("alert")).textContent).toBe(REFUSED);
  });

  test("a refusal that leads to a page of ours is shown as that page", async () => {
    answers.push(() => led(200));
    draw();
    await press("pdf");
    await waitFor(() => expect(screen.getByTestId("search").textContent).toBe("?refused=document"));
    expect(screen.getByRole("link", { name: "pdf" }).getAttribute("aria-disabled")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("a file that comes once its page was left does nothing", async () => {
    let come: (response: Response) => void = () => {};
    answers.push(() => new Promise((resolve) => (come = resolve)));
    const view = draw();
    await press("pdf");
    view.unmount();
    come(file());
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(saved).toEqual([]);
  });

  test("with no script the link and the form are the browser's own", () => {
    const Stub = createRoutesStub([{ path: "/", Component: Page }]);
    const html = renderToString(
      <TextContext.Provider value={text}>
        <Stub />
      </TextContext.Provider>,
    );
    expect(html).toContain(`<a href="${PATH}/v1.pdf">`);
    expect(html).not.toContain("target=");
  });
});

describe("in the iOS app, whose web view saves no file", () => {
  const share = vi.fn<(sheet: ShareData) => Promise<void>>();
  const phone = (canShare?: () => boolean) => {
    vi.stubGlobal("Capacitor", { isNativePlatform: () => true });
    vi.stubGlobal("navigator", { ...navigator, canShare, share });
  };
  const named = (name: string) => Object.assign(new Error(name), { name });

  test("the phone's own sheet offers it, and closing the sheet is no failure", async () => {
    phone(() => true);
    share.mockResolvedValueOnce(undefined).mockRejectedValueOnce(named("AbortError"));
    answers.push(file, file);
    draw();
    for (const times of [1, 2]) {
      await press("pdf");
      await waitFor(() => expect(share).toHaveBeenCalledTimes(times));
      await screen.findByRole("link", { name: "pdf" });
    }
    expect(share.mock.calls[0]?.[0].files?.[0]?.name).toBe("Laporan LA-231126-01 versi 1.pdf");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(saved).toEqual([]);
  });

  test("a file that came too late for the sheet is told, and the next press offers it at once", async () => {
    phone(() => true);
    share.mockRejectedValueOnce(named("NotAllowedError")).mockResolvedValueOnce(undefined);
    answers.push(file);
    draw();
    await press("pdf");
    await screen.findByRole("alert");
    await press("pdf");
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect([share.mock.calls.length, asked.mock.calls.length]).toEqual([2, 1]);
  });

  test.each([
    ["takes no files", () => false],
    ["has no sheet", undefined],
  ])("a phone that %s says so", async (_, canShare) => {
    phone(canShare);
    answers.push(file);
    draw();
    await press("pdf");
    expect((await screen.findByRole("alert")).textContent).toBe(REFUSED);
    expect(share).not.toHaveBeenCalled();
  });
});
