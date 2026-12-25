import type { MeResponse } from "../../src/contract/draft";
import type { ErrorEnvelope } from "../../src/contract/errors";
import type { Texts } from "../../src/copy/text";

export type StartView =
  | "list"
  | "confirm"
  | "form"
  | "readBack"
  | "declineConfirm"
  | "declined"
  | "replaceConfirm"
  | "removeConfirm"
  | "discardConfirm";

export type StartPageData = {
  // Null when the numbers known on this device could not be read; the form still works.
  readonly me: MeResponse | null;
  readonly view: StartView;
  // The profile picked from the list, or being changed with "Ganti".
  readonly profileId: string | null;
  readonly editing: boolean;
  // The report being started is an emergency.
  readonly emergency: boolean;
  readonly texts: Texts;
};

export type IdentityValues = Readonly<
  Record<"role" | "name" | "number" | "officerRegency" | "officerPosition", string>
> & {
  // The version of the privacy text their form was drawn with, once it was sent on.
  readonly privacyVersion?: string;
};

export type StartActionData = {
  readonly view: StartView;
  readonly values: IdentityValues;
  readonly profileId: string | null;
  readonly editing: boolean;
  readonly readBack: string | null;
  readonly envelope: ErrorEnvelope | null;
  // The masked number just removed from this device, or the one whose removal failed.
  readonly removed: string | null;
  // With the mark its reports that wait on this phone have.
  readonly removedSender: string | null;
  readonly removeFailed: string | null;
  // "Ganti" on the number read-back: the form comes back with focus on the number.
  readonly focusNumber: boolean;
};

// What the page is drawn from. A step that did not go keeps its whole form in this tab's memory, for "Kirim lagi".
export type StartAnswer = StartActionData & { readonly unsent?: FormData };
