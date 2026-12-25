import { ThemeSwitch } from "@centurisk97/platform/kit";
import { act, fireEvent, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { renderPage } from "../testing/render";
import type { Theme } from "./theme";
import { useThemeSwitch, useToldShell } from "./themeSwitch";

function Switch({ asRow = false }: { readonly asRow?: boolean }) {
  const { failed, ...props } = useThemeSwitch(asRow);
  return (
    <>
      <ThemeSwitch {...props} />
      <output>{failed ? "belum" : ""}</output>
    </>
  );
}

afterEach(() => vi.unstubAllGlobals());

describe("theme switch", () => {
  test("names the theme a press brings, with the page to return to when there is no script", async () => {
    renderPage(<Switch asRow />, { path: "/theme", entry: "/theme?view=map" });
    const button = await screen.findByRole("button", { name: "Pakai tema gelap" });
    expect(button.getAttribute("value")).toBe("dark");
    // In the Lainnya sheet the row is named Tema, with the theme in use under it.
    expect(button.textContent).toBe("TemaTerang");
    const form = button.closest("form") as HTMLFormElement;
    expect([form.method, form.getAttribute("action")]).toEqual(["post", "/theme"]);
    expect((document.querySelector('input[name="back"]') as HTMLInputElement).value).toBe("/theme?view=map");
  });

  test("a press shows at once, stays on the page and on its button, and its kept copy is made anew once kept", async () => {
    const { promise, resolve } = Promise.withResolvers<unknown>();
    const asked: string[] = [];
    vi.stubGlobal("fetch", (path: string) => {
      asked.push(path);
      // The page's data is lost: the theme is kept all the same, and the page stays.
      return asked.length === 1 ? promise : Promise.reject(new TypeError("Load failed"));
    });
    const loader = vi.fn(() => null);
    renderPage(<Switch />, { path: "/help", loader });
    const button = await screen.findByRole("button", { name: "Pakai tema gelap" });
    button.focus();
    fireEvent.click(button);
    // While the choice is on its way the switch already shows it.
    expect(await screen.findByRole("button", { name: "Pakai tema terang" })).toBe(button);
    expect(document.activeElement).toBe(button);
    expect(loader).toHaveBeenCalledTimes(1);
    await act(async () => resolve({ type: "opaqueredirect" }));
    await waitFor(() => expect(asked).toEqual(["/theme", "/help.data"]));
    expect(loader).toHaveBeenCalledTimes(1);
    expect([screen.getByRole("status").textContent, button.getAttribute("aria-label")]).toEqual([
      "",
      "Pakai tema terang",
    ]);
  });

  test("one that could not be kept is taken back, says so until the next press, and asks nothing of the page", async () => {
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("Load failed")));
    const loader = vi.fn(() => null);
    renderPage(<Switch />, { path: "/help", loader });
    // Dark was kept above.
    const button = await screen.findByRole("button", { name: "Pakai tema terang" });
    fireEvent.click(button);
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("belum"));
    expect(button.getAttribute("aria-label")).toBe("Pakai tema terang");
    expect(loader).toHaveBeenCalledTimes(1);
    const come = { type: "opaqueredirect", status: 200, headers: new Headers({ "X-Remix-Response": "yes" }) };
    vi.stubGlobal("fetch", async () => come);
    fireEvent.click(button);
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe(""));
    expect(button.getAttribute("aria-label")).toBe("Pakai tema gelap");
  });

  test("the page to return to never carries a typed search term", async () => {
    renderPage(<Switch />, { path: "/help", entry: "/help?q=kerbaulima&open=q-after-track" });
    await screen.findByRole("button", { name: "Pakai tema gelap" });
    expect((document.querySelector('input[name="back"]') as HTMLInputElement).value).toBe("/help?open=q-after-track");
    expect(document.body.innerHTML).not.toContain("kerbaulima");
  });

  test("any other page comes back with its own search, which its server ran", async () => {
    renderPage(<Switch />, { path: "/info", entry: "/info?q=Bandung" });
    await screen.findByRole("button", { name: "Pakai tema gelap" });
    expect((document.querySelector('input[name="back"]') as HTMLInputElement).value).toBe("/info?q=Bandung");
  });

  test("without a row it is an icon named in words", async () => {
    renderPage(<Switch />, { path: "/" });
    const button = await screen.findByRole("button", { name: "Pakai tema gelap" });
    expect(button.textContent).toBe("");
  });
});

test("a theme or a language picked in place is told to the iPhone app's own bar once it is drawn, and nothing else is", () => {
  const told = vi.fn();
  document.addEventListener("toggle", told, true);
  const page = renderHook(({ theme, language }) => useToldShell(theme, language), {
    initialProps: { theme: "light" as Theme, language: "id" },
  });
  told.mockClear();
  page.rerender({ theme: "light", language: "id" });
  expect(told).not.toHaveBeenCalled();
  page.rerender({ theme: "dark", language: "id" });
  expect(told).toHaveBeenCalledTimes(1);
  page.rerender({ theme: "dark", language: "jv" });
  expect(told).toHaveBeenCalledTimes(2);
  document.removeEventListener("toggle", told, true);
});
