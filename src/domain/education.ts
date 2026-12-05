// Upstream's preparedness topics (public/lapor/edukasi.json, K28): per topic a title, a summary,
// optional lists for warning signs, before, during and after, numbered points, and its sources.
// No imports, so the Node import scripts share this contract.

type Source = { readonly lembaga: string; readonly judul: string; readonly url: string };

export type EducationTopic = {
  readonly id: string;
  readonly judul: string;
  readonly ringkas: string;
  readonly tanda?: readonly string[];
  readonly sebelum?: readonly string[];
  readonly saat?: readonly string[];
  readonly sesudah?: readonly string[];
  readonly butir?: readonly string[];
  readonly sumber: readonly Source[];
};

export type EducationFile = {
  readonly dibuat: string;
  // The file's own remark. While it holds one the text awaits review.
  readonly catatan?: string;
  readonly topik: readonly EducationTopic[];
};

// A topic's lists in the order they are shown: its warning signs, what to do before, during and
// after, and its points.
export const TOPIC_LISTS = ["tanda", "sebelum", "saat", "sesudah", "butir"] as const;
export const TOPIC_KINDS = ["hazard", "ready"] as const;
type TopicKind = (typeof TOPIC_KINDS)[number];

// The numbers topic is never shown: Nomor penting holds its numbers and cautions. The version is of
// the text those words were written from, so an import can say when the topic has changed since.
export const NUMBERS_TOPIC = { id: "nomor-darurat", version: "beb108e0e32651e1" } as const;

// The app's hazard type of each hazard topic, by the source's own id.
export const TOPIC_HAZARDS: Readonly<Record<string, string>> = {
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
};

// What a file breaks: the topic by its id (by its place when the id itself is bad, null for the file),
// the field and the rule.
export type EducationRule = "date" | "text" | "missing" | "id" | "duplicate" | "list" | "noList" | "source";
export type EducationProblem = { readonly topic: string | null; readonly field: string; readonly rule: EducationRule };

const DAY = /^\d{4}-\d{2}-\d{2}$/;
// An id is an anchor and part of a selector on the page.
const ID = /^[a-z0-9-]{1,40}$/;
const LINKED = /^https?:\/\//;

const isText = (value: unknown): value is string => typeof value === "string" && value.trim() !== "";
const isLines = (value: unknown): value is readonly string[] => Array.isArray(value) && value.every(isText);
const isId = (value: unknown): value is string => typeof value === "string" && ID.test(value);

// A month or a day out of range rolls into another month.
function isDay(value: unknown): boolean {
  if (typeof value !== "string" || !DAY.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(year, month - 1, day)).getUTCMonth() === month - 1;
}

function isSource(value: unknown): boolean {
  const source = (value ?? {}) as Partial<Record<keyof Source, unknown>>;
  const { url } = source;
  return (
    isText(source.lembaga) && isText(source.judul) && typeof url === "string" && LINKED.test(url) && URL.canParse(url)
  );
}

function topicProblems(value: unknown, name: string): EducationProblem[] {
  const problem = (field: string, rule: EducationRule): EducationProblem => ({ topic: name, field, rule });
  if (typeof value !== "object" || value === null) return [problem("topic", "missing")];
  const topic = value as Partial<Record<keyof EducationTopic, unknown>>;
  const found: EducationProblem[] = [];
  if (!isId(topic.id)) found.push(problem("id", "id"));
  for (const field of ["judul", "ringkas"] as const) if (!isText(topic[field])) found.push(problem(field, "text"));
  for (const list of TOPIC_LISTS)
    if (topic[list] !== undefined && !isLines(topic[list])) found.push(problem(list, "list"));
  if (!TOPIC_LISTS.some((list) => isLines(topic[list]) && (topic[list] as readonly string[]).length > 0))
    found.push(problem("lists", "noList"));
  const sources = Array.isArray(topic.sumber) ? topic.sumber : [];
  if (sources.length === 0) found.push(problem("sumber", "missing"));
  sources.forEach((source, at) => {
    if (!isSource(source)) found.push(problem(`sumber[${at}]`, "source"));
  });
  return found;
}

// Everything a file breaks of its contract; none when it may be used.
export function educationProblems(json: unknown): readonly EducationProblem[] {
  const file = (typeof json === "object" && json !== null ? json : {}) as Partial<Record<keyof EducationFile, unknown>>;
  const found: EducationProblem[] = [];
  if (!isDay(file.dibuat)) found.push({ topic: null, field: "dibuat", rule: "date" });
  if (file.catatan !== undefined && typeof file.catatan !== "string")
    found.push({ topic: null, field: "catatan", rule: "text" });
  const topics = Array.isArray(file.topik) ? file.topik : [];
  if (topics.length === 0) found.push({ topic: null, field: "topik", rule: "missing" });
  const seen = new Set<string>();
  topics.forEach((topic: unknown, at) => {
    const id = (topic as { readonly id?: unknown } | null)?.id;
    const name = isId(id) ? id : `#${at + 1}`;
    found.push(...topicProblems(topic, name));
    if (!isId(id)) return;
    if (seen.has(id)) found.push({ topic: id, field: "id", rule: "duplicate" });
    seen.add(id);
  });
  return found;
}

// The file as its contract says, or null.
export function checkEducationFile(json: unknown): EducationFile | null {
  return educationProblems(json).length === 0 ? (json as EducationFile) : null;
}

// While the file carries a remark, its text awaits review.
export const awaitingReview = (file: EducationFile): boolean => (file.catatan ?? "").trim() !== "";

export const shownTopics = (file: EducationFile): readonly EducationTopic[] =>
  file.topik.filter((topic) => topic.id !== NUMBERS_TOPIC.id);

// A topic's lists that hold a line, in the order they are shown.
export const topicLists = (topic: EducationTopic) =>
  TOPIC_LISTS.flatMap((kind) => {
    const lines = topic[kind] ?? [];
    return lines.length > 0 ? [{ kind, lines }] : [];
  });

// A hazard has warning signs or stages; a topic with points alone is about getting ready.
export const topicKind = (topic: EducationTopic): TopicKind =>
  topicLists(topic).some(({ kind }) => kind !== "butir") ? "hazard" : "ready";

// The Indonesian text a topic shows, as one string: what its translations are tied to. Its id, its
// sources, the file's remark and date are no part of it.
export const topicText = (topic: EducationTopic): string =>
  JSON.stringify([topic.judul, topic.ringkas, topicLists(topic).map(({ kind, lines }) => [kind, lines])]);
