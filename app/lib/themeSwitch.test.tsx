import { ThemeSwitch } from "@centurisk97/platform/kit";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import { renderPage } from "../testing/render";
import { useThemeSwitch } from "./themeSwitch";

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

  test("a press shows at once, stays on the page and on its button, and the page is read again once kept", async () => {
    const { promise, resolve } = Promise.withResolvers<unknown>();
    vi.stubGlobal("fetch", () => promise);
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
    await waitFor(() => expect(loader).toHaveBeenCalledTimes(2));
    expect(screen.getByRole("status").textContent).toBe("");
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
    vi.stubGlobal("fetch", async () => ({ type: "opaqueredirect" }));
    fireEvent.click(button);
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe(""));
    await waitFor(() => expect(loader).toHaveBeenCalledTimes(2));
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
