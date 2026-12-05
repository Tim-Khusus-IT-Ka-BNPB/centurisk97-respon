import { expect } from "vitest";
import { SEEDED_SESSIONS } from "../../db/synthetic/reporters";
import { api } from "../api/app";
import type { ApiBindings } from "../api/context";
import { type CaseView, caseViewSchema } from "../contract/cases";
import { browser, freshNumber, manualClock, query, testBindings, testDatabase } from "./api";
import { exifDateTime } from "./jpegs";
import { cameraJpeg } from "./photoBase";
import { sendDraft, startDraft, turn } from "./walk";

export const clock = manualClock("2026-11-24T03:00:00.000Z");
export const { bindings } = testBindings({}, { clock });
export const fetchApi = (request: Request) =>
  api.app.fetch(request, { ...bindings, db: testDatabase() } satisfies ApiBindings);
export const tick = () => clock.advance(4000);

export type Phone = ReturnType<typeof browser>;
export const staff = (index: number): Phone => {
  const phone = browser(fetchApi);
  phone.cookies.set("seeded_session", (SEEDED_SESSIONS[index] as { token: string }).token);
  return phone;
};
export const DESK = 2;
export const REGENCY = 3;
export const PROVINCE = 4;

let aceh = "";
export let sumut = "";
// The first village of Aceh Utara and of North Sumatra, read once per file.
export async function findVillages() {
  const first = async (regency: string) =>
    (
      await query<{ code: string }>`
        select v.code from place_village v join place_snapshot s on s.id = v.snapshot_id and s.active
        where v.regency_code like ${regency} order by v.code limit 1`
    )[0]?.code as string;
  [aceh, sumut] = await Promise.all([first("11.08"), first("12.%")]);
}

export const sent = async (village = aceh) => {
  const phone = browser(fetchApi);
  const started = await startDraft(phone, freshNumber().typed);
  const told = await phone.call(
    "POST",
    `/drafts/${started.draftId}/turns`,
    turn(started, { kind: "freeText", text: "banjir" }),
  );
  return sendDraft(phone, told.draft, village, { tick });
};
export const opened = async () => {
  const ticket = await sent();
  const answer = await staff(REGENCY).call("POST", `/desk/reports/${ticket}/case`);
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  return { ticket, fileId: (answer.json as { fileId: string }).fileId };
};
export const clockDay = () => new Date(clock.now() + 7 * 3_600_000).toISOString().slice(0, 10);
export const view = async (fileId: string, phone = staff(REGENCY)): Promise<CaseView> => {
  const answer = await phone.call("GET", `/cases/${fileId}`);
  expect(answer.status, JSON.stringify(answer.json)).toBe(200);
  return caseViewSchema.parse(answer.json);
};
export const save = (fileId: string, body: object, phone = staff(REGENCY)) => {
  tick();
  return phone.call("POST", `/cases/${fileId}/records`, body);
};
export const idOf = (answer: { json: unknown }) => (answer.json as { recordId: string }).recordId;
export const fields = (answer: { error: { fields: { fieldId: string }[] } }) =>
  answer.error.fields.map((one) => one.fieldId);

export const HOUSE = {
  kind: "house",
  values: {
    headOfFamily: "Uji Satu",
    village: "Uji",
    district: "Baktiya",
    address: "Dusun Satu",
    damage: "heavy",
    flooded: true,
    occupancy: "displaced",
    people: 4,
  },
};
export const SHELTER = {
  kind: "shelter",
  values: {
    name: "Meunasah Uji",
    village: "Uji",
    placeKind: "concentrated",
    placeType: "worship",
    openedOn: "2026-11-24",
    needWater: true,
    needFood: true,
    needClothing: false,
    needHealth: false,
    needHousing: true,
    needEducation: false,
  },
};
export const evacuee = (shelter: string, more: object = {}) => ({
  kind: "evacuee",
  values: {
    shelter,
    name: "Uji Dua",
    age: 30,
    sex: "female",
    homeVillage: "Uji",
    entered: "2026-11-24",
    head: "self",
    phone: "0800 0000 0001",
    nik: "3201010101010001",
    ...more,
  },
});
export const photoForm = (more: Record<string, string> = {}, values: Parameters<typeof cameraJpeg>[0] = {}) => {
  const form = new FormData();
  const bytes = cameraJpeg({
    make: "Uji",
    model: "Kamera",
    dateTime: exifDateTime(clock.now() - 3_600_000, 420),
    ...values,
  });
  form.set("photo", new File([new Uint8Array(bytes)], "foto.jpg", { type: "image/jpeg" }));
  for (const [name, value] of Object.entries(more)) form.set(name, value);
  return form;
};
