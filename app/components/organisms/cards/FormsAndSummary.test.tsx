import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import type { Card } from "../../../../src/contract/card";
import type { DraftBody } from "../../../../src/contract/draft";
import type { ErrorEnvelope } from "../../../../src/contract/errors";
import { SAMPLE_DRAFTS } from "../../../../src/testing/samples";
import { never, renderDraft } from "../../../testing/render";
import { CardView } from "../CardView";
import { useDraftView } from "./CardShell";
import { dateFocusTarget } from "./TimeCards";

function Lonely() {
  useDraftView();
  return null;
}

const refusal = (fields: ErrorEnvelope["fields"], code = "request.invalidFields"): ErrorEnvelope =>
  ({ error: { code, copyKey: `error.${code}`, params: {} }, fields, retryAt: null, draft: null }) as ErrorEnvelope;
const draw = (draft: DraftBody, options: Parameters<typeof renderDraft>[2] = {}) =>
  renderDraft(<CardView card={draft.card} />, draft, options);

describe("number forms", () => {
  test("each box has its label, unit and definition; the card answers all at once or saves", async () => {
    draw(SAMPLE_DRAFTS.numberForm, { action: never });
    const dead = await screen.findByLabelText(/Meninggal/);
    expect(dead.getAttribute("name")).toBe("dead");
    expect(dead.getAttribute("inputmode")).toBe("numeric");
    expect(dead.getAttribute("placeholder")).toBeNull();
    expect(screen.getAllByText("orang")).toHaveLength(3);
    expect((dead as HTMLInputElement).labels?.[0]?.textContent).toMatch(/\S orang$/);
    fireEvent.click(screen.getByRole("button", { name: "Tidak ada semua" }));
    await screen.findByRole("button", { name: "Menyimpan jawaban..." });
  });

  test("a refused box keeps every value, shows its error under it and takes focus", async () => {
    draw(SAMPLE_DRAFTS.numberForm, {
      envelope: refusal([
        { fieldId: "injured", copyKey: "fieldError.wholeNumber", params: { label: "field.injured.label" } },
      ]),
      posted: { dead: ["2"], injured: ["1,5"] },
    });
    const injured = (await screen.findByLabelText(/Luka-luka/)) as HTMLInputElement;
    expect((screen.getByLabelText(/Meninggal/) as HTMLInputElement).value).toBe("2");
    expect(injured.value).toBe("1,5");
    expect(injured.getAttribute("aria-invalid")).toBe("true");
    expect(injured.getAttribute("aria-describedby")).toBe("injured-error");
    expect(screen.getByText(/Luka-luka diisi angka bulat/)).toBeTruthy();
    expect(document.activeElement).toBe(injured);
  });

  test("Enter saves the boxes: the first button of the form is an unseen save, never Tidak ada or Tidak tahu", async () => {
    for (const sample of [SAMPLE_DRAFTS.numberForm, SAMPLE_DRAFTS.neighbourhood]) {
      const { container, unmount } = draw(sample);
      await screen.findByRole("button", { name: "Simpan jawaban" });
      const box = container.querySelector<HTMLInputElement>("input[inputmode=numeric]");
      const first = box?.form?.querySelector("button");
      expect([first?.name, first?.value, first?.tabIndex]).toEqual(["intent", "save", -1]);
      expect(first?.getAttribute("aria-hidden")).toBe("true");
      unmount();
    }
  });

  test("a form with neither form action offers only the save", async () => {
    const card = { ...SAMPLE_DRAFTS.numberForm.card, formActions: [] } as Card;
    draw({ ...SAMPLE_DRAFTS.numberForm, card });
    await screen.findByRole("button", { name: "Simpan jawaban" });
    expect(screen.queryByRole("button", { name: "Tidak ada semua" })).toBeNull();
  });

  test("RT and RW sit side by side with Tidak tahu and the save", async () => {
    const card = SAMPLE_DRAFTS.neighbourhood.card as Extract<Card, { kind: "neighbourhood" }>;
    const fields = card.fields.map((box) => ({ ...box, labelKey: `field.neighbourhood.${box.id}` }));
    draw(
      { ...SAMPLE_DRAFTS.neighbourhood, card: { ...card, fields } },
      {
        envelope: refusal([
          { fieldId: "rw", copyKey: "fieldError.digits", params: { label: "field.neighbourhood.rw" } },
        ]),
        posted: { rt: ["4"], rw: ["abcd"] },
      },
    );
    expect(((await screen.findByLabelText("RT")) as HTMLInputElement).value).toBe("4");
    expect(document.activeElement).toBe(screen.getByLabelText("RW"));
    expect(screen.getByRole("button", { name: "Tidak tahu" }).getAttribute("value")).toBe("unknown");
  });

  test("an RT told in the story stands in its box, to confirm with one press", async () => {
    const card = SAMPLE_DRAFTS.neighbourhood.card as Extract<Card, { kind: "neighbourhood" }>;
    const fields = card.fields.map((box) => ({
      ...box,
      labelKey: `field.neighbourhood.${box.id}`,
      value: box.id === "rt" ? "04" : null,
    }));
    draw({ ...SAMPLE_DRAFTS.neighbourhood, card: { ...card, fields } });
    expect(((await screen.findByLabelText("RT")) as HTMLInputElement).value).toBe("04");
    expect((screen.getByLabelText("RW") as HTMLInputElement).value).toBe("");
  });

  test("a text question counts what is typed, live with script", async () => {
    draw(SAMPLE_DRAFTS.textQuestion);
    const box = await screen.findByRole("textbox");
    expect(screen.getByText("0 dari 300 huruf")).toBeTruthy();
    fireEvent.input(box, { target: { value: "balai" } });
    expect(screen.getByText("5 dari 300 huruf")).toBeTruthy();
    expect(screen.getByText(/Jangan tulis nama orang/)).toBeTruthy();
  });

  test("a text question with no limit counts to 0", async () => {
    const card = SAMPLE_DRAFTS.textQuestion.card as Extract<Card, { kind: "textQuestion" }>;
    const bare = { ...card, promptKey: null, fields: card.fields.map((box) => ({ ...box, maxLength: null })) };
    draw({ ...SAMPLE_DRAFTS.textQuestion, card: bare });
    expect(await screen.findByText("0 dari 0 huruf")).toBeTruthy();
  });
});

