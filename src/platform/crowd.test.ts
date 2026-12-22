import { describe, expect, test } from "vitest";
import { copy } from "../copy";
import { TRANSLATIONS } from "../copy/translations";
import { crowd } from "./crowd";
import { createLogger, type LogLine } from "./log";

const MOST = { report: 3, files: 1, desk: 2, rest: 1 };
type Asked = { readonly method?: string; readonly headers?: Record<string, string> };

// Each from an address of its own, unless the test names one.
let phones = 0;
const asked = (path: string, { method = "GET", headers = {} }: Asked = {}) => {
  phones += 1;
  const address = `10.${phones >> 16}.${(phones >> 8) & 255}.${phones & 255}`;
  return new Request(`https://respon.uji${path}`, { method, headers: { "x-client-address": address, ...headers } });
};
const posted = (path: string, length = "120") => [path, { method: "POST", headers: { "content-length": length } }];

// A door with work that waits until it is let go.
function door(most: typeof MOST | null = MOST) {
  const lines: LogLine[] = [];
  const log = createLogger("info", (_level, line) => lines.push(line));
  const letIn = most === null ? crowd(log) : crowd(log, most);
  const waiting: (() => void)[] = [];
  const come = (path: string, more?: Asked) =>
    letIn(asked(path, more), () => new Promise((done) => waiting.push(() => done(new Response("masuk")))));
  // One whose body is still on its way, until it is ended or breaks off.
  const slow = (path: string, headers: Record<string, string> = { "content-length": "20" }) => {
    let line!: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({
      start: (own) => {
        line = own;
      },
    });
    const request = new Request(`https://respon.uji${path}`, {
      method: "POST",
      headers,
      body,
      duplex: "half",
    } as RequestInit);
    return { answer: letIn(request, async (whole) => new Response(await whole.text())), line };
  };
  // The answer when it is a refusal, which comes at once; null while the work goes on.
  const now = async (path: string, more?: Asked) =>
    Promise.race([come(path, more), new Promise<null>((done) => setTimeout(done, 5, null))]);
  return { letIn, now, slow, lines, leave: () => waiting.splice(0).forEach((done) => void done()) };
}

describe("who is let in", () => {
  test.each([
    ["rest", "/", "/feed"],
    ["rest", "/api/feed", "/help.data"],
    ["rest", "/reports", "/api/missing/mine"],
    ["desk", "/desk", "/api/desk/reports"],
    ["desk", "/cases/abc", "/api/auth/sign-in"],
    ["report", "/report", "/api/drafts/1"],
    ["report", "/emergency.data", "/api/places/search?q=lhok"],
  ])("%s: %s and %s share one room", async (lane, first, second) => {
    const { now } = door({ report: 9, files: 9, desk: 9, rest: 9, [lane]: 1 });
    expect(await now(first)).toBeNull();
    expect((await now(second))?.status).toBe(503);
  });

  test("readers never take the room of a report, nor of the desk; each kind has its own", async () => {
    const { now } = door();
    expect(await now("/")).toBeNull();
    expect((await now("/"))?.status).toBe(503);
    for (const [path, more] of [posted("/api/emergencies"), posted("/api/drafts/1/turns"), posted("/api/consent")])
      expect(await now(path as string, more as Asked), String(path)).toBeNull();
    expect((await now("/api/drafts/1/send", { method: "POST", headers: { "content-length": "2" } }))?.status).toBe(503);
    expect([await now("/desk"), await now("/desk")]).toEqual([null, null]);
    expect((await now("/desk"))?.status).toBe(503);
  });

  test("a write that is large, or does not say, counts as a file, wherever it goes", async () => {
    const large = String(64 * 1024 + 1);
    for (const more of [{ "content-length": large }, {}] as Record<string, string>[]) {
      const { now } = door();
      expect(await now("/api/drafts/1/photos", { method: "POST", headers: more })).toBeNull();
      expect((await now("/report/1", { method: "POST", headers: more }))?.status).toBe(503);
      expect(await now("/api/drafts/1/turns", { method: "POST", headers: { "content-length": "65536" } })).toBeNull();
    }
  });

  test("the health check is always let in", async () => {
    const { now } = door({ report: 0, files: 0, desk: 0, rest: 0 });
    expect(await now("/api/health")).toBeNull();
    expect((await now("/health"))?.status).toBe(503);
  });

  test("whoever is done, or failed, makes room", async () => {
    const { letIn, now, leave } = door();
    expect(await now("/")).toBeNull();
    leave();
    await new Promise((done) => setTimeout(done));
    await expect(letIn(asked("/"), () => Promise.reject(new Error("rusak")))).rejects.toThrow("rusak");
    expect(await now("/")).toBeNull();
    expect((await now("/"))?.status).toBe(503);
  });

  test("a small message on a slow line takes no room until it is whole, and then arrives as it was sent", async () => {
    const { now, slow, leave } = door({ report: 1, files: 1, desk: 1, rest: 1 });
    const [late, cut] = [slow("/api/emergencies"), slow("/api/consent")];
    expect(await now("/api/me")).toBeNull();
    leave();
    late.line.enqueue(new TextEncoder().encode('{"lat":5}'));
    late.line.close();
    expect(await (await late.answer).text()).toBe('{"lat":5}');
    // Broken off before its end: nobody is there to read the answer, and it held no room.
    cut.line.error(new Error("putus"));
    expect((await cut.answer).status).toBe(503);
    expect(await now("/api/me")).toBeNull();
  });

  test("a file holds its room while it comes", async () => {
    const { now, slow } = door();
    const photo = slow("/api/drafts/1/photos", {});
    expect((await now("/api/drafts/2/photos", { method: "POST" }))?.status).toBe(503);
    photo.line.close();
    await photo.answer;
    expect(await now("/api/drafts/2/photos", { method: "POST" })).toBeNull();
  });

  test("past half of a room one address has a quarter of it at most, and the others the rest", async () => {
    const { now, leave } = door({ report: 9, files: 9, desk: 9, rest: 8 });
    const from = (address: string) => now("/", { headers: { "x-client-address": address } });
    // Half of it is anyone's: a crowd behind one address too.
    for (let one = 0; one < 4; one++) expect(await from("10.0.0.1")).toBeNull();
    expect((await from("10.0.0.1"))?.status).toBe(503);
    expect([await from("10.0.0.2"), await from("10.0.0.2")]).toEqual([null, null]);
    expect((await from("10.0.0.2"))?.status).toBe(503);
    expect([await from("10.0.0.3"), await from("10.0.0.4")]).toEqual([null, null]);
    expect((await from("10.0.0.5"))?.status).toBe(503);
    // In another room it has a share of its own.
    expect(await now("/api/me", { headers: { "x-client-address": "10.0.0.1" } })).toBeNull();
    leave();
    await new Promise((done) => setTimeout(done));
    expect(await from("10.0.0.1")).toBeNull();
  });

  test("a server has room for a thousand reports at one moment, and says once that it is full", async () => {
    const { now, lines } = door(null);
    const all = async (path: string, count: number) =>
      (await Promise.all(Array.from({ length: count }, () => now(path)))).filter((answer) => answer !== null).length;
    expect(await all("/api/me", 2001)).toBe(1);
    expect(await all("/", 303)).toBe(3);
    expect(await all("/desk", 201)).toBe(1);
    expect(lines).toEqual([{ event: "crowd.full", errorCode: "crowd.report" }]);
  });
});

