// An answer as the model's provider streams it: the text in pieces, then why it stopped. For the recorded model and tests.
export function streamedAnswer(
  text: string,
  { usage = {}, stop = "end_turn" }: { readonly usage?: Record<string, number>; readonly stop?: string } = {},
): string {
  const { output_tokens, ...read } = usage;
  const events = [
    { type: "message_start", message: { usage: read } },
    ...(text.match(/[\s\S]{1,40}/g) ?? []).map((piece) => ({
      type: "content_block_delta",
      index: 0,
      delta: { type: "text_delta", text: piece },
    })),
    { type: "message_delta", delta: { stop_reason: stop }, usage: { output_tokens: output_tokens ?? 0 } },
    { type: "message_stop" },
  ];
  return events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join("");
}
