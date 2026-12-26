import type { Logger } from "../../platform/log";
import { DECLINED, type ModelPort } from "../../ports/model";
import { wholeSoFar } from "./cut";

type HttpModelSettings = {
  readonly baseUrl: string;
  readonly name: string;
  // Absent for the recorded model, a local stub of the provider.
  readonly apiKey: string | null;
};

const API_VERSION = "2023-06-01";
// Twice what the longest part of a story took when measured: the time runs out first.
const MAX_TOKENS = 2048;
// The model answers at once rather than thinking first, so a turn stays inside its deadline. Sonnet
// and Opus turn thinking off with "between_tools", Haiku with "disabled"; a model that refuses its
// value answers 400, and every turn falls back to the template questions.
const noThinking = (name: string) => ({ type: name.startsWith("claude-haiku") ? "disabled" : "between_tools" });

type Usage = {
  readonly input_tokens?: number;
  readonly output_tokens?: number;
  readonly cache_read_input_tokens?: number;
  readonly cache_creation_input_tokens?: number;
};
type ProviderEvent = {
  readonly type?: string;
  readonly message?: { readonly usage?: Usage };
  readonly delta?: { readonly text?: string; readonly stop_reason?: string };
  readonly usage?: Usage;
};
// What has come of an answer so far.
type Coming = { text: string; usage: Usage | null; stop: string | undefined };

// A call that was stopped, by the error it threw: too slow, or no way through.
const FAILURES: Readonly<Record<string, string>> = { TimeoutError: "model.timeout", AbortError: "model.timeout" };

// The answer is read as it is written, event by event, so one that is stopped leaves what it had.
async function read(body: ReadableStream<Uint8Array>, coming: Coming): Promise<void> {
  const decoder = new TextDecoder();
  const reader = body.getReader();
  let rest = "";
  for (let part = await reader.read(); !part.done; part = await reader.read()) {
    const lines = (rest + decoder.decode(part.value, { stream: true })).split("\n");
    rest = lines.pop() as string;
    for (const line of lines) {
      if (!line.startsWith("data:")) continue;
      const event = JSON.parse(line.slice(5)) as ProviderEvent;
      // The provider gave up in the middle.
      if (event.type === "error") throw new Error("stopped");
      const usage = event.message?.usage ?? event.usage;
      if (usage) coming.usage = { ...coming.usage, ...usage };
      coming.text += event.delta?.text ?? "";
      coming.stop = event.delta?.stop_reason ?? coming.stop;
    }
  }
}

function parsed(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

// The provider's Messages API with a structured output, streamed. An answer that is cut, by its time, its length or
// the line, is used as far as it is whole. Any other failure or refusal, or an answer that is not JSON, is null, so the
// turn falls back to the template question; a model that declines the words answers DECLINED. Each is logged: a refusal
// as an error, since only a person fixes it (an empty credit balance is named apart).
export function httpModel(
  settings: HttpModelSettings,
  fetchFn: typeof fetch = fetch,
  log: Logger | null = null,
): ModelPort {
  return {
    async extract(request, signal) {
      const headers: Record<string, string> = { "content-type": "application/json", "anthropic-version": API_VERSION };
      if (settings.apiKey !== null) headers["x-api-key"] = settings.apiKey;
      const coming: Coming = { text: "", usage: null, stop: undefined };
      let failure: string | null = null;
      try {
        const response = await fetchFn(`${settings.baseUrl}/v1/messages`, {
          method: "POST",
          headers,
          signal,
          body: JSON.stringify({
            model: settings.name,
            max_tokens: MAX_TOKENS,
            stream: true,
            thinking: noThinking(settings.name),
            // The instructions never change between turns: cached for an hour, a turn reads only its message.
            system: [{ type: "text", text: request.system, cache_control: { type: "ephemeral", ttl: "1h" } }],
            messages: [{ role: "user", content: request.user }],
            output_config: { format: { type: "json_schema", schema: request.schema } },
          }),
        });
        if (!response.ok) {
          const credit = /credit balance/i.test(await response.text());
          log?.error({
            event: "model.refused",
            status: response.status,
            errorCode: credit ? "model.noCredit" : "model.refused",
          });
          return null;
        }
        await read(response.body as ReadableStream<Uint8Array>, coming);
      } catch (error) {
        failure = FAILURES[(error as Error).name] ?? "model.unreachable";
      }
      const { text, usage, stop } = coming;
      // Every answered call is counted, so the key's spend can be read from the logs. One stopped by its time never
      // says how much it wrote: its letters are in model.cut.
      if (usage)
        log?.info({
          event: "model.answered",
          model: settings.name,
          inputTokens: usage.input_tokens ?? 0,
          outputTokens: usage.output_tokens ?? 0,
          cacheReadTokens: usage.cache_read_input_tokens ?? 0,
          cacheWriteTokens: usage.cache_creation_input_tokens ?? 0,
        });
      const whole = parsed(text);
      if (whole !== null) return whole;
      const kept = parsed(wholeSoFar(text));
      if (kept !== null) {
        const why = failure ?? (stop === "refusal" ? "model.declined" : "model.tooLong");
        log?.warn({ event: "model.cut", errorCode: why, count: text.length });
        return { ...kept, cut: true };
      }
      if (stop === "refusal") {
        log?.warn({ event: "model.declined" });
        return DECLINED;
      }
      log?.warn({ event: "model.failed", errorCode: failure ?? (text === "" ? "model.noText" : "model.badAnswer") });
      return null;
    },
  };
}
