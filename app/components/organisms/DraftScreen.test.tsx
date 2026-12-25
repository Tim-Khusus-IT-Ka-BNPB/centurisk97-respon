import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createRoutesStub, redirect, useActionData, useLoaderData } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { DraftBody } from "../../../src/contract/draft";
import type { ErrorEnvelope } from "../../../src/contract/errors";
import { SAMPLE_DRAFTS, SAMPLE_STALE_TURN } from "../../../src/testing/samples";
import type { DraftActionData, DraftAnswer, DraftPageData } from "../../lib/draftTypes";
import { TextContext } from "../../lib/text";
import { PAGE_TEXTS, pickTexts } from "../../lib/texts.server";
import { ALL_TEXTS, never, renderPage, text } from "../../testing/render";
import { lineKeys } from "./ChatLog";
import { DraftScreen, RefusedScreen } from "./DraftScreen";
import { Page } from "./Page";

// The conversation's own column: the side panel's and the numbers sheet's 112 are not the card's.
const column = () => within(document.querySelector("[data-card-kind]")?.parentElement as HTMLElement);

const Nothing = () => null;
const Drawn = () => (
  <TextContext.Provider value={text}>
    <DraftScreen
      page={page(useLoaderData() as DraftBody)}
      acted={(useActionData() as DraftAnswer | undefined) ?? null}
    />
  </TextContext.Provider>
);

afterEach(() => vi.useRealTimers());

const page = (draft: DraftBody, extra: Partial<Extract<DraftPageData, { kind: "draft" }>> = {}) =>
  ({ kind: "draft", draft, envelope: null, turnKey: "k-1", searching: false, texts: ALL_TEXTS, ...extra }) as Extract<
    DraftPageData,
    { kind: "draft" }
  >;
const reporterLine = {
  speaker: "reporter" as const,
  textMasked: "[nama pelapor] melihat air",
  at: SAMPLE_DRAFTS.numberForm.keptUntil,
};
const limit: ErrorEnvelope = {
  error: { code: "limit.message.minute", copyKey: "limit.message.minute", params: { limit: 20 } },
  fields: [],
  retryAt: { utc: new Date(Date.now() + 60_000).toISOString(), zone: "WIB" },
  draft: SAMPLE_DRAFTS.numberForm,
};

// The page as its route draws it: from what its loader and its last action answered.
const LivePage = () => (
  <DraftScreen page={useLoaderData<ReturnType<typeof page>>()} acted={useActionData<DraftActionData>() ?? null} />
);

