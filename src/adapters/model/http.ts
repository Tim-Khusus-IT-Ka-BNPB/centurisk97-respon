import type { Logger } from "../../platform/log";
import { DECLINED, type ModelPort } from "../../ports/model";

type HttpModelSettings = {
  readonly baseUrl: string;
  readonly name: string;
  // Absent for the recorded model, a local stub of the provider.
  readonly apiKey: string | null;
};

const API_VERSION = "2023-06-01";
const MAX_TOKENS = 1024;
// The model answers at once rather than thinking first, so a turn stays inside its deadline. Sonnet
// and Opus turn thinking off with "between_tools", Haiku with "disabled"; a model that refuses its
// value answers 400, and every turn falls back to the template questions.
const noThinking = (name: string) => ({ type: name.startsWith("claude-haiku") ? "disabled" : "between_tools" });

type ProviderAnswer = {
  readonly content?: readonly { readonly type?: string; readonly text?: string }[];
  readonly stop_reason?: string;
  readonly usage?: {
    readonly input_tokens?: number;
    readonly output_tokens?: number;
    readonly cache_read_input_tokens?: number;
    readonly cache_creation_input_tokens?: number;
  };
};

// A call that gave no answer, by the error it threw: too slow, an answer that is not JSON, or no way through.
const FAILURES: Readonly<Record<string, string>> = {
  TimeoutError: "model.timeout",
  AbortError: "model.timeout",
  SyntaxError: "model.badAnswer",
};

// The provider's Messages API with a structured output. Any failure, refusal, abort or answer
// that is not JSON is null, so the turn falls back to the template question; a model that declines
// the words answers DECLINED. Each is logged: a
// refusal as an error, since only a person fixes it (an empty credit balance is named apart).
export function httpModel(
  settings: HttpModelSettings,
  fetchFn: typeof fetch = fetch,
  log: Logger | null = null,
): ModelPort {
  return {
    async extract(request, signal) {
      const headers: Record<string, string> = { "content-type": "application/json", "anthropic-version": API_VERSION };
      if (settings.apiKey !== null) headers["x-api-key"] = settings.apiKey;
      try {
        const response = await fetchFn(`${settings.baseUrl}/v1/messages`, {
          method: "POST",
          headers,
          signal,
          body: JSON.stringify({
            model: settings.name,
            max_tokens: MAX_TOKENS,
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
        const answer = (await response.json()) as ProviderAnswer;
        // Every answered call is counted, so the key's spend can be read from the logs.
        log?.info({
          event: "model.answered",
          model: settings.name,
          inputTokens: answer.usage?.input_tokens ?? 0,
          outputTokens: answer.usage?.output_tokens ?? 0,
          cacheReadTokens: answer.usage?.cache_read_input_tokens ?? 0,
          cacheWriteTokens: answer.usage?.cache_creation_input_tokens ?? 0,
        });
        const text = answer.content?.find((block) => block.type === "text")?.text;
        if (text !== undefined) return JSON.parse(text) as unknown;
        if (answer.stop_reason === "refusal") {
          log?.warn({ event: "model.declined" });
          return DECLINED;
        }
        log?.warn({ event: "model.failed", errorCode: "model.noText" });
        return null;
      } catch (error) {
        log?.warn({ event: "model.failed", errorCode: FAILURES[(error as Error).name] ?? "model.unreachable" });
        return null;
      }
    },
  };
}
