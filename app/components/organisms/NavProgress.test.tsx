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
});
