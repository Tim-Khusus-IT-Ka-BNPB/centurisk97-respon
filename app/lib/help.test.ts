import { describe, expect, test } from "vitest";
import { text } from "../testing/render";
import {
  type Education,
  HELP_TOPICS,
  openOf,
  queryOf,
  questionHref,
  questionId,
  searchHelp,
  splitMatches,
  topicsFor,
} from "./help";

const EDUCATION: Education = {
  dataDate: "2026-11-19",
  topics: [
    {
      id: "banjir",
      title: "Banjir",
      summary: "Air meluap.",
      lists: [{ kind: "sebelum", items: ["Siapkan tas siaga"] }],
      sources: [{ organisation: "BNPB", title: "Buku saku", url: "https://bnpb.go.id/" }],
    },
  ],
};
const url = (search: string) => new URL(`http://x/help${search}`);
const params = (search: string) => url(search).searchParams;

describe("the help centre's topics", () => {
  test("hold every question once, at most eight a topic, in the journey's order", () => {
    const stems = HELP_TOPICS.flatMap((topic) => topic.questions);
    expect(new Set(stems).size).toBe(stems.length);
    expect(stems).toHaveLength(38);
    expect(Math.max(...HELP_TOPICS.map((topic) => topic.questions.length))).toBeLessThanOrEqual(8);
    expect(HELP_TOPICS.map((topic) => topic.id)).toEqual([
      "before",
      "while",
      "after",
      "info",
      "privacy",
      "terms",
      "education",
    ]);
    for (const stem of stems) expect(text(`help.${stem}.q`).endsWith("?"), stem).toBe(true);
  });

  test("a question's link opens it from the query and scrolls to it by the hash", () => {
    expect(questionId("after.track")).toBe("q-after-track");
    expect(questionHref("q-after-track")).toBe("/help?open=q-after-track#q-after-track");
  });
});

describe("the address", () => {
  test("gives the term trimmed and capped, or null", () => {
    expect(queryOf(params("?q=%20foto%20"))).toBe("foto");
    expect(queryOf(params("?q=%20%20"))).toBeNull();
    expect(queryOf(params(""))).toBeNull();
    expect(queryOf(params(`?q=${"a".repeat(100)}`))).toHaveLength(80);
  });

  test("names a question to open only by a question's id", () => {
    expect(openOf(url("?open=q-after-track"))).toBe("q-after-track");
    expect(openOf(url("?open=<script>"))).toBeNull();
    expect(openOf(url(""))).toBeNull();
  });
});

describe("searching", () => {
  test("finds the term in a question or its answer, case ignored, and in the hazards shown", () => {
    const hits = searchHelp(text, EDUCATION, "FOTO");
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every((hit) => hit.kind === "question")).toBe(true);
    expect(hits).toContainEqual({ kind: "question", topic: "while", stem: "reporting.media" });
    expect(searchHelp(text, EDUCATION, "tas siaga")).toEqual([
      { kind: "hazard", topic: "education", hazard: EDUCATION.topics[0] },
    ]);
    expect(searchHelp(text, EDUCATION, "buku saku")).toHaveLength(1);
    // The public feed is found by the name the menu gives it.
    expect(searchHelp(text, null, "situasi")).toContainEqual({
      kind: "question",
      topic: "after",
      stem: "reporting.official",
    });
    expect(searchHelp(text, null, "tas siaga")).toEqual([]);
    // A term with pattern characters is searched as typed.
    expect(searchHelp(text, null, "(.*)")).toEqual([]);
  });

  test("never sends anyone to warnings this service cannot send", () => {
    expect(topicsFor(true)).toBe(HELP_TOPICS);
    const shut = topicsFor(false);
    expect(shut.flatMap((topic) => topic.questions)).not.toContain("info.warnings");
    expect(shut.find((topic) => topic.id === "info")?.questions).toEqual(["info.outlook", "info.numbers"]);
    expect(searchHelp(text, null, "peringatan dini", shut)).toEqual([]);
    expect(searchHelp(text, null, "peringatan dini")).toContainEqual({
      kind: "question",
      topic: "info",
      stem: "info.warnings",
    });
  });

  test("marks each match in the text, case kept", () => {
    expect(splitMatches("Foto dan foto lagi", "foto")).toEqual([
      { text: "Foto", match: true, at: 0 },
      { text: " dan ", match: false, at: 4 },
      { text: "foto", match: true, at: 9 },
      { text: " lagi", match: false, at: 13 },
    ]);
    expect(splitMatches("Ada foto", null)).toEqual([{ text: "Ada foto", match: false, at: 0 }]);
  });
});
