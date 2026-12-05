// pnpm education:translate <file> [language ...] [--again] [--prune]: machine translations of the
// preparedness topics of an education file, one file per language in src/copy/education, each topic
// under the version of the Indonesian text it was made from. A version already in a language's file is
// left alone, so a stopped run goes on where it stopped and a speaker's corrections stay. Each line
// must pass topicLineProblem(): one that fails three tries stays Indonesian (null), and a topic whose
// title or summary fails is given up (null). --again asks once more for the lines left Indonesian and
// the topics given up, and for nothing else: every line already there stays as it is. --prune drops
// the versions the file no longer holds: run it one release after a change of the text, never with
// it, since the text before is in use until its import.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { type TopicTranslation, topicLineProblem } from "../../src/copy/topicCheck.ts";
import glossary from "../../src/copy/topicGlossary.json" with { type: "json" };
import {
  checkEducationFile,
  type EducationTopic,
  shownTopics,
  topicLists,
  topicText,
} from "../../src/domain/education.ts";
import { textVersion } from "../../src/platform/keys.ts";
import { ask, modelFromEnv, NAMES } from "./model.ts";

const FOLDER = "src/copy/education";
const AGAIN = "--again";
const PRUNE = "--prune";
const TRIES = 3;
// Languages translated at the same time.
const AT_ONCE = 6;

const given = process.argv.slice(2);
const again = given.includes(AGAIN);
const prune = given.includes(PRUNE);
const [path, ...asked] = given.filter((one) => one !== AGAIN && one !== PRUNE);
const languages = asked.length > 0 ? asked : Object.keys(NAMES);
if (path === undefined || languages.some((language) => NAMES[language] === undefined)) {
  process.stderr.write(
    `Usage: pnpm education:translate <path to the education file> [${Object.keys(NAMES).join("|")} ...] [${AGAIN}] [${PRUNE}]\n`,
  );
  process.exit(1);
}
const file = checkEducationFile(JSON.parse(readFileSync(path, "utf8")));
if (file === null) {
  process.stderr.write(`${path} does not match the education contract: import it to see what it breaks\n`);
  process.exit(1);
}
const model = modelFromEnv();
const topics = await Promise.all(
  shownTopics(file).map(async (topic) => ({ topic, version: await textVersion(topicText(topic)) })),
);

const system = (name: string) =>
  `You translate BNPB's preparedness advice for residents of Indonesia from Indonesian into ${name}. The reader may be in danger: every instruction must say exactly what the Indonesian says.
Rules: translate meaning only, add nothing, leave nothing out, keep the register plain and polite. Keep every number exactly as written, as digits, and in the order the Indonesian gives them. Write every amount the Indonesian gives in words as digits: "tiga hari" is 3 days, "setengah sendok teh" is 1/2 teaspoon, "satu gelas" is 1 glass. Write nothing else as digits: an order in words stays words ("kedua dan ketiga" is the second and the third, never 2 and 3), and so does "salah satu" (one of). Keep these names exactly as written, never translated: ${glossary.keptNames.join(", ")}. Keep the warning level names Normal, Waspada, Siaga and Awas exactly as written wherever the Indonesian uses them as the name of a level. Never say that a place, a thing or a person is safe: say what to do. If a word has no good equivalent, keep the Indonesian word.
Answer with a JSON object of the same keys.`;

const HINTS: Readonly<Record<string, string>> = {
  empty: "it was empty",
  placeholders: "it changed a {placeholder}",
  numbers:
    "its digits differ from the Indonesian (the same digits, amounts in words as digits, orders such as kedua and every other word as words)",
  numberOrder: "its numbers stand in another order than in the Indonesian",
  tooLong: "it is far longer than the Indonesian",
  safeWord: "it calls something safe",
  keptName: "it changed, dropped or added a name that must stay as written",
  levelWord: "it dropped a warning level name (Normal, Waspada, Siaga, Awas) or moved it to the start of a sentence",
};

// A topic's lines under the keys the model answers with.
const linesOf = (topic: EducationTopic): Record<string, string> => ({
  title: topic.judul,
  summary: topic.ringkas,
  ...Object.fromEntries(
    topicLists(topic).flatMap(({ kind, lines }) => lines.map((line, at) => [`${kind}.${at}`, line])),
  ),
});

type Made =
  // Null when the title or the summary failed every try; the lines that stay Indonesian are counted.
  { readonly entry: TopicTranslation | null; readonly left: number } | { readonly status: number };

