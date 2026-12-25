-- One other phone no longer confirms a report: it takes two, and as many numbers as phones (src/domain/level.ts). A
-- report of the last three days is looked at again by the job; the older ones confirmed so get their level here once,
-- from the reasons kept.
UPDATE "ticket" t SET
    "level" = CASE WHEN t."level" <> 'terkonfirmasi' OR t."level_reasons" -> 'supports' ?| ARRAY['freshPhoto', 'dataSeen']
        THEN t."level"
      WHEN t."level_reasons" -> 'against' ?| ARRAY['placeDoubted', 'invalidBefore', 'struck'] THEN 'diragukan'
      ELSE 'belumTerkonfirmasi' END,
    "level_reasons" = t."level_reasons" || jsonb_build_object(
      'supports', (t."level_reasons" -> 'supports') - 'otherPhones',
      'missing', (t."level_reasons" -> 'missing') - ARRAY['noFreshPhoto', 'noData'] || '["noOtherPhones"]' || (
        SELECT coalesce(jsonb_agg(m.value ORDER BY m.at), '[]')
        FROM jsonb_array_elements(t."level_reasons" -> 'missing') WITH ORDINALITY AS m(value, at)
        WHERE m.value IN ('"noFreshPhoto"', '"noData"')))
  FROM "report" r
  WHERE r."id" = t."report_id" AND t."level_reasons" -> 'supports' ? 'otherPhones' AND (
    SELECT least(count(DISTINCT CASE WHEN o."owner_slot" = 'session' THEN o."number_key" ELSE o."owner_slot" END),
      count(DISTINCT o."number_key"))
    FROM "report" o JOIN "ticket" k ON k."report_id" = o."id"
    WHERE o."hazard_type" = r."hazard_type" AND o."district_code" = r."district_code"
      AND o."number_key" <> r."number_key" AND (o."owner_slot" <> r."owner_slot" OR r."owner_slot" = 'session')
      AND k."status" <> 'invalid' AND NOT k."doubted"
      AND o."sent_at" > r."sent_at" - interval '1 day' AND o."sent_at" <= r."sent_at" + interval '1 day') < 2;
