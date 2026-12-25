import { act, fireEvent, render, screen } from "@testing-library/react";
import { createRoutesStub, useLoaderData, useNavigate } from "react-router";
import { afterEach, expect, test, vi } from "vitest";
import { TextContext } from "../../lib/text";
import { never, renderPage, text } from "../../testing/render";
import { InfoSearch } from "./InfoSearch";

afterEach(() => vi.restoreAllMocks());

const SHORT = "Ketik paling sedikit 3 huruf.";
const UNREACHABLE = /^Pencarian wilayah belum bisa dijangkau sekarang/;
const box = () => screen.findByRole("searchbox") as Promise<HTMLInputElement>;
const type = (field: HTMLInputElement, value: string) => fireEvent.change(field, { target: { value } });
const send = (field: HTMLInputElement) => act(async () => void fireEvent.submit(field.form as HTMLFormElement));

// Every search sent from the page, in the order they went; the page under it stays as it is.
function searched(ui: React.ReactNode) {
  const words: (string | null)[] = [];
  renderPage(ui, {
    path: "/info",
    loader: ({ request }) => {
      words.push(new URL(request.url).searchParams.get("q"));
      return null;
    },
  });
  return words;
}

test("a search that cannot be reached says so, and trying again sends the word the field holds now", async () => {
  const words = searched(<InfoSearch query="aceh" refusal="unreachable" />);
  expect(await screen.findByText(UNREACHABLE)).toBeTruthy();
  type(await box(), "Pontianak");
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Coba lagi" })));
  expect(words).toEqual([null, "Pontianak"]);
});

test("while the places are looked for the button says so", async () => {
  let first = true;
  renderPage(<InfoSearch query="" />, {
    path: "/info",
    loader: () => {
      if (!first) return never();
      first = false;
      return null;
    },
  });
  const field = await box();
  type(field, "aceh");
  await send(field);
  expect(screen.getByRole("button", { name: "Memuat..." })).toBeTruthy();
});

test.each(["", "   ", " ab "])(
  "%j is not sent: the field keeps it, takes the focus and says what it needs",
  async (q) => {
    const words = searched(<InfoSearch query="" change />);
    const field = await box();
    expect(screen.queryByText(SHORT)).toBeNull();
    type(field, q);
    await send(field);
    expect(screen.getByRole("alert").textContent).toBe(SHORT);
    expect(document.activeElement).toBe(field);
    expect(document.getElementById(field.getAttribute("aria-describedby") as string)?.textContent).toBe(SHORT);
    expect([field.value, words]).toEqual([q, [null]]);
  },
);

test("searched with no signal, nothing is asked and the page says so in place of what it found before", async () => {
  const words = searched(
    <InfoSearch query="bogor">
      <p>Kota Bogor</p>
    </InfoSearch>,
  );
  const field = (await screen.findByRole("searchbox", {
    name: "Kabupaten, kota, kecamatan, atau desa",
  })) as HTMLInputElement;
  expect(screen.queryByText(UNREACHABLE)).toBeNull();
  const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
  type(field, "aceh");
  await send(field);
  expect(document.activeElement).toBe(screen.getByText(UNREACHABLE).closest("[tabindex]"));
  expect(screen.queryByText("Kota Bogor")).toBeNull();
  expect([field.value, words]).toEqual(["aceh", [null]]);
  // Tried again with none yet, the same words are said again.
  const retry = screen.getByRole("button", { name: "Coba lagi" });
  retry.focus();
  await act(async () => fireEvent.click(retry));
  expect(document.activeElement).toBe(screen.getByText(UNREACHABLE).closest("[tabindex]"));
  // With signal again the same word goes, and its answer takes the notice's place.
  online.mockReturnValue(true);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Coba lagi" })));
  expect(words).toEqual([null, "aceh"]);
  expect(screen.queryByText(UNREACHABLE)).toBeNull();
  expect(screen.getByText("Kota Bogor")).toBeTruthy();
});

// The page of the search its address names, and the way from one to another.
const router: { go: (to: number | string) => void } = { go: () => {} };
function Found() {
  const navigate = useNavigate();
  router.go = (to) => void navigate(to as string);
  return (
    <TextContext.Provider value={text}>
      <InfoSearch query={useLoaderData<string | undefined>() ?? ""} />
    </TextContext.Provider>
  );
}

test("the word of a search brought back by history shows in the field, unless another is being typed", async () => {
  const Stub = createRoutesStub([
    {
      path: "/info",
      Component: Found,
      loader: ({ request }) => new URL(request.url).searchParams.get("q"),
    },
  ]);
  render(<Stub initialEntries={["/info?q=aceh"]} hydrationData={{ loaderData: { "0": "aceh" } }} />);
  const field = await box();
  type(field, "bogor");
  await act(async () => router.go("/info?q=bogor"));
  expect(field.value).toBe("bogor");
  await act(async () => router.go(-1));
  expect(field.value).toBe("aceh");
  field.focus();
  type(field, "bandung");
  await act(async () => router.go(1));
  expect(field.value).toBe("bandung");
});
