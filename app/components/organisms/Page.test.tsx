import { screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { ALL_TEXTS, renderPage, text } from "../../testing/render";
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

test("a public page leaves room for the phone's bar, in the page's language, and fills the site's width when asked", async () => {
  renderPage(
    <Page texts={ALL_TEXTS} wide hero={<section>Pembuka</section>}>
      <p>Isi</p>
    </Page>,
    { path: "/" },
  );
  const main = await screen.findByRole("main");
  const frame = document.querySelector("[lang]") as HTMLElement;
  expect(frame.lang).toBe(text("app.lang"));
  expect(frame.className.split(" ")).toEqual(expect.arrayContaining(["pb-dock", "lg:pb-0"]));
  expect(main.className).toContain("max-w-[72rem]");
  expect(main.previousElementSibling?.textContent).toBe("Pembuka");
});

test("a focused page keeps one narrow column, leaves no room for a bar, and may dock a box under a column beside the content", async () => {
  const draft = renderPage(
    <Page texts={ALL_TEXTS} publicPage={false} callSheet aside={<p>Kemajuan</p>} dock={<form>Kotak pesan</form>}>
      <p>Isi</p>
    </Page>,
    { path: "/report/d" },
  );
  const main = await screen.findByRole("main");
  expect((document.querySelector("[lang]") as HTMLElement).className).not.toContain("pb-dock");
  // A report's page: the call icon opens the numbers over the page.
  expect(document.querySelector("header summary")).not.toBeNull();
  expect(main.querySelector("aside")?.textContent).toBe("Kemajuan");
  expect(main.firstElementChild?.lastElementChild?.textContent).toBe("Kotak pesan");
  draft.unmount();
  renderPage(
    <Page texts={ALL_TEXTS} publicPage={false}>
      <p>Isi</p>
    </Page>,
    { path: "/track" },
  );
  const narrow = await screen.findByRole("main");
  expect(narrow.className).toContain("max-w-[40rem]");
  expect(narrow.querySelector("aside")).toBeNull();
});

test("a text page's band says its title and what the page is for, with what the page puts under them", async () => {
  renderPage(
    <Page
      texts={ALL_TEXTS}
      banner={{
        title: "missing.title",
        lead: "missing.lead",
        sigap: { scene: "missing", copy: "sigap.missing" },
        sigapOnPhone: false,
        children: <form>Cari</form>,
      }}
    >
      <p>Isi</p>
    </Page>,
    { path: "/missing" },
  );
  const title = await screen.findByRole("heading", { level: 1, name: text("missing.title") });
  const band = title.closest("section") as HTMLElement;
  expect(band.textContent).toContain(text("missing.lead"));
  expect(band.textContent).toContain("Cari");
  expect(band.textContent).toContain(text("sigap.missing.title"));
  // Where a phone needs the page's first control on its first screen, Sigap waits for a wider one.
  expect(band.querySelector(".hidden.md\\:block")).not.toBeNull();
});