describe("the time card", () => {
  test("four days, a date shown by CSS, the hour with its zone, and no hour", async () => {
    draw(SAMPLE_DRAFTS.timeCard);
    expect(await screen.findByLabelText("Hari ini")).toBeTruthy();
    expect(screen.getAllByRole("radio")).toHaveLength(4);
    expect(screen.getByText("WIT")).toBeTruthy();
    const date = screen.getByLabelText("Tanggal") as HTMLInputElement;
    expect([date.min, date.max]).toEqual(["2026-10-24", "2026-11-23"]);
    expect(screen.getByLabelText("Tidak tahu jamnya").getAttribute("value")).toBe("hourUnknown");
    // Large letters take the zone to a line of its own, so the page never slides sideways.
    expect(screen.getByText("WIT").parentElement?.className).toContain("flex-wrap");
  });

  test("a refused date focuses the picked day, or the date box when Tanggal lain is picked", async () => {
    const tooOld = refusal([
      { fieldId: "date", copyKey: "fieldError.time.tooOld", params: { label: "card.timeCard.date" } },
    ]);
    draw(SAMPLE_DRAFTS.timeCard, { envelope: tooOld, posted: { optionIds: ["otherDate"], date: ["2026-01-01"] } });
    const date = await screen.findByLabelText("Tanggal");
    expect(document.activeElement).toBe(date);
    expect(date.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText(/lebih dari 30 hari lalu/)).toBeTruthy();
    expect(dateFocusTarget(["yesterday"])).toBe("day-yesterday");
    expect(dateFocusTarget(null)).toBe("day-today");
    expect(dateFocusTarget(["otherDate"])).toBe("date");
  });

  test("a refused hour focuses the hour", async () => {
    const hour = refusal([
      { fieldId: "hour", copyKey: "fieldError.time.hourFormat", params: { label: "card.timeCard.hour" } },
    ]);
    draw(SAMPLE_DRAFTS.timeCard, { envelope: hour, posted: { optionIds: ["today"], hour: ["25"] } });
    const hourBox = await screen.findByLabelText("Jam");
    await waitFor(() => expect(document.activeElement?.id).toBe(hourBox.id));
  });

  const posts: FormData[] = [];
  const taking = {
    action: async ({ request }: { request: Request }) => {
      posts.push(await request.formData());
      return null;
    },
  };
  const save = () => fireEvent.click(screen.getByRole("button", { name: "Simpan jawaban" }));

  test("a date or an hour the answer picked has hidden never holds the save back", async () => {
    draw(SAMPLE_DRAFTS.timeCard, taking);
    fireEvent.click(await screen.findByLabelText("Tanggal lain"));
    // Older than the box takes, so the browser's own check would refuse it.
    fireEvent.change(screen.getByLabelText("Tanggal"), { target: { value: "2026-09-24" } });
    fireEvent.click(screen.getByLabelText("Sudah lebih dari 30 hari"));
    save();
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]?.getAll("optionIds")).toEqual(["olderThan30Days"]);
  });

  test("half an hour typed is told beside it and sends nothing, until it is whole or no longer asked", async () => {
    posts.length = 0;
    draw(SAMPLE_DRAFTS.timeCard, taking);
    const hour = (await screen.findByLabelText("Jam")) as HTMLInputElement;
    // The browser holds "14:--" as an empty box with bad input.
    const half = vi.fn(() => ({ badInput: true }));
    Object.defineProperty(hour, "validity", { get: half });
    fireEvent.click(screen.getByLabelText("Hari ini"));
    save();
    expect((await screen.findByText(/^Jam belum terbaca/)).closest("p")?.id).toBe("hour-error");
    expect(document.activeElement).toBe(hour);
    // Told at every press.
    (document.activeElement as HTMLElement).blur();
    save();
    await waitFor(() => expect(document.activeElement).toBe(hour));
    expect(posts).toEqual([]);
    // Said not to be known, or too long ago to ask, it is let go.
    fireEvent.click(screen.getByLabelText("Tidak tahu jamnya"));
    save();
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(screen.queryByText(/^Jam belum terbaca/)).toBeNull();
    fireEvent.click(screen.getByLabelText("Tidak tahu jamnya"));
    fireEvent.click(screen.getByLabelText("Sudah lebih dari 30 hari"));
    save();
    await waitFor(() => expect(posts).toHaveLength(2));
    half.mockReturnValue({ badInput: false });
    fireEvent.click(screen.getByLabelText("Hari ini"));
    save();
    await waitFor(() => expect(posts).toHaveLength(3));
  });

  test("the day the story told is marked and picked, and gives way to one the reporter picked", async () => {
    const card = SAMPLE_DRAFTS.timeCard.card as Extract<Card, { kind: "timeCard" }>;
    const options = card.options.map((option) => ({ ...option, guess: option.id === "olderThan30Days" }));
    const told = { ...SAMPLE_DRAFTS.timeCard, card: { ...card, options } };
    const picked = () => screen.getAllByRole<HTMLInputElement>("radio").filter((day) => day.checked);
    const { unmount } = draw(told);
    expect(await screen.findAllByText("Sesuai cerita Anda")).toHaveLength(1);
    expect(picked().map((day) => day.value)).toEqual(["olderThan30Days"]);
    expect(picked()[0]?.closest("label")?.textContent).toContain("Sesuai cerita Anda");
    unmount();
    draw(told, { posted: { optionIds: ["today"] } });
    expect(await screen.findByText("Sesuai cerita Anda")).toBeTruthy();
    expect(picked().map((day) => day.value)).toEqual(["today"]);
  });

  test("a time card with fewer choices and no date box still draws", async () => {
    const card = SAMPLE_DRAFTS.timeCard.card as Extract<Card, { kind: "timeCard" }>;
    const short = { ...card, fields: [], options: card.options.filter((option) => option.id === "today") };
    draw({ ...SAMPLE_DRAFTS.timeCard, card: short });
    expect(await screen.findAllByRole("radio")).toHaveLength(1);
    expect(screen.getByLabelText("Tidak tahu jamnya")).toBeTruthy();
  });
});

