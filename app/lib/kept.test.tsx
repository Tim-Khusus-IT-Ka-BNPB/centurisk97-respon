import { act, cleanup, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { createMemoryRouter, MemoryRouter, RouterProvider, useNavigate } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";

const keptMark = () => {
  const meta = document.createElement("meta");
  meta.name = "respon-kept";
  meta.content = "1";
  document.head.append(meta);
};
const marks = () => document.head.querySelectorAll('meta[name="respon-kept"]').length;

// Each test is a page load of its own: the module, and so the mark, is read anew.
let useKept: () => boolean = () => false;
let openedKept: () => boolean = () => false;
let go: (to: string | number) => void = () => undefined;
beforeEach(async () => {
  vi.resetModules();
  ({ useKept, openedKept } = await import("./kept"));
});
afterEach(() => {
  cleanup();
  document.head.querySelector('meta[name="respon-kept"]')?.remove();
});

function Page({ name }: { readonly name: string }) {
  const kept = useKept();
  go = useNavigate() as typeof go;
  return <p>{`${name} ${kept ? "kept" : "fresh"}`}</p>;
}
// The root reads the mark too: the first page need not show the notice.
function Root({ name }: { readonly name: string }) {
  useKept();
  go = useNavigate() as typeof go;
  return <p>{name}</p>;
}

function app(first = "/feed") {
  const router = createMemoryRouter(
    [
      { path: "/help", element: <Root name="help" /> },
      { path: "/feed", element: <Page name="feed" /> },
      { path: "/info", element: <Page name="info" /> },
    ],
    { initialEntries: [first] },
  );
  render(<RouterProvider router={router} />);
}
const to = (where: string | number) => act(() => go(where));

test("a kept page says so, its mark leaves the head, and the next page reached is fresh", async () => {
  keptMark();
  app();
  expect(screen.getByText("feed kept")).toBeTruthy();
  expect(marks()).toBe(0);
  await to("/info");
  expect(screen.getByText("info fresh")).toBeTruthy();
  // The document itself is still the kept copy, though its mark is out and another page is in view.
  expect(openedKept()).toBe(true);
  // Back on the page it opened at, it was asked for again: still fresh.
  await to(-1);
  expect(screen.getByText("feed fresh")).toBeTruthy();
});

test("a page the server drew fresh is never kept, even when a mark appears later", async () => {
  app();
  expect(screen.getByText("feed fresh")).toBeTruthy();
  keptMark();
  await to("/info");
  expect(screen.getByText("info fresh")).toBeTruthy();
  expect(openedKept()).toBe(false);
});

test("the document is known for a kept copy before its mark is read out", () => {
  keptMark();
  expect([openedKept(), marks()]).toEqual([true, 1]);
  app();
  expect(screen.getByText("feed kept")).toBeTruthy();
});

test("the mark is read on the first page even when that page shows no notice", async () => {
  keptMark();
  app("/help");
  expect(screen.getByText("help")).toBeTruthy();
  expect(marks()).toBe(0);
  await to("/info");
  expect(screen.getByText("info fresh")).toBeTruthy();
});

test("the server's render never says kept", () => {
  keptMark();
  expect(
    renderToString(
      <MemoryRouter>
        <Page name="feed" />
      </MemoryRouter>,
    ),
  ).toBe("<p>feed fresh</p>");
  expect(marks()).toBe(1);
});
