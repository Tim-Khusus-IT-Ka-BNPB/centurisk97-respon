import { z } from "@hono/zod-openapi";
import { timeSchema } from "./common";

// A message refused as misuse, as the desk reads it: why, the reporter's masked words, when, and what
// was seen of the sender: the browser and phone it named, and roughly where its address is and on whose
// network (null when not said or not known).
const strikeSchema = z.object({
  reason: z.enum(["dataRequest", "offTopic", "steering"]),
  text: z.string(),
  at: timeSchema,
  device: z.string().nullable(),
  area: z.string().nullable(),
  network: z.string().nullable(),
});

// Who strikes count against: a device (its number typed, not proved) or a signed-in account's number.
const subjectSchema = z.enum(["device", "number"]);

export const BLOCK_LISTS = ["blocked", "flagged"] as const;
export type BlockList = (typeof BLOCK_LISTS)[number];

// One page of one list: the devices and accounts kept from Sigap's chat now, or those with strikes this
// week that no block holds, each with its latest strikes (newest first) and how many there were; numbers
// masked. The other list is empty; both lists are counted.
export const deskBlocksSchema = z.object({
  list: z.enum(BLOCK_LISTS),
  counts: z.object({ blocked: z.number().int().nonnegative(), flagged: z.number().int().nonnegative() }),
  page: z.number().int().positive(),
  pageCount: z.number().int().nonnegative(),
  blocks: z.array(
    z.object({
      id: z.string(),
      subject: subjectSchema,
      number: z.string().nullable(),
      endsAt: timeSchema,
      // The officer who blocked it; null for a block its strikes made.
      blockedBy: z.string().nullable(),
      total: z.number().int().nonnegative(),
      strikes: z.array(strikeSchema),
    }),
  ),
  flagged: z.array(
    z.object({
      subject: subjectSchema,
      key: z.string(),
      number: z.string().nullable(),
      total: z.number().int().positive(),
      strikes: z.array(strikeSchema),
    }),
  ),
});

export type DeskBlocks = z.infer<typeof deskBlocksSchema>;

export const blockActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("lift"), id: z.string().min(1).max(64) }),
  z.object({ action: z.literal("block"), subject: subjectSchema, key: z.string().min(1).max(128) }),
]);

export type BlockAction = z.infer<typeof blockActionSchema>;
