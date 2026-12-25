import type { Card } from "../../src/contract/card";
import type { DraftBody } from "../../src/contract/draft";
import { saysHurt } from "../../src/domain/hurt";
import type { SigapPose } from "./sigap";

// The 112 line also stands on a first card, on a draft opened again and on the summary: only after words or a tap
// that told of it does it mean someone may be hurt. Once an answer says someone is, that holds to the end. A server put
// back to the version before sends no answers noted: the report goes on without them.
export function toldOfDanger({ notices, transcript, card, noted = [] }: DraftBody): boolean {
  if (card.kind === "sent") return card.grave === true;
  if (saysHurt(noted)) return true;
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
// an emergency, and where people hurt or missing are asked about, nothing about him plays. Once such a report is
// sent he is calm, on his radio, for it is on its way to those who help.
export function sigapPose(draft: DraftBody): SigapPose {
  if (toldOfDanger(draft)) return draft.card.kind === "sent" ? "ht" : "sedih";
  if (draft.flow === "emergency" || draft.step?.key === "victims") return "ht";
  return AT[draft.card.kind] ?? "tablet";
}

// Whether a card asks for little: one tap or a word, so on a phone there is room for Sigap to stand large in it.
export const asksShort = (card: Card): boolean =>
  card.kind === "choice"
    ? card.options.length <= 3
    : ["placeConfirm", "neighbourhood", "textQuestion", "confirm"].includes(card.kind);
