import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { checkContactFile } from "../../src/domain/contacts.ts";
import {
  awaitingReview,
  checkEducationFile,
  type EducationFile,
  type EducationProblem,
  type EducationRule,
  educationProblems,
  NUMBERS_TOPIC,
  topicText,
} from "../../src/domain/education.ts";
import { checkFacilityFile } from "../../src/domain/facilities.ts";
import { checkForecastFile } from "../../src/domain/forecast.ts";
import { checkActionFile } from "../../src/domain/responseActions.ts";
import { checkVolcanoFile } from "../../src/domain/volcano.ts";
import { type Database, row, sql } from "../../src/platform/database.ts";
import { textVersion } from "../../src/platform/keys.ts";

export type ReferenceName =
  | "bpbdContacts"
  | "education"
  | "responseActions"
  | "forecast"
  | "volcanoes"
  | "facilityNumbers";

export class ReferenceFileRefused extends Error {
  // What the file breaks, one line each, where its contract names it.
  readonly problems: readonly string[];
  constructor(name: ReferenceName, problems: readonly string[] = []) {
    super(`Reference file refused: ${name} does not match its contract`);
    this.name = "ReferenceFileRefused";
    this.problems = problems;
  }
}

// BNPB changed the file on the desk since it was last imported: an import would wipe those edits.
export class DeskEditsKept extends Error {
  constructor(name: ReferenceName) {
    super(
      `Reference file kept: ${name} has edits made on the desk. Run again with --replace-desk-edits to replace them`,
    );
    this.name = "DeskEditsKept";
  }
}

// Preparedness topics with no remark say the text was reviewed: whoever imports them has to say so.
export class ReviewNotStated extends Error {
  constructor() {
    super(
      "Reference file kept: education carries no review note. Importing it removes the review line from /prepare and lets production index the page. Run again with --reviewed once the owner has confirmed the review",
    );
    this.name = "ReviewNotStated";
  }
}

// The data date each file names, or its version when it names none, once it passed its contract.
const CHECKS: Readonly<Record<ReferenceName, (json: unknown) => string | null>> = {
  bpbdContacts: (json) => checkContactFile(json)?.diperbarui ?? null,
  education: (json) => checkEducationFile(json)?.dibuat ?? null,
  responseActions: (json) => {
    const file = checkActionFile(json);
    return file === null ? null : `versi ${file.versi}`;
  },
  forecast: (json) => checkForecastFile(json)?.dibuat.slice(0, 10) ?? null,
  volcanoes: (json) => checkVolcanoFile(json)?.dibuat.slice(0, 10) ?? null,
  facilityNumbers: (json) => checkFacilityFile(json)?.dibuat ?? null,
};

const RULES: Readonly<Record<EducationRule, string>> = {
  date: "a real date written as YYYY-MM-DD",
  text: "text that says something",
  missing: "missing",
  id: "lowercase letters, digits and hyphens, at most 40",
  duplicate: "used by an earlier topic",
  list: "a list of lines that say something",
  noList: "at least one list with a line",
  source: "who, what and an address over http or https",
};

const problemLine = ({ topic, field, rule }: EducationProblem): string =>
  `- ${topic === null ? "file" : `topic "${topic}"`}: ${field}: ${RULES[rule]}`;

// What whoever imports the topics is told: whether the review line stays, and whether the numbers
// topic still is the text Nomor penting was written from.
async function educationNotices(file: EducationFile): Promise<string[]> {
  const notices = [
    awaitingReview(file)
      ? `education: review note present, /prepare keeps its review line: ${file.catatan}`
      : "education: no review note, /prepare drops its review line and production may index the page",
  ];
  const numbers = file.topik.find((topic) => topic.id === NUMBERS_TOPIC.id);
  if (numbers === undefined)
    notices.push(`education: topic ${NUMBERS_TOPIC.id} is gone. /numbers was written from it: check /numbers`);
  else if ((await textVersion(topicText(numbers))) !== NUMBERS_TOPIC.version)
    notices.push(
      `education: topic ${NUMBERS_TOPIC.id} differs from the text /numbers was written from: check /numbers`,
    );
  return notices;
}

type ImportOptions = {
  // Replace a file BNPB edited on the desk since its last import.
  readonly replaceDeskEdits?: boolean;
  // The owner has confirmed the review of preparedness topics that carry no remark.
  readonly reviewed?: boolean;
};

// Reads a small upstream file, checks it against its contract and keeps it whole as the one in
// use, logged as imported. The same file twice writes nothing. A file edited on the desk since is
// replaced only when asked to. Preparedness topics name what they break, are kept out when they
// carry no remark and nobody says they are reviewed, and come with notices for whoever imports.
export async function importReferenceFile(
  db: Database,
  name: ReferenceName,
  path: string,
  source: string,
  { replaceDeskEdits = false, reviewed = false }: ImportOptions = {},
) {
  const text = await readFile(path, "utf8");
  const json: unknown = JSON.parse(text);
  const dataDate = CHECKS[name](json);
  if (dataDate === null)
    throw new ReferenceFileRefused(name, name === "education" ? educationProblems(json).map(problemLine) : []);
  const topics = name === "education" ? (json as EducationFile) : null;
  if (topics !== null && !awaitingReview(topics) && !reviewed) throw new ReviewNotStated();
  const notices = topics === null ? [] : await educationNotices(topics);
  const checksum = createHash("sha256").update(text).digest("hex");
  const current = await row<{ checksum: string; source: string }>(
    db,
    sql`select checksum, source from reference_file where name = ${name}`,
  );
  if (current?.checksum === checksum) return { written: false, dataDate, notices };
  if (current?.source === "desk" && !replaceDeskEdits) throw new DeskEditsKept(name);
  const now = new Date();
  await db.batch([
    sql`insert into reference_file (name, data_date, source, body, checksum, imported_at)
      values (${name}, ${dataDate}, ${source}, ${JSON.stringify(json)}, ${checksum}, ${now})
      on conflict (name) do update set data_date = excluded.data_date, source = excluded.source, body = excluded.body,
        checksum = excluded.checksum, imported_at = excluded.imported_at`,
    sql`insert into reference_change (name, change, at) values (${name}, 'imported', ${now})`,
  ]);
  return { written: true, dataDate, notices };
}
