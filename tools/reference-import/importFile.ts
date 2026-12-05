import { localDatabase } from "../../scripts/db/local.ts";
import { sqlState } from "../../src/platform/database.ts";
import {
  DeskEditsKept,
  importReferenceFile,
  ReferenceFileRefused,
  type ReferenceName,
  ReviewNotStated,
} from "./file.ts";

// pnpm reference:import-file <name> <file> [--replace-desk-edits] [--reviewed]: loads one of upstream's
// reference files (contacts, education, response actions, forecast, volcanoes, facility numbers) into
// the database at DATABASE_URL, checked against its contract first. A file BNPB edited on the desk
// since its last import is kept, unless --replace-desk-edits is given. Education names each thing it
// breaks, and a file of it with no review note is kept out unless --reviewed is given, on the owner's
// word that the text has been reviewed. In the image: node build/node/import-file.js.
const REPLACE = "--replace-desk-edits";
const REVIEWED = "--reviewed";
const given = process.argv.slice(2);
const [name, path] = given.filter((one) => one !== REPLACE && one !== REVIEWED);
const NAMES: readonly (string | undefined)[] = [
  "bpbdContacts",
  "education",
  "responseActions",
  "forecast",
  "volcanoes",
  "facilityNumbers",
];
if (!NAMES.includes(name) || !path) {
  console.error(
    `Usage: pnpm reference:import-file <bpbdContacts|education|responseActions|forecast|volcanoes|facilityNumbers> <path to the file> [${REPLACE}] [${REVIEWED}]`,
  );
  process.exit(2);
}

const { db, close } = await localDatabase();
try {
  const result = await importReferenceFile(db, name as ReferenceName, path, "upstream", {
    replaceDeskEdits: given.includes(REPLACE),
    reviewed: given.includes(REVIEWED),
  });
  console.log(
    `reference:import-file: ${name} ${result.written ? "written" : "unchanged"}, data date ${result.dataDate}`,
  );
  for (const notice of result.notices) console.log(notice);
} catch (error: unknown) {
  if (error instanceof ReferenceFileRefused) console.error([error.message, ...error.problems].join("\n"));
  else if (error instanceof DeskEditsKept || error instanceof ReviewNotStated) console.error(error.message);
  else
    console.error(
      `reference:import-file failed, ${sqlState(error) ?? (error instanceof Error ? error.name : "unknown")}`,
    );
  process.exitCode = 1;
} finally {
  await close();
}
