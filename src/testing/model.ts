import { api } from "../api/app";
import type { DraftBody } from "../contract/draft";
import { messageOf } from "../domain/modelMessage";
import type { ModelRequest } from "../domain/modelRequest";
import { PRIVACY } from "../domain/privacy";
import type { ModelPort } from "../ports/model";
import { resetBreaker } from "../services/modelCall";
import { browser, freshNumber, manualClock, query, testBindings } from "./api";
import { turn } from "./walk";

// A recorded model: replies by masked message, counts its calls and keeps what it was given.
export function recorded(replies: Record<string, unknown>, delayMs = 0) {
  const inputs: ModelRequest[] = [];
  const port: ModelPort = {
    extract: (request, signal) => {
      inputs.push(request);
      const reply = replies[messageOf(request.user) as string] ?? null;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => resolve(reply), delayMs);
        signal.addEventListener("abort", () => {
          clearTimeout(timer);
          reject(signal.reason);
        });
      });
    },
  };
  return { port, inputs };
}

export function world(
  model: ModelPort,
  settings: Record<string, string> = {
    MODEL_MODE: "recorded",
    MODEL_BASE_URL: "http://localhost:8790",
    MODEL_NAME: "recorded",
  },
) {
  // A minute no other run has used, so the per-number counters start empty.
  const clock = manualClock(Date.UTC(2070, 0, 1) + Math.floor(Math.random() * 1e11));
  // The model breaker is kept in the process: each world starts with it closed, whatever came before.
  resetBreaker();
  const { bindings } = testBindings(settings, { clock, model });
  return { clock, fetchApi: (request: Request) => api.app.fetch(request, bindings) };
}

export async function start(w: ReturnType<typeof world>, number = freshNumber().typed, phone = browser(w.fetchApi)) {
  const answer = await phone.call("POST", "/consent", {
    role: "citizen",
    name: "Uji Satu",
    number,
    privacyVersion: PRIVACY.version,
    agree: true,
  });
  return { phone, draft: answer.draft };
}

export const say = (phone: ReturnType<typeof browser>, draft: DraftBody, text: string) =>
  phone.call("POST", `/drafts/${draft.draftId}/turns`, turn(draft, { kind: "freeText", text }));

export async function storedStates(draftId: string) {
  const [row] = await query<{
    fields: { states: Record<string, unknown> };
    model_calls: number;
    off_topic_count: number;
    templates_only: number;
  }>`
    select fields, model_calls, off_topic_count, templates_only from report_draft where id = ${draftId}`;
  return row as NonNullable<typeof row>;
}
