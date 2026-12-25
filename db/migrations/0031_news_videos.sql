-- Videos sent with news stayed with the news's own draft, where no officer sees them. They go to the report, as its
-- photos do (sendFollowUpDraft in src/adapters/postgres/followUp.ts).
UPDATE "draft_video" v SET "draft_id" = r."draft_id"
  FROM "report_draft" d
  JOIN "report" r ON r."id" = d."follow_up_of"
  WHERE v."draft_id" = d."id" AND d."state" = 'sent';
