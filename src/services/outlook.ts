import { referenceFile } from "../adapters/postgres/reports";
import type { Tracking } from "../contract/tracking";
import { localDate } from "../domain/eventTime";
import { checkForecastFile, type Outlook, outlookOf } from "../domain/forecast";
import { regencyRatio } from "../domain/nationMap";
import type { ServiceBindings } from "./bindings";
import { contactOf } from "./tracking";

export type OutlookAnswer =
  | { readonly kind: "unavailable" }
  | { readonly kind: "notFound" }
  | {
      readonly kind: "outlook";
      readonly outlook: Outlook & { readonly mapRatio: number | null; readonly contact: Tracking["contact"] };
    };

// A regency's outlook ("11.08") for today and the days ahead, with its BPBD to call. No file, one that breaks its
// contract, or one with no day left is "cannot know", never a calm answer.
export async function outlookFor(bindings: ServiceBindings, regencyCode: string): Promise<OutlookAnswer> {
  const file = checkForecastFile(await referenceFile(bindings.db, "forecast"));
  if (file === null) return { kind: "unavailable" };
  const outlook = outlookOf(file, regencyCode, localDate(bindings.clock.now(), "WIB"));
  if (outlook === null) return { kind: "notFound" };
  if (outlook.days.length === 0) return { kind: "unavailable" };
  const contact = await contactOf(bindings, { villageCode: regencyCode, ...outlook });
  return { kind: "outlook", outlook: { ...outlook, mapRatio: regencyRatio(regencyCode), contact } };
}
