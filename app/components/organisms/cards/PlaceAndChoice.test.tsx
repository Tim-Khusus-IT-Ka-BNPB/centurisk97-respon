import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { useLoaderData } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { Card } from "../../../../src/contract/card";
import type { DraftBody } from "../../../../src/contract/draft";
import type { ErrorEnvelope } from "../../../../src/contract/errors";
import { SAMPLE_DRAFTS } from "../../../../src/testing/samples";
import { draftView, never, renderDraft, renderPage } from "../../../testing/render";
import { CardView } from "../CardView";
import { DraftContext } from "./CardShell";

const withCard = (card: Card, extra: Partial<DraftBody> = {}): DraftBody => ({
  ...SAMPLE_DRAFTS.choice,
  card,
  ...extra,
});
const placeCard = SAMPLE_DRAFTS.placeSearch.card as Extract<Card, { kind: "placeSearch" }>;
type Places = NonNullable<typeof placeCard.places>;
const envelope = (code: string, copyKey: string, fields: ErrorEnvelope["fields"] = []): ErrorEnvelope =>
  ({ error: { code, copyKey, params: {} }, fields, retryAt: null, draft: null }) as ErrorEnvelope;

// The place card as its page draws it, from what the page's loader answers.
type Loaded = { readonly card: Card; readonly searchLost: boolean };
function Live() {
  const { card, searchLost } = useLoaderData<Loaded>();
  return (
    <DraftContext.Provider value={{ ...draftView(withCard(card)), searchLost }}>
      <CardView card={card} />
    </DraftContext.Provider>
  );
}