describe("what the reporter's story told", () => {
  test("shows the story, each step it answers with the words, and what else it told", async () => {
    draw(SAMPLE_DRAFTS.chronologyCheck);
    expect(await screen.findByRole("heading", { name: "Dari cerita Anda" })).toBeTruthy();
    expect(screen.getByText("Ini yang saya tangkap dari cerita Anda. Sudah benar?")).toBeTruthy();
    expect(screen.getByText("Cerita Anda")).toBeTruthy();
    expect(screen.getByText(/1 rumah roboh/)).toBeTruthy();
    const rows = screen.getAllByRole("listitem");
    expect(rows).toHaveLength(3);
    expect(rows[1]?.textContent).toContain("Kata Anda: “Listrik padam dan tanah di jalan depan retak”");
    expect(rows[2]?.textContent).toContain("Rusak berat");
    expect(rows[2]?.textContent).toContain("1");
    expect(screen.getByRole("button", { name: "Benar, lanjut" }).getAttribute("value")).toBe("accept");
    expect(screen.getByRole("button", { name: "Periksa satu per satu" }).getAttribute("value")).toBe("review");
  });

  test("a none the story told shows as its state; a card with no prompt shows none", async () => {
    const card = SAMPLE_DRAFTS.chronologyCheck.card as Extract<Card, { kind: "chronologyCheck" }>;
    const none = { fieldId: "dead", state: "none" as const, value: null, origin: "quote" as const };
    draw({ ...SAMPLE_DRAFTS.chronologyCheck, card: { ...card, promptKey: null, rows: [], told: [none] } });
    const [row] = await screen.findAllByRole("listitem");
    expect(row?.textContent).toContain("Meninggal");
    expect(row?.textContent).toContain("tidak ada");
    expect(screen.queryByText("Ini yang saya tangkap dari cerita Anda. Sudah benar?")).toBeNull();
  });

  test("a story that answers no step shows only itself and Benar, lanjut", async () => {
    const card = SAMPLE_DRAFTS.chronologyCheck.card as Extract<Card, { kind: "chronologyCheck" }>;
    const accept = card.options.filter((option) => option.id === "accept");
    draw({ ...SAMPLE_DRAFTS.chronologyCheck, card: { ...card, rows: [], told: [], options: accept } });
    expect(await screen.findByText(/1 rumah roboh/)).toBeTruthy();
    expect(screen.queryAllByRole("listitem")).toHaveLength(0);
    expect(screen.queryByRole("button", { name: "Periksa satu per satu" })).toBeNull();
  });
});

