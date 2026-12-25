// The privacy text the reporter agrees to: its version is stored with every consent, and its
// effective date fills privacy.meta.effective. A new text raises the version. Raising it asks nobody
// to agree again; a version that changes a term needs that asking built first.
export const PRIVACY = { version: 10, effectiveDate: "2026-12-26" } as const;

// The version agreed to is that of the text the page was drawn with, which a page left open over a release still
// shows. A page that tells none is older than the telling, when the text was of version 9; one that tells a version
// this server does not know yet agreed to the newest it has.
const UNTOLD = 9;
export const agreedVersion = (told: number | null | undefined): number =>
  Number.isInteger(told) && (told as number) >= 1 ? Math.min(told as number, PRIVACY.version) : UNTOLD;
