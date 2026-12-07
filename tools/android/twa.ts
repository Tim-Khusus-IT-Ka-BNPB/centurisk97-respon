import { mkdirSync, writeFileSync } from "node:fs";
import { twaManifest } from "../../src/platform/androidApp.ts";

// Writes the Android app's description where Bubblewrap makes the project from it (mobile/android, not kept in
// git). The version code comes from the build: every upload to Play needs a higher one.
const versionCode = Number(process.env.ANDROID_VERSION_CODE ?? "1");
if (!Number.isInteger(versionCode) || versionCode < 1)
  throw new Error("ANDROID_VERSION_CODE must be a whole number from 1");
const folder = new URL("../../mobile/android/", import.meta.url);
mkdirSync(folder, { recursive: true });
writeFileSync(new URL("twa-manifest.json", folder), `${JSON.stringify(twaManifest(versionCode), null, 2)}\n`);
