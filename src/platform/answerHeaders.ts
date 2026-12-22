// Only the site's own pages may frame its answers: a file is fetched in a frame (FileFrame.tsx).
const EVERY_ANSWER = "frame-ancestors 'self'; base-uri 'self'; object-src 'none'";

// What every answer of the server carries, whoever writes it: a page, the API, a built file or an error. Set on
// Node's own response before anything else, so an answer with a rule of its own under one of these names keeps it.
export const ANSWER_HEADERS: Readonly<Record<string, string>> = {
  "content-security-policy": EVERY_ANSWER,
  "x-frame-options": "SAMEORIGIN",
  // An answer is only ever read as the type it says it is.
  "x-content-type-options": "nosniff",
  // The report asks the phone for its place, on the site's own pages. A photo or a video comes through the phone's
  // own camera app, which asks nothing of the page, so the page has none of these.
  "permissions-policy": [
    "geolocation=(self)",
    ...[
      "accelerometer",
      "bluetooth",
      "camera",
      "clipboard-read",
      "display-capture",
      "gyroscope",
      "hid",
      "magnetometer",
      "microphone",
      "midi",
      "payment",
      "serial",
      "usb",
    ].map((feature) => `${feature}=()`),
  ].join(", "),
};

// Where the maps' tiles, style and letters come from (app/lib/deskMap.ts).
export const TILES = "https://tiles.openfreemap.org";

// Where a page may load from, sent with that page alone: its inline scripts carry the same nonce, so a copy kept with
// its headers still runs. A form may lead on to auth, which signs staff out.
export function pagePolicy(nonce: string, issuer: string | null): string {
  return [
    EVERY_ANSWER,
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}'`,
    // The kit's menu of a page's sections (SectionNav) writes its marks as a style in the page.
    "style-src 'self' 'unsafe-inline'",
    // The map's buttons and a font small enough are drawn from the stylesheet itself; a photo or a video just picked,
    // from the page's own memory.
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "media-src 'self' blob:",
    `connect-src 'self' ${TILES}`,
    "worker-src 'self'",
    "frame-src 'self'",
    "manifest-src 'self'",
    `form-action 'self'${issuer === null ? "" : ` ${new URL(issuer).origin}`}`,
  ].join("; ");
}
