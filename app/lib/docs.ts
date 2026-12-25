// In the order UU 27/2022 asks a notice to tell it (upstream, 25 Nov).
export const PRIVACY_SECTIONS = [
  { section: "who", parts: ["p1"] },
  {
    section: "collected",
    parts: [
      "p1",
      "item1",
      "item2",
      "item3",
      "item4",
      "item7",
      "item8",
      "item9",
      "item11",
      "item10",
      "item5",
      "item6",
      "p2",
    ],
  },
  { section: "device", parts: ["p1", "item1", "item2", "item3", "item4", "item5", "p2"] },
  { section: "basis", parts: ["item1", "item2", "item3"] },
  { section: "use", parts: ["item1", "item2", "item3", "item4", "item5", "item6", "p2"] },
  { section: "assistant", parts: ["p1", "p2"] },
  { section: "access", parts: ["item1", "item2", "item3", "item4", "item5"] },
  { section: "others", parts: ["item1", "item3", "item4", "item5", "p2"] },
  { section: "storage", parts: ["p1"] },
  {
    section: "retention",
    parts: ["item1", "item2", "item3", "item5", "item7", "item8", "item9", "item10", "item4", "item6"],
  },
  { section: "rights", parts: ["p1", "item1", "item2", "item3", "item4", "item5", "item6"] },
  { section: "breach", parts: ["p1"] },
  { section: "falseReports", parts: ["p1"] },
  { section: "changes", parts: ["p1"] },
  { section: "contact", parts: ["p1"] },
] as const;
export type PrivacySection = (typeof PRIVACY_SECTIONS)[number]["section"];

// A section's address: its key and heading level only (2 on the page, 3 in the form's copy), never
// its title, number or language, so a reworded, translated or moved section keeps every link.
export const privacySectionId = (section: PrivacySection, level: 2 | 3) => `privacy-${section}-${level}`;

// A section's number on the page: its place in the text.
export const privacySectionNumber = (section: PrivacySection) =>
  PRIVACY_SECTIONS.findIndex((entry) => entry.section === section) + 1;

export const PRIVACY_SUMMARY_ID = "privacy-summary";

// "Ringkasnya": each promise and the section that governs it. A key not in PRIVACY_SECTIONS fails tsc.
export const PRIVACY_SUMMARY = [
  { line: "p1", section: "access" },
  { line: "p2", section: "access" },
  { line: "p3", section: "use" },
  { line: "p4", section: "collected" },
  { line: "p5", section: "breach" },
] as const satisfies readonly { line: string; section: PrivacySection }[];

export const PRIVACY_META = ["effective", "kind", "audience", "language"] as const;

export const CONTACT_ROWS = [
  { label: "home.contact.callCenterLabel", value: "home.contact.callCenter", link: "tel" },
  { label: "home.contact.phoneLabel", value: "home.contact.phone", link: "tel" },
  { label: "home.contact.emailLabel", value: "home.contact.email", link: "mail" },
  { label: "home.contact.websiteLabel", value: "home.contact.website", link: "web" },
  { label: "home.contact.addressLabel", value: "home.contact.address", link: "map" },
] as const;

// The link a contact value opens, made from the value itself so the two never disagree.
export function contactHref(link: "tel" | "mail" | "web" | "map", value: string): string {
  if (link === "tel") return `tel:${value.replace(/[^\d+]/g, "")}`;
  if (link === "mail") return `mailto:${value}`;
  if (link === "web") return `https://${value}`;
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(value)}`;
}

// BNPB's own channels, checked 4 December 2026. Its site's Facebook link is dead; this page is the live one.
export const CONTACT_SOCIAL = [
  { key: "home.contact.dataPortal", href: "https://data.bnpb.go.id" },
  { key: "home.contact.instagram", href: "https://www.instagram.com/bnpb_indonesia" },
  { key: "home.contact.x", href: "https://x.com/BNPB_Indonesia" },
  { key: "home.contact.facebook", href: "https://www.facebook.com/InfoBencanaBNPB" },
  { key: "home.contact.youtube", href: "https://www.youtube.com/@bnpb_indonesia" },
  { key: "home.contact.tiktok", href: "https://www.tiktok.com/@bnpbindonesia" },
] as const;

// Where the phone apps are got: Android's by its package name, the iOS app's by its App Store id, each behind
// its store's own Indonesian badge, as the stores ask (public/stores, unchanged).
export const APP_STORES = [
  {
    key: "nav.footer.appStore",
    href: "https://apps.apple.com/id/app/respon-bencana-bnpb/id6845393159",
    badge: "/stores/app-store.svg",
    size: { width: 120, height: 40, look: "h-10" },
  },
  {
    key: "nav.footer.googlePlay",
    href: "https://play.google.com/store/apps/details?id=id.go.bnpb.respon",
    badge: "/stores/google-play.png",
    // Google's badge carries its own clear space above and below: drawn taller, its black shape is Apple's height.
    size: { width: 134, height: 52, look: "-my-1.5 h-13" },
  },
] as const;
