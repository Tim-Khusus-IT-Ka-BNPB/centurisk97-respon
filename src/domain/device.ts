// What the desk is told of the device behind a message: browser, system and model, as far as the
// browser says. Chrome freezes Android at 10 and hides the model in its user agent, so the client hints
// it sends when asked (Sec-CH-UA-Model, Sec-CH-UA-Platform-Version) come first. A header not sent is "".
export type DeviceHeaders = {
  readonly userAgent: string;
  readonly model: string;
  readonly platformVersion: string;
};

// The names other browsers add beside Chrome's and Safari's come before them.
const BROWSERS: readonly (readonly [string, RegExp])[] = [
  ["Edge", /Edg(?:A|iOS)?\/(\d+)/],
  ["Opera", /OPR\/(\d+)/],
  ["Samsung Internet", /SamsungBrowser\/(\d+)/],
  ["Firefox", /(?:Firefox|FxiOS)\/(\d+)/],
  ["Chrome", /(?:Chrome|CriOS)\/(\d+)/],
  ["Safari", /Version\/(\d+).* Safari\//],
];

const ANDROID = /Android (\d+)/;
const APPLE_MOBILE = /(iPhone|iPad); CPU (?:iPhone )?OS (\d+)/;
const DESKTOPS: readonly (readonly [string, RegExp])[] = [
  ["Windows", /Windows NT/],
  ["macOS", /Macintosh/],
  ["ChromeOS", /CrOS/],
  ["Linux", /Linux/],
];
// An older Android user agent names the phone after the version; Chrome's frozen one says only "K".
const ANDROID_MODEL = /Android [\d.]+; ([^;)]+)\)/;
const FROZEN_MODEL = "K";
// Header values are structured-field strings: "SM-A155F", or "" on a computer.
const QUOTED = /^"(.*)"$/;
// A user agent nothing here reads, a script's say, is shown as sent, this far.
const RAW_SHOWN = 80;

function quoted(value: string): string | null {
  const match = QUOTED.exec(value);
  const inner = match === null ? "" : (match[1] as string).trim();
  return inner === "" ? null : inner;
}

function browserOf(agent: string): string | null {
  for (const [name, pattern] of BROWSERS) {
    const version = pattern.exec(agent)?.[1];
    if (version !== undefined) return `${name} ${version}`;
  }
  return null;
}

function systemOf(agent: string, platformVersion: string): { name: string | null; model: string | null } {
  const android = ANDROID.exec(agent);
  if (android) {
    const major = quoted(platformVersion)?.split(".")[0] ?? android[1];
    const named = ANDROID_MODEL.exec(agent);
    const model = named === null ? FROZEN_MODEL : (named[1] as string).trim();
    return { name: `Android ${major}`, model: model === FROZEN_MODEL ? null : model };
  }
  const apple = APPLE_MOBILE.exec(agent);
  if (apple) return { name: `iOS ${apple[2]}`, model: apple[1] as string };
  const desktop = DESKTOPS.find(([, pattern]) => pattern.test(agent));
  return { name: desktop?.[0] ?? null, model: null };
}

// "Chrome 142, Android 15, SM-A155F"; null when nothing was sent.
export function deviceLabel(sent: DeviceHeaders): string | null {
  const agent = sent.userAgent.trim();
  if (agent === "") return null;
  const browser = browserOf(agent);
  const system = systemOf(agent, sent.platformVersion);
  if (browser === null && system.name === null) return agent.slice(0, RAW_SHOWN);
  return [browser, system.name, quoted(sent.model) ?? system.model].filter((part) => part !== null).join(", ");
}
