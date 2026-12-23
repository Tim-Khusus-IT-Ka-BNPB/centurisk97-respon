import { fill } from "./fill.ts";
import { run } from "./run.ts";

const USAGE = `pnpm load fill [--reports 30000] [--places <folder>]
  Fills two databases with made-up reports, many of them of the last hours, and the officers who read them:
  LOAD_DATABASE_URL (respon's, migrated and seeded) and LOAD_AUTH_DATABASE_URL (auth's, migrated). Both names
  must end in _load. --places first reads every village of the country, from a folder that holds
  data/desa_cari.json and geo/desa. Fill them here shortly before the test and carry them over with pg_dump.

pnpm load run <site's origin> [--address <ip>] [--pages 300] [--reports 3] [--desks 30] [--seconds 600]
  Sends pages, one-tap reports and desk reads, so many a second each. --address is the server to connect to
  instead of what DNS says; only this machine and private networks are accepted. Signs the made-up officers
  in first, so a site without them gets no load. Traffic grows for a minute (or for --seconds, when that is
  less), then is measured for --seconds. Exit code: 0 passed, 1 failed, 2 not run.

Both need LOAD_PASSWORD, the made-up officers' password, of 12 characters or more. A site with a certificate of
its own maker needs NODE_EXTRA_CA_CERTS.`;

const [what, ...args] = process.argv.slice(2);
try {
  if (what === "fill") await fill(args);
  else if (what === "run") process.exitCode = (await run(args)) ? 0 : 1;
  else throw new Error(USAGE);
} catch (error: unknown) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 2;
}
