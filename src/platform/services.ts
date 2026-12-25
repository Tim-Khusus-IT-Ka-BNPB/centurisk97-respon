import { edgeCache } from "../adapters/cache/edgeCache";
import { authIdentity } from "../adapters/identity/auth";
import { DEVICE_COOKIE, seededIdentity } from "../adapters/identity/seeded";
import { httpModel } from "../adapters/model/http";
import { modelOff } from "../adapters/model/off";
import { oidcSignIn } from "../adapters/oidc/client";
import { MEMORY_S3, memoryBucket } from "../adapters/s3/memoryBucket";
import { s3PhotoStore } from "../adapters/s3/store";
import { httpSignals, signalsOff } from "../adapters/signals/http";
import type { Clock } from "../ports/clock";
import type { DeskEvents } from "../ports/deskEvents";
import type { EdgeCache } from "../ports/edgeCache";
import type { ModelPort } from "../ports/model";
import type { PhotoStore } from "../ports/photoStore";
import type { ServiceBindings } from "../services/bindings";
import { ownCookieName } from "./cookies";
import type { Database } from "./database";
import { deskHub } from "./deskHub";
import type { Logger } from "./log";
import type { Settings } from "./settings";

function modelFor(settings: Settings, log: Logger): ModelPort {
  const model = settings.model;
  if (model.mode === "off") return modelOff;
  const apiKey = model.mode === "live" ? model.apiKey : null;
  return httpModel({ baseUrl: model.baseUrl, name: model.name, apiKey }, fetch, log);
}

// The villages whose land is kept drawn: about 5 MB.
const LANDS_KEPT_MOST = 200;
// Every regency there is, and those of a place data set just replaced: about 16 MB.
const REGENCIES_KEPT_MOST = 600;

// The ports a request uses, chosen by the settings.
// The file store the settings name: S3, or, on one's own machine and in tests, a bucket in memory.
export const photoStoreOf = (settings: Settings): PhotoStore =>
  settings.s3 === null ? s3PhotoStore(MEMORY_S3, memoryBucket().fetcher) : s3PhotoStore(settings.s3);

export function createServices(
  settings: Settings,
  log: Logger,
  db: Database,
  photos: PhotoStore,
  clock: Clock,
  // How auth is reached; tests hand in their own.
  fetcher: typeof fetch = fetch,
  deskEvents: DeskEvents = deskHub().events,
  // What is kept a short while: the server's, shared by its addresses, so it can forget what another process says.
  edge: EdgeCache = edgeCache(clock),
): ServiceBindings {
  const secure = settings.appOrigin.startsWith("https://");
  const signIn = settings.auth === null ? null : oidcSignIn(settings.auth, fetcher);
  const identity =
    signIn === null
      ? seededIdentity(db, clock)
      : authIdentity(db, clock, secure, signIn, ownCookieName(DEVICE_COOKIE, settings.appOrigin));
  return {
    settings,
    log,
    db,
    clock,
    identity,
    signIn,
    model: modelFor(settings, log),
    signals: settings.signals === null ? signalsOff : httpSignals(settings.signals, log),
    photos,
    edge,
    lands: edgeCache(clock, LANDS_KEPT_MOST),
    regencies: edgeCache(clock, REGENCIES_KEPT_MOST),
    deskEvents,
  };
}
