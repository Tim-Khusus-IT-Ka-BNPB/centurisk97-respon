import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { MemoryRouter, type NavigateFunction, useLocation, useNavigate } from "react-router";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { envelope } from "../../../src/api/envelope";
import type { Card } from "../../../src/contract/card";
import type { Tracked } from "../../../src/contract/tracking";
import { SAMPLE_DRAFTS } from "../../../src/testing/samples";
import { TextContext } from "../../lib/text";
import { renderPage, text } from "../../testing/render";
import { TrackingScreen } from "./TrackingScreen";

// Whether the page is the worker's kept copy is app/lib/kept.ts's to say (tested there).
let kept = false;
vi.mock("../../lib/kept", () => ({ useKept: () => kept }));

// The link kept in this tab is app/lib/trackedLink.ts's (tested there).
let link: string | null = null;
vi.mock("../../lib/trackedLink", () => ({
  keepLink: (hash: string) => {
    link = hash;
  },
  keptLink: () => link,
}));

const TOKEN = "0123456789abcdef0123456789abcdef";
const tracking: Tracked = { ...(SAMPLE_DRAFTS.sent.card as Extract<Card, { kind: "sent" }>).tracking, replies: [] };
const calls: { url: string; init: RequestInit }[] = [];

function answer(status: number, body: unknown = null) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(body === null ? null : JSON.stringify(body), { status });
    }),
  );
}

const SAVED = { utc: new Date().toISOString(), zone: "WIB" as const };
// The tab the page is open in: where it is taken, and the address it shows.
let go: NavigateFunction;
function Tab() {
  go = useNavigate();
  return <p data-testid="hash">{useLocation().hash}</p>;
}
const draw = () =>
  renderPage(
    <>
      <TrackingScreen savedAt={SAVED} />
      <Tab />
    </>,
    { path: "/track", entry: `/track${window.location.hash}` },
  );

