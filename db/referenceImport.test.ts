import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { type Database, rows, run, sql } from "../src/platform/database.ts";
import {
  DeskEditsKept,
  importReferenceFile,
  ReferenceFileRefused,
  ReviewNotStated,
} from "../tools/reference-import/file.ts";

const db = (globalThis as { testDb?: Database }).testDb as Database;
let folder = "";
beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), "reference-import-"));
});
afterAll(async () => {
  await rm(folder, { recursive: true, force: true });
});

const stored = async () =>
  rows<{ name: string; data_date: string; source: string }>(
    db,
    sql`select name, data_date, source from reference_file order by name`,
  );

const SEEDED_TOPICS = "db/reference/education.json";
const REVIEW_LINE =
  "education: review note present, /prepare keeps its review line: Disusun dari sumber resmi; perlu ditinjau Direktorat Kesiapsiagaan BNPB sebelum publik.";

type Topic = { id: string; judul: string; butir?: string[]; sumber: { lembaga: string; judul: string; url: string }[] };
type Topics = { dibuat: string; catatan?: string; topik: Topic[] };

// The seeded topics with a change, as a file of its own to import.
async function topicsFile(name: string, change: (file: Topics) => Topics): Promise<string> {
  const path = join(folder, name);
  await writeFile(path, JSON.stringify(change(JSON.parse(await readFile(SEEDED_TOPICS, "utf8")) as Topics)));
  return path;
}

const topicsInUse = async () =>
  rows<{ checksum: string; source: string }>(
    db,
    sql`select checksum, source from reference_file where name = 'education'`,
  );

describe("reference file importer", () => {
  test("the seeded files are in place, and the same file twice writes nothing", async () => {
    expect(await stored()).toEqual([
      { name: "bpbdContacts", data_date: "2026-11-22", source: "seed" },
      { name: "education", data_date: "2026-11-19", source: "seed" },
      { name: "facilityNumbers", data_date: "2026-11-27", source: "seed" },
      { name: "forecast", data_date: "2026-11-26", source: "seed" },
      { name: "responseActions", data_date: "versi 1", source: "seed" },
      { name: "volcanoes", data_date: "2026-11-10", source: "seed" },
    ]);
    // The seeded topics still carry their remark, and their numbers topic is the text Nomor penting was
    // written from: nothing else is told.
    expect(await importReferenceFile(db, "education", SEEDED_TOPICS, "upstream")).toEqual({
      written: false,
      dataDate: "2026-11-19",
      notices: [REVIEW_LINE],
    });
    // A file that names no date is known by its version.
    expect(await importReferenceFile(db, "responseActions", "db/reference/response-actions.json", "seed")).toEqual({
      written: false,
      dataDate: "versi 1",
      notices: [],
    });
  });

  test("a new file replaces the old one with its data date; a broken one is refused and nothing changes", async () => {
    const path = join(folder, "kontak.json");
    const file = {
      sumber: "uji",
      diperbarui: "2026-11-30",
      wilayah: { "11": { nama: "A", bpbd: [{ nomor: "0800-1100-0009", jenis: "kantor", url: null }] } },
    };
    await writeFile(path, JSON.stringify(file));
    expect(await importReferenceFile(db, "bpbdContacts", path, "upstream")).toEqual({
      written: true,
      dataDate: "2026-11-30",
      notices: [],
    });
    await writeFile(path, JSON.stringify({ ...file, wilayah: {} }));
    const before = await stored();
    const refused = await importReferenceFile(db, "bpbdContacts", path, "upstream").catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(ReferenceFileRefused);
    expect((refused as ReferenceFileRefused).problems).toEqual([]);
    await expect(importReferenceFile(db, "education", path, "upstream")).rejects.toThrow("education does not match");
    await expect(importReferenceFile(db, "responseActions", path, "upstream")).rejects.toBeInstanceOf(
      ReferenceFileRefused,
    );
    for (const name of ["forecast", "volcanoes", "facilityNumbers"] as const)
      await expect(importReferenceFile(db, name, path, "upstream")).rejects.toBeInstanceOf(ReferenceFileRefused);
    expect(await stored()).toEqual(before);
    await importReferenceFile(db, "bpbdContacts", "db/reference/bpbd-contacts.json", "seed");
  });

  test("a file edited on the desk is kept unless the import is told to replace it, and each import is logged", async () => {
    await run(db, sql`update reference_file set source = 'desk', checksum = 'desk' where name = 'bpbdContacts'`);
    const path = join(folder, "kontak-baru.json");
    const file = {
      sumber: "uji",
      diperbarui: "2026-12-01",
      wilayah: { "11": { nama: "A", bpbd: [{ nomor: "0800-1100-0010", jenis: "kantor", url: null }] } },
    };
    await writeFile(path, JSON.stringify(file));
    await expect(importReferenceFile(db, "bpbdContacts", path, "upstream")).rejects.toBeInstanceOf(DeskEditsKept);
    await expect(importReferenceFile(db, "bpbdContacts", path, "upstream")).rejects.toThrow("--replace-desk-edits");
    expect(await importReferenceFile(db, "bpbdContacts", path, "upstream", { replaceDeskEdits: true })).toEqual({
      written: true,
      dataDate: "2026-12-01",
      notices: [],
    });
    const latest = await rows(
      db,
      sql`select name, entry, change, before, after, staff_id, staff_label from reference_change order by id desc limit 1`,
    );
    expect(latest).toEqual([
      {
        name: "bpbdContacts",
        entry: null,
        change: "imported",
        before: null,
        after: null,
        staff_id: null,
        staff_label: null,
      },
    ]);
    await importReferenceFile(db, "bpbdContacts", "db/reference/bpbd-contacts.json", "seed");
  });
});

