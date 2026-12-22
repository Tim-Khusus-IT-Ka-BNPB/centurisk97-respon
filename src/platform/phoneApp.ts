import { colors } from "@centurisk97/platform/colors";
import app from "../copy/id/app.json" with { type: "json" };
import install from "../copy/id/install.json" with { type: "json" };
import offline from "../copy/id/offline.json" with { type: "json" };
import { plainPage } from "./plainPage.ts";

// The phone apps, Android and iOS: both open respon's own site on its go.id address, and nothing else.
export const APP_ID = "id.go.bnpb.respon";
export const SITE = "respon.bnpb.go.id";
// Officers sign in there; the apps trust it too, so the sign-in stays inside them.
export const AUTH = "auth-respon.bnpb.go.id";

const page = (path: string) => `https://${SITE}${path}`;
const shortcut = (name: string, url: string) => ({ name, shortName: name, url, chosenIconUrl: page("/icons/192.png") });

// The Android app is a Trusted Web Activity: the site in Chrome, without the address bar once the site vouches
// for the app at /.well-known/assetlinks.json. This is what Bubblewrap makes the Android project from.
export function twaManifest(versionCode: number) {
  return {
    packageId: APP_ID,
    host: SITE,
    name: app["app.name"],
    launcherName: install["install.shortName"],
    display: "standalone",
    // The phone's top bar takes the page's own bar, the bottom one the page's tab bar, as on the site.
    themeColor: colors.sunken.light,
    themeColorDark: colors.sunken.dark,
    navigationColor: colors.header.light,
    navigationColorDark: colors.header.dark,
    navigationDividerColor: colors.line.light,
    navigationDividerColorDark: colors.line.dark,
    backgroundColor: colors.hero.light,
    enableNotifications: true,
    startUrl: "/",
    iconUrl: page("/icons/512.png"),
    maskableIconUrl: page("/icons/maskable-512.png"),
    // The status bar draws a notification's icon from its shape alone, so the full logo would be a white square.
    monochromeIconUrl: page("/icons/monochrome-512.png"),
    splashScreenFadeOutDuration: 300,
    // Signed after the build, outside Bubblewrap; it only wants the field.
    signingKey: { path: "upload.keystore", alias: "upload" },
    appVersionCode: versionCode,
    appVersion: `1.0.${versionCode}`,
    // Whole addresses: the app drops a shortcut's address that is not https and opens the home page instead.
    shortcuts: [
      shortcut(install["install.report"], page("/report")),
      shortcut(install["install.emergency"], page("/report?emergency=1")),
      shortcut(install["install.feed"], page("/feed")),
    ],
    webManifestUrl: page("/manifest.webmanifest"),
    fallbackType: "customtabs",
    // No location delegation: Android 15 blocks its permission screen as a background start, so the prompt never
    // showed. Chrome asks for the location itself.
    features: {},
    enableSiteSettingsShortcut: true,
    minSdkVersion: 24,
    orientation: "default",
    fingerprints: [],
    additionalTrustedOrigins: [AUTH],
    generatorApp: "bubblewrap-cli",
  };
}

// What the iOS app shows when the site cannot load and the phone has kept nothing of it yet: the site's own
// words for that, in the kit's colours, and the way back. A call to 112 needs no signal.
export const offlinePage = (): string =>
  plainPage({
    language: "id",
    title: offline["offline.title"],
    body: offline["offline.body"],
    way: { href: `https://${SITE}/`, text: offline["offline.home"] },
  });
