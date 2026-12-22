# Respon (centurisk97-respon)

Disaster reporting for BNPB. A person reports what happened on the web from their phone, and BNPB and BPBD staff see, check and act on each report.

This repo rebuilds the Lapor module of [poskokarhutla](https://github.com/terasurbannetwork/poskokarhutla) as its own product. Upstream is the behaviour reference, not a source to copy from: the features stay the same, the engineering is redone. The two repos share no git history.

How it is built: typed contracts between pages and API, layered code (route, service, repository) with pure domain rules, every user-facing word in one copy catalogue, every rule enforced on the server, and nothing merged without type checks, lint, 100% unit coverage and browser tests at phone, tablet and desktop widths.

Status: moving onto centurisk97's own server (centurisk97-platform), beside auth; the old Cloudflare staging is gone. Reporters: the guided report on the web (place by search or GPS, hazard, follow-up and rescue questions, photos and video, summary, send), an emergency report, the ticket with the national numbers and its rating, tracking, "Laporan saya", the missing person report, Info daerah with warnings to the phone, and the report pages in local languages. Staff: the desk (map, list, gallery, clusters, status, replies, checks, documents), Orang dicari and Respons BPBD. Staff sign in through auth (centurisk97-auth) over OpenID Connect where `IDENTITY_ADAPTER` is `auth`, which production requires; local, test and staging use seeded codes.

## Where things are

- [TRACKER.md](TRACKER.md): what was last reviewed upstream, and whether it affects this repo.
- `workflow/`: planning and task files. Local only, not tracked.
- `app/`: pages (React Router, server rendered). `src/`: the API (Hono), domain rules and adapters. `src/platform/node/`: the Node server, the only code that names the process and its port.
- `db/schema.ts`, `db/migrations/`, `db/seed/`: the Postgres schema in Drizzle, its migrations (forward only) and synthetic seed data.
- `scripts/`: database, sweep and budget commands. `tools/model-stub/`: a local stand-in for the model provider.

## Rules for this repo

- It is public. No secret, no real report, no phone number and no person's name goes into a tracked file.
- Code, routes, schema and docs are in English. Text a user reads is in Indonesian, kept in one copy catalogue.

## Run it from a fresh clone

Needs Node 26.3 (see `.nvmrc`) and pnpm 10.34.5 (the `packageManager` field; `npm install -g pnpm@10.34.5`). The database is PostgreSQL 18 through Drizzle ([0014 in centurisk97-platform](https://github.com/Tim-Khusus-IT-Ka-BNPB/centurisk97-platform/blob/main/docs/decisions/0014-postgres-with-drizzle.md)); locally any Postgres 18 on this machine, such as Homebrew's `postgresql@18`. Photos and videos go to S3: Garage on the server ([0015](https://github.com/Tim-Khusus-IT-Ka-BNPB/centurisk97-platform/blob/main/docs/decisions/0015-files-in-garage-on-the-server.md)); on one's own machine and in tests, to a bucket in memory unless `S3_ENDPOINT` is set.

1. Install. This also wires the git hooks in `.githooks/`. One package, the platform's (`@centurisk97/platform`), is private to the organisation, so an install needs a pass: the line `//npm.pkg.github.com/:_authToken=<token>` in your own `~/.npmrc`, with a classic GitHub token that can only `read:packages`. It never goes into this repo.

   ```bash
   pnpm install
   pnpm exec playwright install chromium webkit
   ```

2. Settings. Copy the example; its sample values work locally as they are.

   ```bash
   cp .env.example .env
   ```

3. Database. `DATABASE_URL` in `.env` names the local database; the browser tests get their own (`E2E_DATABASE_URL`), made fresh on every run, and the unit tests copy a template into a database per test file on `TEST_DATABASE_URL`'s server.

   ```bash
   createdb respon
   pnpm db:migrate          # applies db/migrations, as the server does when it starts
   pnpm db:seed             # synthetic data; refused unless APP_ENV is local, test or staging
   ```

   The schema is `db/schema.ts`. A change to it is a new migration from `pnpm db:generate`, committed beside it; migrations only go forward. `0000_initial.sql` ends with the triggers Drizzle does not model, written by hand. To start the local database over, drop it and run both again.

4. Run. `pnpm dev` serves the app on Node with Vite's hot reload at http://localhost:5173 (`PORT` in `.env`). `pnpm build && pnpm start` builds and serves the production build the image runs: the pages, the API and the built files on one port, and the run every 15 minutes (the expiry sweep, then the warnings).

   ```bash
   pnpm dev
   pnpm model-stub          # only when MODEL_MODE=recorded in .env
   pnpm sweep:local         # the run every 15 minutes, once and now, on the database in .env
   ```

   Contacts. The seed loads a synthetic stand-in: the BPBD numbers there are 0800 numbers, never an agency's real line. Upstream's real files load with `reference:import-file`, each checked against its contract first. BNPB keeps the BPBD numbers and the facility numbers on the desk (Nomor BPBD dan fasilitas), and every change there is logged with who made it. Once a file has desk edits, `reference:import-file` refuses to replace it; add `--replace-desk-edits` only to throw those edits away on purpose.

   Preparedness topics. The seed loads upstream's own file, pinned byte for byte in `db/reference/education.json`, so every environment shows the real topics with their review note. A correction is an edit of that file. An import of topics names each thing a file breaks and writes nothing then; it tells whether the review line of `/prepare` stays, and whether the numbers topic still is the text Nomor penting was written from. A file with no review note is kept out unless `--reviewed` is given, on the owner's word that the text has been reviewed.

   Topics in other languages. `pnpm education:translate db/reference/education.json` writes the machine translations of the shown topics to `src/copy/education/<language>.json`, with the model and the key in `.env`. Each topic is filed under the version of its Indonesian text, so a topic whose text changed is translated again and one already there is left alone. Every line must keep the numbers in their order, the names in `src/copy/topicGlossary.json` and the warning level names of its Indonesian line, and never call anything safe; a line that fails three tries stays Indonesian. Only the languages named in `SPEAKER_CHECKED` in `src/copy/translated.ts` are shown; a regional one joins once a speaker has checked its topics and its report warnings (`safety.*`, `chronology.*.warning`), and both stay Indonesian until then. `--again` asks once more for those lines alone, and every line already there stays as it is. Translate before the new text is imported: versions sit side by side. `--prune` drops versions no longer in the file, one release later.

   Catalogue words in other languages. `pnpm copy:translate <language>` fills every key the language lacks; with names after the language (`prepare. numbers. common.date`) it fills only those keys or prefixes, so one task's words are translated without another's.

   Place data. The seed loads a small pinned cut of the village file and the outlines of those villages, which GPS reads a point against. To cover the whole country, import upstream's `public/data/desa_cari.json`; its outlines are read from `public/geo/desa/` beside it, or from a folder given as a second argument. A file under 80,000 villages or 500 regencies, or outlines for fewer than 80,000 of its villages, is refused, and the same files twice write nothing. The image carries both commands as `node build/node/import-places.js` and `node build/node/import-file.js`.

   ```bash
   pnpm reference:import ../../poskokarhutla/public/data/desa_cari.json
   pnpm reference:import-file bpbdContacts ../../poskokarhutla/public/data/bpbd_kontak.json
   pnpm reference:import-file education ../../poskokarhutla/public/lapor/edukasi.json
   pnpm reference:timing    # times the search on the active snapshot of the local database
   pnpm db:seed             # makes the pinned seed file the active snapshot again
   pnpm openapi             # writes the API document generated from the routes to build/openapi.json
   ```

### Restart with other settings

Settings come from the environment, then `.env`; one set on the command line wins over the file. Open the app on the port it serves, so `APP_ORIGIN` names that port. All four switches below are refused outside local and test (the server logs the setting names and does not start).

- `CLOCK_FIXED=<UTC instant>`: the clock starts there and keeps running.
- `FAULT_PLACE=on`: place search answers that place data cannot be read.
- `FAULT_SEND=on`: every send fails after its inserts, before commit; no report is stored, and its ticket number is skipped.
- `MODEL_MODE=recorded`: the model is the local stub (`pnpm model-stub` first).

```bash
pnpm build
PORT=8787 APP_ORIGIN=http://localhost:8787 CLOCK_FIXED=2026-11-24T03:00:00.000Z FAULT_PLACE=on FAULT_SEND=on pnpm start
```

5. Tests and gates. Each runs on its own; CI runs all of them on every push. Every server test file gets its own Postgres database, copied from a template migrated and seeded once per run, so test files never share rows.

   ```bash
   pnpm check               # types, lint and format, unused code
   pnpm test                # unit and integration tests, 100% coverage required
   pnpm test:mutation       # mutation tests on src/domain
   pnpm test:e2e            # Playwright; starts and stops the app and the model stub itself
   pnpm bundle:check        # the report page must stay under 300 KB gzipped before the map
   pnpm scan                # secret scan, also run by the pre-commit and pre-push hooks
   ```

Server and test output and test results stay on your machine and are ignored by git. Local Playwright traces are kept only for failed tests; CI keeps none.

## On the server

respon runs as an image (`ghcr.io/tim-khusus-it-ka-bnpb/centurisk97-respon`, tagged `sha-<first 12 of the commit>` and `main`, published by CI from `main`) in centurisk97-platform's app stack, beside its Postgres and Garage, behind Caddy. The platform repo's runbook makes its secrets file and deploys it; production pins the tag. The image reads its settings from the environment only: `DATABASE_URL`, the `S3_*` pair of respon's Garage key, `KEY_HMAC_SECRET`, the `AUTH_*` client of auth, and the rest as in `.env.example`. It migrates the database when it starts. With `WORKERS` above 1 one container runs that many processes on its port, one for each CPU it may use; the timed work stays with one of them, also when several containers share the database.

Caddy sets `x-client-address` to the connection's address; the server trusts it outside local and test, so the app port is bound to the server's loopback only.
