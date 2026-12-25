import { fireEvent, render, screen } from "@testing-library/react";
import { createRoutesStub, redirect } from "react-router";
import { beforeEach, describe, expect, test, vi } from "vitest";
import type { InfoLoad } from "../components/organisms/InfoScreen";
import { OUTLOOK } from "../testing/outlook";
import { ALL_TEXTS } from "../testing/render";
import type { Args } from "../testing/routes";

const ACEH: InfoLoad = { kind: "outlook", code: "11.08", outlook: OUTLOOK };
const FOUND: InfoLoad = {
  kind: "results",
  query: "bogor",
  regencies: [
    { code: "32.01", name: "Kab. Bogor", provinceName: "Jawa Barat", via: null },
    { code: "32.71", name: "Kota Bogor", provinceName: "Jawa Barat", via: null },
  ],
};
const page = (load: InfoLoad) => ({
  load,
  nation: null,
  texts: ALL_TEXTS,
  savedAt: { utc: new Date().toISOString(), zone: "WIB" as const },
});
const offline = () => Promise.reject(new TypeError("Failed to fetch"));
// What the service worker makes the router of a read with no answer: a load of the whole page.
const reload = async () => {
  throw redirect("/info?q=pontianak", { headers: { "X-Remix-Reload-Document": "yes" } });
};

// Each test starts as a tab that has drawn nothing yet.
let info: typeof import("./info");
beforeEach(async () => {
  vi.resetModules();
  info = await import("./info");
});
const read = (query: string, serverLoader: () => Promise<unknown>) =>
  info.clientLoader({ request: new Request(`http://x/info${query}`), serverLoader } as Args);

// The page in a browser, opened at the first load, and what the server answers a search with.
function open(load: InfoLoad, answers: { search?: () => Promise<unknown> }) {
  const search = answers.search ?? (async () => page(load));
  const Stub = createRoutesStub([
    {
      path: "/info",
      Component: info.default as never,
      loader: ({ request }) => info.clientLoader({ request, serverLoader: search } as Args),
    },
  ]);
  return render(<Stub initialEntries={["/info"]} hydrationData={{ loaderData: { "0": page(load) } }} />);
}
const field = () => screen.getByRole("searchbox") as HTMLInputElement;
const search = (word: string) => {
  fireEvent.change(field(), { target: { value: word } });
  fireEvent.submit(field().form as HTMLFormElement);
};
const UNREACHABLE = /^Pencarian wilayah belum bisa dijangkau sekarang/;

describe("a search that does not come back", () => {
  test.each([
    ["the line is dead", offline],
    ["the service worker has no answer", reload],
    ["the service cannot search", async () => page({ kind: "unreachable", query: "pontianak" })],
  ])("%s: the place chosen stays, with the word typed and why nothing came", async (_why, answer) => {
    open(ACEH, { search: answer });
    search("pontianak");
    expect(await screen.findByText(UNREACHABLE)).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1, name: "Kab. Aceh Utara" })).toBeTruthy();
    expect(field().value).toBe("pontianak");
  });

  test("the places found for the word before go, and trying again finds those of this one", async () => {
    let answer: () => Promise<unknown> = offline;
    open({ ...FOUND, query: "aceh" }, { search: () => answer() });
    search("bogor");
    expect(await screen.findByText(UNREACHABLE)).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Kab. Bogor, Jawa Barat" })).toBeNull();
    answer = async () => page(FOUND);
    fireEvent.click(screen.getByRole("button", { name: "Coba lagi" }));
    expect(await screen.findByRole("link", { name: "Kab. Bogor, Jawa Barat" })).toBeTruthy();
    expect(screen.queryByText(UNREACHABLE)).toBeNull();
  });

  test("asked from another page, on the way to the one regency found, or to a place, it is left to the router", async () => {
    await expect(read("?q=pontianak", reload)).rejects.toBeInstanceOf(Response);
    const { unmount } = open(ACEH, {});
    await screen.findByRole("heading", { level: 1, name: "Kab. Aceh Utara" });
    const found = redirect("/info?regency=61.71", 303);
    await expect(read("?q=pontianak", () => Promise.reject(found))).rejects.toBe(found);
    await expect(read("?regency=61.71", offline)).rejects.toBeInstanceOf(TypeError);
    unmount();
    await expect(read("?q=pontianak", reload)).rejects.toBeInstanceOf(Response);
  });
});
