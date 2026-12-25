import { screen, within } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { createRoutesStub, useLoaderData } from "react-router";
import { describe, expect, test } from "vitest";
import { envelope } from "../../../src/api/envelope";
import type { MissingLoad } from "../../lib/missingTypes";
import { TextContext } from "../../lib/text";
import { renderPage, text } from "../../testing/render";
import { MissingScreen } from "./MissingScreen";

const VILLAGE = { code: "11.08.01.2001", name: "Uji", districtName: "Baktiya", regencyName: "Aceh Utara" };
const FORM: Extract<MissingLoad, { kind: "form" }> = {
  kind: "form",
  texts: {},
  query: "uji",
  search: { kind: "results", villages: [VILLAGE] },
  mine: [],
  sent: false,
};

const draw = (load: MissingLoad, problem: ReturnType<typeof envelope> | null = null) =>
  renderPage(<MissingScreen load={load} envelope={problem} />, { path: "/missing" });

describe("the missing person page", () => {
  test("a life in danger comes first: 112 in the emergency red, then Basarnas, each a call", async () => {
    for (const load of [{ kind: "whoFirst", texts: {} }, FORM] as const) {
      const view = draw(load);
      const plate = (await screen.findByText(/^Bila nyawa terancam sekarang/)).parentElement as HTMLElement;
      const calls = within(plate).getAllByRole("link");
      expect(calls.map((call) => [call.getAttribute("href"), call.className.includes("bg-signal")])).toEqual([
        ["tel:112", true],
        ["tel:115", false],
      ]);
      expect(calls[1]?.getAttribute("aria-label")).toBe("115 Basarnas, pencarian dan pertolongan");
      expect(view.container.querySelector("a")).toBe(calls[0]);
      view.unmount();
    }
  });

  test("a phone that has not said who reports is led to say so, and back", async () => {
    draw({ kind: "whoFirst", texts: {} });
    expect((await screen.findByRole("link", { name: "Isi data pelapor" })).getAttribute("href")).toBe(
      "/report?missing=1",
    );
    expect(screen.queryByRole("button", { name: "Kirim laporan orang hilang" })).toBeNull();
  });

  test("the search says when it is short, finds nothing, or cannot be used; the form waits for a village", async () => {
    for (const [kind, line] of [
      ["short", "Ketik paling sedikit 3 huruf."],
      ["none", /^Desa tidak ditemukan/],
      ["unavailable", /^Pencarian desa sedang tidak bisa/],
    ] as const) {
      const view = draw({ ...FORM, search: { kind } });
      expect(await screen.findByText(line)).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Kirim laporan orang hilang" })).toBeNull();
      view.unmount();
    }
  });

  test("one village found is already chosen; a refusal names its fields and keeps what was typed", async () => {
    const wrong = {
      ...envelope("request.invalidFields"),
      fields: [
        { fieldId: "relation", copyKey: "fieldError.missing.choose", params: {} },
        { fieldId: "villageCode", copyKey: "fieldError.missing.choose", params: {} },
      ],
    };
    renderPage(<MissingScreen load={FORM} envelope={wrong} typed={{ sex: ["male"], lastSeenDate: ["2026-11-25"] }} />, {
      path: "/missing",
    });
    expect(((await screen.findByLabelText("Uji, Baktiya, Aceh Utara")) as HTMLInputElement).checked).toBe(true);
    // Each is told over its choices, beside the one that takes the focus.
    for (const one of screen.getAllByText("Pilih salah satu."))
      expect(one.closest("fieldset")?.querySelector("p + div input[type=radio]")).toBeTruthy();
    expect(screen.getAllByText("Pilih salah satu.")).toHaveLength(2);
    expect((screen.getByLabelText("Pria") as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText("Tanggal") as HTMLInputElement).value).toBe("2026-11-25");
  });

  test("with two villages none is chosen; a refusal of the whole is said by the button", async () => {
    draw(
      { ...FORM, search: { kind: "results", villages: [VILLAGE, { ...VILLAGE, code: "11.08.01.2002", name: "Dua" }] } },
      envelope("missing.tooMany"),
    );
    expect(((await screen.findByLabelText("Uji, Baktiya, Aceh Utara")) as HTMLInputElement).checked).toBe(false);
    const told = screen.getByText(/^Nomor ini sudah mengirim 5 laporan/).closest("#missing-failed");
    expect(told?.nextElementSibling).toBe(screen.getByRole("button", { name: "Kirim laporan orang hilang" }));
  });

  test("once sent, says so and lists this phone's reports, a removed name too", async () => {
    draw({
      ...FORM,
      sent: true,
      search: { kind: "start" },
      mine: [
        { id: "a", name: "Uji Hilang", status: "open", villageName: "Uji", createdAt: "2026-11-26T03:00:00.000Z" },
        { id: "b", name: null, status: "closed", villageName: "Dua", createdAt: "2026-11-25T03:00:00.000Z" },
      ],
    });
    expect(await screen.findByRole("heading", { name: "Laporan orang hilang terkirim" })).toBeTruthy();
    expect(screen.getByText("Uji Hilang, terakhir terlihat di Uji")).toBeTruthy();
    expect(screen.getByText("Nama sudah dihapus, terakhir terlihat di Dua")).toBeTruthy();
    expect(screen.getByText("Ditutup")).toBeTruthy();
  });

  test("a box takes no more letters than the report keeps", async () => {
    draw(FORM);
    await screen.findByLabelText("Nama lengkap");
    const most = (label: string | RegExp) => (screen.getByLabelText(label) as HTMLInputElement).maxLength;
    expect(most("Nama lengkap")).toBe(80);
    expect(most(/^Nama panggilan/)).toBe(40);
    expect(most(/^Pakaian terakhir/)).toBe(120);
    expect(most(/^Ciri khusus/)).toBe(120);
    expect(most("Tempat Anda menunggu kabar")).toBe(200);
  });

  test("a field and what stands beside its name are read as words apart", async () => {
    draw(FORM);
    await screen.findByLabelText("Nama lengkap");
    const names = [...document.querySelectorAll("label")].map((label) => label.textContent);
    expect(names).toEqual(expect.arrayContaining(["Nama panggilan tidak wajib", "Umur tahun, tidak wajib"]));
    expect(names.filter((name) => /\Stidak wajib/.test(name))).toEqual([]);
    expect(names.filter((name) => / tidak wajib$/.test(name)).length).toBeGreaterThan(5);
  });
});

