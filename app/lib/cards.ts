import type { Card } from "../../src/contract/card";
import type { DraftBody } from "../../src/contract/draft";

// A sent or cancelled draft takes no more answers: no message box, no live card form.
export const isFinalCard = (card: Card) =>
  card.kind === "sent" || card.kind === "cancelled" || card.kind === "followUpEnded";

// Which page-level notices of the read to draw. A read after a refused post or inside a search
// is no resume, so it shows neither the resumed notice nor its 112 line; the summary draws its
// own 112 panel, and a closed draft draws none. A number that has sent all it may is told so with them.
export function pageNotices(notices: DraftBody["notices"], card: Card, quiet: boolean) {
  const shown = quiet || isFinalCard(card) ? [] : notices;
  const of = (kind: DraftBody["notices"][number]["kind"]) => shown.find((notice) => notice.kind === kind) ?? null;
  return {
    resumed: of("resumed") !== null,
    lifeLine: card.kind !== "summary" && of("lifeLine") !== null,
    limit: of("limit"),
    // The warnings of the last answer, under the new question.
    dangers: shown.filter((notice) => notice.kind === "danger"),
  };
}

type RefusedWords = {
  readonly title: string | null;
  readonly body: string | null;
  readonly action: string;
  // The way to where a tracking link opens a report sent from another device.
  readonly reports?: string;
};
const NEW_REPORT = "card.expired.new";

// The words of a draft that cannot be opened. Only the owner is told it expired; anyone else is
// told it was not found, and the page carries no other refusal's words.
export function refusedWords(code: string): RefusedWords {
  if (code === "draft.expired") return { title: "card.expired.title", body: "card.expired.body", action: NEW_REPORT };
  // Asked from a phone that sent no report the API asks to sign in, but a reporter signs in nowhere: to them it is a
  // report this phone does not have.
  if (code === "auth.signInFirst")
    return {
      title: "error.draft.notFound.title",
      body: "error.auth.signInFirst.hint",
      action: NEW_REPORT,
      reports: "reports.link.title",
    };
  if (code === "draft.notFound")
    return { title: "error.draft.notFound.title", body: "error.draft.notFound.body", action: NEW_REPORT };
  if (code === "report.notFound")
    return {
      title: "error.draft.notFound.title",
      body: "error.report.notFound",
      action: NEW_REPORT,
      reports: "reports.link.title",
    };
  return { title: null, body: null, action: NEW_REPORT };
}
