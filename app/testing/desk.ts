import { waitFor } from "@testing-library/react";
import { expect } from "vitest";
import type { DeskQueue, DeskReport, DeskSummary } from "../../src/contract/desk";
import { renderPage as stub } from "./render";

// Fixtures of the desk screens' tests: synthetic reports and counts, as the routes answer them.

// The router stub draws once its loader settles.
export async function renderDesk(...args: Parameters<typeof stub>) {
  const result = stub(...args);
  await waitFor(() => expect(document.body.textContent).not.toBe(""));
  return result;
}

export const SENT = { utc: "2026-11-24T02:30:00.000Z", zone: "WIB" } as const;
export const FILTERS = {
  view: "list" as const,
  status: "",
  hazardType: "",
  period: "all",
  ticket: "",
  has: "",
  level: "",
  page: 1,
};

export const ITEM: DeskQueue["items"][number] = {
  ticketNumber: "LA-241126-01",
  status: "new",
  hazardType: "flood",
  hazardSubtype: "unknown",
  place: { villageName: "Sukamaju", districtName: "Contoh", regencyName: "Aceh Utara" },
  eventTime: { kind: "dateOnly", localDate: "2026-11-24", zone: "WIB" },
  sentAt: SENT,
  completePercent: 62,
  photoCount: 2,
  reporter: { name: "Uji Satu", role: "citizen" },
  numberUnverified: true,
  emergency: null,
  alarm: null,
  offline: null,
  overdue: false,
  taker: null,
  news: false,
  impact: { dead: 2, missing: null, injured: 0, displaced: null, houses: { count: 3, partial: true } },
  cluster: null,
  assignment: { area: "11.08", name: "Aceh Utara" },
  doubt: null,
  confirmed: false,
  triage: { tier: "sedang", score: 55, reasons: ["searched", "detailed", "modelLikely"] },
  level: "belumTerkonfirmasi",
};

export const queue = (overrides: Partial<DeskQueue> = {}): DeskQueue => ({
  account: { label: "Pusdalops BNPB, Petugas Uji" },
  items: [
    ITEM,
    {
      ...ITEM,
      ticketNumber: "LA-241126-02",
      status: "closed",
      hazardSubtype: "unknown",
      eventTime: { kind: "olderThan30Days" },
      numberUnverified: false,
      reporter: { name: "Uji Dua", role: "claimedOfficer" },
    },
  ],
  total: 2,
  page: 1,
  pageCount: 1,
  ...overrides,
});

export const list = (queue: DeskQueue) => ({ view: "list" as const, queue });

export const REPORT: DeskReport = {
  evidence: { supports: [], against: [], missing: ["noOtherPhones", "noFreshPhoto", "noData"], said: null },
  doubtCase: null,
  slideNote: null,
  flagged: false,
  event: null,
  videos: [],
  officers: null,
  comments: null,
  caseFile: null,
  ...ITEM,
  status: "seen",
  account: { label: "Pusdalops BNPB, Petugas Uji" },
  reporter: {
    role: "claimedOfficer",
    identity: {
      name: "Uji Satu",
      number: "+6280000000001",
      officerRegency: "Kabupaten Uji",
      officerPosition: "Staf",
    },
  },
  point: {
    ticketNumber: "LA-241126-01",
    status: "seen",
    hazardType: "flood",
    villageName: "Sukamaju",
    precision: "gpsPoint",
    emergency: false,
    lat: 5.1,
    lon: 97.1,
  },
  groups: [
    {
      groupId: "event",
      rows: [
        {
          fieldId: "hazardType",
          state: "value",
          value: { kind: "hazardType", hazardType: "flood" },
          origin: "tappedOption",
          quote: null,
          translation: null,
        },
      ],
    },
    {
      groupId: "victims",
      rows: [
        {
          fieldId: "dead",
          state: "value",
          value: { kind: "count", count: 2 },
          origin: "quote",
          quote: "wong loro mati",
          translation: "dua orang meninggal",
        },
        {
          fieldId: "missing",
          state: "confirmedUnknown",
          value: null,
          origin: "boxEntry",
          quote: null,
          translation: null,
        },
        { fieldId: "injured", state: "notYetKnown", value: null, origin: null, quote: null, translation: null },
      ],
    },
  ],
  history: [
    { status: "new", at: SENT, actor: null, note: null, forwardedTo: null, event: null, detail: null },
    {
      status: "seen",
      at: { ...SENT, utc: "2026-11-24T02:40:00.000Z" },
      actor: "Pusdalops BNPB, Petugas Uji",
      note: "Dicek",
      forwardedTo: null,
      event: null,
      detail: null,
    },
  ],
  estimate: null,
  backing: null,
  quake: null,
  reporterWords: [
    { text: "banjir, dua orang meninggal", language: null, indonesian: null, at: SENT, refused: false },
    {
      text: "banjir, wong loro mati",
      language: "jv",
      indonesian: "banjir, dua orang meninggal",
      at: SENT,
      refused: false,
    },
    { text: "flood, two dead", language: "other", indonesian: "banjir, dua meninggal", at: SENT, refused: false },
  ],
  photos: [],
  nextStatuses: [
    { status: "under_review", note: "optional" },
    { status: "invalid", note: "reason" },
  ],
  revision: 1,
  newsAlarm: null,
  mayTake: false,
  revisable: [
    { fieldId: "dead", unit: "people", max: 100_000, count: 2 },
    { fieldId: "injured", unit: "people", max: 1_000_000, count: null },
  ],
  offeredActions: [
    { code: "evakuasi", label: "Evakuasi warga" },
    { code: "logistik", label: "Distribusi logistik" },
  ],
  actions: [],
  proofs: [],
  replies: [],
  newsStopped: false,
  newsVersions: [],
  versions: [
    {
      version: 2,
      at: { ...SENT, utc: "2026-11-24T03:00:00.000Z" },
      madeBy: "officer",
      photos: 0,
      videos: 0,
      changes: [
        {
          fieldId: "dead",
          from: { fieldId: "dead", state: "value", value: { kind: "count", count: 3 }, origin: "boxEntry" },
          to: { fieldId: "dead", state: "value", value: { kind: "count", count: 2 }, origin: "officer" },
        },
      ],
    },
    { version: 1, at: SENT, madeBy: "reporter", changes: [], photos: 0, videos: 0 },
  ],
};

export const SUMMARY: DeskSummary = {
  account: { label: "Pusdalops BNPB, Petugas Uji" },
  total: 9,
  byStatus: { new: 4, seen: 1, under_review: 2, forwarded: 0, in_handling: 0, closed: 2, invalid: 0 },
  byLevel: { terkonfirmasi: 1, belumTerkonfirmasi: 7, diragukan: 1 },
  byHazard: { flood: 7, landslide: 2 },
  byHas: { news: 2, ringing: 0, victims: 3, displaced: 1, houses: 5, photos: 0, doubted: 1 },
  emergencies: [],
  ringing: { total: 0, lesser: 0 },
  mayReadResponse: true,
  missingOpen: 3,
  casesProposed: 1,
  mayEditNumbers: true,
  mayManageBlocks: true,
  blocksActive: 2,
  folder: null,
  sourcesStopped: 0,
};
