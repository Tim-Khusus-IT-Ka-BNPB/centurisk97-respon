import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { keepUpload, openUpload } from "../../../lib/videoResume";
import { renderPage, text } from "../../../testing/render";
import { browserSeconds, VideoUpload } from "./VideoUpload";

const DRAFT = "11111111-1111-4111-8111-111111111111";
const ID = "22222222-2222-4222-8222-222222222222";
const OTHER = "33333333-3333-4333-8333-333333333333";
const BASE = `/api/drafts/${DRAFT}/videos`;
const PART = 4;
const KEPT = [{ id: ID, seconds: 13, container: "mp4" }];
const progress = (received: number[]) => ({ id: ID, parts: 2, partBytes: PART, received });

type Answer = { status: number; body?: unknown } | "drop" | "hang" | Promise<Response>;
const calls: string[] = [];
// Answers by method and path; a list of answers is used in turn, its last one kept.
function answer(routes: Record<string, Answer | Answer[]>) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const key = `${init?.method ?? "GET"} ${url}`;
      calls.push(key);
      const found = routes[key];
      const next = Array.isArray(found) ? (found.length > 1 ? found.shift() : found[0]) : found;
      if (next === undefined) return new Response("{}", { status: 404 });
      if (next === "drop") throw new TypeError("network lost");
      if (next === "hang")
        return new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new DOMException("stopped", "AbortError")));
        });
      if (next instanceof Promise) return next;
      return new Response(next.body === undefined ? null : JSON.stringify(next.body), { status: next.status });
    }),
  );
}

const draw = () =>
  renderPage(
    <VideoUpload base={`/drafts/${DRAFT}/videos`} resumeKey={DRAFT} readSeconds={async () => 12.5} retryMs={0} />,
    { path: "/report/d" },
  );
// The picker shows once the kept videos are read; a busy machine may take a moment.
const pick = async (bytes = 6) =>
  fireEvent.change(await screen.findByLabelText("Rekam video", {}, { timeout: 5000 }), {
    target: { files: [new File([new Uint8Array(bytes)], "kejadian.mp4", { type: "video/mp4" })] },
  });
const GONE = {
  status: 404,
  body: { error: { code: "draft.notFound", copyKey: "error.draft.notFound", params: {} }, fields: [] },
};
const invalid = (copyKey: string) => ({
  status: 422,
  body: {
    error: { code: "request.invalidFields", copyKey: "error.request.invalidFields", params: {} },
    fields: [{ fieldId: "video", copyKey, params: {} }],
  },
});

