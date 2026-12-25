import type { ErrorEnvelope } from "../../src/contract/errors";

// Every call a page makes from the browser goes through here. Pages that load with the server read
// through the context's api instead. The bodies are the API's own contract types, served by the
// same deploy, so they are not parsed a second time on the reporter's phone.
export type Answer<T> =
  | { readonly kind: "ok"; readonly body: T }
  | {
      readonly kind: "refused";
      readonly status: number;
      readonly envelope: ErrorEnvelope;
      // How long the service asks to wait before another try; 0 when it does not say.
      readonly retryAfterMs: number;
    }
  // No connection, or an answer that is not the API's.
  | { readonly kind: "unreachable" };

const BASE = "/api";
const JSON_HEADERS = { "content-type": "application/json", "x-respon-client": "1" };

async function answerOf<T>(
  path: string,
  init: RequestInit,
  read: (response: Response) => Promise<T>,
): Promise<Answer<T>> {
  try {
    const response = await fetch(`${BASE}${path}`, init);
    if (response.ok) return { kind: "ok", body: await read(response) };
    const envelope = (await response.json()) as ErrorEnvelope;
    // Something between the phone and the service may answer in JSON of its own; one with no error at all is thrown out
    // by this read.
    if (typeof envelope.error.code !== "string" || !Array.isArray(envelope.fields)) return { kind: "unreachable" };
    return {
      kind: "refused",
      status: response.status,
      envelope,
      retryAfterMs: Number(response.headers.get("retry-after")) * 1000 || 0,
    };
  } catch {
    return { kind: "unreachable" };
  }
}

const posted = (body: unknown): RequestInit => ({ method: "POST", headers: JSON_HEADERS, body: JSON.stringify(body) });
const json = <T>(response: Response) => response.json() as Promise<T>;

export const getJson = <T>(path: string) => answerOf<T>(path, {}, json<T>);

// A read whose answer alone counts: the service's health is the bare word "ok", no JSON.
export const getOnly = (path: string) => answerOf<null>(path, {}, async () => null);

export const postJson = <T>(path: string, body: unknown) => answerOf<T>(path, posted(body), json<T>);

// A file kept behind a body, such as a photo of the work behind the tracking link's secret.
export const postForFile = (path: string, body: unknown) =>
  answerOf<Blob>(path, posted(body), (response) => response.blob());

export const putJson = <T>(path: string, body: unknown) =>
  answerOf<T>(path, { ...posted(body), method: "PUT" }, json<T>);

// A post answered with no body.
export const postOnly = (path: string, body: unknown) => answerOf<null>(path, posted(body), async () => null);

// A form with a file, such as a photo kept on the phone.
export const postForm = <T>(path: string, form: FormData) =>
  answerOf<T>(path, { method: "POST", headers: { "x-respon-client": "1" }, body: form }, json<T>);

// A part of a file as the request's whole body.
export const putBytes = <T>(path: string, bytes: Blob, signal: AbortSignal) =>
  answerOf<T>(path, { method: "PUT", headers: { "x-respon-client": "1" }, body: bytes, signal }, json<T>);

export const deleteJson = <T>(path: string) =>
  answerOf<T>(path, { method: "DELETE", headers: { "x-respon-client": "1" } }, json<T>);
