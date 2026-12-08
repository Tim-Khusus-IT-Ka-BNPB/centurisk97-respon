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
  // The page reaches the screen's edges and keeps clear of the status bar and home bar itself (viewport-fit=cover).
  ios: { path: "mobile/ios", limitsNavigationsToAppBoundDomains: true },
  // A warning that comes while the app is open still shows, with its sound.
  plugins: { PushNotifications: { presentationOptions: ["alert", "sound"] } },
};

export default config;