afterEach(() => {
  calls.length = 0;
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("a video of the scene", () => {
  test("sent part by part with its length, made whole, kept and taken back", async () => {
    answer({
      [`GET ${BASE}`]: { status: 200, body: [] },
      [`POST ${BASE}`]: { status: 200, body: progress([]) },
      [`PUT ${BASE}/${ID}/parts/0`]: { status: 200, body: progress([0]) },
      [`PUT ${BASE}/${ID}/parts/1`]: { status: 200, body: progress([0, 1]) },
      [`POST ${BASE}/${ID}/complete`]: { status: 200, body: KEPT },
      [`DELETE ${BASE}/${ID}`]: { status: 200, body: [] },
    });
    draw();
    await waitFor(() => expect(calls).toContain(`GET ${BASE}`));
    // The picker closed with nothing picked: nothing is sent.
    fireEvent.change(screen.getByLabelText("Rekam video"), { target: { files: [] } });
    await pick();
    expect(await screen.findByText("Video 1, 13 detik")).toBeTruthy();
    expect(calls).toEqual([
      `GET ${BASE}`,
      `POST ${BASE}`,
      `PUT ${BASE}/${ID}/parts/0`,
      `PUT ${BASE}/${ID}/parts/1`,
      `POST ${BASE}/${ID}/complete`,
    ]);
    const title = screen.getByRole("heading", { name: "Video kejadian" });
    const remove = screen.getByRole("button", { name: "Hapus" });
    remove.focus();
    fireEvent.click(remove);
    // The press shows at once; the row takes its button with it, and the focus stays in this part.
    expect(remove.textContent).toBe("Menghapus...");
    await waitFor(() => expect(screen.queryByText("Video 1, 13 detik")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(title));
  });

  test("the camera gives way to the count of parts, and the focus stays in this part", async () => {
    answer({ [`GET ${BASE}`]: { status: 200, body: [] }, [`POST ${BASE}`]: invalid("fieldError.video.tooBig") });
    draw();
    const camera = await screen.findByLabelText("Rekam video", {}, { timeout: 5000 });
    // The hidden field's button wears the ring, and comes into sight whole.
    const button = camera.closest("label") as HTMLElement;
    const scrolled = vi.spyOn(button, "scrollIntoView");
    camera.focus();
    expect(scrolled).toHaveBeenCalledWith({ block: "nearest" });
    expect(button.className).toContain("has-focus-visible:outline-2");
    await pick();
    await screen.findByText("Mengirim video, bagian 0 dari 1...");
    const title = screen.getByRole("heading", { name: "Video kejadian" });
    await waitFor(() => expect(document.activeElement).toBe(title));
  });

  test("a video that has arrived is told to the page around it, and so is one taken off", async () => {
    const changed = vi.fn();
    answer({
      [`GET ${BASE}`]: { status: 200, body: [] },
      [`POST ${BASE}`]: { status: 200, body: progress([]) },
      [`PUT ${BASE}/${ID}/parts/0`]: { status: 200, body: progress([0]) },
      [`PUT ${BASE}/${ID}/parts/1`]: { status: 200, body: progress([0, 1]) },
      [`POST ${BASE}/${ID}/complete`]: { status: 200, body: KEPT },
      [`DELETE ${BASE}/${ID}`]: { status: 200, body: [] },
    });
    renderPage(
      <VideoUpload
        base={`/drafts/${DRAFT}/videos`}
        resumeKey={DRAFT}
        readSeconds={async () => 12.5}
        retryMs={0}
        onChange={changed}
      />,
      { path: "/report/d" },
    );
    await screen.findByLabelText("Rekam video");
    expect(changed).not.toHaveBeenCalled();
    await pick();
    await waitFor(() => expect(changed).toHaveBeenCalledTimes(1));
    fireEvent.click(await screen.findByRole("button", { name: "Hapus" }));
    await waitFor(() => expect(changed).toHaveBeenCalledTimes(2));
  });

  test("Batal stops the send at once and gives up what was sent; the camera is back", async () => {
    const sending = vi.fn();
    const routes: Record<string, Answer | Answer[]> = {
      [`GET ${BASE}`]: { status: 200, body: [] },
      [`POST ${BASE}`]: { status: 200, body: progress([]) },
      [`PUT ${BASE}/${ID}/parts/0`]: { status: 200, body: progress([0]) },
      [`PUT ${BASE}/${ID}/parts/1`]: "hang",
      [`DELETE ${BASE}/${ID}`]: { status: 200, body: [] },
    };
    answer(routes);
    renderPage(
      <VideoUpload
        base={`/drafts/${DRAFT}/videos`}
        resumeKey={DRAFT}
        readSeconds={async () => 12.5}
        retryMs={0}
        onSending={sending}
      />,
      { path: "/report/d" },
    );
    await pick();
    await screen.findByText("Mengirim video, bagian 1 dari 2...");
    expect(sending.mock.calls).toEqual([[true]]);
    fireEvent.click(screen.getByRole("button", { name: "Batal" }));
    expect(screen.queryByText(/^Mengirim video/)).toBeNull();
    expect(screen.getByLabelText("Rekam video")).toBeTruthy();
    expect(sending.mock.calls).toEqual([[true], [false]]);
    await waitFor(() => expect(calls).toContain(`DELETE ${BASE}/${ID}`));
    expect(calls).not.toContain(`POST ${BASE}/${ID}/complete`);
    expect(openUpload(DRAFT)).toBeNull();
  });

  test("Batal told with no signal is told again before the next video, which the service would not take beside it", async () => {
    const routes: Record<string, Answer | Answer[]> = {
      [`GET ${BASE}`]: { status: 200, body: [] },
      [`POST ${BASE}`]: { status: 200, body: progress([]) },
      [`PUT ${BASE}/${ID}/parts/0`]: "hang",
      [`DELETE ${BASE}/${ID}`]: ["drop", { status: 200, body: [] }],
    };
    answer(routes);
    draw();
    await pick();
    await screen.findByText("Mengirim video, bagian 0 dari 2...");
    fireEvent.click(screen.getByRole("button", { name: "Batal" }));
    await waitFor(() => expect(calls).toContain(`DELETE ${BASE}/${ID}`));
    calls.length = 0;
    await pick();
    await waitFor(() => expect(calls).toContain(`POST ${BASE}`));
    expect(calls.slice(0, 2)).toEqual([`DELETE ${BASE}/${ID}`, `POST ${BASE}`]);
    // Once told it is told no more.
    fireEvent.click(await screen.findByRole("button", { name: "Batal" }));
    await waitFor(() => expect(calls.filter((one) => one.startsWith("DELETE"))).toHaveLength(2));
  });

  test.each([
    ["before the service has answered", false],
    ["of one a reload cut off", true],
  ])("Batal %s: what it opened is given up once known, and nothing is sent", async (_when, before) => {
    if (before) keepUpload(DRAFT, { id: ID, size: 6, modified: 5 });
    let come: (response: Response) => void = () => {};
    const slow = new Promise<Response>((resolve) => {
      come = resolve;
    });
    answer({ [`GET ${BASE}`]: { status: 200, body: [] }, [`DELETE ${BASE}/${ID}`]: { status: 200, body: [] } });
    const plain = globalThis.fetch;
    const held = before ? `GET ${BASE}/${ID}` : `POST ${BASE}`;
    vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
      const key = `${init?.method ?? "GET"} ${url}`;
      if (key !== held) return plain(url, init);
      calls.push(key);
      return slow;
    });
    draw();
    if (before) await screen.findByText(/^Video sebelumnya belum selesai terkirim/);
    fireEvent.change(await screen.findByLabelText("Rekam video", {}, { timeout: 5000 }), {
      target: { files: [new File([new Uint8Array(6)], "kejadian.mp4", { type: "video/mp4", lastModified: 5 })] },
    });
    await waitFor(() => expect(calls).toContain(held));
    fireEvent.click(screen.getByRole("button", { name: "Batal" }));
    expect(screen.queryByText(/^Mengirim video/)).toBeNull();
    await act(async () => come(Response.json(progress([]))));
    await waitFor(() => expect(calls).toContain(`DELETE ${BASE}/${ID}`));
    expect(calls.some((call) => call.startsWith("PUT"))).toBe(false);
    expect(screen.queryByText(/^Mengirim video/)).toBeNull();
  });

  test("Batal after the signal broke, or while it is asked what landed, gives the video up", async () => {
    answer({
      [`GET ${BASE}`]: { status: 200, body: [] },
      [`POST ${BASE}`]: { status: 200, body: progress([]) },
      [`PUT ${BASE}/${ID}/parts/0`]: "drop",
      [`GET ${BASE}/${ID}`]: [{ status: 200, body: progress([]) }, "hang"],
      [`DELETE ${BASE}/${ID}`]: { status: 200, body: [] },
    });
    draw();
    await pick();
    await screen.findByText("Sinyal putus. 0 dari 2 bagian sudah sampai.");
    fireEvent.click(screen.getByRole("button", { name: "Batal" }));
    expect(screen.queryByText(/^Sinyal putus/)).toBeNull();
    await waitFor(() => expect(calls).toContain(`DELETE ${BASE}/${ID}`));
    // Sent again and broken again, it is asked what landed: Batal then stands too.
    await pick();
    await waitFor(() => expect(calls.filter((call) => call === `GET ${BASE}/${ID}`)).toHaveLength(2));
    fireEvent.click(screen.getByRole("button", { name: "Batal" }));
    await waitFor(() => expect(calls.filter((call) => call === `DELETE ${BASE}/${ID}`)).toHaveLength(2));
    expect(screen.getByLabelText("Rekam video")).toBeTruthy();
  });

  test.each([
    ["to a video it does not take", "POST"],
    ["to what landed before the line broke", "GET"],
    ["to what landed, asked for again", "resume"],
  ])("an answer that comes after Batal, %s, says nothing any more", async (_what, late) => {
    let come: (response: Response) => void = () => {};
    const slow = new Promise<Response>((resolve) => {
      come = resolve;
    });
    const landed = { status: 200, body: progress([]) };
    answer({
      [`GET ${BASE}`]: { status: 200, body: [] },
      [`POST ${BASE}`]: late === "POST" ? slow : landed,
      [`PUT ${BASE}/${ID}/parts/0`]: "drop",
      [`GET ${BASE}/${ID}`]: late === "GET" ? slow : [landed, slow],
      [`DELETE ${BASE}/${ID}`]: { status: 200, body: [] },
    });
    draw();
    await pick();
    if (late === "resume") fireEvent.click(await screen.findByRole("button", { name: "Lanjutkan mengirim" }));
    const asked = late === "POST" ? `POST ${BASE}` : `GET ${BASE}/${ID}`;
    await waitFor(() => expect(calls.filter((call) => call === asked)).toHaveLength(late === "resume" ? 2 : 1));
    fireEvent.click(screen.getByRole("button", { name: "Batal" }));
    await act(async () => come(late === "POST" ? Response.json({}, { status: 503 }) : Response.json(progress([]))));
    expect(screen.queryByText(/^Mengirim video|^Sinyal putus|^Video belum/)).toBeNull();
    expect(screen.getByLabelText("Rekam video")).toBeTruthy();
    expect(calls.at(-1)).toBe(late === "POST" ? asked : `DELETE ${BASE}/${ID}`);
  });

  test("with every part up there is nothing left to stop", async () => {
    answer({
      [`GET ${BASE}`]: { status: 200, body: [] },
      [`POST ${BASE}`]: { status: 200, body: progress([0, 1]) },
      [`POST ${BASE}/${ID}/complete`]: "hang",
    });
    draw();
    await pick();
    await screen.findByText("Mengirim video, bagian 2 dari 2...");
    expect(screen.queryByRole("button", { name: "Batal" })).toBeNull();
  });

  test("a video not taken back says so under itself; one gone though its answer was lost goes from the list", async () => {
    const two = [...KEPT, { id: OTHER, seconds: 5, container: "mp4" }];
    answer({
      [`GET ${BASE}`]: [{ status: 200, body: two }, "drop", { status: 200, body: KEPT }],
      [`DELETE ${BASE}/${OTHER}`]: "drop",
    });
    draw();
    const row = (await screen.findByText("Video 2, 5 detik")).closest("li") as HTMLElement;
    fireEvent.click(within(row).getByRole("button", { name: "Hapus" }));
    expect((await within(row).findByRole("alert")).textContent).toBe(
      "Video 2 belum terhapus. Periksa sambungan internet, lalu coba lagi.",
    );
    fireEvent.click(within(row).getByRole("button", { name: "Hapus" }));
    expect(screen.queryByRole("alert")).toBeNull();
    await waitFor(() => expect(screen.queryByText("Video 2, 5 detik")).toBeNull());
    expect(screen.getByText("Video 1, 13 detik")).toBeTruthy();
  });

  test("a removal that gets no answer is given up after a while, and can be pressed again", async () => {
    answer({ [`GET ${BASE}`]: { status: 200, body: KEPT }, [`DELETE ${BASE}/${ID}`]: "hang" });
    draw();
    const remove = await screen.findByRole("button", { name: "Hapus" });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    fireEvent.click(remove);
    expect(remove.textContent).toBe("Menghapus...");
    await act(() => vi.advanceTimersByTimeAsync(15_000));
    vi.useRealTimers();
    expect(screen.getByRole("alert").textContent).toMatch(/^Video 1 belum terhapus/);
    expect(remove.textContent).toBe("Hapus");
  });

  test("a line that breaks after three tries says how much landed; Lanjutkan sends only the rest", async () => {
    answer({
      [`GET ${BASE}`]: { status: 200, body: [] },
      [`POST ${BASE}`]: { status: 200, body: progress([]) },
      [`PUT ${BASE}/${ID}/parts/0`]: { status: 200, body: progress([0]) },
      [`PUT ${BASE}/${ID}/parts/1`]: [
        "drop",
        { status: 503, body: {} },
        "drop",
        { status: 200, body: progress([0, 1]) },
      ],
      [`GET ${BASE}/${ID}`]: { status: 200, body: progress([0]) },
      [`POST ${BASE}/${ID}/complete`]: { status: 200, body: KEPT },
    });
    draw();
    await waitFor(() => expect(calls).toContain(`GET ${BASE}`));
    await pick();
    expect(await screen.findByText("Sinyal putus. 1 dari 2 bagian sudah sampai.")).toBeTruthy();
    expect(calls.filter((call) => call.endsWith("/parts/1"))).toHaveLength(3);
    fireEvent.click(screen.getByRole("button", { name: "Lanjutkan mengirim" }));
    // The press shows at once, before the service has said what it holds.
    expect(screen.getByText("Mengirim video, bagian 1 dari 2...")).toBeTruthy();
    expect(await screen.findByText("Video 1, 13 detik")).toBeTruthy();
    expect(calls.filter((call) => call.endsWith("/parts/0"))).toHaveLength(1);
  });

  test("a refusal is named: on the start, on a part, or on the whole; a dropped finish can be continued", async () => {
    answer({ [`GET ${BASE}`]: { status: 200, body: [] }, [`POST ${BASE}`]: invalid("fieldError.video.tooBig") });
    const view = draw();
    await waitFor(() => expect(calls).toContain(`GET ${BASE}`));
    await pick();
    expect(await screen.findByText(/^Video paling besar 30 MB/)).toBeTruthy();
    view.unmount();
    answer({
      [`GET ${BASE}`]: { status: 200, body: [] },
      [`POST ${BASE}`]: { status: 200, body: progress([]) },
      [`PUT ${BASE}/${ID}/parts/0`]: invalid("fieldError.video.partCut"),
    });
    const second = draw();
    await waitFor(() => expect(calls).toContain(`GET ${BASE}`));
    await pick();
    expect(await screen.findByText(/^Sebagian video terpotong/)).toBeTruthy();
    second.unmount();
    answer({
      [`GET ${BASE}`]: { status: 200, body: [] },
      [`POST ${BASE}`]: { status: 200, body: progress([0, 1]) },
      [`POST ${BASE}/${ID}/complete`]: ["drop", invalid("fieldError.video.notVideo")],
      [`GET ${BASE}/${ID}`]: [{ status: 200, body: progress([0, 1]) }, invalid("fieldError.video.partsMissing")],
    });
    const third = draw();
    await waitFor(() => expect(calls).toContain(`GET ${BASE}`));
    await pick();
    fireEvent.click(await screen.findByRole("button", { name: "Lanjutkan mengirim" }));
    expect(await screen.findByText("Berkas ini bukan video MP4, MOV, atau WebM.")).toBeTruthy();
    third.unmount();
    answer({ [`GET ${BASE}`]: "drop", [`POST ${BASE}`]: "drop" });
    const fourth = draw();
    await screen.findByLabelText("Rekam video");
    await pick();
    expect(await screen.findByText(/^Video belum terkirim/)).toBeTruthy();
    fourth.unmount();
    // One that names no part of it is told in its own words.
    const whole = invalid("");
    answer({
      [`GET ${BASE}`]: { status: 200, body: [] },
      [`POST ${BASE}`]: { ...whole, body: { ...whole.body, fields: [] } },
    });
    const fifth = draw();
    await waitFor(() => expect(calls).toContain(`GET ${BASE}`));
    await pick();
    expect(await screen.findByText(text("error.request.invalidFields"))).toBeTruthy();
    fifth.unmount();
    // Past the messages of an hour it says how many, and from when again.
    const limit = invalid("");
    const error = { code: "limit.message.hour", copyKey: "limit.message.hour", params: { limit: 150 } };
    const retryAt = { utc: new Date(Date.now() + 1_200_000).toISOString(), zone: "WIB" };
    answer({
      [`GET ${BASE}`]: { status: 200, body: [] },
      [`POST ${BASE}`]: { status: 429, body: { ...limit.body, error, fields: [], retryAt } },
    });
    draw();
    await waitFor(() => expect(calls).toContain(`GET ${BASE}`));
    await pick();
    expect(await screen.findByText(/paling banyak 150 pesan per jam.*WIB/)).toBeTruthy();
  });

  test("after a reload, the same file picked again goes on from the parts that landed; another starts over", async () => {
    keepUpload(DRAFT, { id: ID, size: 6, modified: 7 });
    answer({
      [`GET ${BASE}`]: { status: 200, body: [] },
      [`GET ${BASE}/${ID}`]: { status: 200, body: progress([0]) },
      [`PUT ${BASE}/${ID}/parts/1`]: { status: 200, body: progress([0, 1]) },
      [`POST ${BASE}/${ID}/complete`]: { status: 200, body: KEPT },
    });
    draw();
    expect(await screen.findByText(/^Video sebelumnya belum selesai terkirim/)).toBeTruthy();
    fireEvent.change(await screen.findByLabelText("Rekam video"), {
      target: { files: [new File([new Uint8Array(6)], "kejadian.mp4", { type: "video/mp4", lastModified: 7 })] },
    });
    expect(await screen.findByText("Video 1, 13 detik")).toBeTruthy();
    expect(calls).toEqual([
      `GET ${BASE}`,
      `GET ${BASE}/${ID}`,
      `PUT ${BASE}/${ID}/parts/1`,
      `POST ${BASE}/${ID}/complete`,
    ]);
    expect(openUpload(DRAFT)).toBeNull();
  });

  test("a cut-off upload the service no longer has, or another file, starts a new one", async () => {
    keepUpload(DRAFT, { id: ID, size: 6, modified: 7 });
    answer({
      [`GET ${BASE}`]: { status: 200, body: [] },
      [`GET ${BASE}/${ID}`]: { status: 404, body: {} },
      [`POST ${BASE}`]: { status: 200, body: progress([0, 1]) },
      [`POST ${BASE}/${ID}/complete`]: { status: 200, body: KEPT },
    });
    draw();
    await waitFor(() => expect(calls).toContain(`GET ${BASE}`));
    fireEvent.change(await screen.findByLabelText("Rekam video"), {
      target: { files: [new File([new Uint8Array(6)], "kejadian.mp4", { type: "video/mp4", lastModified: 7 })] },
    });
    expect(await screen.findByText("Video 1, 13 detik")).toBeTruthy();
    expect(calls).toContain(`POST ${BASE}`);
    keepUpload(DRAFT, { id: ID, size: 99, modified: 7 });
    calls.length = 0;
    await pick();
    await waitFor(() => expect(calls[0]).toBe(`POST ${BASE}`));
  });

  test("three kept: no more to record; a resume that cannot read the upload says so", async () => {
    answer({
      [`GET ${BASE}`]: { status: 200, body: [1, 2, 3].map((n) => ({ ...KEPT[0], id: `${ID.slice(0, -1)}${n}` })) },
    });
    const view = draw();
    expect(await screen.findByText("Video 3, 13 detik")).toBeTruthy();
    expect(screen.queryByLabelText("Rekam video")).toBeNull();
    // A take-back the service refuses leaves the list as it was, and says so.
    fireEvent.click(screen.getAllByRole("button", { name: "Hapus" })[0] as HTMLElement);
    expect((await screen.findByRole("alert")).textContent).toMatch(/^Video 1 belum terhapus/);
    expect(screen.getByText("Video 3, 13 detik")).toBeTruthy();
    view.unmount();
    answer({
      [`GET ${BASE}`]: { status: 200, body: [] },
      [`POST ${BASE}`]: { status: 200, body: progress([]) },
      [`PUT ${BASE}/${ID}/parts/0`]: "drop",
      [`GET ${BASE}/${ID}`]: ["drop", "drop", GONE],
    });
    draw();
    await waitFor(() => expect(calls).toContain(`GET ${BASE}`));
    await pick();
    fireEvent.click(await screen.findByRole("button", { name: "Lanjutkan mengirim" }));
    fireEvent.click(await screen.findByRole("button", { name: "Lanjutkan mengirim" }));
    // Never that a report is not found: only this video did not go.
    expect((await screen.findByText(/./, { selector: ".text-danger p" })).textContent).toMatch(/^Video belum terkirim/);
  });

  test("whole at the service though the answer was lost, it is shown as kept, never as unsent", async () => {
    const whole = { status: 200, body: KEPT };
    const none = { status: 200, body: [] };
    const start = { [`POST ${BASE}`]: { status: 200, body: progress([0, 1]) } };
    // The last answer is lost, and the list says it is there.
    answer({ ...start, [`GET ${BASE}`]: [none, whole], [`POST ${BASE}/${ID}/complete`]: "drop" });
    const first = draw();
    await pick();
    expect(await screen.findByText("Video 1, 13 detik")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Lanjutkan mengirim" })).toBeNull();
    expect(openUpload(DRAFT)).toBeNull();
    first.unmount();
    // The list cannot be read either: "Lanjutkan" finds it.
    answer({
      ...start,
      [`GET ${BASE}`]: [none, "drop", whole],
      [`POST ${BASE}/${ID}/complete`]: "drop",
      [`GET ${BASE}/${ID}`]: GONE,
    });
    const second = draw();
    await pick();
    fireEvent.click(await screen.findByRole("button", { name: "Lanjutkan mengirim" }));
    expect(await screen.findByText("Video 1, 13 detik")).toBeTruthy();
    second.unmount();
    // The page was loaded again: it is in the list, and nothing asks for the rest of it.
    keepUpload(DRAFT, { id: ID, size: 6, modified: 7 });
    answer({ [`GET ${BASE}`]: whole });
    const third = draw();
    expect(await screen.findByText("Video 1, 13 detik")).toBeTruthy();
    await waitFor(() => expect(screen.queryByText(/^Video sebelumnya belum selesai terkirim/)).toBeNull());
    expect(openUpload(DRAFT)).toBeNull();
    third.unmount();
    // The list was not read at first, and the same file is picked again.
    keepUpload(DRAFT, { id: ID, size: 6, modified: 7 });
    answer({ [`GET ${BASE}`]: ["drop", whole], [`GET ${BASE}/${ID}`]: GONE });
    draw();
    expect(await screen.findByText(/^Video sebelumnya belum selesai terkirim/)).toBeTruthy();
    fireEvent.change(await screen.findByLabelText("Rekam video"), {
      target: { files: [new File([new Uint8Array(6)], "kejadian.mp4", { type: "video/mp4", lastModified: 7 })] },
    });
    expect(await screen.findByText("Video 1, 13 detik")).toBeTruthy();
  });
});

describe("the length the phone's player reads", () => {
  test("its duration, none when it is not a number, and none on an error or after 3 seconds", async () => {
    const made: { onloadedmetadata?: () => void; onerror?: () => void; duration?: number }[] = [];
    const create = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((name: string) => {
      if (name !== "video") return create(name);
      const fake = {} as { onloadedmetadata?: () => void; onerror?: () => void; duration?: number };
      made.push(fake);
      return fake as unknown as HTMLVideoElement;
    });
    vi.stubGlobal("URL", { createObjectURL: () => "blob:x", revokeObjectURL: () => undefined });
    const file = new File([new Uint8Array(4)], "a.webm");
    const read = browserSeconds(file);
    Object.assign(made[0] as object, { duration: 41.2 });
    made[0]?.onloadedmetadata?.();
    expect(await read).toBe(41.2);
    const endless = browserSeconds(file);
    Object.assign(made[1] as object, { duration: Number.POSITIVE_INFINITY });
    made[1]?.onloadedmetadata?.();
    expect(await endless).toBeNull();
    const broken = browserSeconds(file);
    made[2]?.onerror?.();
    expect(await broken).toBeNull();
    vi.useFakeTimers();
    const slow = browserSeconds(file);
    vi.advanceTimersByTime(3000);
    expect(await slow).toBeNull();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
});