const Page = () => {
  const { load, problem } = useLoaderData<{ load: MissingLoad; problem: ReturnType<typeof envelope> | null }>();
  return <MissingScreen load={load} envelope={problem} />;
};

test("with no script the browser goes by itself to what the search or the send came to", () => {
  // The one element the page opens at: its id and where it stands.
  const opensAt = (load: MissingLoad, problem: ReturnType<typeof envelope> | null = null) => {
    const Stub = createRoutesStub([{ id: "missing", path: "/missing", Component: Page, loader: () => null }]);
    const html = document.createElement("div");
    html.innerHTML = renderToStaticMarkup(
      <TextContext.Provider value={text}>
        <Stub initialEntries={["/missing"]} hydrationData={{ loaderData: { missing: { load, problem } } }} />
      </TextContext.Provider>,
    );
    return [...html.querySelectorAll("[autofocus]")].map((one) => one.id);
  };
  const wrong = (...fields: string[]) => ({
    ...envelope("request.invalidFields"),
    fields: fields.map((fieldId) => ({ fieldId, copyKey: "fieldError.missing.choose", params: {} })),
  });
  expect(opensAt({ ...FORM, search: { kind: "start" } })).toEqual([]);
  expect(opensAt(FORM)).toEqual(["missing-villages"]);
  for (const kind of ["short", "none", "unavailable"] as const)
    expect(opensAt({ ...FORM, search: { kind } })).toEqual(["missing-q"]);
  expect(opensAt({ ...FORM, search: { kind: "start" }, sent: true })).toEqual(["missing-sent"]);
  // The first one wrong in the order of the form, whatever the order of the answer.
  for (const first of ["villageCode", "name", "relation", "sex", "photo", "lastSeenDate", "contactNumber"])
    expect(opensAt(FORM, wrong("waitPlace", first))).toEqual([first]);
  expect(opensAt(FORM, envelope("missing.placeUnknown"))).toEqual(["missing-failed"]);
});
