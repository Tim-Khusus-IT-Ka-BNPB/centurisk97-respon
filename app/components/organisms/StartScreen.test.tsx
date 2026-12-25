import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { createRoutesStub, Link, useLocation } from "react-router";
import { describe, expect, test, vi } from "vitest";
import type { ErrorEnvelope } from "../../../src/contract/errors";
import { PRIVACY } from "../../../src/domain/privacy";
import { SAMPLE_FIELD_ERROR, SAMPLE_ME } from "../../../src/testing/samples";
import { dropKeptOf, keepReport, keptReports } from "../../lib/offline";
import type { StartActionData, StartPageData } from "../../lib/startTypes";
import { TextContext } from "../../lib/text";
import { keepLink, keptLink } from "../../lib/trackedLink";
import { ALL_TEXTS, never, renderPage, text } from "../../testing/render";
import { StartFrame, StartScreen } from "./StartScreen";

const profile = SAMPLE_ME.knownReporters[0] as (typeof SAMPLE_ME.knownReporters)[number];
const withDraft = {
  ...profile,
  openDraft: { ...(profile.openDraft as NonNullable<typeof profile.openDraft>), hazardType: "flood" },
};
const page = (extra: Partial<StartPageData> = {}): StartPageData => ({
  me: {
    ...SAMPLE_ME,
    knownReporters: [withDraft, { ...profile, profileId: "p-2", openDraft: null, role: "claimedOfficer" }],
  },
  view: "list",
  profileId: null,
  editing: false,
  emergency: false,
  texts: ALL_TEXTS,
  ...extra,
});
const EMPTY = { role: "", name: "", number: "", officerRegency: "", officerPosition: "" };
const acted = (extra: Partial<StartActionData>): StartActionData => ({
  view: "form",
  values: EMPTY,
  profileId: null,
  editing: false,
  readBack: null,
  envelope: null,
  removed: null,
  removedSender: null,
  removeFailed: null,
  focusNumber: false,
  ...extra,
});
const draw = (data: StartPageData, action: StartActionData | null = null) =>
  renderPage(<StartScreen page={data} acted={action} />, { path: "/report", action: never });

// The page with its address, and a link one step further.
const Seen = () => (
  <>
    <StartScreen page={page()} acted={null} />
    <output data-testid="address">{useLocation().search}</output>
    <Link to="?zone=1">Langkah lain</Link>
  </>
);

