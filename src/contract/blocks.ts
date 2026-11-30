import { z } from "@hono/zod-openapi";
import { timeSchema } from "./common";

// A message refused as misuse, as the desk reads it: why, the reporter's masked words, and when.
const strikeSchema = z.object({
  reason: z.enum(["dataRequest", "offTopic", "steering"]),
  text: z.string(),
  at: timeSchema,
});

// The devices and numbers kept from Sigap's chat now, and the numbers with strikes this week that no
// block holds; numbers masked.
export const deskBlocksSchema = z.object({
  blocks: z.array(
    z.object({
      id: z.string(),
      subject: z.enum(["device", "number"]),
      number: z.string().nullable(),
      endsAt: timeSchema,
      // The officer who blocked it; null for a block its strikes made.
      blockedBy: z.string().nullable(),
      strikes: z.array(strikeSchema),
    }),
  ),
  flagged: z.array(z.object({ numberKey: z.string(), number: z.string().nullable(), strikes: z.array(strikeSchema) })),
});

export type DeskBlocks = z.infer<typeof deskBlocksSchema>;

export const blockActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("lift"), id: z.string().min(1).max(64) }),
  z.object({ action: z.literal("blockNumber"), numberKey: z.string().min(1).max(128) }),
]);

export type BlockAction = z.infer<typeof blockActionSchema>;
