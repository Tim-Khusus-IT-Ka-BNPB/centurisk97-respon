import { readSettings } from "../../src/platform/app";
import { deskHub } from "../../src/platform/deskHub";
import { connect } from "../../src/platform/postgres";
import { createServices, photoStoreOf } from "../../src/platform/services";
import { readUnread } from "../../src/services/backing";

// In the image: node build/node/read-unread.js. Has the AI read every report whose sender wrote something and that
// it was never asked about: those sent before readings were kept (decision 0021 in centurisk97-platform), and
// those sent while data-processor was silent for over a day. It takes the settings the server takes and keeps each
// answer as the server's own job does. A report already read is left as it is, so it can be run again.
const started = readSettings(process.env);
if (started === null) process.exit(1);
const { settings, log, clock } = started;
const database = await connect(settings.databaseUrl);
try {
  const services = createServices(settings, log, database.db, photoStoreOf(settings), clock, fetch, deskHub().events);
  const { asked, stopped } = await readUnread(services);
  console.log(
    `read-unread: ${asked} askings answered${stopped ? "; data-processor stopped answering, run it again" : ""}`,
  );
  if (stopped) process.exitCode = 1;
} finally {
  await database.close();
}