describe("what the one refused is told", () => {
  const full = { report: 0, files: 0, desk: 0, rest: 0 };
  const refused = async (path: string, more?: Asked) => {
    const answer = (await door(full).now(path, more)) as Response;
    const after = Number(answer.headers.get("retry-after"));
    expect(after).toBeGreaterThanOrEqual(5);
    expect(after).toBeLessThanOrEqual(15);
    expect(Number.isInteger(after)).toBe(true);
    expect([answer.status, answer.headers.get("cache-control"), answer.headers.get("x-robots-tag")]).toEqual([
      503,
      "private, no-store",
      "noindex",
    ]);
    return { answer, after };
  };

  test("the API's callers, the envelope the phone tries again on", async () => {
    const { answer } = await refused("/api/emergencies", { method: "POST" });
    expect(await answer.json()).toMatchObject({ error: { code: "request.unavailable" }, retryAt: null });
  });

  test("a reader, a page that names 112 and asks again by itself", async () => {
    const { answer, after } = await refused("/feed");
    expect(answer.headers.get("content-type")).toBe("text/html; charset=utf-8");
    const page = await answer.text();
    expect(page).toContain(`<meta http-equiv="refresh" content="${after}">`);
    expect(page).toContain(`<h1>${copy.text("busy.title")}</h1>`);
    expect(page).toContain(copy.text("busy.body"));
    expect(page).toContain('href="tel:112"');
    expect(page).toContain('<a class="home" href="">Muat ulang</a>');
  });

  test("a form sent without script, that it was not sent, and never sent again by itself", async () => {
    const { answer } = await refused("/report/1", { method: "POST" });
    const page = await answer.text();
    expect(page).toContain(copy.text("busy.unsent"));
    expect(page).toContain('<a class="home" href="/">Ke halaman awal</a>');
    expect(page).not.toContain("http-equiv");
  });

  test("in the language they picked", async () => {
    const { answer } = await refused("/", { headers: { cookie: "bahasa=jv" } });
    const page = await answer.text();
    expect(page).toContain('<html lang="jv">');
    expect(page).toContain(TRANSLATIONS.get("jv")?.["failed.reload"] as string);
  });
});
