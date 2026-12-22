import { readFileSync, writeFileSync } from "node:fs";
import { twaManifest } from "../../src/platform/phoneApp.ts";

// Bubblewrap declares the WebView fallback even when the fallback is Custom Tabs (src/platform/phoneApp.ts), so
// nothing in the app ever starts it with a URL. Something that starts it bare (Crashlytics saw one on a Pixel,
// 1.0.3) crashes it: "launchUrl scheme must be 'https'". With the fallback not declared, it cannot be started.
const manifest = new URL("../../mobile/android/app/src/main/AndroidManifest.xml", import.meta.url);
const fallback =
  /\s*<activity android:name="com\.google\.androidbrowserhelper\.trusted\.WebViewFallbackActivity"[^>]*\/>/;

// Bubblewrap also lets Android back the app's own files up; there is nothing of the reporter's to bring back.
const backup = 'android:allowBackup="true"';

if (twaManifest(1).fallbackType !== "customtabs") throw new Error("The WebView fallback is in use: keep it declared");

const text = readFileSync(manifest, "utf8");
if (!fallback.test(text)) throw new Error("AndroidManifest.xml has no WebViewFallbackActivity to remove");
if (!text.includes(backup)) throw new Error("AndroidManifest.xml has no allowBackup to turn off");
writeFileSync(manifest, text.replace(fallback, "").replace(backup, 'android:allowBackup="false"'));
