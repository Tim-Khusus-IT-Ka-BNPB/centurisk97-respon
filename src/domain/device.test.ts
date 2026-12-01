import { describe, expect, test } from "vitest";
import { deviceLabel } from "./device";

const agent = (userAgent: string, model = "", platformVersion = "") =>
  deviceLabel({ userAgent, model, platformVersion });

const CHROME_ANDROID =
  "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36";

describe("the device behind a message", () => {
  test("Chrome on Android: the hints give the real version and the model the user agent hides", () => {
    expect(agent(CHROME_ANDROID, '"SM-A155F"', '"15.0.0"')).toBe("Chrome 142, Android 15, SM-A155F");
    // Without the hints, the frozen version and no model.
    expect(agent(CHROME_ANDROID)).toBe("Chrome 142, Android 10");
    // A computer answers the model hint with an empty string.
    expect(agent(CHROME_ANDROID, '""', '""')).toBe("Chrome 142, Android 10");
    expect(agent(CHROME_ANDROID, '" "', "15")).toBe("Chrome 142, Android 10");
    // Only a whole structured string is read.
    expect(agent(CHROME_ANDROID, 'x"SM-A155F"', '"15"x')).toBe("Chrome 142, Android 10");
    expect(agent(CHROME_ANDROID, '"SM-A155F"x', '"15.0"')).toBe("Chrome 142, Android 15");
  });

  test("an older Android user agent names the phone itself", () => {
    expect(
      agent(
        "Mozilla/5.0 (Linux; Android 14; SAMSUNG SM-A155F) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/27.0 Chrome/125.0.0.0 Mobile Safari/537.36",
      ),
    ).toBe("Samsung Internet 27, Android 14, SAMSUNG SM-A155F");
    expect(
      agent(
        "Mozilla/5.0 (Linux; Android 9.0.1; Redmi Note 8 ) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/99.0.4844.73 Mobile Safari/537.36",
      ),
    ).toBe("Chrome 99, Android 9, Redmi Note 8");
    expect(agent("Mozilla/5.0 (Android 15; Mobile; rv:145.0) Gecko/145.0 Firefox/145.0")).toBe(
      "Firefox 145, Android 15",
    );
  });

  test("iPhone and iPad, in Safari and the others", () => {
    expect(
      agent(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Mobile/15E148 Safari/604.1",
      ),
    ).toBe("Safari 18, iOS 18, iPhone");
    expect(
      agent(
        "Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/142.0.7444.77 Mobile/15E148 Safari/604.1",
      ),
    ).toBe("Chrome 142, iOS 17, iPad");
    expect(
      agent(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/145.0 Mobile/15E148 Safari/605.1.15",
      ),
    ).toBe("Firefox 145, iOS 26, iPhone");
    expect(
      agent(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) EdgiOS/142.0 Mobile/15E148 Safari/605.1.15",
      ),
    ).toBe("Edge 142, iOS 18, iPhone");
  });

  test("computers", () => {
    const chrome =
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36";
    expect(agent(chrome)).toBe("Chrome 142, Windows");
    expect(agent(`${chrome} Edg/142.0.0.0`)).toBe("Edge 142, Windows");
    expect(agent(`${chrome} OPR/124.0.0.0`)).toBe("Opera 124, Windows");
    expect(
      agent(
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Safari/605.1.15",
      ),
    ).toBe("Safari 18, macOS");
    expect(
      agent(
        "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36",
      ),
    ).toBe("Chrome 142, ChromeOS");
    expect(agent("Mozilla/5.0 (X11; Linux x86_64; rv:145.0) Gecko/20100101 Firefox/145.0")).toBe("Firefox 145, Linux");
    expect(agent("Mozilla/5.0 (EdgA/141.0) unknown")).toBe("Edge 141");
    // A system with no browser named.
    expect(agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64)")).toBe("Windows");
  });

  test("Safari is read only from its own version and name; a stray Version is not Safari", () => {
    expect(agent("Something Version/18.6 Mobile Safari-like")).toBe("Something Version/18.6 Mobile Safari-like");
    expect(agent("Version/18.6 Mobile/15E148 Safari/604.1")).toBe("Safari 18");
  });

  test("a script's user agent is shown as it came, cut short; none is nothing", () => {
    expect(agent("python-requests/2.32.3")).toBe("python-requests/2.32.3");
    expect(agent(`curl/8.7.1 ${"x".repeat(100)}`)).toHaveLength(80);
    expect(agent("  curl/8.7.1  ")).toBe("curl/8.7.1");
    expect(agent("")).toBeNull();
    expect(agent("   ")).toBeNull();
  });
});