describe("preparedness topics at import", () => {
  test("a file that breaks its contract names each thing it breaks, and the topics in use stay", async () => {
    const before = await topicsInUse();
    const path = await topicsFile("rusak.json", (file) => ({
      ...file,
      dibuat: "2026-13-01",
      topik: file.topik.map((topic, at) => {
        if (at === 0) return { ...topic, id: "Gempa bumi" };
        if (topic.id === "tas-siaga") return { ...topic, butir: [] };
        if (topic.id === "hoaks")
          return { ...topic, sumber: [{ lembaga: "BNPB", judul: "Buku", url: "ftp://bnpb.go.id/" }] };
        return topic;
      }),
    }));
    const refused = await importReferenceFile(db, "education", path, "upstream").catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(ReferenceFileRefused);
    expect((refused as ReferenceFileRefused).problems).toEqual([
      "- file: dibuat: a real date written as YYYY-MM-DD",
      '- topic "#1": id: lowercase letters, digits and hyphens, at most 40',
      '- topic "tas-siaga": lists: at least one list with a line',
      '- topic "hoaks": sumber[0]: who, what and an address over http or https',
    ]);
    expect(await topicsInUse()).toEqual(before);
  });

  test("topics with no remark are kept out until whoever imports them says they are reviewed", async () => {
    const before = await topicsInUse();
    const path = await topicsFile("ditinjau.json", ({ catatan: _catatan, ...file }) => file);
    const blank = await topicsFile("kosong.json", (file) => ({ ...file, catatan: " " }));
    for (const unsaid of [path, blank]) {
      const kept = await importReferenceFile(db, "education", unsaid, "upstream").catch((error: unknown) => error);
      expect(kept).toBeInstanceOf(ReviewNotStated);
      expect((kept as Error).message).toContain("--reviewed");
    }
    expect(await topicsInUse()).toEqual(before);
    expect(await importReferenceFile(db, "education", path, "upstream", { reviewed: true })).toEqual({
      written: true,
      dataDate: "2026-11-19",
      notices: ["education: no review note, /prepare drops its review line and production may index the page"],
    });
    expect((await topicsInUse())[0]?.source).toBe("upstream");
    await importReferenceFile(db, "education", SEEDED_TOPICS, "seed");
  });

  test("a numbers topic that changed or is gone is told, and the file still goes in", async () => {
    const changed = await topicsFile("nomor-berubah.json", (file) => ({
      ...file,
      topik: file.topik.map((topic) =>
        topic.id === "nomor-darurat" ? { ...topic, butir: [...(topic.butir ?? []), "198: nomor baru."] } : topic,
      ),
    }));
    expect(await importReferenceFile(db, "education", changed, "upstream")).toEqual({
      written: true,
      dataDate: "2026-11-19",
      notices: [
        REVIEW_LINE,
        "education: topic nomor-darurat differs from the text /numbers was written from: check /numbers",
      ],
    });
    const gone = await topicsFile("nomor-hilang.json", (file) => ({
      ...file,
      topik: file.topik.filter((topic) => topic.id !== "nomor-darurat"),
    }));
    expect(await importReferenceFile(db, "education", gone, "upstream")).toEqual({
      written: true,
      dataDate: "2026-11-19",
      notices: [REVIEW_LINE, "education: topic nomor-darurat is gone. /numbers was written from it: check /numbers"],
    });
    await importReferenceFile(db, "education", SEEDED_TOPICS, "seed");
  });
});
