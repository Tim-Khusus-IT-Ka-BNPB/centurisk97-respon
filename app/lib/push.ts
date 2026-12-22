// The browser's push, behind one seam: the panel is tested without a real push service.

import { isOwnAddress } from "../../src/domain/ownAddress";

// The phone as the API knows it: the push service's address and the phone's own keys.
export type PushPhone = {
  readonly endpoint: string;
  readonly keys: { readonly p256dh: string; readonly auth: string };
};

type Subscribed = { readonly phone: PushPhone; readonly stop: () => Promise<unknown> };

const phoneOf = (subscription: PushSubscription): Subscribed => {
  const json = subscription.toJSON();
  return {
    phone: { endpoint: subscription.endpoint, keys: { p256dh: json.keys?.p256dh ?? "", auth: json.keys?.auth ?? "" } },
    stop: () => subscription.unsubscribe(),
  };
};

// The page's own service worker, kept only in a built app; none means no push here.
const registration = async () =>
  "serviceWorker" in navigator && "PushManager" in window && "Notification" in window
    ? ((await navigator.serviceWorker.getRegistration("/")) ?? null)
    : null;

export const pushBrowser = {
  async supported() {
    return (await registration()) !== null;
  },
  denied: () => Notification.permission === "denied",
  async current(): Promise<Subscribed | null> {
    const found = await (await registration())?.pushManager.getSubscription();
    return found ? phoneOf(found) : null;
  },
  // Asks for the phone's leave first; null when it is not given.
  async subscribe(publicKey: string): Promise<Subscribed | null> {
    if ((await Notification.requestPermission()) !== "granted") return null;
    const padded = publicKey.replace(/-/g, "+").replace(/_/g, "/");
    const key = Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
    const found = await (await registration())?.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: key,
    });
    return found ? phoneOf(found) : null;
  },
};

export type PushBrowser = typeof pushBrowser;

// The iOS app's push: Apple's, through Capacitor's plugin, since its web view has no Web Push. The phone is kept
// at Apple's address with its device token and no keys (src/platform/apns.ts on the server).
// Capacitor's plugin answers with the handle itself, its npm wrapper with a promise of it.
type Listener = { remove(): Promise<void> } | Promise<{ remove(): Promise<void> }>;
export type NativePush = {
  checkPermissions(): Promise<{ readonly receive: string }>;
  requestPermissions(): Promise<{ readonly receive: string }>;
  register(): Promise<void>;
  unregister(): Promise<void>;
  addListener(event: "registration", heard: (token: { readonly value: string }) => void): Listener;
  addListener(event: "registrationError", heard: () => void): Listener;
  addListener(
    event: "pushNotificationActionPerformed",
    heard: (action: { readonly notification: { readonly data?: { readonly url?: unknown } } }) => void,
  ): Listener;
};

type Shell = { Capacitor?: { isNativePlatform(): boolean; Plugins: { PushNotifications?: NativePush } } };

const nativePush = (scope: Shell): NativePush | null => {
  const plugin = scope.Capacitor?.Plugins.PushNotifications;
  return plugin && scope.Capacitor?.isNativePlatform() ? plugin : null;
};

// Apple gives the app the same token each time it asks, so the page keeps none (pages keep nothing in storage).
async function tokenOf(plugin: NativePush): Promise<string | null> {
  let settle!: (token: string | null) => void;
  const given = new Promise<string | null>((done) => {
    settle = done;
  });
  const heard = [
    await plugin.addListener("registration", (token) => settle(token.value)),
    await plugin.addListener("registrationError", () => settle(null)),
  ];
  await plugin.register();
  const token = await given;
  await Promise.all(heard.map((one) => one.remove()));
  return token;
}

export function pushApp(plugin: NativePush): PushBrowser {
  let refused = false;
  const phoneOf = (token: string | null): Subscribed | null =>
    token === null
      ? null
      : {
          // The plugin writes the token in capitals; Apple's address and the server take it in small letters.
          phone: {
            endpoint: `https://api.push.apple.com/3/device/${token.toLowerCase()}`,
            keys: { p256dh: "", auth: "" },
          },
          stop: () => plugin.unregister(),
        };
  return {
    async supported() {
      refused = (await plugin.checkPermissions()).receive === "denied";
      return true;
    },
    denied: () => refused,
    // Only a phone that already gave its leave has a token; asking is subscribe's.
    async current() {
      return (await plugin.checkPermissions()).receive === "granted" ? phoneOf(await tokenOf(plugin)) : null;
    },
    async subscribe() {
      const asked = (await plugin.requestPermissions()).receive;
      refused = asked === "denied";
      return asked === "granted" ? phoneOf(await tokenOf(plugin)) : null;
    },
  };
}

// The push of wherever the page runs: Apple's in the iOS app, the browser's everywhere else.
export function devicePush(scope: Shell = globalThis as Shell): PushBrowser {
  const plugin = nativePush(scope);
  return plugin === null ? pushBrowser : pushApp(plugin);
}

// A warning tapped in the iOS app opens its page, as the browser's service worker does with a web push.
export function openTappedWarnings(
  scope: Shell = globalThis as Shell,
  open: (url: string) => void = (url) => globalThis.location.assign(url),
): () => void {
  const plugin = nativePush(scope);
  if (plugin === null) return () => {};
  const listening = plugin.addListener("pushNotificationActionPerformed", ({ notification }) => {
    const url = notification.data?.url;
    if (isOwnAddress(url, globalThis.location.href)) open(url);
  });
  return () => void Promise.resolve(listening).then((one) => one.remove());
}
