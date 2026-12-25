import type { EmergencyKind, VictimAnswer } from "../../domain/emergency";
import type { FieldStates } from "../../domain/fieldState";
import type { ReporterRole } from "../../domain/identityForm";
import { type Database, row, rows, sql } from "../../platform/database";

// Who made a version: the reporter by sending or adding news, or an officer by a check on site.
type VersionMaker = "reporter" | "officer";

type VersionRow = {
  readonly version: number;
  readonly createdAt: Date;
  readonly madeBy: VersionMaker;
  readonly states: FieldStates;
};

type Stored = { version: number; created_at: string; fields: unknown; note: string | null };

// The note of the check that made a version tells an officer's from a reporter's.
const CHECK_NOTE = sql`(select c.note from field_check c where c.ticket_number = r.ticket_number and c.version = v.version)`;

const versionRow = (found: Stored): VersionRow => ({
  version: found.version,
  createdAt: new Date(found.created_at),
  madeBy: found.note === null ? "reporter" : "officer",
  states: found.fields as FieldStates | null as FieldStates,
});

// What came with a version: a photo names its own; a video came before the reporter sent it, and after the time before.
const PHOTOS = sql`(select count(*)::int from draft_photo p
  where p.draft_id = r.draft_id and coalesce(p.version, 1) = v.version)`;
const VIDEOS = sql`(select count(*)::int from draft_video d
  where d.draft_id = r.draft_id and d.received_at <= v.created_at and not exists (
    select 1 from report_version b where b.report_id = r.id and b.version < v.version and d.received_at <= b.created_at
      and not exists (select 1 from field_check c where c.ticket_number = r.ticket_number and c.version = b.version)))`;

// Every version of a report, the first one first, with the photos and videos its reporter sent with it.
export async function reportVersions(
  db: Database,
  ticketNumber: string,
): Promise<(VersionRow & { readonly photos: number; readonly videos: number })[]> {
  const found = await rows<Stored & { photos: number; videos: number }>(
    db,
    sql`select v.version, v.created_at, v.fields, ${CHECK_NOTE} as note, ${PHOTOS} as photos, ${VIDEOS} as videos
      from report_version v join report r on r.id = v.report_id
      where r.ticket_number = ${ticketNumber} order by v.version`,
  );
  return found.map((one) => ({
    ...versionRow(one),
    photos: one.photos,
    videos: one.note === null ? one.videos : 0,
  }));
}

type VersionDetail = VersionRow & {
  readonly reporterRole: ReporterRole;
  readonly officerRegency: string | null;
  readonly numberUnverified: boolean;
  readonly note: string | null;
  readonly draftId: string;
  readonly villageCode: string;
  readonly sentAt: Date;
  readonly emergency: { readonly kind: EmergencyKind; readonly victims: VictimAnswer } | null;
};

type StoredDetail = Stored & {
  reporter_role: ReporterRole;
  officer_regency: string | null;
  number_unverified: boolean;
  draft_id: string;
  village_code: string;
  sent_at: string;
  emergency: EmergencyKind | null;
  emergency_victims: VictimAnswer | null;
};

// What a document tells of its report, and the officer's note when a check made the version.
export async function versionDetail(
  db: Database,
  ticketNumber: string,
  version: number,
): Promise<VersionDetail | null> {
  const found = await row<StoredDetail>(
    db,
    sql`select v.version, v.created_at, v.fields, ${CHECK_NOTE} as note, v.reporter_role, v.officer_regency,
        r.number_unverified, r.draft_id, r.village_code, r.sent_at, r.emergency, r.emergency_victims
      from report_version v join report r on r.id = v.report_id
      where r.ticket_number = ${ticketNumber} and v.version = ${version}`,
  );
  return found === null
    ? null
    : {
        ...versionRow(found),
        reporterRole: found.reporter_role,
        officerRegency: found.officer_regency,
        numberUnverified: found.number_unverified === true,
        note: found.note,
        draftId: found.draft_id,
        villageCode: found.village_code,
        sentAt: new Date(found.sent_at),
        emergency:
          found.emergency === null ? null : { kind: found.emergency, victims: found.emergency_victims as VictimAnswer },
      };
}
