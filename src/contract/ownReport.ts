import { z } from "zod";
import { FLOWS } from "../domain/turn/steps";
import { valueChangeSchema } from "./card";
import { timeSchema } from "./common";
import { ticketStatusSchema, trackingSchema } from "./tracking";

// A version of a report: when it was made, by whom, the values that say something else than in
// the version before, and the photos and videos news brought with it. A value never reached is null.
export const reportVersionSchema = z.object({
  version: z.number().int().positive(),
  at: timeSchema,
  madeBy: z.enum(["reporter", "officer"]),
  changes: z.array(valueChangeSchema),
  photos: z.number().int(),
  videos: z.number().int(),
});

// What staff did that the reporter is told. An officer is never named.
const newsItemSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("status"),
    at: timeSchema,
    isNew: z.boolean(),
    status: ticketStatusSchema,
    // Why the report was set aside, in the officer's words for the reporter.
    reason: z.string().nullable(),
  }),
  // An officer looks at the report before it is in their list, or took it in.
  z.object({
    kind: z.literal("doubt"),
    at: timeSchema,
    isNew: z.boolean(),
    step: z.enum(["waiting", "accepted"]),
  }),
  z.object({ kind: z.literal("reply"), at: timeSchema, isNew: z.boolean(), text: z.string() }),
  z.object({ kind: z.literal("actions"), at: timeSchema, isNew: z.boolean(), actions: z.array(z.string()) }),
  z.object({
    kind: z.literal("correction"),
    at: timeSchema,
    isNew: z.boolean(),
    version: z.number().int(),
    changes: z.array(valueChangeSchema),
  }),
]);

export type NewsItem = z.infer<typeof newsItemSchema>;

export type ReportVersion = z.infer<typeof reportVersionSchema>;

// A report on the phone or session that sent it: what its tracking link shows, the link itself,
// and what only its reporter is given.
export const ownReportDetailSchema = z.object({
  tracking: trackingSchema,
  trackingToken: z.string(),
  // Newest first.
  versions: z.array(reportVersionSchema),
  // The newest first. Stopped, nothing is marked new; what was written stays readable.
  news: z.object({ stopped: z.boolean(), items: z.array(newsItemSchema) }),
  // The report's own number, masked as on Laporan saya; null once that number left the device.
  maskedNumber: z.string().nullable(),
  // Whether news is still taken, until when, or why not. While open: the live open draft of the report's
  // own number, the only one that can block news, or null.
  followUp: z.discriminatedUnion("state", [
    z.object({
      state: z.literal("open"),
      until: timeSchema,
      openDraft: z
        .object({ draftId: z.uuid(), kind: z.enum(FLOWS), followUpOf: z.string().nullable(), lastActedAt: timeSchema })
        .nullable(),
    }),
    z.object({ state: z.literal("closed"), reason: z.enum(["tooLate", "ended", "tooMany"]) }),
  ]),
});

export type OwnReportDetail = z.infer<typeof ownReportDetailSchema>;

export const followUpSchema = z.object({ draftId: z.uuid() });
