import type { DraftBody } from "../../src/contract/draft";
import type { ErrorEnvelope } from "../../src/contract/errors";
import type { Texts } from "../../src/copy/text";
import type { Posted } from "./turnForm";

export type DraftPageData =
  | {
      readonly kind: "draft";
      readonly draft: DraftBody;
      readonly envelope: ErrorEnvelope | null;
      // Fresh for every render of a form, so a resubmit after a dropped connection replays.
      readonly turnKey: string;
      // A search inside the place card reads the draft again; that read is no resume.
      readonly searching: boolean;
      // The site's own address, for the tracking link in the QR code.
      readonly origin: string;
      readonly texts: Texts;
      // A search or area pick that did not come back in time, or met a passing refusal: the page keeps
      // the conversation it had and says so in the card.
      readonly searchLost?: boolean;
    }
  | {
      readonly kind: "refused";
      readonly envelope: ErrorEnvelope;
      readonly texts: Texts;
      // A passing refusal (the service failing, too many reads): the conversation on screen may stay.
      readonly transient: boolean;
    };

export type DraftActionData = {
  readonly envelope: ErrorEnvelope | null;
  readonly posted: Posted;
  readonly networkLost: boolean;
  // The words the refusal and its draft need, beside the page's own.
  readonly texts?: Texts;
};

// What the page is drawn from. The whole form of an answer that did not go, its photo too, stays in this tab's memory
// alone, and the router drops it with the next answer.
export type DraftAnswer = DraftActionData & { readonly unsent?: FormData };
