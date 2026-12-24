import { z } from "zod";
import { contactSchema } from "./tracking";

// 0 Normal, 1 Waspada, 2 Siaga, 3 Awas: upstream's levels, never recomputed.
const levelSchema = z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]);
const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

// A regency's three days from upstream's outlook (K87). Labels and advice are upstream's content.
export const outlookSchema = z.strictObject({
  regencyName: z.string(),
  provinceName: z.string(),
  // The width of the regency's own map (/map/regency.svg) by its height; null where it has none.
  mapRatio: z.number().positive().nullable(),
  madeAt: z.string(),
  days: z.array(
    z.strictObject({
      date: dateSchema,
      rainMm: z.number().int().nonnegative().nullable(),
      rainLevel: levelSchema.nullable(),
      threats: z.array(z.strictObject({ code: z.string(), label: z.string(), level: levelSchema })),
    }),
  ),
  advice: z.array(z.strictObject({ date: dateSchema, text: z.string() })),
  contact: contactSchema,
});

export type OutlookView = z.infer<typeof outlookSchema>;

// The nation's map of the same outlook, from today on: how many regencies stand at each level, and the few it names, on
// its sheet of 2350 by 900 (src/domain/nationProjection.ts).
export const nationSchema = z.strictObject({
  madeAt: z.string(),
  // Names its picture: another with each outlook, and each day of one.
  version: z.string(),
  counts: z.strictObject({
    awas: z.number().int().nonnegative(),
    siaga: z.number().int().nonnegative(),
    waspada: z.number().int().nonnegative(),
  }),
  marks: z
    .array(
      z.strictObject({
        code: z.string().regex(/^\d{2}\.\d{2}$/),
        name: z.string(),
        level: z.union([z.literal(2), z.literal(3)]),
        // The first threats at that level.
        threats: z.array(z.string()).max(2),
        x: z.number(),
        y: z.number(),
        // Where the line from the regency ends: the corner of its words nearest to it, which run from there to this
        // side, up or down. Null where no open sea has room for them: they stand below the map.
        label: z
          .strictObject({
            x: z.number(),
            y: z.number(),
            side: z.enum(["left", "right"]),
            up: z.boolean(),
          })
          .nullable(),
      }),
    )
    .max(3),
  // One more at Siaga or Awas that the marks leave out, by its own map: absent where there is none.
  also: z
    .strictObject({
      code: z.string().regex(/^\d{2}\.\d{2}$/),
      name: z.string(),
      level: z.union([z.literal(2), z.literal(3)]),
      threats: z.array(z.string()).max(2),
      // As mapRatio in outlookSchema.
      ratio: z.number().positive(),
    })
    .optional(),
});

export type Nation = z.infer<typeof nationSchema>;
