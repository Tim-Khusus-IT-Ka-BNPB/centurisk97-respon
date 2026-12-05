// What the two translation tools share: the languages as the model is told them, the model and its
// key from .env, and one call that answers with the keys it was given.
import { readFileSync } from "node:fs";

export const NAMES: Readonly<Record<string, string>> = {
  en: "English (plain, for visitors and foreign residents in Indonesia)",
  jv: "Javanese (ngoko alus, polite)",
  su: "Sundanese (lemes, polite)",
  mad: "Madurese",
  ban: "Balinese (polite register)",
  sas: "Sasak",
  min: "Minangkabau",
  bbc: "Batak Toba",
  btx: "Batak Karo",
  btm: "Batak Mandailing",
  bts: "Batak Simalungun",
  nia: "Nias",
  ace: "Acehnese",
  msa: "Malay as spoken in Sumatra and Riau",
  ljp: "Lampung",
  bjn: "Banjarese",
  nij: "Ngaju Dayak",
  bug: "Buginese",
  mak: "Makassarese",
  sda: "Toraja-Sa'dan",
  gor: "Gorontalo",
  abs: "Ambonese Malay",
  pmy: "Papuan Malay",
};

export type Model = { readonly apiKey: string; readonly name: string };

// The model and its key as .env names them. With no key the tool stops: nothing can be translated.
export function modelFromEnv(): Model {
  const settings = Object.fromEntries(
    readFileSync(".env", "utf8")
      .split("\n")
      .flatMap((line) =>
        /^[A-Z_]+=/.test(line) ? [[line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]] : [],
      ),
  );
  const apiKey = settings.MODEL_API_KEY ?? "";
  if (apiKey === "") {
    process.stderr.write("No MODEL_API_KEY in .env\n");
    process.exit(1);
  }
  return { apiKey, name: settings.MODEL_NAME || "claude-sonnet-5-5" };
}

// The lines as the model translated them, under their own keys; the HTTP status when it did not answer.
export async function ask(
  model: Model,
  system: string,
  lines: Readonly<Record<string, string>>,
  note = "",
): Promise<Record<string, string> | number> {
  const keys = Object.keys(lines);
  const response = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "content-type": "application/json", "anthropic-version": "2023-06-01", "x-api-key": model.apiKey },
    body: JSON.stringify({
      model: model.name,
      max_tokens: 16000,
      system,
      messages: [{ role: "user", content: `${JSON.stringify(lines)}${note}` }],
      output_config: {
        format: {
          type: "json_schema",
          schema: {
            type: "object",
            properties: Object.fromEntries(keys.map((key) => [key, { type: "string" }])),
            required: keys,
            additionalProperties: false,
          },
        },
      },
    }),
  });
  if (!response.ok) return response.status;
  const answer = (await response.json()) as { content?: { type: string; text?: string }[] };
  const text = answer.content?.find((block) => block.type === "text")?.text ?? "{}";
  return JSON.parse(text) as Record<string, string>;
}
