import { screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import { renderPage, text } from "../../testing/render";
import { SiteMap } from "./SiteMap";

test("the footer is a site map in three named columns with the BNPB block, and no 112 link", async () => {
  renderPage(<SiteMap />, { path: "/reports" });
  const map = await screen.findByRole("navigation", { name: "Peta situs" });
  const column = (name: string) =>
    within(within(map).getByRole("region", { name }))
      .getAllByRole("link")
      .map((link) => [link.textContent, link.getAttribute("href")]);
  expect(column("Layanan")).toEqual([
    ["Lapor bencana", "/report"],
    ["Lapor darurat", "/emergency"],
    ["Orang hilang", "/missing"],
    ["Laporan saya", "/reports"],
    ["Info daerah", "/info"],
    ["Situasi terkini", "/feed"],
  ]);
  expect(column("Bantuan")).toEqual([
    ["Nomor penting", "/numbers"],
    ["Bantuan", "/help"],
    ["Edukasi siaga", "/prepare"],
    ["Call center BNPB 117", "tel:117"],
  ]);
  const about = column("Tentang");
  expect(about.slice(0, 3)).toEqual([
    ["Tentang", "/about"],
    ["Kebijakan privasi", "/privacy"],
    ["Kredit foto", "/about#about-photos"],
  ]);
  expect(about[3]).toEqual(["Satu Data Bencana", "https://data.bnpb.go.id"]);
  expect(within(map).getByText("Graha BNPB, Jl. Pramuka Kav. 38, Jakarta Timur 13120")).toBeTruthy();
  expect(within(map).getByRole("link", { name: "persuratan@bnpb.go.id" }).getAttribute("href")).toBe(
    "mailto:persuratan@bnpb.go.id",
  );
  // A site map points the way and never marks the page open.
  expect(map.querySelector("[aria-current]")).toBeNull();
  expect(map.querySelector('a[href="tel:112"]')).toBeNull();
});

test("the KRIS mark loads with the page, and a handle or an address breaks rather than widen it", async () => {
  renderPage(<SiteMap />, { path: "/" });
  const map = await screen.findByRole("navigation", { name: "Peta situs" });
  // Kept at install, it is drawn from the phone at once: a lazy one waits for a scroll that may never come.
  expect(within(map).getByRole("img", { name: /KRIS/ }).getAttribute("loading")).toBeNull();
  expect(within(map).getByRole("link", { name: /InfoBencanaBNPB/ }).className).toContain("wrap-anywhere");
});

test("a channel's arrow is held to its name's last letter, so a wrapped name ends with its arrow", async () => {
  renderPage(<SiteMap />, { path: "/" });
  const links = await screen.findAllByRole("link", { name: /Instagram|Facebook|YouTube|TikTok|Portal/ });
  for (const link of links) {
    const arrow = link.querySelector("svg") as SVGElement;
    const tail = arrow.parentElement as HTMLElement;
    expect(tail.tagName, link.textContent ?? "").toBe("SPAN");
    expect(tail.className).toContain("whitespace-nowrap");
    expect(tail.textContent).toBe((link.textContent ?? "").trim().at(-1));
    expect(tail.nextSibling).toBeNull();
    expect(link.className).not.toContain("flex");
  }
});

test("its places change the page in place and the kept ones load whole; the block is BNPB's, on the navy band", async () => {
  renderPage(<SiteMap />, { path: "/" });
  const map = await screen.findByRole("navigation", { name: "Peta situs" });
  const inPlace = (name: string) => within(map).getByRole("link", { name }).getAttribute("data-discover");
  expect(["Lapor bencana", "Bantuan", "Tentang", "Nomor penting", "Edukasi siaga"].map(inPlace)).toEqual([
    "true",
    "true",
    "true",
    null,
    null,
  ]);
  // The call center's line is a plain link to call, with the headset before its words.
  const call = within(map).getByRole("link", { name: "Call center BNPB 117" });
  expect([call.getAttribute("data-discover"), call.firstElementChild?.tagName]).toEqual([null, "svg"]);
  expect(within(map).getByRole("link", { name: "Lapor bencana" }).querySelector("svg")).toBeNull();
  // The other channels stand under a heading of their own.
  expect(within(map).getByRole("heading", { level: 3, name: text("home.contact.channels") })).toBeTruthy();
  // On the navy band the brand is the emblem and the two names: the KRIS mark stands under it, once.
  const block = map.firstElementChild as HTMLElement;
  const lockup = block.firstElementChild as HTMLElement;
  expect(lockup.querySelector("img")?.getAttribute("width")).toBe("32");
  expect(lockup.querySelectorAll("img")).toHaveLength(1);
  expect(lockup.textContent).toBe(`${text("app.brand")}${text("home.contact.organisation")}`);
  expect(within(lockup).getByText(text("app.brand")).className).toContain("text-on-hero");
  const address = block.querySelector("address") as HTMLElement;
  expect(address.firstElementChild?.textContent).toBe(text("home.contact.organisation"));
});

test("the BNPB block offers the phone apps behind their stores' own badges, never inside the apps", async () => {
  renderPage(<SiteMap />, { path: "/" });
  const map = await screen.findByRole("navigation", { name: "Peta situs" });
  const block = map.firstElementChild as HTMLElement;
  expect(within(block).getByRole("heading", { level: 3, name: "Unduh aplikasi" })).toBeTruthy();
  const stores = within(block)
    .getAllByRole("link", { name: /App Store|Google Play/ })
    .map((link) => [
      link.querySelector("img")?.getAttribute("alt"),
      link.querySelector("img")?.getAttribute("src"),
      link.getAttribute("href"),
      link.getAttribute("rel"),
    ]);
  expect(stores).toEqual([
    [
      "Download di App Store",
      "/stores/app-store.svg",
      "https://apps.apple.com/id/app/respon-bencana-bnpb/id6845393159",
      "noopener noreferrer",
    ],
    [
      "Dapatkan di Google Play",
      "/stores/google-play.png",
      "https://play.google.com/store/apps/details?id=id.go.bnpb.respon",
      "noopener noreferrer",
    ],
  ]);
  // Each badge is at least a target tall, though Apple's is drawn shorter.
  for (const link of within(block).getAllByRole("link", { name: /App Store|Google Play/ }))
    expect(link.className).toContain("min-h-target-min");
  // The Android app is the site standalone: the sheet hides them there before any script runs.
  const offer = within(block).getByRole("heading", { name: "Unduh aplikasi" }).parentElement as HTMLElement;
  expect(offer.className).toContain("standalone:hidden");
});

test("in the iOS app the BNPB block offers no app to download", async () => {
  const shell = globalThis as { Capacitor?: { isNativePlatform(): boolean } };
  shell.Capacitor = { isNativePlatform: () => true };
  try {
    renderPage(<SiteMap />, { path: "/" });
    const map = await screen.findByRole("navigation", { name: "Peta situs" });
    expect(within(map).queryByRole("heading", { name: "Unduh aplikasi" })).toBeNull();
    expect(within(map).queryByRole("link", { name: /App Store|Google Play/ })).toBeNull();
  } finally {
    delete shell.Capacitor;
  }
});
