import { z } from "zod";
import { hazardTypeSchema, timeSchema } from "./common";
import { impactSchema } from "./desk";
import { eventTimeSchema } from "./tracking";

// The public feed (K59, D84 to D86). Strict objects: this is the allow-list of every value that
// may reach a public page, and a test fails on any other. No name, number, ticket, the reporter's
// own text or point, RT, RW or coordinates of the report: a place is its village, a point the
// village's centre.
export const feedEntrySchema = z.strictObject({
  // Stands for the entry; made from a report id, so it names no ticket.
  id: z.string(),
  hazardType: hazardTypeSchema,
  hazardSubtype: z.string().nullable(),
  status: z.enum(["in_handling", "closed"]),
  place: z.strictObject({
    villageName: z.string(),
    districtName: z.string(),
    regencyName: z.string(),
    provinceName: z.string(),
  }),
  centre: z.strictObject({ lat: z.number(), lon: z.number() }).nullable(),
  eventTime: eventTimeSchema.nullable(),
  sentAt: timeSchema,
  // The newest report's own figures: a cluster's are never added up (D28).
  impact: impactSchema,
  // How many people reported this one event, from two.
  reporters: z.number().int().min(2).nullable(),
  // Photos of the work an officer marked public.
  proofs: z.array(z.uuid()).max(4),
});

export const feedSchema = z.strictObject({ entries: z.array(feedEntrySchema) });

export type FeedEntry = z.infer<typeof feedEntrySchema>;
export type Feed = z.infer<typeof feedSchema>;

// The first few of them in short, for a page that only points to the feed.
export const newestSchema = z.strictObject({
  entries: z
    .array(
      feedEntrySchema.pick({
        id: true,
        hazardType: true,
        status: true,
        place: true,
        centre: true,
        eventTime: true,
        sentAt: true,
      }),
    )
    .max(3),
});

export type Newest = z.infer<typeof newestSchema>;

// The feed's Peringatan view (upstream DP-11): the regencies the three-day outlook puts at Waspada or
// above, and the volcanoes at Siaga or Awas. Null where its file is missing or broken: cannot know.
export const watchSchema = z.strictObject({
  forecast: z
    .strictObject({
      madeAt: z.string(),
      regencies: z.array(
        z.strictObject({
          regencyCode: z.string().regex(/^\d{2}\.\d{2}$/),
          regencyName: z.string(),
          provinceName: z.string(),
          level: z.union([z.literal(1), z.literal(2), z.literal(3)]),
          threats: z.array(z.string()),
          // Where it is on the nation's map (src/domain/nationProjection.ts); null for one not in the place data.
          at: z.strictObject({ x: z.number(), y: z.number() }).nullable(),
        }),
      ),
    })
    .nullable(),
  volcanoes: z
    .strictObject({
      source: z.string(),
      madeAt: z.string(),
      counts: z.tuple([z.number().int(), z.number().int(), z.number().int(), z.number().int()]),
      raised: z.array(
        z.strictObject({
          name: z.string(),
          province: z.string(),
          level: z.union([z.literal(3), z.literal(4)]),
          radiusKm: z.number().nullable(),
          report: z.string().nullable(),
          advice: z.string().nullable(),
        }),
      ),
    })
    .nullable(),
});

export type Watch = z.infer<typeof watchSchema>;
