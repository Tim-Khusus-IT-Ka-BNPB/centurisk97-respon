import { screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import { renderPage } from "../../testing/render";
import { SiteFooter } from "./SiteFooter";

test("the footer is a site map in three named columns with the BNPB block, and no 112 link", async () => {
  renderPage(<SiteFooter width="max-w-[72rem]" />, { path: "/reports" });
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
  renderPage(<SiteFooter width="max-w-[72rem]" />, { path: "/" });
  const map = await screen.findByRole("navigation", { name: "Peta situs" });
  // Kept at install, it is drawn from the phone at once: a lazy one waits for a scroll that may never come.
  expect(within(map).getByRole("img", { name: /KRIS/ }).getAttribute("loading")).toBeNull();
  expect(within(map).getByRole("link", { name: /InfoBencanaBNPB/ }).className).toContain("wrap-anywhere");
});
