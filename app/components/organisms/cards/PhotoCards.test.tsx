import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Card } from "../../../../src/contract/card";
import type { ErrorEnvelope } from "../../../../src/contract/errors";
import { cameraJpeg } from "../../../../src/testing/photoBase";
import { SAMPLE_DRAFTS } from "../../../../src/testing/samples";
import { draftView, renderDraft, renderPage } from "../../../testing/render";
import { CardView } from "../CardView";
import { MessageBox } from "../MessageBox";
import { DraftContext } from "./CardShell";

// The test browser cannot post a real file through the router, so the submit is caught here,
// and the page can be shown as if a photo were on its way.
const router = vi.hoisted(() => ({
  submitted: [] as Record<string, FormDataEntryValue>[],
  options: [] as unknown[],
  sending: false,
  removing: "",
}));
vi.mock("react-router", async (importOriginal) => {
  const real = await importOriginal<typeof import("react-router")>();
  return {
    ...real,
    useSubmit: () => (form: FormData, options: unknown) => {
      router.submitted.push(Object.fromEntries(form));
      router.options.push(options);
    },
    useNavigation: () => {
      const navigation = real.useNavigation();
      if (!router.sending && router.removing === "") return navigation;
      const formData = new FormData();
      if (router.sending) formData.set("action", "photo");
      else formData.set("photoId", router.removing);
      return { ...navigation, state: "submitting", formMethod: "POST", formData };
    },
  };
});

type PhotosCard = Extract<Card, { kind: "photos" }>;
const card = SAMPLE_DRAFTS.photos.card as PhotosCard;
const draw = (photos: Partial<PhotosCard> = {}, options: Parameters<typeof renderDraft>[2] = {}) => {
  const draft = { ...SAMPLE_DRAFTS.photos, card: { ...card, ...photos } };
  return renderDraft(<CardView card={draft.card} />, draft, options);
};
const photoFile = (lastModified = Date.now()) =>
  new File([new Uint8Array(cameraJpeg({ make: "Uji" }))], "foto.jpg", { type: "image/jpeg", lastModified });

type Reading = { readonly lat: number };
function stubGeolocation(...readings: Reading[]) {
  vi.stubGlobal("navigator", {
    ...navigator,
    geolocation: {
      getCurrentPosition(ok: PositionCallback, fail: PositionErrorCallback) {
        const next = readings.shift();
        if (!next) fail({ code: 2 } as GeolocationPositionError);
        else
          ok({
            coords: { latitude: next.lat, longitude: 97.0482, accuracy: 12 },
            timestamp: Date.now(),
          } as GeolocationPosition);
      },
    },
  });
}

beforeEach(() => {
  router.submitted.length = 0;
  router.options.length = 0;
  router.sending = false;
  router.removing = "";
});
afterEach(() => vi.unstubAllGlobals());

