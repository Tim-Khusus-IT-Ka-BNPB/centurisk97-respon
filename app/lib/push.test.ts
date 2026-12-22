import { afterEach, describe, expect, test, vi } from "vitest";
import { devicePush, type NativePush, openTappedWarnings, pushApp, pushBrowser } from "./push";

const KEY = `B${"A".repeat(86)}`;
const unsubscribe = vi.fn(async () => true);
const subscription = (keys: { p256dh: string; auth: string } | undefined) => ({
  endpoint: "https://fcm.googleapis.com/fcm/send/uji",
  toJSON: () => ({ keys }),
  unsubscribe,
});

function browserWith(options: {
  registered?: boolean;
  existing?: ReturnType<typeof subscription> | null;
  leave?: string;
}) {
  const subscribe = vi.fn(async (_options: PushSubscriptionOptionsInit) =>
    subscription({ p256dh: "p".repeat(87), auth: "a".repeat(22) }),
  );
  const registration = { pushManager: { getSubscription: async () => options.existing ?? null, subscribe } };
  vi.stubGlobal("PushManager", class {});
  vi.stubGlobal("Notification", {
    permission: options.leave ?? "default",
    requestPermission: async () => options.leave ?? "granted",
  });
  Object.defineProperty(navigator, "serviceWorker", {
    configurable: true,
    value: { getRegistration: async () => (options.registered === false ? undefined : registration) },
  });
  return { subscribe };
}

afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, "serviceWorker");
});

describe("the browser's push", () => {
  test("no service worker, or no push in this browser: not supported, and nothing is current", async () => {
    expect(await pushBrowser.supported()).toBe(false);
    expect(await pushBrowser.current()).toBeNull();
    browserWith({ registered: false });
    expect(await pushBrowser.supported()).toBe(false);
  });

  test("a phone already subscribed gives its address and keys, and stops", async () => {
    browserWith({ existing: subscription({ p256dh: "x".repeat(87), auth: "y".repeat(22) }) });
    expect(await pushBrowser.supported()).toBe(true);
    expect(pushBrowser.denied()).toBe(false);
    const current = await pushBrowser.current();
    expect(current?.phone).toEqual({
      endpoint: "https://fcm.googleapis.com/fcm/send/uji",
      keys: { p256dh: "x".repeat(87), auth: "y".repeat(22) },
    });
    await current?.stop();
    expect(unsubscribe).toHaveBeenCalled();
    browserWith({ existing: subscription(undefined) });
    expect((await pushBrowser.current())?.phone.keys).toEqual({ p256dh: "", auth: "" });
  });

  test("subscribing asks leave first, then hands the server's key as bytes", async () => {
    const { subscribe } = browserWith({});
    const made = await pushBrowser.subscribe(KEY);
    expect(made?.phone.keys.auth).toBe("a".repeat(22));
    const key = subscribe.mock.calls[0]?.[0].applicationServerKey as Uint8Array;
    expect([key.length, key[0]]).toEqual([65, 4]);
    expect(subscribe.mock.calls[0]?.[0].userVisibleOnly).toBe(true);
  });

  test("leave refused: nothing is subscribed, and the refusal is known after", async () => {
    const { subscribe } = browserWith({ leave: "denied" });
    expect(await pushBrowser.subscribe(KEY)).toBeNull();
    expect(subscribe).not.toHaveBeenCalled();
    expect(pushBrowser.denied()).toBe(true);
  });

  test("leave given but the worker gone by then: nothing is subscribed", async () => {
    browserWith({ registered: false });
    expect(await pushBrowser.subscribe(KEY)).toBeNull();
  });
});

// Capacitor's push plugin in the iOS app: the leave it answers with, and the token Apple gives on register.
function nativeWith(options: { leave?: string; asked?: string; token?: string | null }) {
  const listeners = new Map<string, (value: never) => void>();
  const removed: string[] = [];
  const plugin = {
    checkPermissions: vi.fn(async () => ({ receive: options.leave ?? "prompt" })),
    requestPermissions: vi.fn(async () => ({ receive: options.asked ?? "granted" })),
    register: vi.fn(async () => {
      const token = options.token === undefined ? "AB".repeat(32) : options.token;
      if (token === null) listeners.get("registrationError")?.(undefined as never);
      else listeners.get("registration")?.({ value: token } as never);
    }),
    unregister: vi.fn(async () => undefined),
    // As Capacitor's own bridge does: the handle itself, not a promise of it.
    addListener: vi.fn((event: string, heard: (value: never) => void) => {
      listeners.set(event, heard);
      return { remove: async () => void removed.push(event) };
    }),
  };
  return { plugin: plugin as unknown as NativePush & typeof plugin, listeners, removed };
}