describe("the draft page", () => {
  test("a fresh draft opens with the 112 line, the live card, the box, a silent log and one status", async () => {
    const fresh = SAMPLE_DRAFTS.placeSearch;
    renderPage(<DraftScreen page={page(fresh)} acted={null} />);
    const log = await screen.findByRole("log");
    expect(log.getAttribute("aria-live")).toBe("off");
    expect(column().getByRole("link", { name: "Telepon 112" }).getAttribute("href")).toBe("tel:112");
    expect(screen.getAllByRole("status")).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Lapor bencana");
    expect(screen.getByRole("textbox", { name: "Pesan" }).getAttribute("name")).toBe("text");

    expect(screen.queryByText("Laporan dilanjutkan dari jawaban terakhir Anda.")).toBeNull();
  });

  test("news for a sent report has its own heading and no progress, and says it is news when resumed", async () => {
    const news = {
      ...SAMPLE_DRAFTS.numberForm,
      followUpOf: "LA-231126-01",
      notices: [{ kind: "resumed" as const, copyKey: "notice.resumed", params: {}, retryAt: null }],
    };
    renderPage(<DraftScreen page={page(news)} acted={null} />);
    expect(await screen.findByText("Kabar dilanjutkan dari jawaban terakhir Anda.")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Tambah kabar");
    expect(screen.queryByText(/persen/)).toBeNull();
    expect(screen.queryByText(/Laporan ini disimpan/)).toBeNull();
  });

  test("a resumed draft shows its history, the resumed notice with kept-until and the 112 line, and announces nothing", async () => {
    const resumed = {
      ...SAMPLE_DRAFTS.numberForm,
      notices: [
        { kind: "lifeLine" as const, copyKey: "notice.lifeLine", params: {}, retryAt: null },
        { kind: "resumed" as const, copyKey: "notice.resumed", params: {}, retryAt: null },
      ],
    };
    renderPage(<DraftScreen page={page(resumed)} acted={null} />);
    expect(await screen.findByText("Laporan dilanjutkan dari jawaban terakhir Anda.")).toBeTruthy();
    // Once in the resumed notice, once in the wide-screen progress panel.
    expect(screen.getAllByText(/disimpan sampai/)).toHaveLength(2);
    expect(column().getByRole("link", { name: "Telepon 112" })).toBeTruthy();
    expect(screen.getByText("air masuk rumah [nama pelapor]")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("");
  });

  test("one step back within the report is not told as a report opened again", async () => {
    const resumed = {
      ...SAMPLE_DRAFTS.regencyVillages,
      notices: [{ kind: "resumed" as const, copyKey: "notice.resumed", params: {}, retryAt: null }],
    };
    renderPage(<DraftScreen page={page(resumed)} acted={null} />);
    expect(await screen.findByText("Laporan dilanjutkan dari jawaban terakhir Anda.")).toBeTruthy();
    fireEvent.click(screen.getByRole("link", { name: "Cari tempat lain" }));
    await waitFor(() => expect(screen.queryByText("Laporan dilanjutkan dari jawaban terakhir Anda.")).toBeNull());
  });

  test("between steps, with no notice from the read, the 112 line is not repeated", async () => {
    const midway = { ...SAMPLE_DRAFTS.numberForm, transcript: [...SAMPLE_DRAFTS.numberForm.transcript, reporterLine] };
    renderPage(
      <DraftScreen
        page={page({
          ...midway,
          notices: [],
        })}
        acted={null}
      />,
    );
    await screen.findByRole("log");
    expect(column().queryByRole("link", { name: "Telepon 112" })).toBeNull();
  });

  test("a stale tab is redrawn from the current draft in the refusal, with the notice", async () => {
    const acted: DraftActionData = { envelope: SAMPLE_STALE_TURN, posted: { text: ["air naik"] }, networkLost: false };
    renderPage(<DraftScreen page={page(SAMPLE_DRAFTS.placeSearch)} acted={acted} />);
    expect((await screen.findByRole("alert")).textContent).toContain("sudah berubah");
    expect(document.querySelector("[data-card-kind]")?.getAttribute("data-card-kind")).toBe("numberForm");
    expect((screen.getByRole("textbox", { name: "Pesan" }) as HTMLTextAreaElement).value).toBe("air naik");
  });

  test("a refusal that carries a draft further on is drawn with the words it brings", async () => {
    const texts = pickTexts(PAGE_TEXTS.draft, SAMPLE_DRAFTS.placeSearch);
    expect(texts["chronology.flood.step2.question"]).toBeUndefined();
    for (const draft of Object.values(SAMPLE_DRAFTS)) {
      const envelope = { ...SAMPLE_STALE_TURN, draft };
      const acted = { envelope, posted: {}, networkLost: false, texts: pickTexts([], envelope) };
      renderPage(<DraftScreen page={page(SAMPLE_DRAFTS.placeSearch, { texts })} acted={acted} />);
      await screen.findByRole("main");
      expect(document.querySelector("[data-card-kind]")?.getAttribute("data-card-kind")).toBe(draft.card.kind);
      cleanup();
    }
  });

  test("a refused message leaves the page's words in its own language", async () => {
    const texts = pickTexts(PAGE_TEXTS.draft, SAMPLE_DRAFTS.placeSearch, "en");
    const [hint, noted] = [texts["card.placeSearch.locateHint"] as string, texts["reply.noted"] as string];
    // The words kept for the version before are Indonesian in every answer.
    const answer = pickTexts([], limit, "en");
    expect([answer["card.placeSearch.locateHint"], answer["reply.noted"]]).not.toEqual([hint, noted]);
    const at = SAMPLE_DRAFTS.placeSearch.keptUntil;
    const heard = {
      speaker: "assistant" as const,
      copyKey: "reply.noted",
      params: { facts: "[]" },
      cardKind: null,
      at,
    };
    const transcript = [...SAMPLE_DRAFTS.placeSearch.transcript, reporterLine, heard];
    const envelope = { ...limit, draft: null };
    renderPage(
      <DraftScreen
        page={page({ ...SAMPLE_DRAFTS.placeSearch, transcript }, { texts })}
        acted={{ envelope, posted: { text: ["flood"] }, networkLost: false, texts: answer }}
      />,
    );
    expect(await screen.findByText(hint)).toBeTruthy();
    expect(screen.getByText(noted)).toBeTruthy();
  });

  test("a limit keeps the box open with the text, names the retry time and holds sending until then", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const acted: DraftActionData = { envelope: limit, posted: { text: ["tolong"] }, networkLost: false };
    renderPage(<DraftScreen page={page(SAMPLE_DRAFTS.numberForm)} acted={acted} />, { action: never });
    const send = await screen.findByRole("button", { name: "Kirim pesan" });
    expect(send.getAttribute("aria-disabled")).toBe("true");
    expect(screen.getAllByText(/20 pesan per menit/).length).toBeGreaterThan(0);
    expect(column().getAllByRole("link", { name: "Telepon 112" }).length).toBeGreaterThan(0);
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("20 pesan per menit"));
    fireEvent.click(send);
    expect(send.getAttribute("aria-label")).toBe("Kirim pesan");
    act(() => vi.advanceTimersByTime(61_000));
    await waitFor(() => expect(send.getAttribute("aria-disabled")).toBeNull());
    fireEvent.click(send);
    // It says it is sending without a word in it, so it stays the square it was; pressed again it sends nothing more.
    await waitFor(() => expect(send.getAttribute("aria-label")).toBe("Sedang mencatat..."));
    expect([send.textContent, send.getAttribute("aria-disabled")]).toEqual(["", "true"]);
    fireEvent.click(send);
  });

  test("a message too long is refused under the box, with the text kept and focus in the box", async () => {
    const tooLong: ErrorEnvelope = {
      error: { code: "request.invalidFields", copyKey: "error.request.invalidFields", params: {} },
      fields: [{ fieldId: "text", copyKey: "fieldError.message.tooLong", params: { length: 2001 } }],
      retryAt: null,
      draft: null,
    };
    const typed = "a".repeat(2001);
    renderPage(
      <DraftScreen
        page={page(SAMPLE_DRAFTS.numberForm)}
        acted={{ envelope: tooLong, posted: { text: [typed] }, networkLost: false }}
      />,
    );
    const box = (await screen.findByRole("textbox", { name: "Pesan" })) as HTMLTextAreaElement;
    expect(box.value).toHaveLength(2001);
    expect(box.getAttribute("aria-describedby")).toContain("text-error");
    expect(document.activeElement).toBe(box);
    expect(screen.getByText("2.001 dari 2.000 huruf")).toBeTruthy();
  });

  test("a message with nothing in it is told under the box, which takes focus from the button pressed", async () => {
    const empty: ErrorEnvelope = {
      error: { code: "request.invalidFields", copyKey: "error.request.invalidFields", params: {} },
      fields: [{ fieldId: "text", copyKey: "fieldError.required", params: { label: "chat.box.label" } }],
      retryAt: null,
      draft: null,
    };
    renderPage(<LivePage />, {
      loader: () => page(SAMPLE_DRAFTS.numberForm),
      action: () => ({ envelope: empty, posted: { text: [""] }, networkLost: false }) satisfies DraftActionData,
    });
    const send = await screen.findByRole("button", { name: "Kirim pesan" });
    send.focus();
    fireEvent.click(send);
    const line = await screen.findByText("Pesan belum diisi. Isi Pesan untuk melanjutkan.");
    const box = screen.getByRole("textbox", { name: "Pesan" });
    expect(box.getAttribute("aria-describedby")).toContain(line.closest("p")?.id);
    expect(document.activeElement).toBe(box);
  });

  test("a kembali that found nothing to undo does not follow the reporter to the next question", async () => {
    let revision = SAMPLE_DRAFTS.numberForm.revision;
    const nothing = {
      error: { code: "draft.nothingToUndo", copyKey: "error.draft.nothingToUndo", params: {} },
      fields: [],
      retryAt: null,
      draft: null,
    } as ErrorEnvelope;
    renderPage(<LivePage />, {
      loader: () => page({ ...SAMPLE_DRAFTS.numberForm, revision }),
      action: async ({ request }) => {
        if ((await request.formData()).has("text"))
          return { envelope: nothing, posted: { text: ["kembali"] }, networkLost: false } satisfies DraftActionData;
        revision += 1;
        return null;
      },
    });
    const box = (await screen.findByRole("textbox", { name: "Pesan" })) as HTMLTextAreaElement;
    fireEvent.input(box, { target: { value: "kembali" } });
    fireEvent.click(screen.getByRole("button", { name: "Kirim pesan" }));
    const told = await screen.findByText("Belum ada jawaban yang bisa dibatalkan.");
    // Typed again, it is told again.
    fireEvent.click(screen.getByRole("button", { name: "Kirim pesan" }));
    await waitFor(() => expect(told.isConnected).toBe(false));
    expect(screen.getByRole("alert").textContent).toBe("Belum ada jawaban yang bisa dibatalkan.");
    fireEvent.click(screen.getByRole("button", { name: "Tidak ada semua" }));
    await waitFor(() => expect(box.isConnected).toBe(false));
    expect((screen.getByRole("textbox", { name: "Pesan" }) as HTMLTextAreaElement).value).toBe("");
  });

  test("over a report ready to be sent, it leaves the focus in the box; a sending refused takes it to Kirim, told at each try", async () => {
    const refused = (code: "draft.nothingToUndo" | "draft.changed") =>
      ({
        error: { code, copyKey: `error.${code}`, params: {} },
        fields: [],
        retryAt: null,
        draft: null,
      }) as ErrorEnvelope;
    renderPage(<LivePage />, {
      loader: () => page(SAMPLE_DRAFTS.summary),
      action: async ({ request }) => {
        const typed = (await request.formData()).has("text");
        const envelope = refused(typed ? "draft.nothingToUndo" : "draft.changed");
        return { envelope, posted: typed ? { text: ["kembali"] } : {}, networkLost: false } satisfies DraftActionData;
      },
    });
    const box = await screen.findByRole("textbox", { name: "Pesan" });
    fireEvent.input(box, { target: { value: "kembali" } });
    box.focus();
    fireEvent.click(screen.getByRole("button", { name: "Kirim pesan" }));
    const told = await screen.findByText("Belum ada jawaban yang bisa dibatalkan.");
    await act(async () => undefined);
    expect(screen.getAllByRole("alert")).toEqual([told]);
    expect(document.activeElement).toBe(box);
    const send = document.getElementById("send") as HTMLElement;
    fireEvent.click(send);
    const changed = await screen.findByText(/^Laporan ini sudah berubah/);
    await waitFor(() => expect(document.activeElement).toBe(send));
    fireEvent.click(send);
    await waitFor(() => expect(changed.isConnected).toBe(false));
    expect(screen.getByRole("alert").textContent).toBe(changed.textContent);
  });

  test("words typed and not sent stay in the box while cards are answered; a message sent leaves it empty", async () => {
    let revision = SAMPLE_DRAFTS.numberForm.revision;
    let lost = false;
    let hold: Promise<unknown> = Promise.resolve();
    renderPage(<LivePage />, {
      loader: () => page({ ...SAMPLE_DRAFTS.numberForm, revision }),
      action: async ({ request }) => {
        const unsent = await request.formData();
        const posted = Object.fromEntries([...unsent].map(([name, value]) => [name, [`${value}`]]));
        await hold;
        if (lost) return { envelope: null, posted, unsent, networkLost: true } satisfies DraftAnswer;
        revision += 1;
        return null;
      },
    });
    const box = () => screen.getByRole("textbox", { name: "Pesan" }) as HTMLTextAreaElement;
    const type = (value: string) => fireEvent.input(box(), { target: { value } });
    // Every answer taken draws a new box.
    const press = async (name: string) => {
      const before = box();
      fireEvent.click(screen.getByRole("button", { name }));
      await waitFor(() => expect(box()).not.toBe(before));
    };
    await screen.findByRole("button", { name: "Kirim pesan" });
    type("jembatan putus");
    await press("Tidak ada semua");
    expect(box().value).toBe("jembatan putus");
    // More typed while it is on its way is what stays.
    let release = () => {};
    hold = new Promise<void>((resolve) => {
      release = resolve;
    });
    const sent = box();
    fireEvent.click(screen.getByRole("button", { name: "Kirim pesan" }));
    await screen.findByRole("button", { name: "Sedang mencatat..." });
    type("jembatan putus, listrik mati");
    release();
    await waitFor(() => expect(box()).not.toBe(sent));
    expect(box().value).toBe(", listrik mati");
    // Not taken, it is unsent again, and a card answered after it leaves it there.
    lost = true;
    fireEvent.click(screen.getByRole("button", { name: "Kirim pesan" }));
    await screen.findByRole("button", { name: "Kirim lagi" });
    lost = false;
    await press("Tidak ada semua");
    expect(box().value).toBe(", listrik mati");
    // Sent again as it was, it leaves what was added to it since.
    lost = true;
    fireEvent.click(screen.getByRole("button", { name: "Kirim pesan" }));
    await screen.findByRole("button", { name: "Kirim lagi" });
    lost = false;
    type(", listrik mati, dua rumah rusak");
    await press("Kirim lagi");
    expect(box().value).toBe(", dua rumah rusak");
    await press("Kirim pesan");
    expect(box().value).toBe("");
  });

  test("a card's answer over the limit leaves the focus on the card, a message over it brings it to the box", async () => {
    const refuse = (posted: DraftActionData["posted"]) => ({ envelope: { ...limit }, posted, networkLost: false });
    renderPage(<LivePage />, {
      loader: () => page(SAMPLE_DRAFTS.numberForm),
      action: async ({ request }) => {
        const form = await request.formData();
        return refuse({ kind: [String(form.get("kind"))], ...(form.has("text") && { text: ["tolong"] }) });
      },
    });
    const pressed = await screen.findByRole("button", { name: "Tidak ada semua" });
    pressed.focus();
    fireEvent.click(pressed);
    await screen.findAllByText(/20 pesan per menit/);
    expect(document.activeElement).toBe(pressed);
    const box = screen.getByRole("textbox", { name: "Pesan" }) as HTMLTextAreaElement;
    fireEvent.input(box, { target: { value: "tolong" } });
    fireEvent.submit(box.form as HTMLFormElement);
    await waitFor(() => expect(document.activeElement).toBe(box));
  });

  test("a sent draft has no box and no resumed notice", async () => {
    renderPage(
      <DraftScreen
        page={page({
          ...SAMPLE_DRAFTS.sent,
          notices: [{ kind: "resumed", copyKey: "notice.resumed", params: {}, retryAt: null }],
        })}
        acted={null}
      />,
    );
    await screen.findByTestId("ticket-number");
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.queryByText("Laporan dilanjutkan dari jawaban terakhir Anda.")).toBeNull();
  });

  test("a cancelled draft has no history, no box, and a free-text card offers no hint", async () => {
    renderPage(<DraftScreen page={page(SAMPLE_DRAFTS.cancelled)} acted={null} />);
    expect(await screen.findByRole("heading", { name: "Laporan dibatalkan" })).toBeTruthy();
    expect(screen.queryByRole("log")).toBeNull();
    renderPage(<DraftScreen page={page({ ...SAMPLE_DRAFTS.numberForm, freeTextAllowed: true })} acted={null} />);
    await screen.findByRole("textbox", { name: "Pesan" });
    expect(screen.queryByText(/Pilih jawaban di kartu di atas/)).toBeNull();
  });

  test("the box says to use the card when free text is not taken", async () => {
    renderPage(<DraftScreen page={page({ ...SAMPLE_DRAFTS.numberForm, freeTextAllowed: false })} acted={null} />);
    expect(await screen.findByText(/Pilih jawaban di kartu di atas/)).toBeTruthy();
  });

  test("while strikes keep the chat closed there is no box: the time it opens, and a step back when there is one", async () => {
    const until = { utc: new Date(Date.now() + 3_600_000).toISOString(), zone: "WIB" as const };
    const closed = { ...SAMPLE_DRAFTS.numberForm, chatClosedUntil: until };
    const posts: FormData[] = [];
    const view = renderPage(<DraftScreen page={page(closed)} acted={null} />, {
      action: async ({ request }) => {
        posts.push(await request.formData());
        return null;
      },
    });
    // Told aloud as it takes the place of the box.
    expect((await screen.findByRole("alert")).textContent).toMatch(/^Obrolan dengan Sigap ditutup sampai /);
    expect(screen.queryByLabelText("Pesan")).toBeNull();
    expect(screen.queryByRole("button", { name: "Kirim pesan" })).toBeNull();
    // The words "kembali" and "batal" would have typed are buttons; the aside lists no words to type.
    expect(screen.queryByText(/^kembali: membatalkan/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Kembali ke pertanyaan sebelumnya" }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(Object.fromEntries(posts[0] as FormData)).toMatchObject({ action: "turn", kind: "back", turnKey: "k-1" });
    fireEvent.click(screen.getByRole("button", { name: "Batalkan laporan" }));
    await waitFor(() => expect(posts).toHaveLength(2));
    expect(Object.fromEntries(posts[1] as FormData)).toMatchObject({ action: "turn", kind: "cancel" });
    view.unmount();
    renderPage(<DraftScreen page={page({ ...closed, canGoBack: false })} acted={null} />);
    expect(await screen.findByText(/^Obrolan dengan Sigap ditutup sampai /)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Kembali ke pertanyaan sebelumnya" })).toBeNull();
    expect(screen.getByRole("button", { name: "Batalkan laporan" })).toBeTruthy();
  });

  test("a block met on sending is said once, where the box was, not again over the card", async () => {
    const until = { utc: new Date(Date.now() + 3_600_000).toISOString(), zone: "WIB" as const };
    const closed = { ...SAMPLE_DRAFTS.numberForm, chatClosedUntil: until };
    const blocked: ErrorEnvelope = {
      error: { code: "limit.chat.blocked", copyKey: "limit.chat.blocked", params: { limit: 3 } },
      fields: [],
      retryAt: until,
      draft: closed,
    };
    renderPage(
      <DraftScreen
        page={page(SAMPLE_DRAFTS.numberForm)}
        acted={{ envelope: blocked, posted: {}, networkLost: false }}
      />,
    );
    // Shown once; the polite status announces it too, out of sight.
    const shown = (await screen.findAllByText(/^Obrolan dengan Sigap ditutup sampai /)).filter(
      (one) => one.closest('[role="status"]') === null,
    );
    expect(shown).toHaveLength(1);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("lines that share a time and speaker still get their own key", () => {
    expect(lineKeys([reporterLine, reporterLine])).toEqual([
      `${reporterLine.at.utc}:reporter:0`,
      `${reporterLine.at.utc}:reporter:1`,
    ]);
  });
});

describe("a draft that cannot be opened", () => {
  const refused = (code: string, copyKey: string, retryAt: ErrorEnvelope["retryAt"] = null) =>
    ({ error: { code, copyKey, params: { limit: 2000 } }, fields: [], retryAt, draft: null }) as ErrorEnvelope;
  const draw = (envelope: ErrorEnvelope) =>
    renderPage(
      <Page texts={ALL_TEXTS} publicPage={false}>
        <RefusedScreen envelope={envelope} />
      </Page>,
    );

  test("an owner's expired draft says so and offers a new one", async () => {
    draw(refused("draft.expired", "card.expired.body"));
    expect(await screen.findByRole("heading", { level: 1, name: "Laporan sudah kedaluwarsa" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Buat laporan baru" })).toBeTruthy();
  });

  test("a phone that sent no report is told it has none, with both ways on and no word of a sign-in", async () => {
    draw(refused("auth.signInFirst", "error.auth.signInFirst"));
    expect(await screen.findByRole("heading", { level: 1, name: "Laporan tidak ditemukan" })).toBeTruthy();
    expect(screen.getByText(/Buka laporan dari perangkat/)).toBeTruthy();
    expect(screen.queryByText(/Masuk dulu/)).toBeNull();
    for (const name of ["Laporan dari perangkat lain", "Buat laporan baru"])
      expect(screen.getByRole("link", { name })).toBeTruthy();
  });

  test("not found, and a read limit, are named as they are", async () => {
    draw(refused("draft.notFound", "error.draft.notFound"));
    expect(await screen.findByRole("heading", { level: 1, name: "Laporan tidak ditemukan" })).toBeTruthy();
    expect(screen.getByText(/^Laporan ini tidak ada atau tidak bisa dibuka/).tagName).toBe("P");
    draw(refused("request.refused", "error.request.refused"));
    expect(await screen.findByRole("heading", { level: 1, name: /Halaman ini tidak bisa mengirim/ })).toBeTruthy();
    draw(
      refused("limit.address.draftReads", "limit.address.draftReads", { utc: "2026-11-23T03:00:00.000Z", zone: "WIB" }),
    );
    expect(await screen.findByRole("heading", { level: 1, name: /pembukaan laporan/ })).toBeTruthy();
  });
});

describe("what a photo leaves in place", () => {
  type Photos = Extract<DraftBody["card"], { kind: "photos" }>;
  const card = SAMPLE_DRAFTS.photos.card as Photos;
  const [first, second] = card.photos as [Photos["photos"][number], Photos["photos"][number]];
  // The conversation at a revision of its own: the card's name is the revision's, as the server names it.
  const at = (revision: number, photos: Photos["photos"], extra: Partial<DraftBody> = {}): DraftBody => ({
    ...SAMPLE_DRAFTS.photos,
    revision,
    card: { ...card, cardId: `c-${revision}`, photos },
    ...extra,
  });
  // The page in its router, each post told the next of these answers, then leading to the next of these drafts.
  const open = (drafts: DraftBody[], answers: DraftAnswer[] = []) => {
    const Stub = createRoutesStub([
      {
        path: "/report/d",
        Component: Drawn,
        HydrateFallback: Nothing,
        loader: () => drafts[0],
        action: () => {
          const answer = answers.shift();
          if (answer) return answer;
          drafts.shift();
          return redirect("/report/d");
        },
      },
    ]);
    render(<Stub initialEntries={["/report/d"]} />);
  };
  const box = () => screen.getByRole("textbox", { name: "Pesan" }) as HTMLTextAreaElement;
  // As a finger or a key does: the button has the focus as it is pressed.
  const press = (name: string) => {
    const button = screen.getByRole("button", { name });
    button.focus();
    fireEvent.click(button);
  };

  test("a photo taken back leaves its card and the words being written; a message sent empties the box", async () => {
    open([at(3, [first, second]), at(4, [second]), at(5, [second])]);
    const region = await screen.findByRole("region", { name: "Foto kejadian" });
    fireEvent.change(box(), { target: { value: "air naik" } });
    press("Hapus foto 1");
    await screen.findByText("1 dari 10 foto");
    expect(screen.getByRole("region", { name: "Foto kejadian" })).toBe(region);
    expect(box().value).toBe("air naik");
    // Its "Hapus" went with it: the photo now in its place has the focus.
    const next = screen.getByRole("img", { name: "Foto 1" }).closest("li");
    await waitFor(() => expect(document.activeElement).toBe(next));
    fireEvent.click(screen.getByRole("button", { name: "Kirim pesan" }));
    await waitFor(() => expect(box().value).toBe(""));
    expect(screen.getByRole("region", { name: "Foto kejadian" })).not.toBe(region);
  });

  test("while a photo is made ready no message goes: it would take the photo's turn", async () => {
    // The phone never says where it is.
    vi.stubGlobal("navigator", { ...navigator, geolocation: { getCurrentPosition: () => {} } });
    open([at(3, []), at(4, [])]);
    const camera = await screen.findByLabelText("Ambil foto");
    const send = screen.getByRole("button", { name: "Kirim pesan" });
    const take = (type: string) =>
      fireEvent.change(camera, { target: { files: [new File([new Uint8Array(4)], "foto", { type })] } });
    take("image/png");
    await screen.findByText(/^Foto tidak terbaca/);
    await waitFor(() => expect(send.getAttribute("aria-disabled")).toBeNull());
    take("image/jpeg");
    await waitFor(() => expect(send.getAttribute("aria-disabled")).toBe("true"));
    fireEvent.change(box(), { target: { value: "air naik" } });
    fireEvent.click(send);
    fireEvent.keyDown(box(), { key: "Enter" });
    expect(send.getAttribute("aria-label")).toBe("Kirim pesan");
    expect(box().value).toBe("air naik");
    vi.unstubAllGlobals();
  });

  test("the last photo taken back leaves the focus to the count", async () => {
    open([at(3, [first]), at(4, [])]);
    await screen.findByText("1 dari 10 foto");
    press("Hapus foto 1");
    const count = await screen.findByText("0 dari 10 foto");
    await waitFor(() => expect(document.activeElement).toBe(count));
  });

  test("a photo that came is brought into sight with its count and the camera, which takes a focus let go", async () => {
    const scrolled: Element[] = [];
    vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (this: Element) {
      scrolled.push(this);
    });
    open([at(3, []), at(4, [first]), at(5, [first, second])]);
    await screen.findByText("0 dari 10 foto");
    const camera = screen.getByLabelText("Ambil foto") as HTMLInputElement;
    const lanjut = screen.getByRole("button", { name: "Lanjut" });
    camera.focus();
    scrolled.length = 0;
    // The answer to any post is the next draft, here with a photo more.
    fireEvent.click(lanjut);
    const count = await screen.findByText("1 dari 10 foto");
    await waitFor(() => expect(scrolled).toEqual([camera.form]));
    expect(camera.form?.contains(count)).toBe(true);
    expect(document.activeElement).toBe(camera);
    camera.blur();
    fireEvent.click(lanjut);
    await screen.findByText("2 dari 10 foto");
    await waitFor(() => expect(document.activeElement).toBe(count));
    expect(scrolled).toEqual([camera.form, camera.form]);
    vi.restoreAllMocks();
  });

  test("a refusal is brought into sight over a long card; an answer sent again leaves the focus on its card", async () => {
    const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
    const again = new FormData();
    again.set("action", "turn");
    open(
      [at(3, [first]), at(4, [first])],
      [
        { envelope: { ...SAMPLE_STALE_TURN, draft: null }, posted: {}, networkLost: false },
        { envelope: null, posted: {}, networkLost: true, unsent: again },
      ],
    );
    await screen.findByRole("heading", { name: "Foto kejadian" });
    press("Lanjut");
    const alert = await screen.findByRole("alert");
    await waitFor(() => expect(scrolled.mock.contexts).toContain(alert.querySelector("p")));
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "Lanjut" }));
    press("Lanjut");
    await screen.findByRole("button", { name: "Kirim lagi" });
    press("Kirim lagi");
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    const heading = screen.getByRole("heading", { name: "Foto kejadian" });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    vi.restoreAllMocks();
  });

  test("the next card arrives new, with the focus on its question", async () => {
    open([at(3, [first]), { ...SAMPLE_DRAFTS.numberForm, revision: 4 }]);
    await screen.findByRole("heading", { name: "Foto kejadian" });
    press("Lanjut");
    const heading = await screen.findByRole("heading", { name: "Korban" });
    await waitFor(() => expect(document.activeElement).toBe(heading));
  });
});

test("what is answered is told as it comes, the same words too, and never again", async () => {
  const { numberForm } = SAMPLE_DRAFTS;
  // One message at each second, met with the same answer.
  const after = (messages: number): DraftBody => ({
    ...numberForm,
    revision: messages,
    transcript: Array.from({ length: messages }, (_, second) => {
      const at = { utc: `2026-11-23T03:00:0${second}.000Z`, zone: "WIB" as const };
      const says = { speaker: "assistant" as const, params: {}, at };
      return [
        { ...reporterLine, at },
        { ...says, copyKey: "reply.kept", cardKind: null },
        { ...says, copyKey: "group.victims.label", cardKind: "numberForm" },
      ];
    }).flat(),
  });
  const kept = text("reply.kept");
  const limited: DraftAnswer = { envelope: { ...limit, draft: null }, posted: {}, networkLost: false };
  const lost: DraftAnswer = { envelope: null, posted: {}, networkLost: true };
  const drafts = [after(1), after(2), after(3), after(2)];
  const refused = [limited, limited, lost];
  renderPage(<LivePage />, {
    loader: () => page(drafts[0] as DraftBody),
    action: () => {
      if (drafts.length === 1) return refused.shift();
      drafts.shift();
      return redirect("/report/d");
    },
  });
  // Out of the card, which says for itself that an answer is on its way.
  const said = () => [...document.querySelectorAll('[role="status"].sr-only > p')];
  const press = () => fireEvent.click(screen.getByRole("button", { name: "Simpan jawaban" }));
  const told = async (words: string) => {
    const [before] = said();
    press();
    await waitFor(() => expect(said()[0]).not.toBe(before));
    await waitFor(() => expect(said()[0]?.textContent).toContain(words));
  };
  const silent = async () => {
    press();
    await waitFor(() => expect(said()).toEqual([]));
    await act(() => new Promise((passed) => setTimeout(passed, 400)));
    expect(said()).toEqual([]);
  };
  await screen.findByRole("button", { name: "Simpan jawaban" });
  await told(kept);
  await told(kept);
  // A step back, to where the answer told before stands again.
  await silent();
  await told("20 pesan per menit");
  await told("20 pesan per menit");
  // What did not get through has its own alert.
  await silent();
  expect(screen.getByRole("alert")).toBeTruthy();
});

test("before the reporter says anything the box asks for the story; after, for an answer", async () => {
  const { transcript } = SAMPLE_DRAFTS.placeSearch;
  const quiet = { ...SAMPLE_DRAFTS.placeSearch, transcript: transcript.filter((line) => line.speaker !== "reporter") };
  const view = renderPage(<DraftScreen page={page(quiet)} acted={null} />);
  expect((await screen.findByRole("textbox", { name: "Pesan" })).getAttribute("placeholder")).toBe(
    "Ceritakan apa yang terjadi",
  );
  view.unmount();
  const told = { ...quiet, transcript: [...quiet.transcript, reporterLine] };
  renderPage(<DraftScreen page={page(told)} acted={null} />);
  expect((await screen.findByRole("textbox", { name: "Pesan" })).getAttribute("placeholder")).toBe(
    "Tulis jawaban Anda",
  );
});
