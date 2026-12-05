import { describe, expect, test } from "vitest";
import seeded from "../../db/reference/education.json";
import type { TopicTranslations } from "../copy/topicCheck";
import { type EducationFile, type EducationTopic, shownTopics, topicText } from "../domain/education";
import { run, sql } from "../platform/database";
import { textVersion } from "../platform/keys";
import { testDatabase } from "../testing/api";
import { educationIn } from "./education";

const file = seeded as EducationFile;
const db = testDatabase();
const topicOf = (id: string) => file.topik.find((topic) => topic.id === id) as EducationTopic;
const versionOf = (id: string) => textVersion(topicText(topicOf(id)));
const store = (body: unknown) =>
  run(db, sql`update reference_file set body = ${JSON.stringify(body)} where name = 'education'`);

describe("preparedness topics in Indonesian", () => {
  test("the shown topics in the file's order, with their date, their remark and their versions", async () => {
    const education = await educationIn(db, "id");
    expect(education).toMatchObject({ dataDate: "2026-11-19", awaitingReview: true, language: "id" });
    const topics = education?.topics ?? [];
    expect(topics.map((topic) => topic.id)).toEqual(shownTopics(file).map((topic) => topic.id));
    expect(topics.map((topic) => topic.id)).not.toContain("nomor-darurat");
    const hashes = topics.map((topic) => topic.hash);
    expect(new Set(hashes).size).toBe(17);
    expect(hashes[0]).toBe(await versionOf("gempa"));
    expect(hashes[0]).toMatch(/^[0-9a-f]{16}$/);
    expect(education?.version).toBe(await textVersion(hashes.join(",")));
  });

  test("a hazard has its type and its stages, a getting ready topic its points; neither has an original", async () => {
    const topics = (await educationIn(db, "id"))?.topics ?? [];
    const flood = topics.find((topic) => topic.id === "banjir");
    expect(flood).toMatchObject({ kind: "hazard", hazardType: "flood", language: "id", original: null });
    expect(flood?.title).toBe(topicOf("banjir").judul);
    expect(flood?.lists.map((list) => list.kind)).toEqual(["tanda", "sebelum", "saat", "sesudah"]);
    expect(flood?.lists[0]).toEqual({ kind: "tanda", items: topicOf("banjir").tanda, untranslated: [] });
    const bag = topics.find((topic) => topic.id === "tas-siaga");
    expect(bag).toMatchObject({ kind: "ready", hazardType: null, summary: topicOf("tas-siaga").ringkas });
    expect(bag?.lists.map((list) => list.kind)).toEqual(["butir"]);
  });

  test("every source is listed; one not over https has no address, and a PDF is told by its address", async () => {
    const topics = (await educationIn(db, "id"))?.topics ?? [];
    const sources = topics.flatMap((topic) => topic.sources);
    expect(sources).toHaveLength(72);
    expect(sources.filter((source) => source.url === null)).toHaveLength(2);
    expect(sources.every((source) => source.url === null || source.url.startsWith("https://"))).toBe(true);
    expect(sources.filter((source) => source.pdf)).toHaveLength(30);
    const smoke = topics.find((topic) => topic.id === "karhutla")?.sources ?? [];
    const plain = topicOf("karhutla").sumber.findIndex((source) => source.url.startsWith("http://"));
    expect(smoke[plain]).toEqual({
      organisation: topicOf("karhutla").sumber[plain]?.lembaga,
      title: topicOf("karhutla").sumber[plain]?.judul,
      url: null,
      pdf: false,
    });
    const linked = smoke.find((source) => source.url !== null);
    expect(linked?.url).toBe(topicOf("karhutla").sumber.find((source) => source.url.startsWith("https://"))?.url);
  });
});

