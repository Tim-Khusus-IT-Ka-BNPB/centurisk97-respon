-- Every report has a level from here on (decision 0021). One sent before levels were kept gets its own by the same
-- rule (src/domain/level.ts), from what is stored: no reading, since nobody read its words the new way, and what
-- sits in the folder is Sampah. A report the old rule left waiting stays in its list. The version before, which
-- keeps a level for every report it takes, still runs on this database.
UPDATE "report_doubt" SET "state" = 'stayed' WHERE "state" = 'waiting';--> statement-breakpoint
UPDATE "ticket" t SET
    "level" = CASE WHEN e.junk THEN 'sampah'
      WHEN e.phones OR e.photo OR e.data = 'data' THEN 'terkonfirmasi'
      WHEN e.place = 'doubted' OR e.history = 'invalid' OR e.struck THEN 'diragukan'
      ELSE 'belumTerkonfirmasi' END,
    "level_reasons" = jsonb_build_object(
      'supports', to_jsonb(array_remove(ARRAY[
        CASE WHEN e.phones THEN 'otherPhones' END,
        CASE WHEN e.photo THEN 'freshPhoto' END,
        CASE WHEN e.data = 'data' THEN 'dataSeen' END,
        CASE WHEN e.data = 'danger' THEN 'dataDanger' END,
        CASE WHEN e.place = 'gps' THEN 'gps' END,
        CASE WHEN e.history = 'handled' THEN 'handledBefore' END], NULL)),
      'against', to_jsonb(array_remove(ARRAY[
        CASE WHEN e.junk THEN 'notAReport' END,
        CASE WHEN e.place = 'doubted' THEN 'placeDoubted' END,
        CASE WHEN e.history = 'invalid' THEN 'invalidBefore' END,
        CASE WHEN e.struck THEN 'struck' END], NULL)),
      'missing', to_jsonb(array_remove(ARRAY[
        CASE WHEN NOT e.junk THEN 'noReading' END,
        CASE WHEN NOT e.phones THEN 'noOtherPhones' END,
        CASE WHEN NOT e.photo THEN 'noFreshPhoto' END,
        CASE WHEN e.data IS DISTINCT FROM 'data' AND e.data IS DISTINCT FROM 'danger' THEN 'noData' END], NULL))),
    "level_order" = greatest(2, least(98, round(100 * e.odds / (1 + e.odds))))::integer
  FROM (
    SELECT s.*, 4.0
        * CASE WHEN s.junk THEN 0.1 ELSE 1 END
        * CASE WHEN s.phones THEN 2 ELSE 1 END
        * CASE WHEN s.photo THEN 3 ELSE 1 END
        * CASE s.data WHEN 'data' THEN 3 WHEN 'danger' THEN 1.4 ELSE 1 END
        * CASE s.place WHEN 'gps' THEN 1.4 WHEN 'doubted' THEN 0.25 ELSE 1 END
        * CASE s.history WHEN 'handled' THEN 2 WHEN 'invalid' THEN 1.0 / 6 ELSE 1 END
        * CASE WHEN s.struck THEN 0.125 ELSE 1 END AS odds
    FROM (
      SELECT k."ticket_number", k."doubted" AS junk,
        coalesce(b."result" #>> '{people,otherPhones}' = 'true', false) AS phones,
        coalesce(b."result" #>> '{people,freshPhoto}' = 'true', false) AS photo,
        b."state" AS data,
        CASE WHEN k."triage_reasons" ? 'doubted' THEN 'doubted' WHEN k."triage_reasons" ? 'gps' THEN 'gps'
          ELSE 'searched' END AS place,
        CASE WHEN k."triage_reasons" ? 'invalidBefore' THEN 'invalid'
          WHEN k."triage_reasons" ? 'handledBefore' THEN 'handled' ELSE 'none' END AS history,
        k."triage_reasons" ? 'struck' AS struck
      FROM "ticket" k LEFT JOIN "report_backing" b ON b."report_id" = k."report_id"
      WHERE k."level" IS NULL
    ) s
  ) e
  WHERE e."ticket_number" = t."ticket_number";--> statement-breakpoint
ALTER TABLE "ticket" ALTER COLUMN "level" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "ticket" ALTER COLUMN "level_reasons" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "ticket" ALTER COLUMN "level_order" SET NOT NULL;