describe("the chronology review", () => {
  test("the joined story shows, the note opens on a refusal and keeps its text", async () => {
    draw(SAMPLE_DRAFTS.chronologyReview, {
      envelope: refusal([
        {
          fieldId: "note",
          copyKey: "fieldError.text.tooLong",
          params: { label: "card.chronologyReview.add", length: 301, max: 300 },
        },
      ]),
      posted: { note: ["x"] },
    });
    expect(await screen.findByText(/Hujan dengan intensitas tinggi/)).toBeTruthy();
    expect(document.querySelector("details")?.open).toBe(true);
    expect(document.activeElement).toBe(screen.getByRole("textbox"));
    expect(screen.getByRole("button", { name: "Tidak ada, lanjut" }).getAttribute("value")).toBe("done");
  });

  test("closed and empty by default, even with a non-chronology value", async () => {
    const card = SAMPLE_DRAFTS.chronologyReview.card as Extract<Card, { kind: "chronologyReview" }>;
    draw({ ...SAMPLE_DRAFTS.chronologyReview, card: { ...card, chronology: { kind: "text", text: "x" }, fields: [] } });
    expect(await screen.findByText("0 dari 0 huruf")).toBeTruthy();
    draw({ ...SAMPLE_DRAFTS.chronologyReview, card: { ...card, promptKey: null } });
    expect(await screen.findByText("0 dari 0 huruf")).toBeTruthy();
    expect(document.querySelector("details")?.open).toBe(false);
  });

  test("Tambah keterangan opens the box in sight with the focus in it; closed again, nothing moves", async () => {
    draw(SAMPLE_DRAFTS.chronologyReview);
    await screen.findByText("0 dari 300 huruf");
    const part = document.querySelector("details") as HTMLDetailsElement;
    const seen = vi.spyOn(part, "scrollIntoView").mockImplementation(() => {});
    part.open = true;
    fireEvent(part, new Event("toggle"));
    expect(document.activeElement).toBe(screen.getByRole("textbox"));
    expect(seen).toHaveBeenCalledTimes(1);
    part.open = false;
    fireEvent(part, new Event("toggle"));
    expect(seen).toHaveBeenCalledTimes(1);
  });
});