describe("numbers known on this device", () => {
  test("each row names the reporter and masked number, with its own removal, its open draft, then Nomor lain", async () => {
    draw(page());
    expect(await screen.findByRole("heading", { name: "Pilih pelapor" })).toBeTruthy();
    const row = screen.getByRole("link", { name: "Uji Satu, 0800****0001 (Warga)" });
    expect(row.getAttribute("href")).toContain(`?profile=${profile.profileId}`);
    expect(screen.getByRole("link", { name: "Uji Satu, 0800****0001 (Petugas BPBD)" })).toBeTruthy();
    const removes = screen.getAllByRole("button", { name: "Hapus dari perangkat ini" });
    expect(removes[0]?.getAttribute("aria-describedby")).toBe(row.id);
    expect(screen.getByText("Banjir, terakhir diubah pukul 08.01 WIB.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Lanjutkan laporan" }).getAttribute("href")).toBe(
      `/report/${withDraft.openDraft.draftId}`,
    );
    expect(screen.getByRole("link", { name: "Nomor lain" }).getAttribute("href")).toContain("?new=1");
  });

  test("an emergency stays one through every step", async () => {
    renderPage(<StartScreen page={page({ emergency: true })} acted={null} />, {
      path: "/report",
      entry: "/report?emergency=1",
      action: never,
    });
    const hrefs = (await screen.findAllByRole("link")).map((link) => link.getAttribute("href"));
    expect(hrefs).toContain(`/report?profile=${profile.profileId}&emergency=1`);
    expect(hrefs).toContain("/report?new=1&emergency=1");
  });

  test("on 'Lapor darurat' both ways on with the report begun before make it that emergency; news stays news", async () => {
    const urgent = (extra: Partial<StartPageData>) =>
      renderPage(<StartScreen page={page({ emergency: true, ...extra })} acted={null} />, {
        path: "/report",
        entry: "/report?emergency=1",
        action: never,
      });
    for (const [name, extra] of [
      ["Lanjutkan laporan", {}],
      ["Lanjutkan laporan lama", { view: "replaceConfirm", profileId: profile.profileId }],
    ] as const) {
      const { unmount } = urgent(extra);
      const goOn = (await screen.findByRole("button", { name })) as HTMLButtonElement;
      // A form of its own, so it goes with no script too.
      const sent = new FormData(goOn.form as HTMLFormElement);
      expect([goOn.form?.method, sent.get("action"), goOn.name, goOn.value]).toEqual([
        "post",
        "goOn",
        "goOn",
        withDraft.openDraft.draftId,
      ]);
      expect(screen.queryByRole("link", { name })).toBeNull();
      fireEvent.click(goOn);
      expect(await screen.findByRole("button", { name: "Menyimpan jawaban..." })).toBeTruthy();
      unmount();
    }
    const openDraft = { ...withDraft.openDraft, followUpOf: "LA-231126-01" };
    urgent({ me: { ...SAMPLE_ME, knownReporters: [{ ...withDraft, openDraft }] } });
    expect((await screen.findByRole("link", { name: "Lanjutkan kabar" })).getAttribute("href")).toBe(
      `/report/${withDraft.openDraft.draftId}`,
    );
  });

  test("the way back to a missing person's report stays through every step", async () => {
    renderPage(<StartScreen page={page()} acted={null} />, {
      path: "/report",
      entry: "/report?missing=1",
      action: never,
    });
    const hrefs = (await screen.findAllByRole("link")).map((link) => link.getAttribute("href"));
    expect(hrefs).toContain(`/report?profile=${profile.profileId}&missing=1`);
  });

  test("the way back to a sent report stays through every step; any other address is dropped", async () => {
    const view = renderPage(<StartScreen page={page()} acted={null} />, {
      path: "/report",
      entry: `/report?kembali=${encodeURIComponent("/reports/LA-241126-01")}`,
      action: never,
    });
    const hrefs = (await screen.findAllByRole("link")).map((link) => link.getAttribute("href"));
    expect(hrefs).toContain(`/report?new=1&kembali=${encodeURIComponent("/reports/LA-241126-01")}`);
    view.unmount();
    renderPage(<StartScreen page={page()} acted={null} />, {
      path: "/report",
      entry: `/report?kembali=${encodeURIComponent("https://evil.test")}`,
      action: never,
    });
    const dropped = (await screen.findAllByRole("link")).map((link) => link.getAttribute("href"));
    expect(dropped).toContain("/report?new=1");
  });

  test("a poster's village stays through every step; a desa of the wrong shape is dropped", async () => {
    const view = renderPage(<StartScreen page={page()} acted={null} />, {
      path: "/report",
      entry: "/report?village=1108012005",
      action: never,
    });
    const hrefs = (await screen.findAllByRole("link")).map((link) => link.getAttribute("href"));
    expect(hrefs).toContain(`/report?profile=${profile.profileId}&village=1108012005`);
    expect(hrefs).toContain("/report?new=1&village=1108012005");
    view.unmount();
    renderPage(<StartScreen page={page()} acted={null} />, {
      path: "/report",
      entry: "/report?village=11.08",
      action: never,
    });
    const plain = (await screen.findAllByRole("link")).map((link) => link.getAttribute("href"));
    expect(plain).toContain("/report?new=1");
  });

  test("after a removal the number removed is named, its tracking link gone too; a failed removal says so", async () => {
    keepLink("#t=secret");
    draw(page(), acted({ view: "list", removeFailed: "0800****0009" }));
    expect(keptLink()).toBe("#t=secret");
    cleanup();
    draw(page(), acted({ view: "list", removed: "0800****0009" }));
    const gone = await screen.findByText(/0800\*\*\*\*0009 sudah dihapus/);
    // The question it was pressed in is gone, so the focus is on what became of it.
    await waitFor(() => expect(document.activeElement).toBe(gone));
    expect(keptLink()).toBeNull();
    draw(page(), acted({ view: "list", removeFailed: "0800****0009" }));
    expect(await screen.findByText(/belum terhapus/)).toBeTruthy();
  });

  test("a removal says that a report of that number still waits, and takes it off once the number is gone", async () => {
    const at = { lat: 5, lon: 97, accuracyM: 9, takenAtMs: Date.now() };
    const words = "Laporan darurat dari nomor ini yang belum terkirim ikut dihapus.";
    const ids = () => keptReports().map((one) => one.clientId);
    const asks = acted({ view: "removeConfirm", profileId: profile.profileId });
    keepReport({ ...at, clientId: "theirs", sender: "another" });
    const first = draw(page(), asks);
    await screen.findByRole("button", { name: "Hapus nomor ini" });
    expect(screen.queryByText(words)).toBeNull();
    // One that comes to wait while the question stands is told too.
    keepReport({ ...at, clientId: "own", sender: profile.sender });
    act(() => void dispatchEvent(new StorageEvent("storage")));
    expect(screen.getByText(words)).toBeTruthy();
    first.unmount();
    // Not removed: it stays.
    draw(page(), acted({ view: "list", removeFailed: "0800****0001" }));
    await screen.findByText(/belum terhapus/);
    expect(ids()).toEqual(["theirs", "own"]);
    cleanup();
    draw(page(), acted({ view: "list", removed: "0800****0001", removedSender: profile.sender }));
    await screen.findByText(/sudah dihapus/);
    expect(ids()).toEqual(["theirs"]);
    dropKeptOf("another");
  });

  test("an open report just deleted from the home is told, until the next press; news leaves its report", async () => {
    const at = (gone: string, answer: StartActionData | null = null) =>
      renderPage(<StartScreen page={page()} acted={answer} />, { path: "/report", entry: `/report?discarded=${gone}` });
    const view = at("report");
    const told = await screen.findByText("Isi laporan sudah dihapus. Tidak ada yang terkirim.");
    await waitFor(() => expect(document.activeElement).toBe(told));
    view.unmount();
    at("news");
    expect(await screen.findByText("Kabar dibatalkan. Laporan ini tidak berubah.")).toBeTruthy();
    cleanup();
    at("report", acted({ view: "removeConfirm", profileId: profile.profileId }));
    expect(await screen.findByRole("heading", { name: "Hapus Uji Satu dari perangkat ini?" })).toBeTruthy();
    expect(screen.queryByText(/Isi laporan sudah dihapus/)).toBeNull();
    cleanup();
    at("other");
    expect(await screen.findByRole("heading", { name: "Pilih pelapor" })).toBeTruthy();
    expect(screen.queryByText(/Isi laporan sudah dihapus/)).toBeNull();
  });

  test("what was deleted is told once: it leaves the address, and a step further or a page loaded again is without it", async () => {
    renderPage(<Seen />, { path: "/report", entry: "/report?discarded=report" });
    expect(await screen.findByText(/^Isi laporan sudah dihapus/)).toBeTruthy();
    await waitFor(() => expect(screen.getByTestId("address").textContent).toBe(""));
    expect(screen.getByText(/^Isi laporan sudah dihapus/)).toBeTruthy();
    fireEvent.click(screen.getByRole("link", { name: "Langkah lain" }));
    await waitFor(() => expect(screen.queryByText(/^Isi laporan sudah dihapus/)).toBeNull());
  });

  test("with no signal a known reporter, Nomor lain and Ganti keep the page and say so, each press; with it they go", async () => {
    vi.stubGlobal("navigator", { ...navigator, onLine: false });
    const { unmount } = draw(page());
    const other = await screen.findByRole("link", { name: "Nomor lain" });
    // The page's own notice for a link the phone cannot open says less than this one does.
    expect(other.hasAttribute("data-offline-skip")).toBe(true);
    let told: Element | null = null;
    for (const _press of [1, 2]) {
      expect(fireEvent.click(other)).toBe(false);
      const line = screen.getByText("Perlu sinyal untuk melanjutkan");
      expect(line).not.toBe(told);
      told = line;
    }
    const row = document.getElementById("profile-p-2") as HTMLElement;
    expect([row.className.includes("justify-between"), fireEvent.click(row)]).toEqual([true, false]);
    expect(screen.getAllByText("Perlu sinyal untuk melanjutkan")).toHaveLength(2);
    expect(screen.getByRole("heading", { name: "Pilih pelapor" })).toBeTruthy();
    unmount();
    draw(page({ view: "confirm", profileId: profile.profileId }));
    fireEvent.click(await screen.findByRole("link", { name: "Ganti" }));
    expect(screen.getByRole("alert").textContent).toBe("Perlu sinyal untuk melanjutkan");
    // Back with signal it is gone by itself, and the link goes.
    vi.unstubAllGlobals();
    act(() => void dispatchEvent(new Event("online")));
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(screen.getByRole("link", { name: "Ganti" }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });

  test("with no signal the way on to an open report keeps the page too, in the list and where it would be replaced", async () => {
    vi.stubGlobal("navigator", { ...navigator, onLine: false });
    for (const [view, name] of [
      ["list", "Lanjutkan laporan"],
      ["replaceConfirm", "Lanjutkan laporan lama"],
    ] as const) {
      const { unmount } = draw(page({ view, profileId: view === "list" ? null : profile.profileId }));
      const [link] = await screen.findAllByRole("link", { name });
      expect(fireEvent.click(link as HTMLElement), view).toBe(false);
      expect(screen.getByRole("alert").textContent).toBe("Perlu sinyal untuk melanjutkan");
      unmount();
    }
    vi.unstubAllGlobals();
  });

  test("a picked number asks to confirm, with Ganti first and Ya last", async () => {
    draw(page({ view: "confirm", profileId: profile.profileId }));
    expect(await screen.findByRole("heading", { name: "Melapor sebagai Uji Satu (Warga)?" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Ganti" }).getAttribute("href")).toContain(`?edit=${profile.profileId}`);
    fireEvent.click(screen.getByRole("button", { name: "Ya" }));
    await screen.findByRole("button", { name: "Menyimpan jawaban..." });
  });

  test("removal asks first, naming the number and what is lost", async () => {
    draw(page(), acted({ view: "removeConfirm", profileId: profile.profileId }));
    expect(await screen.findByRole("heading", { name: "Hapus Uji Satu dari perangkat ini?" })).toBeTruthy();
    expect((document.querySelector('input[name="maskedNumber"]') as HTMLInputElement).value).toBe("0800****0001");
    expect(screen.getByRole("link", { name: "Simpan nomor ini" })).toBeTruthy();
  });

  test("a step that is refused says why above its own question, which stays", async () => {
    const refused = (
      code: "draft.notFound" | "limit.address.feed",
      copyKey: string,
      retryAt: ErrorEnvelope["retryAt"],
    ) =>
      ({ error: { code, copyKey, params: { limit: 60 } }, fields: [], retryAt, draft: null }) satisfies ErrorEnvelope;
    const gone = refused("draft.notFound", "error.draft.notFound", null);
    const view = draw(page(), acted({ view: "list", envelope: gone }));
    const line = await screen.findByText(/^Laporan tidak ditemukan/);
    await waitFor(() => expect(document.activeElement).toBe(line));
    expect(screen.getByRole("heading", { name: "Pilih pelapor" })).toBeTruthy();
    view.unmount();
    const late = refused("limit.address.feed", "limit.address.draftReads", {
      utc: "2026-11-23T03:00:00.000Z",
      zone: "WIB",
    });
    draw(page(), acted({ view: "confirm", profileId: profile.profileId, envelope: late }));
    expect(await screen.findByText(/pembukaan laporan/)).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Melapor sebagai Uji Satu (Warga)?" })).toBeTruthy();
  });

  test("an open report this page does not know of keeps the question until it does", async () => {
    const known = { ...profile, openDraft: null };
    const envelope: ErrorEnvelope = {
      ...SAMPLE_FIELD_ERROR,
      error: {
        code: "draft.openExists",
        copyKey: "card.confirm.replaceDraft.body",
        params: { hazardType: "resume.noHazardType" },
      },
      fields: [],
    };
    draw(
      page({ me: { ...SAMPLE_ME, knownReporters: [known] } }),
      acted({ view: "replaceConfirm", profileId: profile.profileId, envelope }),
    );
    expect(await screen.findByRole("heading", { name: "Melapor sebagai Uji Satu (Warga)?" })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("a deletion on its way says so, and takes no second press", async () => {
    draw(page(), acted({ view: "removeConfirm", profileId: profile.profileId }));
    fireEvent.click(await screen.findByRole("button", { name: "Hapus nomor ini" }));
    const busy = await screen.findByRole("button", { name: "Menghapus..." });
    expect(busy.getAttribute("aria-disabled")).toBe("true");
    draw(page({ view: "discardConfirm", profileId: profile.profileId }));
    fireEvent.click(await screen.findByRole("button", { name: "Hapus dan buat baru" }));
    await waitFor(() => expect(screen.getAllByRole("button", { name: "Menghapus..." })).toHaveLength(2));
  });

  test("a new report over an open one asks first, naming its hazard type", async () => {
    draw(page(), acted({ view: "replaceConfirm", profileId: profile.profileId }));
    expect(await screen.findByText(/Laporan yang belum selesai \(Banjir\)/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Lanjutkan laporan lama" })).toBeTruthy();
    draw(
      page({ me: { ...SAMPLE_ME, knownReporters: [profile] } }),
      acted({ view: "replaceConfirm", profileId: profile.profileId }),
    );
    expect(await screen.findByText(/\(Jenis belum dipilih\)/)).toBeTruthy();
  });
});

describe("identity and consent", () => {
  test("one form: role, name, number, the consent text, the privacy text in place, then Tidak setuju and Setuju", async () => {
    draw(page({ me: null, view: "form" }));
    expect(await screen.findByText(/Daftar nomor di perangkat ini tidak bisa dimuat/)).toBeTruthy();
    for (const name of ["role", "name", "number", "officerRegency", "officerPosition"])
      expect(document.querySelector(`[name="${name}"]`)).toBeTruthy();
    expect(screen.getByLabelText("Nomor HP").getAttribute("autocomplete")).toBe("tel-national");
    // A new reporter is greeted by Sigap, starts as a resident, and types the number after the +62 shown.
    expect(screen.getByText("Halo, saya Sigap")).toBeTruthy();
    expect((screen.getByLabelText("Warga") as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText("Petugas BPBD") as HTMLInputElement).checked).toBe(false);
    const number = screen.getByLabelText("Nomor HP");
    expect([number.getAttribute("placeholder"), number.getAttribute("inputmode")]).toEqual(["8xx xxxx xxxx", "tel"]);
    expect(number.getAttribute("aria-describedby")).toBe("number-prefix");
    expect(document.getElementById("number-prefix")?.textContent).toBe("+62");
    expect(screen.getByLabelText("Nama").getAttribute("placeholder")).toBe("Nama lengkap");
    expect(screen.getByRole("button", { name: "Setuju" }).getAttribute("value")).toBe("readBack");
    expect(screen.getByRole("button", { name: "Tidak setuju" }).getAttribute("value")).toBe("decline");
    // Enter in a box presses the form's first button: a dead one, so it neither refuses nor consents.
    const first = number.closest("form")?.querySelector("button");
    expect([first?.disabled, first?.hidden]).toEqual([true, true]);
    fireEvent.click(screen.getByText("Baca kebijakan privasi lengkap"));
    const close = await screen.findByRole("button", { name: "Tutup kebijakan privasi" });
    const details = close.closest("details") as HTMLDetailsElement;
    details.open = true;
    // The form's copy is the text alone: no summary, no change note, its own -3 addresses.
    expect(screen.getByText(/Bila laporan ditangani, Situasi terkini hanya menampilkan/)).toBeTruthy();
    expect(screen.queryByText("Ringkasnya")).toBeNull();
    expect(screen.queryByText("Yang berubah")).toBeNull();
    expect([...details.querySelectorAll("h3[id^='privacy-']")].map((heading) => heading.id)).toEqual([
      "privacy-who-3",
      "privacy-collected-3",
      "privacy-device-3",
      "privacy-basis-3",
      "privacy-use-3",
      "privacy-assistant-3",
      "privacy-access-3",
      "privacy-others-3",
      "privacy-storage-3",
      "privacy-retention-3",
      "privacy-rights-3",
      "privacy-breach-3",
      "privacy-falseReports-3",
      "privacy-changes-3",
      "privacy-contact-3",
    ]);
    fireEvent.click(close);
    expect(details.open).toBe(false);
    expect(document.activeElement).toBe(details.querySelector("summary"));
  });

  test("an empty position for an officer is refused under it, tied to it, focused; the values stay", async () => {
    const refused: ErrorEnvelope = {
      ...SAMPLE_FIELD_ERROR,
      fields: [
        {
          fieldId: "officerPosition",
          copyKey: "fieldError.required",
          params: { label: "identity.officerPosition.label" },
        },
      ],
    };
    const values = {
      ...EMPTY,
      role: "claimedOfficer",
      name: "Uji Satu",
      number: "080000000001",
      officerRegency: "Kabupaten Contoh",
    };
    draw(page({ me: null, view: "form" }), acted({ envelope: refused, values }));
    const position = await screen.findByLabelText("Jabatan");
    await waitFor(() => expect(document.activeElement).toBe(position));
    expect(position.getAttribute("aria-invalid")).toBe("true");
    expect(position.getAttribute("aria-describedby")).toContain("officerPosition-error");
    expect(screen.getByText("Jabatan belum diisi. Isi Jabatan untuk melanjutkan.")).toBeTruthy();
    expect((screen.getByLabelText("BPBD") as HTMLInputElement).value).toBe("Kabupaten Contoh");
    expect((screen.getByLabelText("Petugas BPBD") as HTMLInputElement).checked).toBe(true);
  });

  test("a refused number keeps the +62 in what describes it, with its error after", async () => {
    const refused: ErrorEnvelope = {
      ...SAMPLE_FIELD_ERROR,
      fields: [{ fieldId: "number", copyKey: "fieldError.required", params: { label: "identity.number.label" } }],
    };
    draw(page({ me: null, view: "form" }), acted({ envelope: refused, values: { ...EMPTY, role: "citizen" } }));
    const number = await screen.findByLabelText("Nomor HP");
    expect(number.getAttribute("aria-describedby")).toBe("number-prefix number-error");
    // The officer's fields keep their example as a hint.
    expect(screen.getByLabelText("BPBD").getAttribute("aria-describedby")).toBe("officerRegency-hint");
  });

  test("a number typed with its own country's code stands without the +62", async () => {
    draw(page({ me: null, view: "form" }));
    const number = (await screen.findByLabelText("Nomor HP")) as HTMLInputElement;
    const led = () => number.closest(".contents")?.className.includes("[&_span]:hidden") === false;
    const type = (value: string) => fireEvent.input(number, { target: { value } });
    expect(led()).toBe(true);
    type("+");
    expect([led(), number.getAttribute("aria-describedby")]).toEqual([false, null]);
    type("+65 8000 0001");
    expect(screen.getByLabelText("Nomor HP")).toBe(number);
    type("812");
    expect([led(), number.getAttribute("aria-describedby")]).toEqual([true, "number-prefix"]);
  });

  test("a refused number typed with its country's code comes back without the +62", async () => {
    const refused: ErrorEnvelope = {
      ...SAMPLE_FIELD_ERROR,
      fields: [{ fieldId: "number", copyKey: "fieldError.number.format", params: {} }],
    };
    draw(page({ me: null, view: "form" }), acted({ envelope: refused, values: { ...EMPTY, number: "+65 8000" } }));
    const number = await screen.findByLabelText("Nomor HP");
    expect(number.getAttribute("aria-describedby")).toBe("number-error");
    expect(screen.getByText(/Untuk nomor luar negeri, tulis lengkap dengan \+ dan kode negaranya/)).toBeTruthy();
  });

  test("a missing role ties its error to the radios; a service fault and a device limit are named", async () => {
    const refused: ErrorEnvelope = {
      ...SAMPLE_FIELD_ERROR,
      fields: [{ fieldId: "role", copyKey: "fieldError.required", params: { label: "identity.role.label" } }],
    };
    draw(page({ me: null, view: "form" }), acted({ envelope: refused }));
    expect((await screen.findByLabelText("Warga")).getAttribute("aria-invalid")).toBe("true");
    draw(
      page({ view: "form" }),
      acted({
        envelope: {
          ...SAMPLE_FIELD_ERROR,
          error: { code: "request.unavailable", copyKey: "error.request.unavailable", params: {} },
          fields: [],
        },
      }),
    );
    expect((await screen.findByRole("alert")).textContent).toContain("Layanan sedang terganggu");
    const deviceLimit: ErrorEnvelope = {
      error: { code: "limit.device.numbers", copyKey: "limit.device.numbers", params: { limit: 5 } },
      fields: [],
      retryAt: null,
      draft: null,
    };
    draw(page({ view: "form" }), acted({ envelope: deviceLimit }));
    const limited = await screen.findByText(
      "Perangkat ini sudah dipakai untuk terlalu banyak nomor. Gunakan perangkat Anda sendiri.",
    );
    // A limit is no error, so its line speaks for itself; an error's notice does.
    expect(screen.getAllByRole("alert").filter((one) => one.closest("p") !== null)).toEqual([limited]);
  });

  test("a session asks no number and consents directly", async () => {
    draw(page({ me: { ...SAMPLE_ME, session: { kind: "reporter" } }, view: "form" }));
    expect(await screen.findByText("Anda sudah masuk. Nomor tidak perlu diisi lagi.")).toBeTruthy();
    expect(screen.queryByLabelText("Nomor HP")).toBeNull();
    expect(screen.getByRole("button", { name: "Setuju" }).getAttribute("value")).toBe("consent");
  });

  test("a desk session is told it cannot report and given the way out back here", async () => {
    draw(page({ me: { ...SAMPLE_ME, knownReporters: [], session: { kind: "staff" } }, view: "form" }));
    expect(await screen.findByRole("heading", { name: "Anda masuk sebagai petugas meja" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Setuju" })).toBeNull();
    const out = screen.getByRole("button", { name: "Keluar dari meja dan lapor" }).closest("form") as HTMLFormElement;
    expect(out.getAttribute("action")).toBe("/desk");
    expect((out.querySelector('input[name="next"]') as HTMLInputElement).value).toBe("/report");
    expect(screen.getByRole("link", { name: "Kembali ke meja" }).getAttribute("href")).toBe("/desk");
  });

  test("changing a known profile keeps its name and role and posts the change", async () => {
    draw(page({ view: "form", profileId: profile.profileId, editing: true }));
    expect(((await screen.findByLabelText("Nama")) as HTMLInputElement).value).toBe("Uji Satu");
    expect(screen.queryByText("Halo, saya Sigap")).toBeNull();
    expect(screen.queryByRole("button", { name: "Tidak setuju" })).toBeNull();
    expect(screen.getByRole("button", { name: "Setuju" }).getAttribute("value")).toBe("useProfile");
    expect(
      screen.getByLabelText("Nama").closest("form")?.querySelector('button:not([type="button"])')?.textContent,
    ).toBe("Setuju");
    expect((document.querySelector('input[name="editProfile"]') as HTMLInputElement).value).toBe("1");
  });

  test("Setuju is busy while the form is on its way; a changed profile carries its id through", async () => {
    draw(page({ me: null, view: "form" }));
    fireEvent.click(await screen.findByRole("button", { name: "Setuju" }));
    await screen.findByRole("button", { name: "Menyimpan jawaban..." });
    draw(page(), acted({ view: "declineConfirm", profileId: profile.profileId, editing: true }));
    await screen.findByRole("heading", { name: "Tidak setuju?" });
    expect((document.querySelector('input[name="profileId"]') as HTMLInputElement).value).toBe(profile.profileId);
    expect(document.querySelector('input[name="editProfile"]')).toBeTruthy();
  });

  test("the number is read back before anything is stored, with Ganti then Ya", async () => {
    const values = { ...EMPTY, role: "citizen", name: "Uji Satu", number: "080000000001" };
    draw(page({ view: "form" }), acted({ view: "readBack", readBack: "+62 800 0000 0001", values }));
    expect(await screen.findByText("Nomor ini yang akan dicatat. Benar?")).toBeTruthy();
    expect(screen.getByText("+62 800 0000 0001")).toBeTruthy();
    expect((document.querySelector('input[name="number"]') as HTMLInputElement).value).toBe("080000000001");
    expect(screen.getByRole("button", { name: "Ganti" }).getAttribute("value")).toBe("changeNumber");
    fireEvent.click(screen.getByRole("button", { name: "Ya" }));
    await screen.findByRole("button", { name: "Menyimpan jawaban..." });
    draw(page({ view: "form" }), acted({ view: "readBack", values }));
    expect(await screen.findByText("Nomor ini yang akan dicatat. Benar?")).toBeTruthy();
  });

  test("the form tells the version of the privacy text it shows, and each step after carries what it told", async () => {
    const told = () =>
      [...document.querySelectorAll<HTMLInputElement>('input[name="privacyVersion"]')].map((input) => input.value);
    // From the server that gave the words, whatever version the page's own files are of.
    draw(page({ view: "form", me: { ...SAMPLE_ME, privacyVersion: 7 } }));
    await screen.findByLabelText("Nama");
    expect(told()).toEqual(["7"]);
    cleanup();
    draw(page({ view: "form", me: null }));
    await screen.findByLabelText("Nama");
    expect(told()).toEqual([String(PRIVACY.version)]);
    for (const [privacyVersion, carried] of [
      ["7", ["7"]],
      // A page from before that told none: nothing is told for it.
      ["", []],
    ] as const) {
      cleanup();
      draw(page({ view: "form" }), acted({ view: "readBack", values: { ...EMPTY, name: "Uji", privacyVersion } }));
      await screen.findByRole("button", { name: "Ya" });
      expect(told()).toEqual(carried);
    }
  });

  test("a decline asks first and keeps every value for the way back; the decline itself shows 112", async () => {
    const values = { ...EMPTY, role: "citizen", name: "Uji Dua" };
    draw(page({ view: "form" }), acted({ view: "declineConfirm", values }));
    expect(await screen.findByRole("heading", { name: "Tidak setuju?" })).toBeTruthy();
    expect([...document.querySelectorAll<HTMLInputElement>('input[name="name"]')].map((input) => input.value)).toEqual([
      "Uji Dua",
      "Uji Dua",
    ]);
    draw(page({ view: "form" }), acted({ view: "declined" }));
    expect(await screen.findByRole("heading", { name: "Laporan tidak dibuat" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Telepon 112" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Ke halaman awal" }).getAttribute("href")).toBe("/");
  });
});

test("Sigap waves at who reports, and speaks into his radio in an emergency", async () => {
  const form = <StartScreen page={page({ view: "form" })} acted={null} />;
  const view = renderPage(form, { path: "/report" });
  await screen.findByRole("heading", { name: "Data pelapor" });
  expect(view.container.querySelector("img")?.getAttribute("src")).toBe("/sigap/lambai.webp");
  view.unmount();
  const urgent = renderPage(form, { path: "/report", entry: "/report?emergency=1" });
  await screen.findByRole("heading", { name: "Data pelapor" });
  expect(urgent.container.querySelector("img")?.getAttribute("src")).toBe("/sigap/ht.webp");
});

test.each(["emergency", "missing"])("on the way of %s Sigap neither waves nor points", async (way) => {
  const poses = [];
  for (const [view, action] of [
    [page(), null],
    [page({ view: "confirm", profileId: profile.profileId }), null],
    [page({ view: "form" }), acted({ view: "readBack", readBack: "0800 0000 001" })],
  ] as const) {
    const drawn = renderPage(<StartScreen page={view} acted={action} />, {
      path: "/report",
      entry: `/report?${way}=1`,
      action: never,
    });
    await screen.findAllByRole("heading");
    poses.push(drawn.container.querySelector("img")?.getAttribute("src"));
    drawn.unmount();
  }
  expect(poses).toEqual(["/sigap/ht.webp", "/sigap/ht.webp", "/sigap/ht.webp"]);
});

describe("the start's own frame", () => {
  const frame = (emergency: boolean, entry?: string) =>
    renderPage(
      <StartFrame page={page({ emergency })} acted={null}>
        <form>Isian</form>
      </StartFrame>,
      { path: "/report", ...(entry ? { entry } : {}) },
    );

  test("names the page, tells the first of six steps, and has 112 before the form on a phone", async () => {
    const view = frame(false);
    expect((await screen.findByRole("heading", { level: 1 })).textContent).toBe("Lapor bencana");
    const steps = within(screen.getByRole("list", { name: "Cara melapor" })).getAllByRole("listitem");
    expect(steps).toHaveLength(6);
    expect(steps.map((step) => step.getAttribute("aria-current"))).toEqual(["step", null, null, null, null, null]);
    expect(view.container.textContent).toContain("Langkah 1 dari 6: Kenalkan diri");
    const phone = view.container.querySelector(".lg\\:hidden a[href='tel:112']") as HTMLElement;
    expect(phone.compareDocumentPosition(screen.getByText("Isian")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText("Saya bantu sampai laporan lengkap")).toBeTruthy();
  });

  test("an emergency names itself in sight, counts its own five and leads with 112", async () => {
    const view = frame(true);
    const title = await screen.findByRole("heading", { level: 1 });
    expect(title.textContent).toBe("Lapor darurat");
    expect(title.className.split(" ")).not.toContain("sr-only");
    expect(view.container.textContent).toContain("Langkah 1 dari 5: Kenalkan diri");
    expect(screen.getAllByRole("link", { name: /112/ })).toHaveLength(1);
  });

  test("for the missing person page it is that page's name in sight, with no steps of a disaster report", async () => {
    const view = frame(false, "/report?missing=1");
    const title = await screen.findByRole("heading", { level: 1, name: "Lapor orang hilang" });
    expect(title.className.split(" ")).not.toContain("sr-only");
    expect(view.container.textContent).not.toMatch(/Langkah|Cara melapor|Jawab satu per satu/);
    expect(screen.getAllByRole("link", { name: "Telepon 112" })).toHaveLength(2);
  });
});

// The page the server sends, a slot for the one test that draws at a time.
let sent: ReactNode = null;
const Sent = () => <TextContext.Provider value={text}>{sent}</TextContext.Provider>;

describe("where the focus starts", () => {
  // React writes autofocus only into the page the server sends, which is what a browser without script goes by.
  const served = (data: StartPageData, action: StartActionData | null, entry = "/report?emergency=1") => {
    sent = (
      <StartFrame page={data} acted={action}>
        <StartScreen page={data} acted={action} />
      </StartFrame>
    );
    const Stub = createRoutesStub([{ path: "/report", Component: Sent }]);
    const drawn = document.createElement("div");
    drawn.innerHTML = renderToString(<Stub initialEntries={[entry]} />);
    return [...drawn.querySelectorAll("[autofocus]")].map((node) => node.textContent);
  };
  const form = page({ me: null, view: "form", emergency: true });

  test("a page just opened: at its name, so 112 is read before the first question", () => {
    expect(served(form, null)).toEqual(["Lapor darurat"]);
    expect(served(page({ emergency: true }), null)).toEqual(["Lapor darurat"]);
  });

  test("a step further: at its own question", () => {
    expect(served(form, null, "/report?new=1&emergency=1")).toEqual(["Data pelapor"]);
    expect(served(page({ view: "form", profileId: profile.profileId, editing: true }), null)).toEqual(["Data pelapor"]);
    expect(served(form, acted({ view: "readBack", readBack: "0800 0000 001" }))).toEqual(["Periksa nomor Anda"]);
    expect(served(page({ view: "confirm", profileId: profile.profileId }), null)).toHaveLength(1);
  });

  test("opened over the page before, by script: the same", async () => {
    renderPage(
      <StartFrame page={form} acted={null}>
        Isian
      </StartFrame>,
      { path: "/report" },
    );
    const name = await screen.findByRole("heading", { level: 1, name: "Lapor darurat" });
    await waitFor(() => expect(document.activeElement).toBe(name));
  });
});

describe("an open draft of news", () => {
  test("is gone on with as news, not as a report", async () => {
    const open = { ...(withDraft.openDraft as NonNullable<typeof withDraft.openDraft>), followUpOf: "LA-231126-01" };
    draw(page({ me: { ...SAMPLE_ME, knownReporters: [{ ...withDraft, openDraft: open }] }, view: "list" }), null);
    expect(await screen.findByRole("link", { name: "Lanjutkan kabar" })).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Lanjutkan laporan" })).toBeNull();
  });

  test("a new report over it says only the news goes", async () => {
    const open = { ...(withDraft.openDraft as NonNullable<typeof withDraft.openDraft>), followUpOf: "LA-231126-01" };
    const me = { ...SAMPLE_ME, knownReporters: [{ ...withDraft, openDraft: open }] };
    draw(page({ me, view: "discardConfirm", profileId: withDraft.profileId }), null);
    expect(
      await screen.findByText(
        "Kabar untuk LA-231126-01 yang belum dikirim akan dihapus. Laporan itu sendiri tidak berubah.",
      ),
    ).toBeTruthy();
  });
});
