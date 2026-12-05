import { describe, expect, test } from "vitest";
import seeded from "../../db/reference/education.json";
import { textVersion } from "../platform/keys";
import {
  awaitingReview,
  checkEducationFile,
  type EducationFile,
  type EducationTopic,
  educationProblems,
  NUMBERS_TOPIC,
  shownTopics,
  TOPIC_HAZARDS,
  topicKind,
  topicLists,
  topicText,
} from "./education";
import { isHazardTypeId } from "./hazards";

const source = { lembaga: "BNPB", judul: "Buku saku", url: "https://bnpb.go.id/" };
const topic = { id: "banjir", judul: "Banjir", ringkas: "Air meluap.", sebelum: ["Siapkan tas"], sumber: [source] };
const file = (topik: unknown, extra: object = {}) => ({ dibuat: "2026-11-19", catatan: "", topik, ...extra });
const whole = (field: string, rule: string) => ({ topic: null, field, rule });
const of = (name: string, field: string, rule: string) => ({ topic: name, field, rule });

describe("education file", () => {
  test("a minimal file, the seeded one and a file with no remark break nothing", () => {
    expect(educationProblems(file([topic]))).toEqual([]);
    expect(educationProblems(seeded)).toEqual([]);
    expect(educationProblems({ dibuat: "2024-02-29", topik: [topic] })).toEqual([]);
    expect(educationProblems(file([topic], { dibuat: "2026-12-31", catatan: "Perlu ditinjau." }))).toEqual([]);
  });

  test("what is no file at all lacks its date and its topics", () => {
    for (const broken of [null, "x", 7])
      expect(educationProblems(broken)).toEqual([whole("dibuat", "date"), whole("topik", "missing")]);
  });

  test("the date is a real day written as year, month and day", () => {
    for (const dibuat of [
      "19 Nov",
      "x2026-11-19",
      "2026-11-19x",
      " 2026-11-19",
      "2026-11-19 ",
      "2026-1-9",
      "2026-11-19-20",
      "2026-13-01",
      "2026-00-10",
      "2026-02-30",
      "2026-11-00",
      20261119,
      ["2026-11-19"],
      undefined,
    ])
      expect(educationProblems(file([topic], { dibuat })), String(dibuat)).toEqual([whole("dibuat", "date")]);
  });

  test("the remark is text when there is one, and the topics are a list that holds one", () => {
    expect(educationProblems(file([topic], { catatan: 1 }))).toEqual([whole("catatan", "text")]);
    for (const topik of ["x", [], undefined])
      expect(educationProblems(file(topik))).toEqual([whole("topik", "missing")]);
  });

  test("a topic that is no topic is named by its place", () => {
    expect(educationProblems(file([null]))).toEqual([of("#1", "topic", "missing")]);
    expect(educationProblems(file([topic, "x"]))).toEqual([of("#2", "topic", "missing")]);
  });

  test("an id is lowercase letters, digits and hyphens, at most 40, and a topic with a bad one is named by its place", () => {
    for (const id of ["Banjir", "banjir bandang", "a.b", "a/b", 'a"b', "", "a".repeat(41), 7, undefined])
      expect(educationProblems(file([{ ...topic, id }])), String(id)).toEqual([of("#1", "id", "id")]);
    for (const id of ["a", "a1", "cuaca-ekstrem", "a".repeat(40)])
      expect(educationProblems(file([{ ...topic, id }])), id).toEqual([]);
    expect(educationProblems(file([topic, { ...topic, id: "A" }]))).toEqual([of("#2", "id", "id")]);
  });

  test("an id is used once; a bad id is never counted as used twice", () => {
    expect(educationProblems(file([topic, topic, topic]))).toEqual([
      of("banjir", "id", "duplicate"),
      of("banjir", "id", "duplicate"),
    ]);
    expect(
      educationProblems(
        file([
          { ...topic, id: "A" },
          { ...topic, id: "A" },
        ]),
      ),
    ).toEqual([of("#1", "id", "id"), of("#2", "id", "id")]);
  });

  test("a title and a summary are text that says something", () => {
    expect(educationProblems(file([{ ...topic, judul: " " }]))).toEqual([of("banjir", "judul", "text")]);
    expect(educationProblems(file([{ ...topic, ringkas: 5 }]))).toEqual([of("banjir", "ringkas", "text")]);
    const { judul: _judul, ...untitled } = topic;
    expect(educationProblems(file([untitled]))).toEqual([of("banjir", "judul", "text")]);
  });

  test("a list is lines that say something, and a topic holds at least one line", () => {
    const { sebelum: _sebelum, ...bare } = topic;
    expect(educationProblems(file([{ ...topic, saat: [""] }]))).toEqual([of("banjir", "saat", "list")]);
    expect(educationProblems(file([{ ...topic, tanda: [], butir: ["Satu"] }]))).toEqual([]);
    expect(educationProblems(file([{ ...bare, sebelum: "x" }]))).toEqual([
      of("banjir", "sebelum", "list"),
      of("banjir", "lists", "noList"),
    ]);
    expect(educationProblems(file([{ ...bare, sebelum: ["Siapkan tas", ""] }]))).toEqual([
      of("banjir", "sebelum", "list"),
      of("banjir", "lists", "noList"),
    ]);
    expect(educationProblems(file([bare]))).toEqual([of("banjir", "lists", "noList")]);
    expect(educationProblems(file([{ ...bare, butir: [] }]))).toEqual([of("banjir", "lists", "noList")]);
  });

  test("a topic names at least one source, each with who, what and an address over http or https", () => {
    const plain = { ...source, url: "http://www.kemkes.go.id/" };
    expect(educationProblems(file([{ ...topic, sumber: [plain] }]))).toEqual([]);
    for (const sumber of [[], "x", undefined])
      expect(educationProblems(file([{ ...topic, sumber }]))).toEqual([of("banjir", "sumber", "missing")]);
    expect(educationProblems(file([{ ...topic, sumber: [null] }]))).toEqual([of("banjir", "sumber[0]", "source")]);
    for (const broken of [
      null,
      { ...source, lembaga: " " },
      { lembaga: "BNPB", url: source.url },
      { ...source, url: "ftp://bnpb.go.id/" },
      { ...source, url: "ftp://https://bnpb.go.id/" },
      { ...source, url: "https://" },
      { ...source, url: ["https://bnpb.go.id/"] },
      { ...source, url: undefined },
    ])
      expect(educationProblems(file([{ ...topic, sumber: [source, broken] }])), JSON.stringify(broken)).toEqual([
        of("banjir", "sumber[1]", "source"),
      ]);
  });

  test("a file that breaks nothing is used as it is, with every source; any other is refused", () => {
    const plain = { ...source, url: "http://www.kemkes.go.id/" };
    const good = file([{ ...topic, sumber: [plain, source] }]);
    expect(checkEducationFile(good)).toBe(good);
    expect(checkEducationFile(file([topic, topic]))).toBeNull();
    expect(checkEducationFile(null)).toBeNull();
  });
});