describe("preparedness topics in another language", () => {
  const made = async (): Promise<ReadonlyMap<string, TopicTranslations>> => {
    const english: TopicTranslations = {
      [await versionOf("banjir")]: {
        title: "Floods",
        summary: "Water rises fast.",
        // The second sign failed its checks, the list of what to do before is cut short, and the
        // stages after it were never made.
        lists: { tanda: ["Heavy rain for hours", null], sebelum: ["Know the way to high ground"] },
      },
      [await versionOf("gempa")]: null,
      "0000000000000000": { title: "Old text", summary: "Of a version no longer in use.", lists: {} },
    };
    return new Map([["en", english]]);
  };

  test("a topic with a translation of its very text is shown in it, with its Indonesian original", async () => {
    const education = await educationIn(db, "en", await made());
    expect(education?.language).toBe("en");
    const source = topicOf("banjir");
    const flood = education?.topics.find((topic) => topic.id === "banjir");
    expect(flood).toMatchObject({ language: "en", title: "Floods", summary: "Water rises fast.", hazardType: "flood" });
    expect(flood?.original).toEqual({
      title: source.judul,
      summary: source.ringkas,
      lists: [
        { kind: "tanda", items: source.tanda },
        { kind: "sebelum", items: source.sebelum },
        { kind: "saat", items: source.saat },
        { kind: "sesudah", items: source.sesudah },
      ],
    });
    expect(flood?.sources).toHaveLength(source.sumber.length);
  });

  test("a line the translation lacks stays Indonesian, and its place in the list is named", async () => {
    const source = topicOf("banjir");
    const flood = (await educationIn(db, "en", await made()))?.topics.find((topic) => topic.id === "banjir");
    const [signs, before, during] = flood?.lists ?? [];
    const rest = (lines: readonly string[] | undefined, from: number) =>
      (lines ?? []).map((_, at) => at).filter((at) => at >= from);
    expect(signs).toEqual({
      kind: "tanda",
      items: ["Heavy rain for hours", ...(source.tanda ?? []).slice(1)],
      untranslated: rest(source.tanda, 1),
    });
    expect(before).toEqual({
      kind: "sebelum",
      items: ["Know the way to high ground", ...(source.sebelum ?? []).slice(1)],
      untranslated: rest(source.sebelum, 1),
    });
    expect(during).toEqual({ kind: "saat", items: source.saat, untranslated: rest(source.saat, 0) });
  });

  test("a topic given up, one never made, and a language with no file stay Indonesian", async () => {
    const translations = await made();
    const topics = (await educationIn(db, "en", translations))?.topics ?? [];
    const quake = topics.find((topic) => topic.id === "gempa");
    expect(quake).toMatchObject({ language: "id", title: topicOf("gempa").judul, original: null });
    expect(topics.filter((topic) => topic.language === "en").map((topic) => topic.id)).toEqual(["banjir"]);
    const javanese = await educationIn(db, "jv", translations);
    expect(javanese?.language).toBe("jv");
    expect(javanese?.topics.every((topic) => topic.language === "id" && topic.original === null)).toBe(true);
  });

  test("the text's own versions do not change with the language", async () => {
    const [indonesian, english] = await Promise.all([educationIn(db, "id"), educationIn(db, "en", await made())]);
    expect(english?.version).toBe(indonesian?.version);
    expect(english?.topics.map((topic) => topic.hash)).toEqual(indonesian?.topics.map((topic) => topic.hash));
  });
});

describe("preparedness topics that cannot be shown", () => {
  test("a file that breaks its contract, one with only the numbers topic, and no file at all give nothing", async () => {
    await store({ ...file, dibuat: "2026-13-01" });
    expect(await educationIn(db, "id")).toBeNull();
    await store({ ...file, topik: [topicOf("nomor-darurat")] });
    expect(await educationIn(db, "id")).toBeNull();
    await store({ ...file, catatan: "" });
    expect((await educationIn(db, "id"))?.awaitingReview).toBe(false);
    await run(db, sql`delete from reference_file where name = 'education'`);
    expect(await educationIn(db, "id")).toBeNull();
  });
});
