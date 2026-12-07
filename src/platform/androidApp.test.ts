import { colors } from "@centurisk97/platform/colors";
import { describe, expect, test } from "vitest";
import { ANDROID_PACKAGE, twaManifest } from "./androidApp";

describe("the Android app's description", () => {
  const manifest = twaManifest(7);

  test("opens respon on its go.id address and trusts its sign-in, with the site's name and ways in", () => {
    expect(manifest).toMatchObject({
      packageId: ANDROID_PACKAGE,
      host: "respon.bnpb.go.id",
      name: "Respon Bencana BNPB",
      launcherName: "Respon Bencana",
      startUrl: "/",
      webManifestUrl: "https://respon.bnpb.go.id/manifest.webmanifest",
      additionalTrustedOrigins: ["auth-respon.bnpb.go.id"],
      enableNotifications: true,
      features: { locationDelegation: { enabled: true } },
    });
    expect(manifest.shortcuts.map((one) => [one.name, one.url])).toEqual([
      ["Lapor bencana", "/report"],
      ["Lapor darurat", "/report?emergency=1"],
      ["Situasi terkini", "/feed"],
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
