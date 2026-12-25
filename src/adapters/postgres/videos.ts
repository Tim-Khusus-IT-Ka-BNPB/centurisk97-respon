import type { Point } from "../../domain/geo";
import { type Database, row, rows, run, sql } from "../../platform/database";

export type UploadRow = {
  readonly id: string;
  readonly draft_id: string;
  readonly store_key: string;
  readonly upload_id: string;
  readonly bytes: number;
  readonly parts: Record<string, string>;
  readonly browser_seconds: number | null;
};

export type KeptVideo = { readonly id: string; readonly seconds: number; readonly container: string };

export const uploadOf = (db: Database, draftId: string, id: string) =>
  row<UploadRow>(db, sql`select * from video_upload where id = ${id} and draft_id = ${draftId}`);

// The uploads a draft has open, the one touched last first.
export const openUploads = (db: Database, draftId: string) =>
  rows<Pick<UploadRow, "id" | "store_key" | "upload_id">>(
    db,
    sql`select id, store_key, upload_id from video_upload where draft_id = ${draftId} order by touched_at desc, id`,
  );

export const openUpload = (db: Database, upload: Omit<UploadRow, "parts"> & { readonly at: Date }) =>
  run(
    db,
    sql`insert into video_upload (id, draft_id, store_key, upload_id, bytes, browser_seconds, started_at, touched_at)
      values (${upload.id}, ${upload.draft_id}, ${upload.store_key}, ${upload.upload_id}, ${upload.bytes},
        ${upload.browser_seconds}, ${upload.at}, ${upload.at})`,
  );

// A part's tag, set in place so two parts landing at once never write over each other. The upload
// was read just before; one ended in between is a fault, answered as one.
export async function keepPart(
  db: Database,
  id: string,
  n: number,
  etag: string,
  at: Date,
): Promise<Record<string, string>> {
  const kept = await row<{ parts: Record<string, string> }>(
    db,
    sql`update video_upload set parts = parts || jsonb_build_object(${String(n)}::text, ${etag}::text), touched_at = ${at}
      where id = ${id} returning parts`,
  );
  return (kept as { parts: Record<string, string> }).parts;
}

export const dropUpload = (db: Database, id: string) => run(db, sql`delete from video_upload where id = ${id}`);

// Kept only while its draft is still at its photo step, whatever happened to the draft as the file was read: false when
// it moved on, or was sent. Its upload ends in the same moment, so nothing is left to fail once it is kept.
export const keepVideo = async (
  db: Database,
  video: {
    id: string;
    draftId: string;
    storeKey: string;
    bytes: number;
    container: string;
    seconds: number;
    madeAt: Date | null;
    point: Point | null;
  },
  at: Date,
) =>
  (await row(
    db,
    sql`with step as (select id from report_draft where id = ${video.draftId} and state = 'photos' for update),
      whole as (delete from video_upload where id = ${video.id} and exists (select from step))
      insert into draft_video (id, draft_id, store_key, bytes, container, seconds, received_at, made_at, lat, lon)
      select ${video.id}, step.id, ${video.storeKey}, ${video.bytes}, ${video.container}, ${video.seconds}, ${at},
        ${video.madeAt}, ${video.point?.lat ?? null}, ${video.point?.lon ?? null} from step returning id`,
  )) !== null;

export const draftVideos = (db: Database, draftId: string) =>
  rows<KeptVideo>(
    db,
    sql`select id, seconds, container from draft_video where draft_id = ${draftId} order by received_at, id`,
  );

// The videos a report would hold with this draft's: for news, those it holds already count too. A count always answers.
export async function videosSoFar(db: Database, draftId: string): Promise<number> {
  const found = await row<{ n: number }>(
    db,
    sql`select count(*) as n from draft_video where draft_id = ${draftId} or draft_id = (
      select r.draft_id from report_draft d join report r on r.id = d.follow_up_of where d.id = ${draftId})`,
  );
  return (found as { n: number }).n;
}

export const removeVideo = (db: Database, draftId: string, id: string) =>
  run(db, sql`delete from draft_video where draft_id = ${draftId} and id = ${id}`);

// A video of a report, for the desk: its file, by the report's ticket.
export const reportVideo = (db: Database, ticketNumber: string, id: string) =>
  row<{ store_key: string; container: string }>(
    db,
    sql`select v.store_key, v.container from draft_video v join report r on r.draft_id = v.draft_id
      where r.ticket_number = ${ticketNumber} and v.id = ${id}`,
  );

// A report's videos for the desk, with when and where their files say they were made.
export const reportVideos = (db: Database, ticketNumber: string) =>
  rows<KeptVideo & { made_at: string | null; lat: number | null; lon: number | null }>(
    db,
    sql`select v.id, v.seconds, v.container, v.made_at, v.lat, v.lon from draft_video v
      join report r on r.draft_id = v.draft_id
      where r.ticket_number = ${ticketNumber} order by v.received_at, v.id`,
  );

// Videos left with news already sent go to its report, as its photos do (sendFollowUpDraft): an address still on the
// version before this rule leaves them there.
export const joinNewsVideos = (db: Database) =>
  run(
    db,
    sql`update draft_video v set draft_id = r.draft_id from report_draft d join report r on r.id = d.follow_up_of
      where v.draft_id = d.id and d.state = 'sent'`,
  );

// Uploads with no new part for a day, for the sweep to give up.
export const staleUploads = (db: Database, before: Date, limit: number) =>
  rows<Pick<UploadRow, "id" | "store_key" | "upload_id">>(
    db,
    sql`select id, store_key, upload_id from video_upload where touched_at < ${before} order by touched_at limit ${limit}`,
  );
