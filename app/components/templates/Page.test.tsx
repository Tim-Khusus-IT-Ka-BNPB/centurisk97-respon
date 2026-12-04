import { screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { ALL_TEXTS, renderPage } from "../../testing/render";
import { Page } from "./Page";

test("a public page: the skip link first, the call icon to the numbers page, row, bar and site map, no bell", async () => {
  renderPage(
    <Page texts={ALL_TEXTS} banner={{ title: "reports.title" }}>
      <p>Isi</p>
    </Page>,
    { path: "/reports" },
  );
  const skip = await screen.findByRole("link", { name: "Lewati ke isi halaman" });
  expect(document.querySelector("a")).toBe(skip);
  expect(skip.getAttribute("href")).toBe("#main");
  // The mark holds the title band and the content, after the menus.
  const main = document.getElementById("main") as HTMLElement;
  expect(main.getAttribute("tabindex")).toBe("-1");
  expect(main.textContent).toContain("Laporan saya");
  const call = document.querySelector("header a[href='/numbers']") as HTMLElement;
  expect(call.getAttribute("aria-label")).toBe("Nomor penting");
  expect(screen.getByRole("navigation", { name: "Menu utama" })).toBeTruthy();
  expect(screen.getByRole("navigation", { name: "Menu bawah" })).toBeTruthy();
  expect(screen.getByRole("navigation", { name: "Peta situs" })).toBeTruthy();
  expect(screen.queryByRole("link", { name: "Peringatan dini" })).toBeNull();
  expect(document.querySelector("header summary")).toBeNull();
});

test("a focused page: the header alone, its logo to the home, no menus, no footer", async () => {
  renderPage(
    <Page texts={ALL_TEXTS} publicPage={false}>
      <p>Isi</p>
    </Page>,
    { path: "/report" },
  );
  expect(await screen.findByText("Isi")).toBeTruthy();
  expect(screen.queryByRole("navigation")).toBeNull();
  expect(document.querySelector("header a[href='/']")).toBeTruthy();
  expect(document.querySelector("header a[href='/numbers']")).toBeNull();
  expect(screen.getByRole("button", { name: /Pakai tema/ })).toBeTruthy();
});

test("the page that says there is no signal offers no switch that needs the service", async () => {
  renderPage(
    <Page texts={ALL_TEXTS} publicPage={false} connected={false}>
      <p>Isi</p>
    </Page>,
    { path: "/offline" },
  );
  expect(await screen.findByText("Isi")).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
  expect(document.querySelector("a[href^='/language']")).toBeNull();
});
