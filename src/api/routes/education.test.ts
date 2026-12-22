import { describe, expect, test } from "vitest";
import type { Education } from "../../contract/education";
import { LANGUAGES } from "../../copy/languages";
import { type Database, run, sql } from "../../platform/database";
import { browser, failingDatabase, freshAddress, testBindings, testDatabase } from "../../testing/api";
import { api } from "../app";
import type { ApiBindings } from "../context";

const { bindings } = testBindings();
let db: Database = testDatabase();
const fetchApi = (request: Request) => api.app.fetch(request, { ...bindings, db } satisfies ApiBindings);
const read = async (query = "") => {
  const answer = await browser(fetchApi).call("GET", `/education${query}`);
  return { status: answer.status, education: answer.json as Education, error: answer.error };
};

describe("preparedness topics", () => {
  test("are answered in Indonesian when no language is named, and never to be listed or stored", async () => {
    const { status, education } = await read();
    expect(status).toBe(200);
    expect(education).toMatchObject({ dataDate: "2026-11-19", awaitingReview: true, language: "id" });
    expect(education.topics).toHaveLength(17);
    expect(education.topics.every((topic) => topic.language === "id" && topic.original === null)).toBe(true);
    const answer = await fetchApi(
      new Request("http://localhost/api/education", { headers: { "x-client-address": freshAddress() } }),
    );
    expect(answer.headers.get("x-robots-tag")).toBe("noindex");
    expect(answer.headers.get("cache-control")).toBe("private, no-store");
  });

  test("name the language asked for, and refuse one the site does not have", async () => {
    const english = await read("?language=en");
    expect([english.status, english.education.language]).toEqual([200, "en"]);
    expect(english.education.version).toBe((await read()).education.version);
    // The stored translations reach the answer: a topic in the language carries its Indonesian text.
    const translated = english.education.topics.filter((topic) => topic.language === "en");
    expect(translated.length).toBeGreaterThan(0);
    expect(translated.every((topic) => topic.original !== null)).toBe(true);
    const unknown = await read("?language=xx");
    expect([unknown.status, unknown.error.error.code]).toEqual([400, "request.refused"]);
  });

  // A machine can turn a safety instruction around: a regional language waits for a speaker's check.
  test("are answered in Indonesian for every regional language", async () => {
    for (const [language] of LANGUAGES.filter(([id]) => id !== "id" && id !== "en")) {
      const { status, education } = await read(`?language=${language}`);
      expect([status, education.language], language).toEqual([200, language]);
      expect(education.topics, language).toHaveLength(17);
      expect(
        education.topics.every((topic) => topic.language === "id" && topic.original === null),
        language,
      ).toBe(true);
    }
  });

  test("answer 503 when no file is stored or the database cannot be read", async () => {
    await run(testDatabase(), sql`delete from reference_file where name = 'education'`);
    const none = await read();
    expect([none.status, none.error.error.code]).toEqual([503, "request.unavailable"]);
    db = failingDatabase("no such table", "42P01");
    try {
      expect((await read()).status).toBe(503);
    } finally {
      db = testDatabase();
    }
  });
});
