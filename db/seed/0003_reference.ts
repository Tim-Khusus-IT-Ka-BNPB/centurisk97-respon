import type { Database } from "../../src/platform/database.ts";
import { importReferenceFile } from "../../tools/reference-import/file.ts";

// A synthetic stand-in for upstream's contact file, in its shape. The contact numbers are 0800
// numbers, never an agency's real line. Covered: a regency with its own number, a regency whose
// only number is marked old, a province with a number, and a province with none.
export default async function seedReference(db: Database): Promise<void> {
  await importReferenceFile(db, "bpbdContacts", "db/reference/bpbd-contacts.json", "seed");
  // Upstream's own preparedness topics, pinned byte for byte (owner's yes, 2026-12-05), so every
  // environment shows the real advice and none shows made-up text. The file's remark says whether
  // it awaits review, and the seed takes it either way.
  await importReferenceFile(db, "education", "db/reference/education.json", "seed", { reviewed: true });
  // The action labels and codes are upstream's own (owner's yes, 2026-11-25); they name no one.
  await importReferenceFile(db, "responseActions", "db/reference/response-actions.json", "seed");
  // A made-up outlook in upstream's shape for two seeded regencies: never a real forecast.
  await importReferenceFile(db, "forecast", "db/reference/forecast.json", "seed");
  // Upstream's copy of MAGMA's public volcano status, as it was on its date.
  await importReferenceFile(db, "volcanoes", "db/reference/volcanoes.json", "seed");
  // Upstream's facility numbers for all of Indonesia, as built on its date (pnpm reference:facilities).
  await importReferenceFile(db, "facilityNumbers", "db/reference/facility-numbers.json", "seed");
}
