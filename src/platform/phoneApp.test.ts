import { readFileSync } from "node:fs";
import { colors } from "@centurisk97/platform/colors";
import { describe, expect, test } from "vitest";
import { APP_ID, AUTH, offlinePage, SITE, twaManifest } from "./phoneApp";

describe("the Android app's description", () => {
  const manifest = twaManifest(7);

  test("opens respon on its go.id address and trusts its sign-in, with the site's name and ways in", () => {
    expect(manifest).toMatchObject({
      packageId: APP_ID,
      host: "respon.bnpb.go.id",
      name: "Respon Bencana BNPB",
      launcherName: "Respon Bencana",
      startUrl: "/",
      webManifestUrl: "https://respon.bnpb.go.id/manifest.webmanifest",
      additionalTrustedOrigins: ["auth-respon.bnpb.go.id"],
      enableNotifications: true,
      monochromeIconUrl: "https://respon.bnpb.go.id/icons/monochrome-512.png",
      features: {},
    });
    expect(manifest.shortcuts.map((one) => [one.name, one.url])).toEqual([
      ["Lapor bencana", "https://respon.bnpb.go.id/report"],
      ["Lapor darurat", "https://respon.bnpb.go.id/report?emergency=1"],
      ["Situasi terkini", "https://respon.bnpb.go.id/feed"],
    ]);
  });

  test("takes every colour from the kit, as the site does", () => {
    expect(manifest).toMatchObject({
      themeColor: colors.sunken.light,
      themeColorDark: colors.sunken.dark,
      navigationColor: colors.header.light,
      navigationColorDark: colors.header.dark,
      navigationDividerColor: colors.line.light,
      navigationDividerColorDark: colors.line.dark,
      backgroundColor: colors.hero.light,
    });
  });

  test("carries the version it is built as", () => {
    expect(manifest.appVersionCode).toBe(7);
    expect(manifest.appVersion).toBe("1.0.7");
  });
});

describe("the page the iOS app carries for no signal", () => {
  const page = offlinePage();

  test("says so in the site's words, offers a call to 112 and the way back to the site", () => {
    expect(page).toContain("<h1>Tidak ada sinyal</h1>");
    expect(page).toContain("telepon 112 sekarang");
    expect(page).toContain('<a class="call" href="tel:112">112</a>');
    expect(page).toContain('href="https://respon.bnpb.go.id/">Ke halaman awal</a>');
  });

  test("is drawn in the kit's colours", () => {
    expect(page).toContain(`background: ${colors.hero.light}`);
    expect(page).toContain(`background: ${colors.signal.light}`);
  });
});

describe("the iOS app's settings", () => {
  const plist = readFileSync(new URL("../../mobile/ios/App/App/Info.plist", import.meta.url), "utf8");

  test("let its web view open only the site and its sign-in, so the service worker runs there", () => {
    const bound = /<key>WKAppBoundDomains<\/key>\s*<array>([\s\S]*?)<\/array>/.exec(plist)?.[1] ?? "";
    expect([...bound.matchAll(/<string>(.+?)<\/string>/g)].map((match) => match[1])).toEqual([SITE, AUTH]);
  });

  test("say in Indonesian why it asks for the camera, the photos, the microphone and the place", () => {
    for (const key of [
      "NSCameraUsageDescription",
      "NSPhotoLibraryUsageDescription",
      "NSMicrophoneUsageDescription",
      "NSLocationWhenInUseUsageDescription",
    ]) {
      expect(plist).toMatch(new RegExp(`<key>${key}</key>\\s*<string>Untuk [^<]+</string>`));
    }
  });
});
