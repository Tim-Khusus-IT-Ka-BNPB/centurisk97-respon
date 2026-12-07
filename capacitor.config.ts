import type { CapacitorConfig } from "@capacitor/cli";
import { colors } from "@centurisk97/platform/colors";
import { APP_ID, SITE } from "./src/platform/phoneApp.ts";

// The iOS app: respon's own site in a web view that may open only respon and its sign-in (the app-bound domains
// in mobile/ios/App/App/Info.plist), so the service worker keeps the site working with no signal.
const config: CapacitorConfig = {
  appId: APP_ID,
  appName: "Respon Bencana",
  webDir: "mobile/web",
  server: { url: `https://${SITE}`, errorPath: "offline.html" },
  backgroundColor: colors.hero.light,
  // The page starts below the status bar and above the home bar, which take the navy behind it.
  ios: { path: "mobile/ios", contentInset: "always", limitsNavigationsToAppBoundDomains: true },
};

export default config;
