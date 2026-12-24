import type { Card } from "../../src/contract/card";
import type { DraftBody } from "../../src/contract/draft";

// The 112 line also stands on a first card, on a draft opened again and on the summary: only after words or a tap
// that told of it does it mean someone may be hurt.
export function toldOfDanger({ notices, transcript, card }: DraftBody): boolean {
  const has = (kind: DraftBody["notices"][number]["kind"]) => notices.some((notice) => notice.kind === kind);
  if (has("danger")) return true;
  const told = transcript.some((entry) => entry.speaker === "reporter");
  return has("lifeLine") && told && !has("resumed") && card.kind !== "summary";
}

const AT: Partial<Readonly<Record<Card["kind"], SigapPose>>> = {
  placeSearch: "teropong",
  regencyVillages: "teropong",
  placeConfirm: "tunjuk",
  neighbourhood: "tunjuk",
  choice: "pikir",
  timeCard: "pikir",
  chronologyCheck: "ide",
  chronologyReview: "ide",
  photos: "cari",
  summary: "status",
  confirm: "pikir",
};

// How Sigap stands beside the live question: as its step asks, and grave once someone may be hurt or in danger. In
// an emergency nothing about him plays.
export function sigapPose(draft: DraftBody): string {
  if (toldOfDanger(draft)) return "sedih";
  if (draft.flow === "emergency") return "ht";
  return AT[draft.card.kind] ?? "tablet";
}