// The lines a stored topic already holds, under the same keys: none when it was given up or never tried.
const heldLines = (entry: TopicTranslation | null | undefined): Record<string, string> =>
  entry === null || entry === undefined
    ? {}
    : {
        title: entry.title,
        summary: entry.summary,
        ...Object.fromEntries(
          Object.entries(entry.lists).flatMap(([kind, lines]) =>
            lines.flatMap((line, at) => (line === null ? [] : [[`${kind}.${at}`, line]])),
          ),
        ),
      };

// Asks for the lines not held yet; the held ones stay as they are.
async function translate(
  topic: EducationTopic,
  language: string,
  held: Readonly<Record<string, string>>,
): Promise<Made> {
  const source = linesOf(topic);
  const done: Record<string, string> = { ...held };
  let refused: Record<string, string> = {};
  let pending = Object.keys(source).filter((key) => !(key in held));
  for (let attempt = 0; attempt < TRIES && pending.length > 0; attempt += 1) {
    const note =
      attempt === 0
        ? ""
        : `\n\nYour earlier translation of these lines was refused: ${pending
            .map((key) => `${key}: ${HINTS[refused[key] as string]}`)
            .join("; ")}. Translate them again and mend that.`;
    const lines = Object.fromEntries(pending.map((key) => [key, source[key] as string]));
    const answer = await ask(model, system(NAMES[language] as string), lines, note);
    if (typeof answer === "number") return { status: answer };
    refused = {};
    for (const key of pending) {
      const line = answer[key] ?? "";
      const problem = topicLineProblem(source[key] as string, line, language);
      if (problem === null) done[key] = line;
      else refused[key] = problem;
    }
    pending = Object.keys(refused);
  }
  // Why each line that stays Indonesian was refused the last time, for whoever runs the tool.
  for (const key of pending) process.stderr.write(`${language} ${topic.id} ${key}: ${refused[key]}\n`);
  if (done.title === undefined || done.summary === undefined) return { entry: null, left: pending.length };
  const lists = Object.fromEntries(
    topicLists(topic).map(({ kind, lines }) => [kind, lines.map((_, at) => done[`${kind}.${at}`] ?? null)]),
  );
  return { entry: { title: done.title, summary: done.summary, lists }, left: pending.length };
}

// The file's own versions first, in its order; then any other version still kept.
function write(target: string, made: Readonly<Record<string, TopicTranslation | null>>): void {
  const current = topics.flatMap(({ version }) => (version in made ? [[version, made[version]] as const] : []));
  const others = Object.entries(made).filter(([version]) => !topics.some((one) => one.version === version));
  writeFileSync(target, `${JSON.stringify(Object.fromEntries([...current, ...others]), null, 2)}\n`);
}

async function fill(language: string): Promise<{ readonly line: string; readonly unanswered: number }> {
  const target = `${FOLDER}/${language}.json`;
  const made: Record<string, TopicTranslation | null> = existsSync(target)
    ? JSON.parse(readFileSync(target, "utf8"))
    : {};
  const count = { written: 0, givenUp: 0, left: 0, unanswered: 0 };
  for (const { topic, version } of topics) {
    const held = heldLines(made[version]);
    const whole = Object.keys(held).length === Object.keys(linesOf(topic)).length;
    if (version in made && (whole || !again)) continue;
    const result = await translate(topic, language, held);
    if ("status" in result) {
      count.unanswered += 1;
      process.stderr.write(`${language} ${topic.id}: the model answered ${result.status}\n`);
      continue;
    }
    made[version] = result.entry;
    count.left += result.left;
    if (result.entry === null) count.givenUp += 1;
    else count.written += 1;
    write(target, made);
  }
  const current = Object.entries(made).filter(([version]) => topics.some((one) => one.version === version));
  const pruned = prune ? Object.keys(made).length - current.length : 0;
  write(target, prune ? Object.fromEntries(current) : made);
  return {
    line: `${target}: ${count.written} topics written, ${count.givenUp} given up, ${count.left} lines left in Indonesian, ${count.unanswered} not answered, ${pruned} old versions dropped`,
    unanswered: count.unanswered,
  };
}

mkdirSync(FOLDER, { recursive: true });
const queue = [...languages];
let unanswered = 0;
await Promise.all(
  Array.from({ length: Math.min(AT_ONCE, queue.length) }, async () => {
    for (let language = queue.shift(); language !== undefined; language = queue.shift()) {
      const filled = await fill(language);
      unanswered += filled.unanswered;
      process.stdout.write(`${filled.line}\n`);
    }
  }),
);
// A topic the model did not answer for is not written: the next run asks again.
if (unanswered > 0) process.exitCode = 1;