const inApp = (plugin: NativePush, native = true) => ({
  Capacitor: { isNativePlatform: () => native, Plugins: { PushNotifications: plugin } },
});

describe("the iOS app's push", () => {
  test("asks for the phone's leave, then gives Apple's address with the token and no keys", async () => {
    const { plugin, removed } = nativeWith({});
    const push = pushApp(plugin);
    expect(await push.supported()).toBe(true);
    expect(push.denied()).toBe(false);
    expect(await push.current()).toBeNull();
    expect(plugin.register).not.toHaveBeenCalled();
    const subscribed = await push.subscribe(KEY);
    expect(subscribed?.phone).toEqual({
      endpoint: `https://api.push.apple.com/3/device/${"ab".repeat(32)}`,
      keys: { p256dh: "", auth: "" },
    });
    expect(removed.sort()).toEqual(["registration", "registrationError"]);
    await subscribed?.stop();
    expect(plugin.unregister).toHaveBeenCalled();
  });

  test("a phone that gave its leave before is current again, with the same token asked anew", async () => {
    const { plugin } = nativeWith({ leave: "granted" });
    expect((await pushApp(plugin).current())?.phone.endpoint).toBe(
      `https://api.push.apple.com/3/device/${"ab".repeat(32)}`,
    );
  });

  test("a refusal, or no token from Apple, subscribes nothing", async () => {
    const refused = nativeWith({ leave: "denied", asked: "denied" }).plugin;
    const push = pushApp(refused);
    await push.supported();
    expect(push.denied()).toBe(true);
    expect(await push.subscribe(KEY)).toBeNull();
    expect(push.denied()).toBe(true);
    expect(refused.register).not.toHaveBeenCalled();
    const unasked = pushApp(nativeWith({ asked: "prompt" }).plugin);
    expect(await unasked.subscribe(KEY)).toBeNull();
    expect(unasked.denied()).toBe(false);
    expect(await pushApp(nativeWith({ token: null }).plugin).subscribe(KEY)).toBeNull();
  });

  test("Apple's push only inside the app; the browser's everywhere else", () => {
    const { plugin } = nativeWith({});
    expect(devicePush(inApp(plugin))).not.toBe(pushBrowser);
    expect(devicePush(inApp(plugin, false))).toBe(pushBrowser);
    expect(devicePush({})).toBe(pushBrowser);
    expect(devicePush()).toBe(pushBrowser);
  });

  test("a tapped warning opens its own page on this site, and nothing else", async () => {
    const { plugin, listeners, removed } = nativeWith({});
    const opened: string[] = [];
    const stop = openTappedWarnings(inApp(plugin), (url) => opened.push(url));
    await vi.waitFor(() => expect(listeners.has("pushNotificationActionPerformed")).toBe(true));
    const tap = listeners.get("pushNotificationActionPerformed") as (action: unknown) => void;
    tap({ notification: { data: { url: "/info?regency=32.01" } } });
    tap({ notification: { data: { url: "//evil.test/x" } } });
    tap({ notification: { data: { url: "/\\evil.test/x" } } });
    tap({ notification: { data: { url: "/\t/evil.test/x" } } });
    tap({ notification: { data: { url: "/\n/evil.test/x" } } });
    tap({ notification: { data: { url: "https://evil.test/" } } });
    tap({ notification: { data: { url: 5 } } });
    tap({ notification: {} });
    expect(opened).toEqual(["/info?regency=32.01"]);
    stop();
    await vi.waitFor(() => expect(removed).toEqual(["pushNotificationActionPerformed"]));
    expect(openTappedWarnings({})).toBeTypeOf("function");
    openTappedWarnings({})();
  });

  test("a tap opens the page in this window", async () => {
    const { plugin, listeners } = nativeWith({});
    const assign = vi.fn();
    vi.stubGlobal("location", { assign, href: "https://respon.example.test/" });
    openTappedWarnings(inApp(plugin));
    await vi.waitFor(() => expect(listeners.has("pushNotificationActionPerformed")).toBe(true));
    (listeners.get("pushNotificationActionPerformed") as (action: unknown) => void)({
      notification: { data: { url: "/info" } },
    });
    expect(assign).toHaveBeenCalledWith("/info");
  });
});