describe("summary and the end of a draft", () => {
  test("the summary shows percent, kept-until, the 112 line, the reporter, groups with Ubah, and the states", async () => {
    draw(SAMPLE_DRAFTS.summary, { action: never });
    expect(await screen.findByText("Lengkap 62 persen")).toBeTruthy();
    expect(screen.getByText(/disimpan sampai pukul 08\.01 WIB, 24 November 2026/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Telepon 112" })).toBeTruthy();
    expect(screen.getByText("Pelapor: Uji Satu (Petugas BPBD)")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Ubah Korban" }).textContent).toBe("Ubah");
    expect(screen.getByText("Rusak berat: 3 rumah")).toBeTruthy();
    expect(screen.getByText("Meninggal:").textContent).toBe("Meninggal: tidak ada");
    expect(screen.getByText("Hilang:").textContent).toBe("Hilang: tidak tahu");
    expect(screen.getByText("Luka-luka:").textContent).toBe("Luka-luka: belum didata");
    expect(screen.getByText("2 foto, 1 dengan lokasi terekam")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Kirim" }));
    await screen.findByRole("button", { name: "Mengirim laporan..." });
  });

  test("an emergency's summary says so with what was told of victims, in place of how complete it is", async () => {
    const card = SAMPLE_DRAFTS.summary.card as Extract<Card, { kind: "summary" }>;
    draw({ ...SAMPLE_DRAFTS.summary, card: { ...card, emergency: { victims: "yes" } } });
    expect(await screen.findByText("Laporan darurat, sedang berlangsung")).toBeTruthy();
    expect(screen.getByText("Orang terluka, hilang, atau terjebak: Ya, ada")).toBeTruthy();
    expect(screen.queryByText(/^Lengkap/)).toBeNull();
  });

  test("answers that disagree with no victims are named by part, and Kirim stays", async () => {
    const card = SAMPLE_DRAFTS.summary.card as Extract<Card, { kind: "summary" }>;
    const row = (fieldId: string, optionId: string) => ({
      fieldId,
      state: "value" as const,
      value: { kind: "options" as const, optionIds: [optionId], otherText: null },
      origin: "tappedOption" as const,
    });
    const conflicts = [
      { groupId: "event", copyKey: "chronology.landslide.step4.option.peopleBuried.label", row: null },
      { groupId: "rescue", copyKey: null, row: row("trapped", "seen") },
      { groupId: "rescue", copyKey: null, row: row("medicalHelp", "seriousInjuries") },
    ];
    draw({ ...SAMPLE_DRAFTS.summary, card: { ...card, conflicts } });
    const title = await screen.findByRole("heading", { name: "Ada jawaban yang belum cocok" });
    const parts = within(title.parentElement as HTMLElement).getAllByRole("listitem");
    expect(parts.map((part) => [...part.children].map((line) => line.textContent))).toEqual([
      ["Kejadian", "Ada orang tertimbun"],
      [
        "Penyelamatan dan medis",
        "Orang terjebak: Ya, ada yang terlihat atau terdengar",
        "Butuh pertolongan medis: Ada luka berat, belum dibawa berobat",
      ],
    ]);
    expect(screen.getByRole("button", { name: "Kirim" })).toBeTruthy();
  });

  test("a summary whose answers agree has no such note", async () => {
    draw(SAMPLE_DRAFTS.summary);
    expect(await screen.findByRole("button", { name: "Kirim" })).toBeTruthy();
    expect(screen.queryByText("Ada jawaban yang belum cocok")).toBeNull();
  });

  test("a summary with no photos says so", async () => {
    const card = SAMPLE_DRAFTS.summary.card as Extract<Card, { kind: "summary" }>;
    draw({ ...SAMPLE_DRAFTS.summary, card: { ...card, photos: { count: 0, withPlace: 0 } } });
    expect(await screen.findByText("Tanpa foto")).toBeTruthy();
    cleanup();
    draw({ ...SAMPLE_DRAFTS.summary, card: { ...card, photos: { count: 0, withPlace: 0 }, videos: 2 } });
    expect(await screen.findByText("2 video")).toBeTruthy();
    expect(screen.queryByText("Tanpa foto")).toBeNull();
  });

  test("a failed send says so above Kirim and keeps focus on it", async () => {
    draw(SAMPLE_DRAFTS.summary, { envelope: refusal([], "send.failed") });
    const send = await screen.findByRole("button", { name: "Kirim" });
    expect(screen.getByRole("alert").textContent).toContain("Laporan belum terkirim");
    expect(send.id).toBe("send");
  });

  test("a confirm says what is lost, the accept and the way back each in a row", async () => {
    draw(SAMPLE_DRAFTS.confirm);
    expect(await screen.findByRole("heading", { name: "Batalkan laporan ini?" })).toBeTruthy();
    const kinds = [...document.querySelectorAll<HTMLInputElement>('input[name="kind"]')].map((input) => input.value);
    expect(kinds).toEqual(["confirm", "dismiss"]);
  });

  test("a confirm with no body still draws", async () => {
    draw({ ...SAMPLE_DRAFTS.confirm, card: { ...SAMPLE_DRAFTS.confirm.card, promptKey: null } as Card });
    expect(await screen.findByRole("button", { name: "Lanjutkan mengisi" })).toBeTruthy();
  });

  test("a cancelled report says so", async () => {
    draw(SAMPLE_DRAFTS.cancelled);
    expect(await screen.findByText("Isi laporan sudah dihapus. Tidak ada yang terkirim.")).toBeTruthy();
    draw({ ...SAMPLE_DRAFTS.cancelled, card: { ...SAMPLE_DRAFTS.cancelled.card, promptKey: null } as Card });
  });

  test("an answer that did not go says why and offers to send it again; the card stays", async () => {
    draw(SAMPLE_DRAFTS.numberForm, { networkLost: true, unsent: new FormData() });
    // With signal it ran out of time.
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/belum terkirim karena sambungan terlalu lambat/);
    // Focus moves to the notice's line, so the retry is the next Tab stop.
    expect(document.activeElement?.textContent).toMatch(/belum terkirim karena sambungan terlalu lambat/);
    expect(screen.getByRole("button", { name: "Kirim lagi" })).toBeTruthy();
    expect(document.querySelector('[data-card-kind="numberForm"]')).not.toBeNull();
  });

  test("with no signal the answer that did not go names the signal", async () => {
    const offline = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    draw(SAMPLE_DRAFTS.numberForm, { networkLost: true });
    expect((await screen.findByRole("alert")).textContent).toContain("Sambungan terputus");
    // Nothing was posted from this card, so there is nothing to send again.
    expect(screen.queryByRole("button", { name: "Kirim lagi" })).toBeNull();
    offline.mockRestore();
  });

  test("a card drawn outside its draft page is a programming mistake", () => {
    expect(() => render(<Lonely />)).toThrow("outside its draft page");
  });
});

describe("cards with the least the contract allows", () => {
  test("no prompt, no definition and no unit still draw a usable card", async () => {
    const form = SAMPLE_DRAFTS.numberForm.card as Extract<Card, { kind: "numberForm" }>;
    const bare = {
      ...form,
      promptKey: null,
      fields: form.fields
        .slice(0, 1)
        .map((box) => ({ ...box, id: "notAField", labelKey: "field.dead.label", definitionKey: null })),
    };
    draw({ ...SAMPLE_DRAFTS.numberForm, card: bare });
    const box = await screen.findByLabelText("Meninggal");
    expect(box.getAttribute("aria-describedby")).toBeNull();
    const rtrw = SAMPLE_DRAFTS.neighbourhood.card as Extract<Card, { kind: "neighbourhood" }>;
    const neighbourhood = {
      ...rtrw,
      fields: rtrw.fields.map((field) => ({ ...field, labelKey: `field.neighbourhood.${field.id}` })),
    };
    for (const sample of [
      { ...SAMPLE_DRAFTS.neighbourhood, card: neighbourhood },
      SAMPLE_DRAFTS.textQuestion,
      SAMPLE_DRAFTS.timeCard,
    ]) {
      draw({ ...sample, card: { ...sample.card, promptKey: null } as Card });
      await screen.findAllByRole("heading");
    }
  });

  test("a citizen reporter is named as such", async () => {
    const card = SAMPLE_DRAFTS.summary.card as Extract<Card, { kind: "summary" }>;
    draw({ ...SAMPLE_DRAFTS.summary, card: { ...card, reporter: { name: "Uji Dua", role: "citizen" } } });
    expect(await screen.findByText("Pelapor: Uji Dua (Warga)")).toBeTruthy();
  });

  test("a cancelled card with no body draws its heading", async () => {
    draw({ ...SAMPLE_DRAFTS.cancelled, card: { ...SAMPLE_DRAFTS.cancelled.card, promptKey: null } as Card });
    expect(await screen.findByRole("heading", { name: "Laporan dibatalkan" })).toBeTruthy();
    expect(screen.queryByText(/Isi laporan sudah dihapus/)).toBeNull();
  });
});
