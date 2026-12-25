import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { copy } from "../../src/copy";
import { refusedWords } from "./cards";
import { PAGE_TEXTS } from "./texts.server";

// The words a page may draw, read from its own source: from its route, through every part it uses, each name in the
// text that is a copy key. A page is handed only its own words, and one it lacks takes the whole page away; the other
// tests draw with all of them.

type Part = { readonly text: string; readonly imports: ReadonlyMap<string, readonly [file: string, name: string]> };

const fileAt = (from: string, path: string) =>
  [".ts", ".tsx", "/index.ts"].map((end) => join(from, "..", path) + end).find((file) => existsSync(file));

// A file's top-level parts by name, the default one as "default" too. The formatter starts each on a line of its own.
function partsOf(file: string): ReadonlyMap<string, Part> {
  const source = readFileSync(file, "utf8").replace(/^\s*\/\/.*$/gm, "");
  const imports = new Map<string, readonly [string, string]>();
  for (const [, names = "", path = ""] of source.matchAll(/^import (?!type )([^;"]+?) from "(\.[^"]+)";/gm)) {
    const target = fileAt(file, path);
    if (target === undefined) continue;
    for (const [, name = "", as = name] of names.matchAll(/(?<!type )\b(\w+)(?: as (\w+))?/g))
      imports.set(as, [target, names.startsWith(name) ? "default" : name]);
  }
  const parts = new Map<string, Part>();
  for (const text of source.split(/^(?=(?:export |default |async )*(?:function|const|let|class|type|import)\b)/m)) {
    const [, how = "", names = ""] =
      /^((?:export |default |async )*)(?:function|const|let|class)\b ?(\w+|[{[][^=]*[}\]])/.exec(text) ?? [];
    for (const name of names.match(/\w+/g) ?? []) parts.set(name, { text, imports });
    if (how.includes("default")) parts.set("default", { text, imports });
  }
  return parts;
}

const files = new Map<string, ReadonlyMap<string, Part>>();
function partOf(file: string, name: string): Part | undefined {
  if (!files.has(file)) files.set(file, partsOf(file));
  return files.get(file)?.get(name);
}

// "hazard.${id}.label" names the label of every hazard.
const plain = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const everyOne = (template: string) => {
  const named = new RegExp(
    `^${template
      .split(/\$\{[^}]*\}/)
      .map(plain)
      .join("\\w+")}$`,
  );
  return copy.keys.filter((key) => named.test(key));
};

function wordsFrom(file: string, names: readonly string[]): ReadonlySet<string> {
  const words = new Set<string>();
  const seen = new Set<string>();
  const walk = (at: string, name: string) => {
    const part = partOf(at, name);
    // What only the server runs hands its words over with what it reads.
    if (part === undefined || at.endsWith(".server.ts") || seen.has(`${at} ${name}`)) return;
    seen.add(`${at} ${name}`);
    for (const [, key = ""] of part.text.matchAll(/"([\w.]+)"/g)) if (copy.has(key)) words.add(key);
    for (const [, template = ""] of part.text.matchAll(/`(\w+\.[^`\s]*\$\{[^`\s]*)`/g))
      for (const key of everyOne(template)) words.add(key);
    for (const used of new Set(part.text.match(/\b[A-Za-z_]\w*/g))) walk(...(part.imports.get(used) ?? [at, used]));
  };
  for (const name of names) walk(file, name);
  return words;
}

const routes = (...names: string[]) => names.map((name) => [`app/routes/${name}.tsx`, "meta", "default"]);
const PAGES: Record<keyof typeof PAGE_TEXTS, string[][]> = {
  home: routes("home"),
  emergency: routes("emergency"),
  start: routes("start"),
  draft: routes("draft"),
  refused: [["app/components/organisms/DraftScreen.tsx", "RefusedScreen"]],
  help: routes("help"),
  poster: routes("poster"),
  info: routes("info"),
  language: routes("language"),
  numbers: routes("numbers"),
  prepare: routes("prepare"),
  missing: routes("missing"),
  feed: routes("feed"),
  feedCard: routes("feedCard"),
  tracking: routes("tracking"),
  ownReport: routes("ownReport"),
  reports: routes("reports"),
  offline: routes("offline"),
  about: routes("about"),
  privacy: routes("privacy"),
  notFound: routes("notFound"),
  desk: [
    ...routes("desk", "deskResponse", "deskSlides", "deskSources", "deskMissing", "deskCases", "deskNumbers"),
    ...routes("deskBlocks", "deskReport", "caseJoin", "caseFile"),
  ],
};

// Words in a part a page uses that the page never comes to.
// The header rings 117 alone of the information lines, and the map behind a page's words names nothing.
const NEVER = ["numbers.row.196", "numbers.row.1500567", "map.ocean.", "info.level.", "info.threat."];
// A report that cannot be opened is handed the words of "refused", and with them those its refusal names.
const REFUSAL = ["draft.expired", "draft.notFound", "report.notFound", "auth.signInFirst"].flatMap((code) =>
  Object.values(refusedWords(code)).filter((word) => word !== null),
);
const NEVER_ON: Partial<Record<keyof typeof PAGE_TEXTS, readonly string[]>> = {
  // The map with its names is drawn on the home, Info daerah and Situasi terkini.
  home: [
    "numbers.row.196",
    "numbers.row.1500567",
    // The example's few answers are listed one by one, and a word not looked for is too short or has no signal.
    "field.",
    "option.",
    "info.search.limit",
    "info.search.none",
    "info.search.regency",
    "info.search.results",
    "info.search.retry",
  ],
  // The place read from the phone fails in four ways, each listed.
  info: ["numbers.row.196", "numbers.row.1500567", "card.placeSearch."],
  feed: ["numbers.row.196", "numbers.row.1500567"],
  // "about.steps.title" is no step of a report.
  draft: [...NEVER, ...REFUSAL, "failed.reload", "about.steps.title"],
  refused: [...NEVER, ...REFUSAL],
  ownReport: [...NEVER, ...REFUSAL, "failed.reload"],
  // A plate there carries its topic's name.
  prepare: [...NEVER, "hazard."],
};

const among = (key: string, prefixes: readonly string[]) =>
  prefixes.some((prefix) => (prefix.endsWith(".") ? key.startsWith(prefix) : key === prefix));

test.each(Object.keys(PAGES) as (keyof typeof PAGES)[])("the page %s is handed every word it can draw", (page) => {
  const words = PAGES[page].flatMap(([file = "", ...names]) => [...wordsFrom(file, names)]);
  // The header's name alone would say the source was not read.
  expect(words.length).toBeGreaterThan(20);
  const given = [...PAGE_TEXTS[page], ...(NEVER_ON[page] ?? NEVER)];
  expect(words.filter((key) => !among(key, given))).toEqual([]);
});
