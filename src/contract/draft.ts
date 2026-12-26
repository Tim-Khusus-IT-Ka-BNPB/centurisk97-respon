import { z } from "zod";
import { FLOW_STEPS, FLOWS } from "../domain/turn/steps";
import { cardSchema, summaryGroupSchema } from "./card";
import {
  copyKeySchema,
  draftStateSchema,
  hazardTypeSchema,
  paramsSchema,
  reporterRoleSchema,
  timeSchema,
} from "./common";
import { ownReportSchema } from "./tracking";

// One option picked or one box typed in on a card: its label, and what was typed there, masked and never translated.
const answerPartSchema = z.object({
  labelKey: copyKeySchema.nullable(),
  params: paramsSchema.optional(),
  typed: z.string().optional(),
});

export type AnswerPart = z.infer<typeof answerPartSchema>;

const transcriptEntrySchema = z.discriminatedUnion("speaker", [
  z.object({
    speaker: z.literal("reporter"),
    // The reporter's own words come back masked, for example "[nama pelapor]"; an answer to a card in Indonesian.
    textMasked: z.string(),
    // The same answer for a page to say in its own language; absent on typed words and on a line from before it.
    parts: z.array(answerPartSchema).optional(),
    at: timeSchema,
  }),
  // Assistant lines are copy keys with params, never sentences.
  z.object({
    speaker: z.literal("assistant"),
    cardKind: z.string().nullable(),
    copyKey: copyKeySchema,
    // The question the line asked; the history shows it in place of a guided step's progress heading.
    promptKey: copyKeySchema.nullable().optional(),
    params: paramsSchema,
    at: timeSchema,
  }),
]);

const noticeSchema = z.object({
  kind: z.enum(["lifeLine", "refusal", "limit", "danger", "resumed"]),
  copyKey: copyKeySchema,
  params: paramsSchema,
  retryAt: timeSchema.nullable(),
});

export const draftBodySchema = z.object({
  draftId: z.uuid(),
  revision: z.number().int().nonnegative(),
  state: draftStateSchema,
  card: cardSchema,
  transcript: z.array(transcriptEntrySchema),
  notices: z.array(noticeSchema),
  completePercent: z.number().int().min(0).max(100),
  // The village the draft is about, for the map beside the conversation; null before one is picked.
  villageCode: z.string().nullable(),
  // Every answer that holds a value, in the summary's order, for the list of what is noted so far.
  noted: summaryGroupSchema.shape.rows,
  keptUntil: timeSchema,
  canGoBack: z.boolean(),
  freeTextAllowed: z.boolean(),
  // When typing to Sigap opens again for a device or number its strikes kept from the chat; null when open.
  chatClosedUntil: timeSchema.nullable(),
  // The sent report this draft adds news to; null for a report of its own.
  followUpOf: z.string().nullable(),
  // Which flow the draft runs, read on every answer: an open draft can become an emergency.
  flow: z.enum(FLOWS),
  // The step the reporter is on, of their flow's steps; null for news and for an ended draft.
  step: z
    .object({ key: z.enum(FLOW_STEPS.report), n: z.number().int().positive(), total: z.number().int().positive() })
    .nullable(),
  // Echo of the request's turn key.
  turnKey: z.uuid().nullable(),
});

export type DraftBody = z.infer<typeof draftBodySchema>;

export const meResponseSchema = z.object({
  knownReporters: z.array(
    z.object({
      profileId: z.uuid(),
      name: z.string(),
      maskedNumber: z.string(),
      // Its mark for a report that waits on this phone: the same whenever this number is entered.
      sender: z.string(),
      role: reporterRoleSchema,
      lastUsedAt: timeSchema,
      openDraft: z
        .object({
          draftId: z.uuid(),
          hazardType: hazardTypeSchema.nullable(),
          lastActedAt: timeSchema,
          // The sent report it adds news to; null for a report of its own.
          followUpOf: z.string().nullable(),
          // Which flow it runs: a report, an emergency, or news for a sent report.
          kind: z.enum(FLOWS),
        })
        .nullable(),
    }),
  ),
  // "Laporan saya": the sent reports of this device's numbers, or of the session's number.
  reports: z.array(ownReportSchema),
  privacyVersion: z.number().int().positive(),
  // A main-site session, if any. It never carries the number.
  session: z.object({ kind: z.enum(["reporter", "staff"]) }).nullable(),
});

export type MeResponse = z.infer<typeof meResponseSchema>;

// The answer to a send: the ticket and when it was sent.
export const sentResponseSchema = z.object({ ticketNumber: z.string(), sentAt: timeSchema });
