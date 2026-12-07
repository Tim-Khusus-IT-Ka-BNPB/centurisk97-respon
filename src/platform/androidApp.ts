import { colors } from "@centurisk97/platform/colors";
import app from "../copy/id/app.json" with { type: "json" };
import install from "../copy/id/install.json" with { type: "json" };

// The Android app is a Trusted Web Activity: respon's own site in Chrome, without the address bar once the site
// vouches for the app at /.well-known/assetlinks.json. This is what Bubblewrap makes the Android project from.
export const ANDROID_PACKAGE = "id.go.bnpb.respon";
const SITE = "respon.bnpb.go.id";
// Officers sign in there; trusted too, so the sign-in shows no address bar either.
const AUTH = "auth-respon.bnpb.go.id";

const page = (path: string) => `https://${SITE}${path}`;
const shortcut = (name: string, url: string) => ({ name, shortName: name, url, chosenIconUrl: page("/icons/192.png") });

export function twaManifest(versionCode: number) {
  return {
    packageId: ANDROID_PACKAGE,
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
    splashScreenFadeOutDuration: 300,
    // Signed after the build, outside Bubblewrap; it only wants the field.
    signingKey: { path: "upload.keystore", alias: "upload" },
    appVersionCode: versionCode,
    appVersion: `1.0.${versionCode}`,
    shortcuts: [
      shortcut(install["install.report"], "/report"),
      shortcut(install["install.emergency"], "/report?emergency=1"),
      shortcut(install["install.feed"], "/feed"),
    ],
    webManifestUrl: page("/manifest.webmanifest"),
    fallbackType: "customtabs",
    features: { locationDelegation: { enabled: true } },
    enableSiteSettingsShortcut: true,
    minSdkVersion: 24,
    orientation: "default",
    fingerprints: [],
    additionalTrustedOrigins: [AUTH],
    generatorApp: "bubblewrap-cli",
  };
}