describe("photo card", () => {
  test("each photo shows its picture, badges, time with zone and source; the count and Lanjut follow", async () => {
    stubGeolocation();
    const first = card.photos[0] as PhotosCard["photos"][number];
    draw({ photos: [{ ...first, far: true }, ...card.photos.slice(1)] });
    await screen.findByRole("heading", { name: "Foto kejadian" });
    expect(screen.getByRole("img", { name: "Foto 1" }).getAttribute("src")).toBe(
      `/api/drafts/${SAMPLE_DRAFTS.photos.draftId}/photos/${first.photoId}`,
    );
    expect(screen.getByText("Lokasi GPS perangkat")).toBeTruthy();
    expect(screen.getByText("Jauh dari lokasi kejadian")).toBeTruthy();
    expect(screen.getByText("Tanpa lokasi")).toBeTruthy();
    expect(screen.getByText("09.58 WIB, waktu EXIF foto")).toBeTruthy();
    expect(screen.getByText("09.59 WIB, waktu unggah")).toBeTruthy();
    expect(screen.getByText("5.10000, 97.10000")).toBeTruthy();
    expect(screen.getByText("2 dari 10 foto")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Lanjut" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Kirim foto" })).toBeNull();
  });

  test("each photo can be taken back, by its own name", async () => {
    stubGeolocation();
    const { container } = draw();
    const button = await screen.findByRole("button", { name: "Hapus foto 2" });
    expect(button.textContent).toBe("Hapus");
    const form = button.closest("form") as HTMLFormElement;
    expect(Object.fromEntries(new FormData(form))).toMatchObject({
      action: "removePhoto",
      photoId: card.photos[1]?.photoId,
      revision: String(SAMPLE_DRAFTS.photos.revision),
    });
    expect(container.querySelectorAll('input[value="removePhoto"]')).toHaveLength(card.photos.length);
  });

  test("a photo on its way out says so", async () => {
    stubGeolocation();
    router.removing = card.photos[0]?.photoId as string;
    draw();
    await screen.findByText("Menghapus...");
    expect(screen.getByText("Hapus")).toBeTruthy();
  });

  test("a photo just taken goes at once, shrunk, with the phone's reading and zone", async () => {
    stubGeolocation({ lat: 5.14705 });
    draw();
    const input = (await screen.findByLabelText("Ambil foto")) as HTMLInputElement;
    expect(input.getAttribute("accept")).toBe("image/jpeg");
    expect(input.getAttribute("capture")).toBe("environment");
    const file = photoFile();
    fireEvent.change(input, { target: { files: [file] } });
    await waitFor(() => expect(router.submitted).toHaveLength(1));
    const sent = router.submitted[0] as Record<string, FormDataEntryValue>;
    expect(sent).toMatchObject({
      action: "photo",
      revision: String(SAMPLE_DRAFTS.photos.revision),
      lat: "5.14705",
      lon: "97.0482",
      accuracy: "12",
      offset: String(-new Date().getTimezoneOffset()),
    });
    expect((sent.photo as File).size).toBe(file.size);
    expect(router.options[0]).toMatchObject({ method: "post", encType: "multipart/form-data" });
  });

  test("a photo that did not go goes again as it was, file and turn key with it, and the press shows at once", async () => {
    stubGeolocation();
    const unsent = new FormData();
    for (const [name, value] of Object.entries({ action: "photo", revision: "7", turnKey: "k-1", lat: "5.14705" }))
      unsent.set(name, value);
    unsent.set("photo", photoFile());
    const { unmount } = draw({}, { networkLost: true, unsent });
    fireEvent.click(await screen.findByRole("button", { name: "Kirim lagi" }));
    expect(router.submitted).toEqual([Object.fromEntries(unsent)]);
    expect(router.submitted[0]?.photo).toBe(unsent.get("photo"));
    expect(router.options[0]).toMatchObject({
      encType: "multipart/form-data",
      replace: true,
      preventScrollReset: true,
    });
    unmount();
    router.sending = true;
    draw({}, { networkLost: true, unsent });
    // Pressed again while it is on its way, it sends nothing more.
    fireEvent.click(await screen.findByRole("button", { name: "Menyimpan jawaban..." }));
    expect(router.submitted).toHaveLength(1);
  });

  test("while a video is on its way the step waits for it: the press shows what for, and no message goes", async () => {
    stubGeolocation();
    vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) =>
      init?.method === "POST" ? new Promise<Response>(() => {}) : Response.json([]),
    );
    // jsdom makes no address of a file it holds itself.
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:x");
    const hold = vi.fn();
    const draft = { ...SAMPLE_DRAFTS.photos, card: { ...card, videos: true } as PhotosCard };
    renderPage(
      <DraftContext.Provider value={{ ...draftView(draft), hold, held: true }}>
        <CardView card={draft.card} />
        <MessageBox />
      </DraftContext.Provider>,
    );
    const next = await screen.findByRole("button", { name: "Lanjut" });
    expect(next.getAttribute("aria-disabled")).toBeNull();
    const video = new File([new Uint8Array(6)], "kejadian.mp4", { type: "video/mp4" });
    fireEvent.change(await screen.findByLabelText("Rekam video"), { target: { files: [video] } });
    const line = await screen.findByText(/^Mengirim video/);
    expect(next.getAttribute("aria-disabled")).toBe("true");
    expect(hold.mock.calls).toEqual([[true]]);
    expect(fireEvent.submit(next.closest("form") as HTMLFormElement)).toBe(false);
    expect(document.activeElement).toBe(line);
    // The message box waits for the same, and its press shows the same line.
    screen.getByRole("textbox").focus();
    expect(fireEvent.click(screen.getByRole("button", { name: "Kirim pesan" }))).toBe(false);
    expect(document.activeElement).toBe(line);
    fireEvent.click(screen.getByRole("button", { name: "Batal" }));
    expect(next.getAttribute("aria-disabled")).toBeNull();
    expect(hold.mock.calls).toEqual([[true], [false]]);
    vi.restoreAllMocks();
  });

  test("a video that is in has the card read anew, whose way on is Lanjut then", async () => {
    const reads = vi.fn();
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (init?.method === undefined) return Response.json([]);
      if (url.endsWith("/complete")) return Response.json([{ id: "v1", seconds: 3, container: "mp4" }]);
      return Response.json({ id: "v1", parts: 1, partBytes: 6, received: init.method === "PUT" ? [0] : [] });
    });
    // jsdom makes no address of a file it holds itself, and never reads its length: the send goes on without it.
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:x");
    const draft = { ...SAMPLE_DRAFTS.photos, card: { ...card, videos: true } as PhotosCard };
    renderDraft(<CardView card={draft.card} />, draft, { loader: reads });
    const video = new File([new Uint8Array(6)], "kejadian.mp4", { type: "video/mp4" });
    const camera = await screen.findByLabelText("Rekam video");
    reads.mockClear();
    fireEvent.change(camera, { target: { files: [video] } });
    await waitFor(() => expect(reads).toHaveBeenCalled(), { timeout: 5000 });
    vi.restoreAllMocks();
  });

  test("a reading older than 9 minutes is read again first", async () => {
    stubGeolocation({ lat: 1 }, { lat: 5.14705 });
    draw();
    const input = (await screen.findByLabelText("Ambil foto")) as HTMLInputElement;
    // The first reading lands while the card is shown; the photo is taken 10 minutes later.
    await new Promise((resolve) => setTimeout(resolve, 0));
    const later = Date.now() + 10 * 60_000;
    vi.spyOn(Date, "now").mockReturnValue(later);
    fireEvent.change(input, { target: { files: [photoFile(later)] } });
    await waitFor(() => expect(router.submitted[0]).toMatchObject({ lat: "5.14705", readAt: String(later) }));
    vi.restoreAllMocks();
  });

  test("with no reading at all the boxes go empty, and an empty pick sends nothing", async () => {
    stubGeolocation();
    draw();
    const input = (await screen.findByLabelText("Ambil foto")) as HTMLInputElement;
    fireEvent.change(input, { target: { files: [] } });
    fireEvent.change(input, { target: { files: [photoFile()] } });
    await waitFor(() => expect(router.submitted[0]).toMatchObject({ lat: "", lon: "", accuracy: "", readAt: "" }));
    expect(router.submitted).toHaveLength(1);
  });

  test("an old file and an unreadable one say why under the field and nothing goes", async () => {
    stubGeolocation();
    draw();
    const input = (await screen.findByLabelText("Ambil foto")) as HTMLInputElement;
    fireEvent.change(input, { target: { files: [photoFile(Date.now() - 6 * 60_000)] } });
    await screen.findByText(/bukan rekaman baru/);
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(input.getAttribute("aria-describedby")).toBe("photo-error");
    const png = new File([new Uint8Array([0x89, 0x50])], "a.png", { type: "image/png" });
    fireEvent.change(input, { target: { files: [png] } });
    await screen.findByText(/Foto tidak terbaca/);
    // Told aloud, while the focus stays with the message begun meanwhile.
    expect((await screen.findByRole("alert")).textContent).toMatch(/Foto tidak terbaca/);
    expect(document.activeElement).not.toBe(input);
    expect(router.submitted).toHaveLength(0);
  });

  test("a refusal from the server shows under the field", async () => {
    stubGeolocation();
    const refused = {
      error: { code: "request.invalidFields", copyKey: "error.request.invalidFields", params: {} },
      fields: [{ fieldId: "photo", copyKey: "fieldError.photo.notCamera", params: {} }],
      retryAt: null,
      draft: null,
    } as ErrorEnvelope;
    const { unmount } = draw({}, { envelope: refused });
    await screen.findByText(/Tangkapan layar dan gambar hasil sunting/);
    // The page opens at it, where the browser drew the page anew.
    expect(document.activeElement).toBe(document.getElementById("photo"));
    unmount();
    draw();
    expect(document.activeElement).not.toBe(await screen.findByLabelText("Ambil foto"));
  });

  test("while a photo is on its way the camera says so and takes no other, and keeps the focus", async () => {
    stubGeolocation();
    router.sending = true;
    draw();
    const input = (await screen.findByLabelText("Mengirim foto...")) as HTMLInputElement;
    // A control switched off drops the focus to the top of the page.
    expect([input.disabled, input.getAttribute("aria-disabled")]).toEqual([false, "true"]);
    expect(fireEvent.click(input)).toBe(false);
  });

  test("by keyboard the camera's button wears the ring its hidden field cannot show, and is all in sight", async () => {
    stubGeolocation();
    draw();
    const input = (await screen.findByLabelText("Ambil foto")) as HTMLInputElement;
    const scrolled = vi.spyOn(input.form as HTMLFormElement, "scrollIntoView");
    fireEvent.focus(input);
    expect(scrolled).toHaveBeenCalledWith({ block: "nearest" });
    expect(input.form?.classList.contains("group")).toBe(true);
    expect(input.labels?.[0]?.className).toContain("group-has-[#photo:focus-visible]:outline-2");
  });

  test("until the phone has given its place the card is busy, so the report does not go on without the photo", async () => {
    let give = () => {};
    vi.stubGlobal("navigator", {
      ...navigator,
      geolocation: {
        getCurrentPosition: (_ok: PositionCallback, fail: PositionErrorCallback) => {
          give = () => fail({ code: 2 } as GeolocationPositionError);
        },
      },
    });
    draw();
    const input = await screen.findByLabelText("Ambil foto");
    expect(fireEvent.click(input)).toBe(true);
    fireEvent.change(input, { target: { files: [photoFile()] } });
    const region = screen.getByRole("region", { name: "Foto kejadian" });
    await waitFor(() => expect(region.getAttribute("aria-busy")).toBe("true"));
    expect(screen.getByLabelText("Mengirim foto...")).toBe(input);
    await waitFor(() => {
      give();
      expect(router.submitted).toHaveLength(1);
    });
  });

  test("with 10 photos the camera is gone and the card says so; with none, Tidak bisa mengirim foto", async () => {
    stubGeolocation();
    const one = card.photos[1] as PhotosCard["photos"][number];
    const ten = Array.from({ length: 10 }, (_, i) => ({ ...one, photoId: `p-${i}` }));
    const { unmount } = draw({ photos: ten });
    await screen.findByText(/Sudah 10 foto/);
    expect(screen.queryByLabelText("Ambil foto")).toBeNull();
    unmount();
    const none = {
      ...(card.options[0] as PhotosCard["options"][number]),
      id: "cannotSend",
      labelKey: "card.photos.cannotSend",
    };
    draw({ photos: [], params: { count: 0, max: 10 }, options: [none] });
    await screen.findByRole("button", { name: "Tidak bisa mengirim foto" });
  });
});
