// The privacy text the reporter agrees to: its version is stored with every consent, and its
// effective date fills privacy.meta.effective. A new text raises the version. Raising it asks nobody
// to agree again; a version that changes a term needs that asking built first.
export const PRIVACY = { version: 10, effectiveDate: "2026-12-26" } as const;
