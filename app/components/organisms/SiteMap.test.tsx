import { screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import { renderPage, text } from "../../testing/render";
import { SiteMap } from "./SiteMap";

const PLACES = [
  ["Lapor bencana", "/report"],
  ["Lapor darurat", "/emergency"],
  ["Orang hilang", "/missing"],
  ["Laporan saya", "/reports"],
  ["Info daerah", "/info"],
  ["Situasi terkini", "/feed"],
  ["Nomor penting", "/numbers"],
  ["Edukasi siaga", "/prepare"],
  ["Bantuan", "/help"],
  ["Tentang", "/about"],
  ["Kebijakan privasi", "/privacy"],
];

const CHANNELS = [
  ["Satu Data Bencana", "https://data.bnpb.go.id"],
  ["Instagram @bnpb_indonesia", "https://www.instagram.com/bnpb_indonesia"],
  ["X @BNPB_Indonesia", "https://x.com/BNPB_Indonesia"],
  ["Facebook @InfoBencanaBNPB", "https://www.facebook.com/InfoBencanaBNPB"],
  ["YouTube @bnpb_indonesia", "https://www.youtube.com/@bnpb_indonesia"],
  ["TikTok @bnpbindonesia", "https://www.tiktok.com/@bnpbindonesia"],
];

test("the footer names BNPB once, then every place of the site, then BNPB's channels, and has no 112 link", async () => {
  renderPage(<SiteMap />, { path: "/reports" });
  const map = await screen.findByRole("navigation", { name: "Peta situs" });
  const block = map.firstElementChild as HTMLElement;
  expect(within(map).getAllByText(text("home.contact.organisation"))).toHaveLength(1);
  expect(within(block).getByText("Graha BNPB, Jl. Pramuka Kav. 38, Jakarta Timur 13120")).toBeTruthy();
  const listed = (links: readonly HTMLElement[]) => links.map((link) => [link.textContent, link.getAttribute("href")]);
  const address = block.querySelector("address") as HTMLElement;
  expect(listed(within(address).getAllByRole("link"))).toEqual([
    ["Call center BNPB 117", "tel:117"],
    ["persuratan@bnpb.go.id", "mailto:persuratan@bnpb.go.id"],
  ]);
  const channels = within(map).getByRole("region", { name: text("home.contact.channels") });
  expect(listed(within(channels).getAllByRole("link"))).toEqual(CHANNELS);
  const places = within(map)
    .getAllByRole("link")
    .filter((link) => !block.contains(link) && !channels.contains(link));
  expect(listed(places)).toEqual(PLACES);
  // A site map points the way and never marks the page open.
  expect(map.querySelector("[aria-current]")).toBeNull();
  expect(map.querySelector('a[href="tel:112"]')).toBeNull();
});

test("the KRIS mark loads with the page", async () => {
  renderPage(<SiteMap />, { path: "/" });
  const map = await screen.findByRole("navigation", { name: "Peta situs" });
  // Kept at install, it is drawn from the phone at once: a lazy one waits for a scroll that may never come.
  expect(within(map).getByRole("img", { name: /KRIS/ }).getAttribute("loading")).toBeNull();
});

test("a channel opens beside the site, its handle read out and its arrow held to its name's last word", async () => {
  renderPage(<SiteMap />, { path: "/" });
  const channels = await screen.findByRole("region", { name: text("home.contact.channels") });
  for (const link of within(channels).getAllByRole("link")) {
    expect([link.getAttribute("target"), link.getAttribute("rel")]).toEqual(["_blank", "noopener noreferrer"]);
    const tail = (link.querySelector("svg") as SVGElement).parentElement as HTMLElement;
    expect(tail.className).toContain("whitespace-nowrap");
    expect(tail.textContent).toBe((link.textContent ?? "").split(" @")[0]?.split(" ").at(-1));
  }
  const instagram = within(channels).getByRole("link", { name: /^Instagram/ });
  expect(within(instagram).getByText("@bnpb_indonesia").className).toBe("sr-only");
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
  // The call center's line is a plain link to call.
  expect(within(map).getByRole("link", { name: "Call center BNPB 117" }).getAttribute("data-discover")).toBeNull();
  // On the navy band the brand is the emblem and the two names: the KRIS mark stands under it, once.
  const block = map.firstElementChild as HTMLElement;
  const lockup = within(block).getByText(text("app.brand")).parentElement?.parentElement as HTMLElement;
  expect(lockup.querySelector("img")?.getAttribute("width")).toBe("32");
  expect(lockup.querySelectorAll("img")).toHaveLength(1);
  expect(lockup.textContent).toBe(`${text("app.brand")}${text("home.contact.organisation")}`);
  expect(within(lockup).getByText(text("app.brand")).className).toContain("text-on-hero");
});

test("the BNPB block offers the phone apps behind their stores' own badges, never inside the apps", async () => {
  renderPage(<SiteMap />, { path: "/" });
  const map = await screen.findByRole("navigation", { name: "Peta situs" });
  const block = map.firstElementChild as HTMLElement;
  const offer = within(block).getByRole("list", { name: "Unduh aplikasi" });
  const stores = within(offer)
    .getAllByRole("link")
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
  for (const link of within(offer).getAllByRole("link")) expect(link.className).toContain("min-h-target-min");
  // The Android app is the site standalone: the sheet hides them there before any script runs.
  expect(offer.className).toContain("standalone:hidden");
});

test("in the iOS app the BNPB block offers no app to download", async () => {
  const shell = globalThis as { Capacitor?: { isNativePlatform(): boolean } };
  shell.Capacitor = { isNativePlatform: () => true };
  try {
    renderPage(<SiteMap />, { path: "/" });
    const map = await screen.findByRole("navigation", { name: "Peta situs" });
    expect(within(map).queryByRole("list", { name: "Unduh aplikasi" })).toBeNull();
    expect(within(map).queryByRole("link", { name: /App Store|Google Play/ })).toBeNull();
  } finally {
    delete shell.Capacitor;
  }
});