describe("what a file's topics are", () => {
  const points: EducationTopic = { ...topic, id: "tas-siaga", sebelum: undefined, butir: ["Satu", "Dua"] };
  const full: EducationTopic = {
    id: "gempa",
    judul: "Gempa bumi",
    ringkas: "Guncangan.",
    butir: ["Ingat"],
    sesudah: ["Periksa"],
    saat: ["Lindungi kepala"],
    sebelum: ["Latihan"],
    tanda: ["Tanpa tanda"],
    sumber: [source],
  };

  test("its text awaits review while its remark says something", () => {
    const told = (catatan?: string) => awaitingReview({ dibuat: "2026-11-19", topik: [topic], catatan });
    expect([told("Perlu ditinjau."), told(" "), told(""), told()]).toEqual([true, false, false, false]);
  });

  test("the numbers topic is never shown; the others keep their order", () => {
    const numbers = { ...points, id: "nomor-darurat" };
    const all: EducationFile = { dibuat: "2026-11-19", topik: [full, numbers, points] };
    expect(shownTopics(all)).toEqual([full, points]);
  });

  test("its lists come in the order shown, and a list with no line is left out", () => {
    expect(topicLists(full)).toEqual([
      { kind: "tanda", lines: ["Tanpa tanda"] },
      { kind: "sebelum", lines: ["Latihan"] },
      { kind: "saat", lines: ["Lindungi kepala"] },
      { kind: "sesudah", lines: ["Periksa"] },
      { kind: "butir", lines: ["Ingat"] },
    ]);
    expect(topicLists({ ...points, tanda: [] })).toEqual([{ kind: "butir", lines: ["Satu", "Dua"] }]);
  });

  test("a topic with signs or stages is a hazard; one with points alone is about getting ready", () => {
    expect(topicKind(full)).toBe("hazard");
    expect(topicKind({ ...points, saat: ["Lindungi kepala"] })).toBe("hazard");
    expect(topicKind(points)).toBe("ready");
    expect(topicKind({ ...points, tanda: [] })).toBe("ready");
  });

  test("its text is its title, summary and lines; not its id, its sources or an empty list", () => {
    const text = '["Banjir","Air meluap.",[["butir",["Satu","Dua"]]]]';
    expect(topicText(points)).toBe(text);
    expect(topicText({ ...points, id: "lain", sumber: [], saat: [] })).toBe(text);
    expect(topicText({ ...points, butir: ["Satu", "Tiga"] })).not.toBe(text);
  });

  test("each hazard topic of the source has the app's hazard type", () => {
    expect(TOPIC_HAZARDS).toEqual({
      gempa: "earthquake",
      tsunami: "tsunami",
      banjir: "flood",
      longsor: "landslide",
      "cuaca-ekstrem": "extremeWeather",
      karhutla: "forestFire",
      gunungapi: "volcanicEruption",
      kekeringan: "drought",
      "gelombang-pasang": "tidalWaveAbrasion",
      "kebakaran-permukiman": "buildingFire",
    });
    const types = Object.values(TOPIC_HAZARDS);
    expect(types.every(isHazardTypeId)).toBe(true);
    expect(new Set(types).size).toBe(types.length);
  });
});

describe("the seeded file, which is upstream's own", () => {
  const pinned = checkEducationFile(seeded) as EducationFile;

  test("holds 18 topics with a remark, shows 17, and its ten hazards are the ones the app knows", () => {
    expect(pinned.topik).toHaveLength(18);
    expect(awaitingReview(pinned)).toBe(true);
    const shown = shownTopics(pinned);
    expect(shown).toHaveLength(17);
    const hazards = shown.filter((one) => topicKind(one) === "hazard").map((one) => one.id);
    expect(hazards).toEqual(Object.keys(TOPIC_HAZARDS));
  });

  test("its numbers topic is the text Nomor penting was written from", async () => {
    const numbers = pinned.topik.find((one) => one.id === NUMBERS_TOPIC.id) as EducationTopic;
    expect(await textVersion(topicText(numbers))).toBe(NUMBERS_TOPIC.version);
  });
});
