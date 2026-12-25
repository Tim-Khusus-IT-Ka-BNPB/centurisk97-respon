import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { FC } from "react";
import { createRoutesStub, redirect } from "react-router";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { envelope } from "../../src/api/envelope";
import type { MissingLoad, MissingVillage } from "../lib/missingTypes";
import { ALL_TEXTS, never } from "../testing/render";
import MissingRoute from "./missing";

// jsdom's form cannot carry a file to a request; that the photo goes too is hooks.test's to prove.
vi.mock("../lib/uploads", () => ({
  withFilesInMemory: async (form: FormData) => {
    form.delete("photo");
    return form;
  },
}));

const village = (n: number): MissingVillage => ({
  code: `11.08.01.200${n}`,
  name: `Uji ${n}`,
  districtName: "Baktiya",
  regencyName: "Aceh Utara",
});
type Form = Extract<MissingLoad, { kind: "form" }>;
const page = (query: string, search: Form["search"], more: Partial<Form> = {}): Form => ({
  kind: "form",
  texts: ALL_TEXTS,
  query,
  search,
  mine: [],
  sent: false,
  ...more,
});
// What the server reads for an address: two villages for "uji", one for "dua", none for anything else.
const read = (url: URL): MissingLoad => {
  const query = url.searchParams.get("q");
  if (query === null) return page("", { kind: "start" }, { sent: url.searchParams.has("sent") });
  if (query === "uji") return page(query, { kind: "results", villages: [village(1), village(2)] });
  if (query === "dua") return page(query, { kind: "results", villages: [village(3)] });
  return page(query, { kind: "none" });
};

let sending: () => Promise<unknown>;
let posts: number;

beforeEach(() => {
  sending = never;
  posts = 0;
});

const Nothing = () => null;
const Shown = MissingRoute as unknown as FC;

// The page as the browser runs it, its server answering as each test says.
async function open(entry: string) {
  const Stub = createRoutesStub([
    {
      path: "/missing",
      Component: Shown,
      loader: ({ request }) => read(new URL(request.url)),
      action: () => {
        posts += 1;
        return sending();
      },
      HydrateFallback: Nothing,
    },
    { path: "*", Component: Nothing },
  ]);
  render(<Stub initialEntries={[entry]} />);
  await screen.findByRole("heading", { level: 1, name: "Lapor orang hilang" });
}

const person = () => screen.getByLabelText("Nama lengkap") as HTMLInputElement;
const photo = () => screen.getByLabelText(/^Foto orang yang dicari/) as HTMLInputElement;
const picture = new File(["foto"], "foto.jpg", { type: "image/jpeg" });
const fill = () => {
  fireEvent.change(person(), { target: { value: "Uji Hilang" } });
  fireEvent.change(photo(), { target: { files: [picture] } });
};
const send = () => fireEvent.click(screen.getByRole("button", { name: "Kirim laporan orang hilang" }));
const refusal = (fields: string[]) => ({
  ...envelope("request.invalidFields"),
  fields: fields.map((fieldId) => ({ fieldId, copyKey: "fieldError.missing.choose", params: {} })),
});

describe("a report sent", () => {
  test("says it is on its way, and a second press sends nothing", async () => {
    await open("/missing?q=dua");
    fill();
    send();
    send();
    const busy = await screen.findByRole("button", { name: "Mengirim..." });
    fireEvent.click(busy);
    fireEvent.submit(person().form as HTMLFormElement);
    await act(async () => undefined);
    expect(posts).toBe(1);
  });

  test("that is refused goes to the first wrong field, or to what is said by the button", async () => {
    await open("/missing?q=uji");
    fill();
    sending = async () => ({ envelope: refusal(["waitPlace", "sex", "relation"]), typed: {} });
    send();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Anak")));
    sending = async () => ({ envelope: refusal(["name", "villageCode"]), typed: {} });
    send();
    const first = screen.getByLabelText("Uji 1, Baktiya, Aceh Utara");
    await waitFor(() => expect(document.activeElement).toBe(first));
    expect(person().value).toBe("Uji Hilang");
    sending = async () => ({ envelope: envelope("missing.tooMany"), typed: {} });
    send();
    await waitFor(() => expect(document.activeElement?.id).toBe("missing-failed"));
    expect(document.activeElement?.textContent).toMatch(/^Nomor ini sudah mengirim 5 laporan/);
  });

  test("that is taken is said in the form's place", async () => {
    await open("/missing?q=dua");
    fill();
    sending = () => Promise.reject(redirect("/missing?sent=1", 303));
    send();
    const heading = await screen.findByRole("heading", { name: "Laporan orang hilang terkirim" });
    await waitFor(() => expect(document.activeElement).toBe(heading));
    expect(screen.queryByRole("button", { name: "Kirim laporan orang hilang" })).toBeNull();
  });
});
