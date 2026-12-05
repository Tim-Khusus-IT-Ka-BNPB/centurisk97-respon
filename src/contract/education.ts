import { z } from "zod";
import { LANGUAGES, type LanguageId } from "../copy/languages";
import { TOPIC_KINDS, TOPIC_LISTS } from "../domain/education";
import { hazardTypeSchema } from "./common";

const languageSchema = z.enum(LANGUAGES.map(([id]) => id) as [LanguageId, ...LanguageId[]]);

// The language the topics are asked in; Indonesian when none is named.
export const educationQuerySchema = z.object({ language: languageSchema.default("id") });

const listSchema = z.object({ kind: z.enum(TOPIC_LISTS), items: z.array(z.string()) });

const topicSchema = z.object({
  id: z.string(),
  // The version of the topic's Indonesian text: what a translation of it is tied to.
  hash: z.string(),
  kind: z.enum(TOPIC_KINDS),
  // The app's hazard type of a hazard topic it knows; null for any other topic.
  hazardType: hazardTypeSchema.nullable(),
  // The language this topic's text is in: the one asked for where a translation of this text
  // exists, else Indonesian.
  language: languageSchema,
  title: z.string(),
  summary: z.string(),
  // A list with no line is left out. A line with no checked translation stays Indonesian, and its
  // place in the list is named.
  lists: z.array(listSchema.extend({ untranslated: z.array(z.number().int().nonnegative()) })),
  // Never translated. A source that cannot be linked over https has no address.
  sources: z.array(
    z.object({ organisation: z.string(), title: z.string(), url: z.url().nullable(), pdf: z.boolean() }),
  ),
  // The Indonesian text of a topic shown in another language; null when it is shown in Indonesian.
  original: z.object({ title: z.string(), summary: z.string(), lists: z.array(listSchema) }).nullable(),
});

// The preparedness topics as the pages draw them (K28). Content, not copy: it comes from the
// imported file and changes with it.
export const educationSchema = z.object({
  dataDate: z.iso.date(),
  // The version of everything shown: it changes when any shown line does.
  version: z.string(),
  // The file carries its remark: the text awaits review.
  awaitingReview: z.boolean(),
  language: languageSchema,
  topics: z.array(topicSchema),
});

export type Education = z.infer<typeof educationSchema>;
