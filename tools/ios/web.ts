import { mkdirSync, writeFileSync } from "node:fs";
import { offlinePage } from "../../src/platform/phoneApp.ts";

// The only page the iOS app carries itself (mobile/web, not kept in git): shown when the site cannot load and
// the phone has kept nothing of it yet. Capacitor wants an index page in the folder too.
const folder = new URL("../../mobile/web/", import.meta.url);
mkdirSync(folder, { recursive: true });
writeFileSync(new URL("offline.html", folder), offlinePage());
writeFileSync(new URL("index.html", folder), offlinePage());
