import { stripJpeg, withExifOf } from "../../src/domain/jpeg";
import { PHOTO } from "../../src/domain/photoChecks";

// What the phone itself can give: its position, and a camera photo made small enough to send.
// Script only; the forms work without either.

export type Position = {
  readonly lat: number;
  readonly lon: number;
  readonly accuracy: number;
  readonly readAt: number;
};

export type PositionResult =
  | { readonly kind: "read"; readonly position: Position }
  | { readonly kind: "denied" | "unavailable" | "timeout" | "unsupported" };

// The site was refused (1), the phone could not read a place, as when its location is off (2), or it
// took too long (3): three different fixes for the reporter (upstream engine tweaks).
const failureOf = (error: unknown): "denied" | "unavailable" | "timeout" => {
  const code = (error as GeolocationPositionError).code;
  return code === 1 ? "denied" : code === 3 ? "timeout" : "unavailable";
};

type Geolocation = Pick<globalThis.Geolocation, "getCurrentPosition">;

type NativePosition = { readonly coords: GeolocationCoordinates; readonly timestamp: number };
type NativeGeolocation = { getCurrentPosition(options: PositionOptions): Promise<NativePosition> };
type Shell = { Capacitor?: { isNativePlatform(): boolean; Plugins: { Geolocation?: NativeGeolocation } } };

// Capacitor's location plugin errors (OS-PLUG-GLOC-*) as the page's own three failures.
const REFUSED = new Set(["OS-PLUG-GLOC-0003", "OS-PLUG-GLOC-0008"]);
const TOO_LONG = "OS-PLUG-GLOC-0010";

export const nativeGeolocation = (plugin: NativeGeolocation): Geolocation => ({
  getCurrentPosition(found, failed, options) {
    plugin.getCurrentPosition(options ?? {}).then(
      (position) => found(position as GeolocationPosition),
      (error: { readonly code?: string }) => {
        const code = REFUSED.has(error.code ?? "") ? 1 : error.code === TOO_LONG ? 3 : 2;
        failed?.({ code } as GeolocationPositionError);
      },
    );
  },
});

// The iOS app: respon in Capacitor's web view. Script only, as the bridge is.
export const inIosApp = (scope: { Capacitor?: { isNativePlatform(): boolean } } = globalThis as never) =>
  scope.Capacitor?.isNativePlatform() === true;

// In the iOS app the phone reads the place itself, so the reporter is asked once, by the phone, and not again by
// the page each time the app opens.
export function deviceGeolocation(
  scope: Shell & { navigator?: Navigator } = globalThis as never,
): Geolocation | undefined {
  const plugin = scope.Capacitor?.Plugins.Geolocation;
  return plugin && scope.Capacitor?.isNativePlatform() ? nativeGeolocation(plugin) : scope.navigator?.geolocation;
}

const once = (geo: Geolocation, options: PositionOptions) =>
  new Promise<GeolocationPosition>((resolve, reject) => geo.getCurrentPosition(resolve, reject, options));

const positionOf = (found: GeolocationPosition): Position => ({
  lat: found.coords.latitude,
  lon: found.coords.longitude,
  accuracy: found.coords.accuracy,
  readAt: found.timestamp,
});

// Upstream's reading: a fresh precise fix first; on anything but a refusal, once more with a
// rough fix up to 5 minutes old.
export async function readPosition(geo: Geolocation | undefined = deviceGeolocation()): Promise<PositionResult> {
  if (!geo) return { kind: "unsupported" };
  try {
    return {
      kind: "read",
      position: positionOf(await once(geo, { enableHighAccuracy: true, maximumAge: 0, timeout: 12_000 })),
    };
  } catch (error) {
    if ((error as GeolocationPositionError).code === 1) return { kind: "denied" };
  }
  try {
    return {
      kind: "read",
      position: positionOf(await once(geo, { enableHighAccuracy: false, maximumAge: 300_000, timeout: 15_000 })),
    };
  } catch (error) {
    return { kind: failureOf(error) };
  }
}

// The fix sent with a photo: precise and fresh, or none.
export async function photoFix(geo: Geolocation | undefined = deviceGeolocation()): Promise<Position | null> {
  if (!geo) return null;
  try {
    // A fresh fix is read now. WebKit's own timestamp is not always on the page's clock, and the
    // server compares the time with its own.
    const found = positionOf(await once(geo, { enableHighAccuracy: true, maximumAge: 0, timeout: 20_000 }));
    return { ...found, readAt: Date.now() };
  } catch {
    return null;
  }
}

const LONG_SIDE = 1280;
const QUALITIES = [0.72, 0.55, 0.4];

// A file the camera wrote more than 5 minutes ago is not a new photo (K75). The server checks the
// photo's own time; only the file's time is the page's to check.
export const isRecentFile = (file: File, nowMs: number) => nowMs - file.lastModified <= PHOTO.freshMs;

export type Shrink = (file: File) => Promise<Blob | null>;

// Upstream's shrink: the long side at most 1280 px, then the first quality under the size limit.
// A browser without these draws nothing, and the original is sent if it may be.
const canvasShrink: Shrink = async (file) => {
  if (typeof createImageBitmap !== "function" || typeof OffscreenCanvas !== "function") return null;
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" }).catch(() => null);
  if (!bitmap) return null;
  const scale = Math.min(1, LONG_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = new OffscreenCanvas(Math.round(bitmap.width * scale), Math.round(bitmap.height * scale));
  canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  for (const quality of QUALITIES) {
    const blob = await canvas.convertToBlob({ type: "image/jpeg", quality });
    if (blob.size <= PHOTO.maxBytes) return blob;
  }
  return null;
};

// Whether the browser can show the file as a picture; one that cannot be asked says yes.
async function shows(file: File): Promise<boolean> {
  const image = new Image();
  if (typeof image.decode !== "function") return true;
  image.src = URL.createObjectURL(file);
  return image
    .decode()
    .then(
      () => true,
      () => false,
    )
    .finally(() => URL.revokeObjectURL(image.src));
}

// The photo to send: the shrunk copy carrying the original's EXIF block, or the original when it
// is already a JPEG under the limit and cannot be redrawn; null when neither works, or the file is a broken one. One cut
// off in the middle still shows in part, so it must be whole too, by the service's own rule.
export async function preparePhoto(file: File, shrink: Shrink = canvasShrink): Promise<Uint8Array | null> {
  const original = new Uint8Array(await file.arrayBuffer());
  const shrunk = await shrink(file);
  if (shrunk) return withExifOf(original, new Uint8Array(await shrunk.arrayBuffer()));
  if (file.type !== "image/jpeg" || original.length > PHOTO.maxBytes || stripJpeg(original) === null) return null;
  return (await shows(file)) ? original : null;
}
