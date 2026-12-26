import type { ModelRequest } from "../domain/modelRequest";

// The model only extracts values. It answers the structured schema, or null when it has nothing
// usable; the caller checks every value against the reporter's own words. An answer that was stopped before its end holds
// what was whole by then, and cut: true.
// The model would not answer the words at all (it declined them), as apart from a model that could
// not be reached: a reading of no report, not of a lost one.
export const DECLINED = { declined: true } as const;

export type ModelPort = {
  extract(request: ModelRequest, signal: AbortSignal): Promise<unknown>;
};
