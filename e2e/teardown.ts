import pg from "pg";

// Drops the database the run made for itself (playwright.config.ts); one that was given stays.
export default async function teardown(): Promise<void> {
  if (process.env.E2E_OWN_DATABASE !== "1" || process.env.E2E_DATABASE_URL === undefined) return;
  const url = new URL(process.env.E2E_DATABASE_URL);
  const name = url.pathname.slice(1);
  if (!/^respon_e2e_\d+$/.test(name)) return;
  url.pathname = "/postgres";
  const client = new pg.Client({ connectionString: url.href });
  await client.connect();
  try {
    await client.query(`drop database if exists ${name} with (force)`);
  } finally {
    await client.end();
  }
}
