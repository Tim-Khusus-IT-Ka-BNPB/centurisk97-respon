// Downloads DB-IP's free city and ASN files (CC BY 4.0, credited on the desk) into the folder named,
// as the image build does: this month's, or last month's while this month's is not out yet.
// usage: node scripts/geoip.ts <folder>
import { createWriteStream } from "node:fs";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { ReadableStream } from "node:stream/web";
import { createGunzip } from "node:zlib";

const folder = process.argv[2];
if (folder === undefined) throw new Error("usage: node scripts/geoip.ts <folder>");

const month = (back: number) => {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1)).toISOString().slice(0, 7);
};

async function download(kind: "city" | "asn"): Promise<void> {
  for (const back of [0, 1]) {
    const response = await fetch(`https://download.db-ip.com/free/dbip-${kind}-lite-${month(back)}.mmdb.gz`);
    if (response.status === 404) continue;
    if (!response.ok || response.body === null) throw new Error(`dbip ${kind}: ${response.status}`);
    const file = join(folder as string, `dbip-${kind}-lite.mmdb`);
    await pipeline(Readable.fromWeb(response.body as ReadableStream), createGunzip(), createWriteStream(file));
    console.log(`dbip ${kind} ${month(back)} -> ${file}`);
    return;
  }
  throw new Error(`dbip ${kind}: neither this month's file nor last month's`);
}

await mkdir(folder, { recursive: true });
await Promise.all([download("city"), download("asn")]);
