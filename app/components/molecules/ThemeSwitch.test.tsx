import { screen, waitFor } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import { never, renderPage } from "../../testing/render";
import { ThemeSwitch } from "./ThemeSwitch";

describe("theme switch", () => {
  test("names the theme a press brings, and posts it with the page to return to", async () => {
    const posted = vi.fn(never);
    renderPage(<ThemeSwitch withLabel />, { path: "/theme", entry: "/theme?view=map", action: posted });
    const button = await screen.findByRole("button", { name: "Pakai tema gelap" });
    expect(button.getAttribute("value")).toBe("dark");
    // In the Lainnya sheet the row is named Tema, with the theme in use under it.
    expect(button.textContent).toBe("TemaTerang");
    expect((document.querySelector('input[name="back"]') as HTMLInputElement).value).toBe("/theme?view=map");
    button.click();
    // While the choice is on its way the switch already shows it.
    await waitFor(() => expect(screen.getByRole("button", { name: "Pakai tema terang" })).toBeTruthy());
    expect(posted).toHaveBeenCalledTimes(1);
  });

  test("the page to return to never carries a typed search term", async () => {
    renderPage(<ThemeSwitch />, { path: "/help", entry: "/help?q=kerbaulima&open=q-after-track" });
    await screen.findByRole("button", { name: "Pakai tema gelap" });
    expect((document.querySelector('input[name="back"]') as HTMLInputElement).value).toBe("/help?open=q-after-track");
    expect(document.body.innerHTML).not.toContain("kerbaulima");
  });

  test("any other page comes back with its own search, which its server ran", async () => {
    renderPage(<ThemeSwitch />, { path: "/info", entry: "/info?q=Bandung" });
    await screen.findByRole("button", { name: "Pakai tema gelap" });
    expect((document.querySelector('input[name="back"]') as HTMLInputElement).value).toBe("/info?q=Bandung");
  });

  test("without a label it is an icon named in words", async () => {
    renderPage(<ThemeSwitch />, { path: "/" });
    const button = await screen.findByRole("button", { name: "Pakai tema gelap" });
    expect(button.textContent).toBe("");
  });
});
