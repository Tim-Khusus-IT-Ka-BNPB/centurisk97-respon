// What every answer of the server carries, whoever writes it: a page, the API, a built file or an error. Set on
// Node's own response before anything else, so an answer with a rule of its own under one of these names keeps it.
export const ANSWER_HEADERS: Readonly<Record<string, string>> = {
  // Only the site's own pages may frame its answers: a file is fetched in a frame (FileFrame.tsx).
  "content-security-policy": "frame-ancestors 'self'; base-uri 'self'; object-src 'none'",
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
