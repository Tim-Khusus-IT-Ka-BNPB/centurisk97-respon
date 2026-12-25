import { act, fireEvent, screen } from "@testing-library/react";
import { Link } from "react-router";
import { afterEach, describe, expect, test, vi } from "vitest";
import { never, renderPage } from "../../testing/render";
import { NavProgress } from "./NavProgress";

afterEach(() => vi.restoreAllMocks());

describe("the line at the top", () => {
  test("shows while the next page is on its way, never before", async () => {
    let first = true;
    renderPage(
      <>
        <NavProgress />
        <Link to="/here?next">Lanjut</Link>
      </>,
      {
        path: "/here",
        loader: () => {
          if (!first) return never();
          first = false;
          return null;
        },
      },
    );
    const link = await screen.findByRole("link", { name: "Lanjut" });
    expect(document.querySelector(".nav-progress")).toBeNull();
    await act(async () => fireEvent.click(link));
    expect(document.querySelector(".nav-progress")?.getAttribute("aria-hidden")).toBe("true");
  });

  test("shows as well when the browser goes by itself, and not for a call", async () => {
    // The test browser goes nowhere: it only says so.
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const page = renderPage(
      <>
        <NavProgress />
        <a href="tel:112">112</a>
        <a href="/numbers">Nomor</a>
      </>,
    );
    fireEvent.click(await screen.findByRole("link", { name: "112" }));
    expect(document.querySelector(".nav-progress")).toBeNull();
    fireEvent.click(screen.getByRole("link", { name: "Nomor" }));
    expect(document.querySelector(".nav-progress")).toBeTruthy();
    page.unmount();
  });

  test("a second press on the link of a page on its way is held back until the page is shown again; a call never is", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const own = vi.fn();
    const page = renderPage(
      <>
        <NavProgress />
        <a href="tel:112">112</a>
        <a href="/numbers" onClick={own}>
          Nomor
        </a>
        <form method="get" action="/info">
          <button type="submit">Cari</button>
        </form>
      </>,
    );
    const press = (name: string) => fireEvent.click(screen.getByRole("link", { name }));
    const send = () => fireEvent.submit(screen.getByRole("button", { name: "Cari" }).closest("form") as Element);
    await screen.findByRole("link", { name: "Nomor" });
    expect([press("Nomor"), press("Nomor"), press("112"), send(), press("Nomor")]).toEqual([
      true,
      false,
      true,
      true,
      // The form is on its way now, not the numbers.
      true,
    ]);
    // What the page itself does with a press goes on.
    expect(own).toHaveBeenCalledTimes(3);
    act(() => void window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    expect(press("Nomor")).toBe(true);
    page.unmount();
  });

  test("in the iPhone app every other page waits its turn, one the router draws too", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    document.documentElement.dataset.shell = "ios";
    const asked = vi.fn(() => null);
    const page = renderPage(
      <>
        <NavProgress />
        <a href="tel:112">112</a>
        <a href="/numbers">Nomor</a>
        <Link to="/here?next">Lanjut</Link>
        <form method="get" action="/info">
          <button type="submit">Cari</button>
        </form>
      </>,
      { path: "/here", loader: asked },
    );
    fireEvent.click(await screen.findByRole("link", { name: "Nomor" }));
    await act(async () => void fireEvent.click(screen.getByRole("link", { name: "Lanjut" })));
    const form = screen.getByRole("button", { name: "Cari" }).closest("form") as Element;
    expect([asked.mock.calls.length, fireEvent.submit(form)]).toEqual([1, false]);
    expect(fireEvent.click(screen.getByRole("link", { name: "112" }))).toBe(true);
    act(() => void window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })));
    await act(async () => void fireEvent.click(screen.getByRole("link", { name: "Lanjut" })));
    expect(asked).toHaveBeenCalledTimes(2);
    page.unmount();
    delete document.documentElement.dataset.shell;
  });
});