describe("place search", () => {
  test("an empty search shows the prompt and hint, and the heading takes focus", async () => {
    renderDraft(<CardView card={{ ...placeCard, query: null, places: null }} />, SAMPLE_DRAFTS.placeSearch);
    const heading = await screen.findByRole("heading", { name: "Lokasi kejadian" });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect(screen.getByText("Ketik paling sedikit 3 huruf.")).toBeTruthy();
    expect(screen.getByRole("searchbox", { name: "Cari tempat" }).getAttribute("name")).toBe("q");
  });

  test("results list the count and the cut, area rows open their villages, village rows answer", async () => {
    const places: Places = {
      ...(placeCard.places as Places),
      items: [
        {
          level: "district",
          code: "11.08.01",
          name: "Contoh",
          districtName: null,
          regencyName: "Aceh Utara",
          provinceName: "Aceh",
        },
        ...(placeCard.places as Places).items,
      ],
    };
    renderDraft(<CardView card={{ ...placeCard, places }} />, SAMPLE_DRAFTS.placeSearch, { action: never });
    expect(await screen.findByText(/2 dari 71 tempat cocok/)).toBeTruthy();
    expect(
      screen.getByRole("link", { name: /Kec\. Contoh, Aceh Utara, Aceh: lihat desa/ }).getAttribute("href"),
    ).toContain("?area=11.08.01");
    const village = screen.getByRole("button", { name: /Desa\/Kel\. Sukamaju/ });
    expect(village.getAttribute("name")).toBe("villageCode");
    expect(screen.getByText("Data wilayah per 25 Oktober 2026.")).toBeTruthy();
    expect(document.activeElement?.id).toBe("q");
    fireEvent.click(village);
    await waitFor(() => expect(village.textContent).toBe("Menyimpan jawaban..."));
    fireEvent.click(village);
  });

  test("a place the reporter named arrives searched, its words in the box, with the keyboard closed", async () => {
    renderDraft(<CardView card={{ ...placeCard, query: "desa Sukamaju", named: true }} />, SAMPLE_DRAFTS.placeSearch);
    const heading = await screen.findByRole("heading", { name: "Lokasi kejadian" });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect((screen.getByRole("searchbox", { name: "Cari tempat" }) as HTMLInputElement).value).toBe("desa Sukamaju");
    expect(screen.getByRole("button", { name: /Desa\/Kel\. Sukamaju/ })).toBeTruthy();
  });

  test("places found by a close spelling say so", async () => {
    const places: Places = { ...(placeCard.places as Places), similar: true };
    renderDraft(<CardView card={{ ...placeCard, places }} />, SAMPLE_DRAFTS.placeSearch, { action: never });
    expect(await screen.findByText(/ejaan yang mirip/)).toBeTruthy();
    expect(screen.queryByText(/^Dicari sebagai/)).toBeNull();
  });

  test("a name the words may have meant is asked about: over its places, or as a search for it", async () => {
    const listed: Places = { ...(placeCard.places as Places), suggestion: { text: "Jakarta", listed: true } };
    const { unmount } = renderDraft(<CardView card={{ ...placeCard, places: listed }} />, SAMPLE_DRAFTS.placeSearch, {
      action: never,
    });
    expect(await screen.findByText("Apakah maksudnya Jakarta?")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Apakah maksudnya Jakarta?" })).toBeNull();
    unmount();
    const offered: Places = { ...(placeCard.places as Places), suggestion: { text: "Pontianak", listed: false } };
    renderDraft(<CardView card={{ ...placeCard, places: offered }} />, SAMPLE_DRAFTS.placeSearch, { action: never });
    const link = await screen.findByRole("link", { name: "Apakah maksudnya Pontianak?" });
    expect(link.getAttribute("href")).toMatch(/\?q=Pontianak$/);
  });

  test("places found by a short name's full one say what it was read as", async () => {
    const places: Places = { ...(placeCard.places as Places), readAs: "Jakarta Utara" };
    renderDraft(<CardView card={{ ...placeCard, places }} />, SAMPLE_DRAFTS.placeSearch, { action: never });
    expect(await screen.findByText("Dicari sebagai Jakarta Utara.")).toBeTruthy();
  });

  test("a refused query sits under the box, tied to it, with focus on it", async () => {
    const refused = envelope("request.invalidFields", "error.request.invalidFields", [
      { fieldId: "q", copyKey: "fieldError.query.tooShort", params: {} },
    ]);
    renderDraft(<CardView card={{ ...placeCard, query: "su", places: null }} />, SAMPLE_DRAFTS.placeSearch, {
      envelope: refused,
    });
    const box = await screen.findByRole("searchbox");
    expect(box.getAttribute("aria-invalid")).toBe("true");
    expect(box.getAttribute("aria-describedby")).toContain("q-error");
    expect(document.getElementById("q-error")?.textContent).toContain("terlalu pendek");
    expect(document.activeElement).toBe(box);
  });

  test("with place data down, the notice and the 112 line show and the draft stays here", async () => {
    renderDraft(<CardView card={{ ...placeCard, places: null }} />, SAMPLE_DRAFTS.placeSearch, {
      envelope: envelope("place.unavailable", "error.place.unavailable"),
    });
    expect((await screen.findByRole("alert")).textContent).toContain("Pencarian tempat belum bisa dipakai");
    expect(screen.getByRole("link", { name: "Telepon 112" }).getAttribute("href")).toBe("tel:112");
  });

  test("a search on its way shows the loading line and placeholder rows", async () => {
    renderDraft(<CardView card={placeCard} />, SAMPLE_DRAFTS.placeSearch, {
      loader: ({ request }) => (new URL(request.url).searchParams.has("q") ? never() : null),
    });
    fireEvent.click(await screen.findByRole("button", { name: "Cari tempat" }));
    expect(await screen.findByText("Mencari tempat...")).toBeTruthy();
  });

  // A search or an area picked brings the next card.
  const live = (first: Card, next: (search: URLSearchParams) => Card, searchLost = false) =>
    renderPage(<Live />, {
      loader: ({ request }): Loaded => {
        const { search, searchParams } = new URL(request.url);
        return search === "" ? { card: first, searchLost: false } : { card: next(searchParams), searchLost };
      },
    });
  const moved = vi.fn();
  Element.prototype.scrollIntoView = function (this: Element, options) {
    moved(this.textContent, options);
  };
  afterEach(() => moved.mockClear());
  const results = placeCard.places as Places;
  const empty = { ...placeCard, query: null, places: null };

  test("the places a search found come up from under the message box, the box keeping focus", async () => {
    live(empty, (search) => ({ ...placeCard, query: search.get("q") }));
    const box = (await screen.findByRole("searchbox")) as HTMLInputElement;
    expect(moved).not.toHaveBeenCalled();
    box.focus();
    fireEvent.input(box, { target: { value: "sukamaju" } });
    fireEvent.click(screen.getByRole("button", { name: "Cari tempat" }));
    const count = await screen.findByText(/dari 71 tempat cocok/);
    expect(moved.mock.calls).toEqual([[count.textContent, { block: "start" }]]);
    expect(document.activeElement).toBe(box);
  });

  test("a search that found nothing leaves its box in view, and one that did not come back leaves the page still", async () => {
    live(empty, () => ({ ...placeCard, query: "zzqx", places: { ...results, items: [], total: 0 } }));
    fireEvent.click(await screen.findByRole("button", { name: "Cari tempat" }));
    await screen.findByText(/zzqx/);
    expect(moved.mock.calls.map(([, options]) => options)).toEqual([{ block: "nearest" }]);
    cleanup();
    moved.mockClear();
    live(empty, () => ({ ...placeCard }), true);
    fireEvent.click(await screen.findByRole("button", { name: "Cari tempat" }));
    await screen.findByRole("link", { name: "Cari lagi" });
    expect(moved).not.toHaveBeenCalled();
  });

  test("what was wrong with the word before is not said of the one being looked for", async () => {
    const problem = envelope("request.invalidFields", "error.request.invalidFields", [
      { fieldId: "q", copyKey: "fieldError.query.tooShort", params: {} },
    ]);
    renderDraft(<CardView card={empty} />, withCard(empty), {
      envelope: problem,
      loader: ({ request }) => (new URL(request.url).searchParams.has("q") ? never() : null),
    });
    const box = (await screen.findByRole("searchbox")) as HTMLInputElement;
    expect(box.getAttribute("aria-invalid")).toBe("true");
    fireEvent.input(box, { target: { value: "sukamaju" } });
    fireEvent.click(screen.getByRole("button", { name: "Cari tempat" }));
    await screen.findByText("Mencari tempat...");
    expect(box.getAttribute("aria-invalid")).not.toBe("true");
  });

  test("Cari lagi shows that it searches, once however often it is pressed, and its words stand down", async () => {
    let asked = 0;
    renderPage(<Live />, {
      entry: "/report/d?q=sukamaju",
      loader: () => {
        asked += 1;
        return asked === 1 ? ({ card: empty, searchLost: true } as Loaded) : never();
      },
    });
    const again = await screen.findByRole("link", { name: "Cari lagi" });
    const words = document.getElementById("not-sent") as HTMLElement;
    fireEvent.click(again);
    await waitFor(() => expect(again.textContent).toBe("Mencari tempat..."));
    expect(again.getAttribute("aria-disabled")).toBe("true");
    expect(words.closest(".invisible")).toBeTruthy();
    expect(fireEvent.click(again)).toBe(false);
    expect(asked).toBe(2);
  });

  test("the name asked about is searched as if typed: it stands in the box, its places in view and in focus", async () => {
    const offered = { ...placeCard, places: { ...results, suggestion: { text: "Pontianak", listed: false } } };
    live(offered, (search) => ({ ...placeCard, query: search.get("q") }));
    const link = await screen.findByRole("link", { name: "Apakah maksudnya Pontianak?" });
    link.focus();
    fireEvent.click(link);
    await waitFor(() => expect(moved).toHaveBeenCalledTimes(1));
    expect((screen.getByRole("searchbox") as HTMLInputElement).value).toBe("Pontianak");
    expect(document.activeElement).toBe(screen.getByText(/dari 71 tempat cocok/));
  });

  test("an area picked, one inside it, and the way back out each start at the card's question", async () => {
    const area = SAMPLE_DRAFTS.regencyVillages.card as Extract<Card, { kind: "regencyVillages" }>;
    const names = { name: "Contoh", districtName: null, regencyName: "Aceh Utara", provinceName: "Aceh" };
    const inside = { level: "district" as const, code: "11.08.01", ...names };
    const places = { ...(area.places as Places), districts: [] };
    const district = { ...area, query: null, areaCode: "11.08.01", areaLevel: "district" as const, places };
    live({ ...area, query: null, places: { ...places, districts: [inside] } }, () => district);
    const into = await screen.findByRole("link", { name: /Contoh/ });
    into.focus();
    fireEvent.click(into);
    await waitFor(() => expect(screen.queryByRole("link", { name: /Contoh/ })).toBeNull());
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 2 }));
    const back = screen.getByRole("link", { name: "Cari tempat lain" });
    back.focus();
    fireEvent.click(back);
    await screen.findByRole("link", { name: /Contoh/ });
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 2 }));
    expect(moved).not.toHaveBeenCalled();
  });

  test("the villages of an area have a filter, two columns when wide, and a way back", async () => {
    const card = SAMPLE_DRAFTS.regencyVillages.card;
    renderDraft(<CardView card={card} />, SAMPLE_DRAFTS.regencyVillages, {
      loader: ({ request }) => (new URL(request.url).searchParams.has("q") ? never() : null),
    });
    expect(await screen.findByRole("heading", { name: "Desa di Aceh Utara" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Cari tempat lain" })).toBeTruthy();
    expect((document.querySelector('input[name="area"]') as HTMLInputElement).value).toBe("11.08");
    fireEvent.click(screen.getByRole("button", { name: "Saring desa" }));
    expect(await screen.findByText("Memuat desa...")).toBeTruthy();
  });

  test("an area search with no village rows draws no answer form", async () => {
    const card = SAMPLE_DRAFTS.regencyVillages.card as Extract<Card, { kind: "regencyVillages" }>;
    const places = { ...(card.places as Places), items: [], total: 0 };
    renderDraft(<CardView card={{ ...card, query: "x", places }} />, SAMPLE_DRAFTS.regencyVillages);
    expect(await screen.findByText(/Tidak ada desa di Aceh Utara/)).toBeTruthy();
    expect(document.querySelector('button[name="villageCode"]')).toBeNull();
  });
});

describe("choice cards", () => {
  const hazard = SAMPLE_DRAFTS.choice.card as Extract<Card, { kind: "choice" }>;

  test("hazard tiles answer on tap, each with its own icon and note; the tapped one is busy", async () => {
    renderDraft(<CardView card={hazard} />, SAMPLE_DRAFTS.choice, { action: never });
    const flood = await screen.findByRole("button", { name: /^Banjir/ });
    expect(flood.getAttribute("name")).toBe("optionIds");
    expect(flood.querySelector("svg")).toBeTruthy();
    fireEvent.click(flood);
    await waitFor(() => expect(flood.textContent).toContain("Menyimpan jawaban..."));
    fireEvent.click(flood);
  });

  test("Ada korban points to the missing person form; no other card does", async () => {
    const victims: Card = {
      ...hazard,
      titleKey: "field.victims.label",
      promptKey: "field.victims.question",
      fieldId: "victims",
      options: [
        { ...(hazard.options[0] as (typeof hazard.options)[number]), id: "yes", labelKey: "option.victims.yes.label" },
      ],
    };
    renderDraft(<CardView card={victims} />, withCard(victims));
    expect((await screen.findByRole("link", { name: "Lapor orang hilang" })).getAttribute("href")).toBe("/missing");
    expect(screen.getByText(/Ada keluarga atau kerabat yang hilang/)).toBeTruthy();
  });

  test("the hazard card has no missing person link", async () => {
    renderDraft(<CardView card={hazard} />, SAMPLE_DRAFTS.choice);
    await screen.findByRole("button", { name: /^Banjir/ });
    expect(screen.queryByRole("link", { name: "Lapor orang hilang" })).toBeNull();
  });

  test("a card with no options says so instead of drawing nothing", async () => {
    renderDraft(<CardView card={{ ...hazard, options: [] }} />, SAMPLE_DRAFTS.choice);
    expect(await screen.findByText(/Pilihan untuk pertanyaan ini tidak bisa dimuat/)).toBeTruthy();
  });

  test("a choice other than the hazard has no icons, and an option note shows only when it exists", async () => {
    const card: Card = {
      ...hazard,
      titleKey: "field.roadPassable.label",
      promptKey: null,
      fieldId: "roadPassable",
      options: [
        {
          id: "cutOff",
          labelKey: "option.roadPassable.cutOff.label",
          noteKey: "option.roadPassable.cutOff.note",
          exclusive: false,
          danger: false,
          freeTextMaxLength: null,
        },
        {
          id: "x",
          labelKey: "common.unknown",
          noteKey: "option.roadPassable.none.note",
          exclusive: false,
          danger: false,
          freeTextMaxLength: null,
        },
      ],
    };
    renderDraft(<CardView card={card} />, withCard(card));
    const cut = await screen.findByRole("button", { name: /Putus/ });
    expect(cut.querySelector("svg")).toBeNull();
    expect(cut.textContent).toContain("Harus memutar");
    expect(screen.getByRole("button", { name: "Tidak tahu" }).textContent).toBe("Tidak tahu");
  });

  test("a quake to pick is named by its strength, its time and how far it was", async () => {
    const card: Card = {
      ...hazard,
      titleKey: "card.quake.title",
      promptKey: "card.quake.prompt",
      params: { village: "Sukamaju" },
      fieldId: "quake",
      options: [
        {
          id: "0",
          labelKey: "card.quake.option",
          labelParams: { magnitude: "5,0", date: "2026-12-02", time: "15.04", zone: "WIB", km: 22 },
          noteKey: null,
          exclusive: false,
          danger: false,
          freeTextMaxLength: null,
        },
      ],
    };
    renderDraft(<CardView card={card} />, withCard(card));
    const name = "Magnitudo 5,0, 2 Desember 2026 pukul 15.04 WIB, 22 km dari sini";
    expect((await screen.findByRole("button", { name })).getAttribute("value")).toBe("0");
    expect(screen.getByText(/gempa ini bisa terasa di Sukamaju/)).toBeTruthy();
  });

  test("the one type the story named is asked about first: a tap answers it, the whole list a link away", async () => {
    const guessed = {
      ...hazard,
      confirm: true,
      options: hazard.options.map((option) => ({ ...option, guess: option.id === "flood" })),
    };
    const { unmount } = renderDraft(<CardView card={guessed} />, withCard(guessed), { action: never });
    expect(await screen.findByText("Dari cerita Anda, jenis bencananya ini. Benar?")).toBeTruthy();
    const yes = screen.getByRole("button", { name: /^Ya, Banjir/ });
    expect([yes.getAttribute("name"), yes.getAttribute("value")]).toEqual(["optionIds", "flood"]);
    expect(yes.textContent).toContain("Sesuai cerita Anda");
    expect(yes.querySelector("svg")).toBeTruthy();
    expect(screen.getAllByRole("button")).toHaveLength(1);
    const other = screen.getByRole("link", { name: "Bukan, pilih jenis lain" });
    expect(other.getAttribute("href")).toMatch(/\?types=all$/);
    fireEvent.click(yes);
    expect((await screen.findByRole("button", { name: /^Menyimpan/ })).getAttribute("aria-disabled")).toBe("true");
    unmount();
    // A type with no icon of its own is asked about all the same.
    const plain = {
      ...guessed,
      options: [{ ...(guessed.options[0] as (typeof guessed.options)[number]), id: "other", guess: true }],
    };
    const second = renderDraft(<CardView card={plain} />, withCard(plain));
    expect((await screen.findByRole("button", { name: /^Ya,/ })).querySelector("svg")).toBeNull();
    second.unmount();
    // Asked for the whole list, it shows every type, the guess first.
    renderDraft(<CardView card={guessed} />, withCard(guessed), { entry: "/report/d?types=all" });
    const tiles = await screen.findAllByRole("button");
    expect(tiles.length).toBe(hazard.options.length);
    expect(tiles[0]?.textContent).toMatch(/^Banjir/);
    expect(screen.queryByText("Dari cerita Anda, jenis bencananya ini. Benar?")).toBeNull();
  });

  test("a refused choice ties its error to the first tile and focuses it", async () => {
    const refused = envelope("request.invalidFields", "error.request.invalidFields", [
      { fieldId: "hazardType", copyKey: "fieldError.required", params: { label: "field.hazardType.label" } },
    ]);
    renderDraft(<CardView card={hazard} />, SAMPLE_DRAFTS.choice, { envelope: refused });
    const first = await screen.findByRole("button", { name: /^Banjir/ });
    expect(document.activeElement).toBe(first);
    expect(screen.getByText(/Jenis bencana belum diisi/)).toBeTruthy();
  });

  test("a choice that is no kind of disaster is plain tiles: its error is tied to the first, a tap says it is saving", async () => {
    const plain = { ...hazard, fieldId: "hazardSubtype" as const };
    const refused = envelope("request.invalidFields", "error.request.invalidFields", [
      { fieldId: "hazardSubtype", copyKey: "fieldError.required", params: { label: "field.hazardType.label" } },
    ]);
    renderDraft(<CardView card={plain} />, withCard(plain), { envelope: refused, action: never });
    const first = await screen.findByRole("button", { name: /^Banjir/ });
    expect(first.querySelector("svg")).toBeNull();
    expect(document.activeElement).toBe(first);
    fireEvent.click(first);
    expect((await screen.findByRole("button", { name: /^Menyimpan/ })).getAttribute("aria-disabled")).toBe("true");
  });

  test("several picks: exclusive options clear the rest with script, and the save is busy while sent", async () => {
    const multi = SAMPLE_DRAFTS.multiChoice.card;
    renderDraft(<CardView card={multi} />, SAMPLE_DRAFTS.multiChoice, {
      action: never,
      posted: { optionIds: ["elderly"] },
    });
    expect(await screen.findByText("Boleh pilih lebih dari satu.")).toBeTruthy();
    const boxes = [...document.querySelectorAll<HTMLInputElement>('input[name="optionIds"]')];
    expect(boxes.map((box) => box.checked)).toEqual([true, false, false]);
    fireEvent.click(boxes[1] as HTMLInputElement);
    expect(boxes.map((box) => box.checked)).toEqual([false, true, false]);
    fireEvent.click(screen.getByRole("button", { name: "Simpan jawaban" }));
    await screen.findByRole("button", { name: "Menyimpan jawaban..." });
  });

  test("a guided step shows its progress, the danger warning, and a typed Lainnya that opens by CSS", async () => {
    const step = SAMPLE_DRAFTS.chronologyStep.card as Extract<Card, { kind: "chronologyStep" }>;
    const card: Card = {
      ...step,
      multiple: false,
      options: [
        ...step.options,
        {
          id: "other",
          labelKey: "chronology.flood.step2.option.slowRise.label",
          noteKey: null,
          exclusive: false,
          danger: false,
          freeTextMaxLength: 300,
        },
      ],
    };
    const refused = envelope("request.invalidFields", "error.request.invalidFields", [
      { fieldId: "other", copyKey: "fieldError.required", params: { label: "common.unknown" } },
    ]);
    const draft = {
      ...SAMPLE_DRAFTS.chronologyStep,
      card,
      notices: [{ kind: "danger" as const, copyKey: "chronology.flood.step2.warning", params: {}, retryAt: null }],
    };
    renderDraft(<CardView card={card} />, draft, { envelope: refused, posted: { optionIds: ["other"], other: ["x"] } });
    expect(await screen.findByText("Cerita kejadian, pertanyaan 2 dari 8.")).toBeTruthy();
    expect(screen.getAllByRole("radio")).toHaveLength(5);
    const other = screen.getByRole("textbox");
    expect((other as HTMLInputElement).value).toBe("x");
    expect(document.activeElement).toBe(other);
    expect(screen.getByText(/300/)).toBeTruthy();
  });

  test("several chronology picks are checkboxes", async () => {
    const step = SAMPLE_DRAFTS.chronologyStep.card as Extract<Card, { kind: "chronologyStep" }>;
    renderDraft(<CardView card={{ ...step, multiple: true }} />, SAMPLE_DRAFTS.chronologyStep);
    expect(await screen.findAllByRole("checkbox")).toHaveLength(4);
  });

  const toldStep = () => {
    const step = SAMPLE_DRAFTS.chronologyStep.card as Extract<Card, { kind: "chronologyStep" }>;
    const card = {
      ...step,
      multiple: true,
      options: step.options.map((option) => ({ ...option, guess: option.id === "fastRise" })),
    };
    return { card, draft: { ...SAMPLE_DRAFTS.chronologyStep, card } };
  };

  test("answers told in the reporter's words come ticked, and named so", async () => {
    const { card, draft } = toldStep();
    renderDraft(<CardView card={card} />, draft);
    const fast = await screen.findByRole("checkbox", { name: /Cepat/ });
    expect((fast as HTMLInputElement).checked).toBe(true);
    expect(screen.getAllByText("Sesuai cerita Anda")).toHaveLength(1);
    expect(screen.getAllByRole("checkbox").filter((box) => (box as HTMLInputElement).checked)).toHaveLength(1);
  });

  test("once the reporter has posted their own picks, only those are ticked", async () => {
    const { card, draft } = toldStep();
    renderDraft(<CardView card={card} />, draft, { posted: { optionIds: ["slowRise"] } });
    const boxes = (await screen.findAllByRole("checkbox")) as HTMLInputElement[];
    expect(boxes.filter((box) => box.checked).map((box) => box.value)).toEqual(["slowRise"]);
  });

  test("the hazard subtype card names its hazard", async () => {
    const subtype: Card = {
      ...hazard,
      titleKey: "card.choice.hazardSubtype.title",
      promptKey: "card.choice.hazardSubtype.prompt",
      params: { hazardType: "hazard.flood.label" },
      fieldId: "hazardSubtype",
    };
    renderDraft(<CardView card={subtype} />, withCard(subtype));
    expect(await screen.findByText(/^Banjir yang seperti apa\?/)).toBeTruthy();
  });
});

describe("choice cards at the edges", () => {
  test.each([
    ["multiple choice", SAMPLE_DRAFTS.multiChoice, "vulnerableGroups"],
    ["guided step", SAMPLE_DRAFTS.chronologyStep, "options"],
  ] as const)(
    "a %s saved with nothing ticked says so, focuses its first box and marks every box invalid",
    async (_kind, draft, fieldId) => {
      // The server names a field's own card by the field, and a guided step by its options.
      const refused = envelope("request.invalidFields", "error.request.invalidFields", [
        { fieldId, copyKey: "fieldError.required", params: { label: "field.vulnerableGroups.label" } },
      ]);
      const card = draft.card.kind === "chronologyStep" ? { ...draft.card, multiple: true } : draft.card;
      renderDraft(<CardView card={card} />, draft, { envelope: refused });
      const boxes = await screen.findAllByRole("checkbox");
      await waitFor(() => expect(document.activeElement).toBe(boxes[0]));
      const line = screen.getByText(/ belum diisi\. Isi /).closest("p");
      expect(boxes.every((box) => box.getAttribute("aria-describedby") === line?.id)).toBe(true);
      expect(boxes.every((box) => box.getAttribute("aria-invalid") === "true")).toBe(true);
    },
  );

  test("a guided step with no question key falls back to its title; a legacy hazard has no icon", async () => {
    const step = SAMPLE_DRAFTS.chronologyStep.card as Extract<Card, { kind: "chronologyStep" }>;
    renderDraft(<CardView card={{ ...step, promptKey: null }} />, SAMPLE_DRAFTS.chronologyStep);
    expect(await screen.findAllByText("Cerita kejadian, pertanyaan 2 dari 8.")).toHaveLength(2);
    const hazard = SAMPLE_DRAFTS.choice.card as Extract<Card, { kind: "choice" }>;
    const legacy = { ...hazard, options: [{ ...(hazard.options[0] as (typeof hazard.options)[number]), id: "other" }] };
    renderDraft(<CardView card={legacy} />, SAMPLE_DRAFTS.choice);
    expect((await screen.findByRole("button", { name: /Banjir/ })).querySelector("svg")).toBeNull();
  });
});
