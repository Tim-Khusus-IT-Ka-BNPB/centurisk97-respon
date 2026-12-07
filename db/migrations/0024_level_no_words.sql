-- A report whose sender typed nothing, only tapped, says so instead of "not read yet" (src/domain/level.ts,
-- noWords). Which is which goes by the rule the backing job reads by (WROTE in src/adapters/postgres/backing.ts).
-- The level and its order are unchanged: neither reason weighs for or against a report.
UPDATE "ticket" t SET "level_reasons" = jsonb_set(t."level_reasons", '{missing}', (
    SELECT jsonb_agg(CASE WHEN one = '"noReading"'::jsonb THEN '"noWords"'::jsonb ELSE one END)
    FROM jsonb_array_elements(t."level_reasons" -> 'missing') one))
  FROM "report" r
  WHERE r."id" = t."report_id" AND t."level_reasons" -> 'missing' ? 'noReading'
    AND NOT EXISTS (
      SELECT 1 FROM "draft_message" m WHERE m."draft_id" = r."draft_id" AND m."speaker" = 'reporter'
        AND m."text_language" IS NOT NULL
        AND (NOT EXISTS (
            SELECT 1 FROM "draft_message" n WHERE n."draft_id" = m."draft_id"
              AND n."seq" BETWEEN m."seq" + 1 AND m."seq" + 2
              AND n."copy_key" IN ('refusal.offTopic', 'refusal.dataRequest'))
          OR (EXISTS (
              SELECT 1 FROM "draft_message" n WHERE n."draft_id" = m."draft_id"
                AND n."seq" BETWEEN m."seq" + 1 AND m."seq" + 2 AND n."copy_key" = 'refusal.offTopic')
            AND NOT (r."emergency" IS NOT NULL OR coalesce((
              SELECT f."fields" #>> '{chronology,state}' = 'value'
                AND jsonb_typeof(f."fields" #> '{chronology,value,note}') IS DISTINCT FROM 'null'
              FROM "report_version" f WHERE f."report_id" = r."id" AND f."version" = 1), false)))));