beforeEach(() => {
  calls.length = 0;
  link = null;
  window.location.hash = `#t=${TOKEN}`;
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("tracking page", () => {
  test("reads the report by a POST that carries the token in its body, never in the address", async () => {
    answer(200, tracking);
    draw();
    expect(await screen.findByRole("heading", { level: 1, name: "LA-231126-01" })).toBeTruthy();
    expect(calls[0]?.url).toBe("/api/tracking");
    expect(calls[0]?.url).not.toContain(TOKEN);
    expect(calls[0]?.init).toMatchObject({ method: "POST", body: JSON.stringify({ token: TOKEN }) });
    const status = screen.getByRole("region", { name: "Status laporan" });
    const stages = within(status)
      .getAllByRole("listitem")
      .map((item) => item.textContent);
    expect(stages[0]).toBe("Laporan diterima23 November 2026, pukul 09.00 WIB");
    expect(stages.slice(1)).toEqual([
      "Sudah dilihat petugasMenunggu",
      "Sedang ditelaahMenunggu",
      "DitindaklanjutiMenunggu",
      "Selesai ditanganiMenunggu",
    ]);
    expect(within(status).getByText("Petugas akan menghubungi pelapor bila perlu keterangan tambahan.")).toBeTruthy();
    const event = screen.getByRole("region", { name: "Kejadian" });
    expect(within(event).getByText("Banjir")).toBeTruthy();
    expect(within(event).getByText("Desa/Kel. Sukamaju, Kec. Contoh, Aceh Utara")).toBeTruthy();
    expect(within(event).getByText("23 November 2026, jam tidak diketahui")).toBeTruthy();
    expect(within(event).getByText("2 foto")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Telepon 0800-1111-2222" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /117/ }).getAttribute("href")).toBe("tel:117");
    expect(document.body.textContent).not.toMatch(/Uji|0800\d|RT|RW/);
    expect(screen.queryByRole("region", { name: "Balasan petugas" })).toBeNull();
  });

  test("videos are told beside the photos", async () => {
    answer(200, { ...tracking, videoCount: 1 });
    draw();
    const event = await screen.findByRole("region", { name: "Kejadian" });
    expect(within(event).getByText("2 foto, 1 video")).toBeTruthy();
  });

  test("a server of an earlier version, which counts no videos, has its photos told", async () => {
    const { videoCount: _none, ...earlier } = tracking;
    answer(200, earlier);
    draw();
    const event = await screen.findByRole("region", { name: "Kejadian" });
    expect(within(event).getByText("2 foto")).toBeTruthy();
  });

  test("staff's replies are listed as given, newest first, with their time and no name", async () => {
    answer(200, {
      ...tracking,
      replies: [
        { text: "Tim sudah berangkat", at: { utc: "2026-11-23T05:30:00.000Z", zone: "WIB" } },
        { text: "Terima kasih,\nkami cek", at: { utc: "2026-11-23T05:00:00.000Z", zone: "WIB" } },
      ],
    });
    draw();
    const replies = within(await screen.findByRole("region", { name: "Balasan petugas" }));
    expect(replies.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "23 November 2026, pukul 12.30 WIBTim sudah berangkat",
      "23 November 2026, pukul 12.00 WIBTerima kasih,\nkami cek",
    ]);
  });

  test("what a renewal brings is read out in its own time: a new stage, a reply, a report set aside", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const reply = (text: string, minute: number) => ({
      text,
      at: { utc: `2026-11-23T05:${minute}:00.000Z`, zone: "WIB" as const },
    });
    const first = { ...tracking, replies: [reply("kami cek", 10)] };
    const reached = (count: number) =>
      tracking.stages.map((stage, index) => ({ ...stage, reachedAt: index < count ? reply("", 20).at : null }));
    const renewed = async (body: Tracked) => {
      answer(200, body);
      for (const wait of [30_000, 300]) await act(async () => void (await vi.advanceTimersByTimeAsync(wait)));
      return screen.getByRole("status").textContent;
    };
    answer(200, first);
    draw();
    await screen.findByRole("heading", { level: 1, name: "LA-231126-01" });
    // The page as it opened is the reader's own to read, and so is one renewed with nothing new.
    expect(await renewed(first)).toBe("");
    expect(await renewed({ ...first, stages: reached(2) })).toBe("Sudah dilihat petugas");
    const answered = { ...first, stages: reached(3), replies: [reply("Tetap di tempat aman", 30), ...first.replies] };
    expect(await renewed(answered)).toBe("Sedang ditelaah. Balasan petugas: Tetap di tempat aman");
    // The same words sent once more are a new reply; with nothing new since, nothing is said again.
    const again = { ...answered, replies: [reply("Tetap di tempat aman", 40), ...answered.replies] };
    expect(await renewed(again)).toBe("Balasan petugas: Tetap di tempat aman");
    expect(await renewed(again)).toBe("Balasan petugas: Tetap di tempat aman");
    const rejected = { at: reply("", 50).at, reason: "Sudah dilaporkan" };
    expect(await renewed({ ...again, rejected })).toBe("Tidak dapat ditindaklanjuti");
  });

  test("a report set aside shows the stages it reached and why, and waits for nothing", async () => {
    answer(200, {
      ...tracking,
      rejected: { at: { utc: "2026-11-23T04:00:00.000Z", zone: "WIB" }, reason: "Laporan ganda" },
    });
    draw();
    await screen.findByRole("heading", { level: 1, name: "LA-231126-01" });
    const status = within(screen.getByRole("region", { name: "Status laporan" }));
    expect(status.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "Laporan diterima23 November 2026, pukul 09.00 WIB",
      "Tidak dapat ditindaklanjuti23 November 2026, pukul 11.00 WIBAlasan petugas: Laporan ganda",
    ]);
    expect(status.queryByText(/akan menghubungi/)).toBeNull();
  });

  test("a closed report promises no call", async () => {
    const reachedAt = { utc: "2026-11-23T04:00:00.000Z", zone: "WIB" };
    answer(200, { ...tracking, stages: tracking.stages.map((stage) => ({ ...stage, reachedAt })) });
    draw();
    expect(await screen.findByText("Selesai ditangani")).toBeTruthy();
    expect(screen.queryByText(/akan menghubungi/)).toBeNull();
  });

  test("what was done is listed, and a closed report shows the photos of it, read with the link's secret", async () => {
    const proofs = [
      { proofId: "p1", at: { utc: "2026-11-23T05:00:00.000Z", zone: "WIB" } },
      { proofId: "p2", at: { utc: "2026-11-23T05:00:00.000Z", zone: "WIB" } },
    ];
    const sent: { url: string; body: string }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        sent.push({ url, body: String(init.body) });
        if (url.endsWith("/tracking")) return Response.json({ ...tracking, actions: ["Evakuasi warga"], proofs });
        return String(init.body).includes("p1")
          ? new Response(new Blob(["x"], { type: "image/jpeg" }))
          : new Response(null, { status: 404 });
      }),
    );
    const made = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:p1");
    const revoked = vi.spyOn(URL, "revokeObjectURL").mockReturnValue(undefined);
    const { unmount } = draw();
    const status = within(await screen.findByRole("region", { name: "Status laporan" }));
    expect(status.getByText("Evakuasi warga")).toBeTruthy();
    expect((await screen.findByRole("img", { name: "Foto penanganan 1" })).getAttribute("src")).toBe("blob:p1");
    expect(await screen.findByText("Foto belum bisa dimuat.")).toBeTruthy();
    expect(sent.filter((one) => one.url === "/api/tracking/photos").map((one) => JSON.parse(one.body))).toEqual([
      { token: TOKEN, proofId: "p1" },
      { token: TOKEN, proofId: "p2" },
    ]);
    unmount();
    expect(revoked).toHaveBeenCalledWith("blob:p1");
    made.mockRestore();
    revoked.mockRestore();
  });

  test("actions with no photo yet are listed alone", async () => {
    answer(200, { ...tracking, actions: ["Evakuasi warga"] });
    draw();
    expect(await screen.findByText("Evakuasi warga")).toBeTruthy();
    expect(screen.queryByRole("img", { name: /Foto penanganan/ })).toBeNull();
  });

  test("a photo that arrives, or fails, after the page closed draws nothing", async () => {
    const proofs = [
      { proofId: "p1", at: { utc: "2026-11-23T05:00:00.000Z", zone: "WIB" } },
      { proofId: "p2", at: { utc: "2026-11-23T05:00:00.000Z", zone: "WIB" } },
    ];
    const finish: ((response: Response) => void)[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string) =>
        url.endsWith("/tracking")
          ? Promise.resolve(Response.json({ ...tracking, proofs }))
          : new Promise<Response>((resolve) => finish.push(resolve)),
      ),
    );
    const made = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:late");
    const { unmount } = draw();
    await waitFor(() => expect(finish).toHaveLength(2));
    unmount();
    finish[0]?.(new Response(new Blob(["x"])));
    finish[1]?.(new Response(null, { status: 404 }));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(made).not.toHaveBeenCalled();
    made.mockRestore();
  });

  test("a time with its hour, an old event, no subtype and no event time each read as given", async () => {
    answer(200, {
      ...tracking,
      hazardSubtype: null,
      eventTime: { kind: "dateTime", localDate: "2026-11-23", localTime: "14:30", zone: "WIB" },
    });
    const { unmount } = draw();
    expect(await screen.findByText("23 November 2026, pukul 14.30 WIB")).toBeTruthy();
    expect(screen.queryByText("Karakteristik")).toBeNull();
    unmount();
    answer(200, { ...tracking, eventTime: { kind: "olderThan30Days" } });
    const old = draw();
    expect(await screen.findByText("Sudah lebih dari 30 hari")).toBeTruthy();
    old.unmount();
    answer(200, { ...tracking, eventTime: null });
    draw();
    await screen.findByRole("heading", { level: 1, name: "LA-231126-01" });
    expect(screen.queryByText("Waktu kejadian")).toBeNull();
  });

  test("an unknown link says so and leads to Laporan saya and home; no link at all asks nothing", async () => {
    answer(404, envelope("tracking.notFound"));
    const { unmount } = draw();
    expect(
      await screen.findByRole("heading", { level: 1, name: "Laporan tidak ditemukan dari alamat ini." }),
    ).toBeTruthy();
    expect(screen.getByText(/^Buka tautan lengkap yang Anda terima saat melapor/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Buka Laporan saya" }).getAttribute("href")).toBe("/reports");
    expect(
      screen.getAllByRole("link", { name: "Kembali ke halaman awal" }).map((link) => link.getAttribute("href")),
    ).toEqual(["/"]);
    unmount();
    calls.length = 0;
    link = null;
    window.location.hash = "";
    draw();
    expect(
      await screen.findByRole("heading", { level: 1, name: "Laporan tidak ditemukan dari alamat ini." }),
    ).toBeTruthy();
    expect(calls).toHaveLength(0);
  });

  test("the way back from a language or a theme lost the link: the same report stays, and the address is whole again", async () => {
    answer(200, tracking);
    const { unmount } = draw();
    const heading = await screen.findByRole("heading", { level: 1, name: "LA-231126-01" });
    // On a computer the page stays open under the chooser.
    await act(async () => go("/track"));
    expect(screen.getByRole("heading", { level: 1 })).toBe(heading);
    expect(heading.textContent).toBe("LA-231126-01");
    expect(screen.getByTestId("hash").textContent).toBe(`#t=${TOKEN}`);
    unmount();
    // On a phone the chooser is a page of its own.
    window.location.hash = "";
    draw();
    expect(await screen.findByRole("heading", { level: 1, name: "LA-231126-01" })).toBeTruthy();
    expect(screen.getByTestId("hash").textContent).toBe(`#t=${TOKEN}`);
    expect(calls.map((call) => call.init.body)).toEqual(Array(3).fill(JSON.stringify({ token: TOKEN })));
  });

  test("another link pasted over this one is read at once, and the old report is gone from the page", async () => {
    answer(404, envelope("tracking.notFound"));
    draw();
    await screen.findByRole("heading", { level: 1, name: "Laporan tidak ditemukan dari alamat ini." });
    answer(200, tracking);
    await act(async () => go("/track#t=another"));
    expect(await screen.findByRole("heading", { level: 1, name: "LA-231126-01" })).toBeTruthy();
    expect(calls.at(-1)?.init.body).toBe(JSON.stringify({ token: "another" }));
    vi.stubGlobal("fetch", () => new Promise(() => undefined));
    await act(async () => go("/track#t=third"));
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Memuat laporan...");
    expect(screen.queryByText("LA-231126-01")).toBeNull();
  });

  test("no answer at all is a report that cannot be reached, not a loading without end", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.stubGlobal("fetch", () => new Promise(() => undefined));
    draw();
    await screen.findByRole("heading", { level: 1, name: "Memuat laporan..." });
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await screen.findByText(/layanan sedang terganggu/)).toBeTruthy();
  });

  test("a token no link could carry is not found, not a service down", async () => {
    answer(400, envelope("request.refused"));
    window.location.hash = `#t=${"x".repeat(65)}`;
    draw();
    expect(
      await screen.findByRole("heading", { level: 1, name: "Laporan tidak ditemukan dari alamat ini." }),
    ).toBeTruthy();
  });

  test("a fault the service names is told as out of reach, never as a report not found", async () => {
    answer(500, envelope("request.refused"));
    draw();
    expect(await screen.findByText(text("tracking.unavailable"))).toBeTruthy();
  });

  test("past the hourly limit it says how many minutes until it opens again", async () => {
    const retry = new Date(Date.now() + 25 * 60_000 - 1000).toISOString();
    answer(429, envelope("limit.address.tracking", { params: { limit: 300 }, retryAt: { utc: retry, zone: "WIB" } }));
    const { unmount } = draw();
    expect(
      await screen.findByText(/sudah dibuka 300 kali dalam satu jam dari jaringan ini. Buka lagi dalam 25 menit/),
    ).toBeTruthy();
    unmount();
    answer(429, envelope("limit.address.tracking", { params: { limit: 300 } }));
    draw();
    expect(await screen.findByText(/Buka lagi dalam 1 menit/)).toBeTruthy();
  });

  test("the limit met while a report is on screen is told over it, and the report stays", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    answer(200, tracking);
    draw();
    await screen.findByRole("heading", { level: 1, name: "LA-231126-01" });
    answer(429, envelope("limit.address.tracking", { params: { limit: 300 } }));
    await vi.advanceTimersByTimeAsync(30_000);
    const told = await screen.findByRole("alert");
    expect(told.textContent).toMatch(/Buka lagi dalam 1 menit/);
    // Told once: its minutes go down with each read.
    await act(async () => void (await vi.advanceTimersByTimeAsync(1000)));
    expect([told.isConnected, screen.queryByRole("alert")]).toEqual([true, null]);
    expect(screen.getByRole("region", { name: "Status laporan" })).toBeTruthy();
    expect(screen.queryByText(/layanan sedang terganggu/)).toBeNull();
  });

  test("a failing service, or no connection, says it will try again", async () => {
    answer(503, {});
    const { unmount } = draw();
    expect(await screen.findByText(/layanan sedang terganggu/)).toBeTruthy();
    unmount();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("offline");
      }),
    );
    draw();
    expect(await screen.findByText(/layanan sedang terganggu/)).toBeTruthy();
    // Never the words of a report not found, nor of a loading that is not happening; a retry asks again at once.
    expect(screen.getByRole("heading", { level: 1, name: "Lacak laporan" })).toBeTruthy();
    expect(screen.queryByText("Laporan tidak ditemukan dari alamat ini.")).toBeNull();
    answer(200, tracking);
    screen.getByRole("button", { name: "Muat ulang" }).click();
    expect(await screen.findByRole("heading", { level: 1, name: "LA-231126-01" })).toBeTruthy();
  });

  test("a failed re-read keeps the report on screen with the note and the saved time of a kept page", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    kept = true;
    answer(200, tracking);
    draw();
    expect(await screen.findByRole("heading", { level: 1, name: "LA-231126-01" })).toBeTruthy();
    expect(screen.queryByText(/^Disimpan di perangkat ini/)).toBeNull();
    answer(503, {});
    await vi.advanceTimersByTimeAsync(30_000);
    expect(await screen.findByText(/layanan sedang terganggu/)).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1, name: "LA-231126-01" })).toBeTruthy();
    expect(screen.getByText(/^Disimpan di perangkat ini/)).toBeTruthy();
    // A retry keeps the report while it reads, and the note goes once it is read.
    answer(200, tracking);
    screen.getByRole("button", { name: "Muat ulang" }).click();
    expect(screen.getByRole("heading", { level: 1, name: "LA-231126-01" })).toBeTruthy();
    await waitFor(() => expect(screen.queryByText(/layanan sedang terganggu/)).toBeNull());
    kept = false;
  });

  test("a retry says it is reading, then that it failed again, with the report still on screen", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    answer(200, tracking);
    draw();
    await screen.findByRole("heading", { level: 1, name: "LA-231126-01" });
    answer(503, {});
    await vi.advanceTimersByTimeAsync(30_000);
    const button = await screen.findByRole("button", { name: "Muat ulang" });
    expect(screen.queryByText(/^Masih belum bisa dijangkau/)).toBeNull();
    let fail: () => void = () => {};
    vi.stubGlobal("fetch", () => new Promise((_, reject) => (fail = () => reject(new TypeError("offline")))));
    button.focus();
    fireEvent.click(button);
    expect(button.textContent).toBe("Memuat laporan...");
    expect(screen.getByRole("heading", { level: 1, name: "LA-231126-01" })).toBeTruthy();
    await act(async () => fail());
    expect(screen.getByRole("alert").textContent).toMatch(/^Masih belum bisa dijangkau\./);
    expect(button.textContent).toBe("Muat ulang");
    expect(document.activeElement).toBe(button);
    // Read at last: the note goes, and the keyboard goes on to the page, not back to its start.
    answer(200, tracking);
    fireEvent.click(button);
    await waitFor(() => expect(screen.queryByText(/layanan sedang terganggu/)).toBeNull());
    expect(document.activeElement?.contains(screen.getByRole("region", { name: "Status laporan" }))).toBe(true);
    expect(document.activeElement).not.toBe(document.body);
  });

  test("with no script the page names itself, never a loading that will not come", () => {
    const html = renderToString(
      <TextContext.Provider value={text}>
        <MemoryRouter>
          <TrackingScreen savedAt={SAVED} />
        </MemoryRouter>
      </TextContext.Provider>,
    );
    expect(html).toContain("Lacak laporan");
    expect(html).not.toContain("Memuat laporan");
  });

  test("a page closed before the answer arrives draws nothing more", async () => {
    let finish: (response: Response) => void = () => {};
    const pending = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          finish = resolve;
        }),
    );
    vi.stubGlobal("fetch", pending);
    const { unmount } = draw();
    await waitFor(() => expect(pending).toHaveBeenCalled());
    unmount();
    let read = false;
    finish({
      ok: true,
      status: 200,
      json: async () => {
        read = true;
        return tracking;
      },
    } as unknown as Response);
    await waitFor(() => expect(read).toBe(true));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(document.body.textContent).toBe("");
  });

  test("it reads again every 30 seconds while in view, not while hidden, and stops when closed", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    answer(200, tracking);
    const { unmount } = draw();
    await screen.findByRole("heading", { level: 1, name: "LA-231126-01" });
    await vi.advanceTimersByTimeAsync(30_000);
    await waitFor(() => expect(calls).toHaveLength(2));
    const hidden = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    await vi.advanceTimersByTimeAsync(30_000);
    expect(calls).toHaveLength(2);
    hidden.mockRestore();
    unmount();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(calls).toHaveLength(2);
  });
});
