import { Notice } from "@centurisk97/platform/kit";
import type { Card } from "../../../../src/contract/card";
import { hazardOf, rowView } from "../../../../src/copy/values";
import { useText } from "../../../lib/text";

// "Tidak ada korban" beside answers that name victims: each is shown with the part it stands in, and the reporter
// decides which is right. Nothing is changed for them, and sending is never held back.
export function ConflictNote({ card }: { readonly card: Extract<Card, { kind: "summary" }> }) {
  const t = useText();
  const conflicts = card.conflicts ?? [];
  if (conflicts.length === 0) return null;
  const hazardType = card.followUp?.hazardType ?? hazardOf(card.groups);
  return (
    <Notice kind="danger">
      <h3 className="font-bold">{t("card.conflict.title")}</h3>
      <p>{t("card.conflict.lead")}</p>
      <ul className="my-1 flex flex-col gap-2">
        {[...new Set(conflicts.map(({ groupId }) => groupId))].map((groupId) => (
          <li key={groupId} className="flex flex-col gap-0.5 wrap-anywhere">
            <span className="font-semibold">{t(`group.${groupId}.label`)}</span>
            {conflicts
              .filter((one) => one.groupId === groupId)
              .map(({ copyKey, row }) => (
                <span key={copyKey ?? row?.fieldId}>
                  {/* Such a row always holds a value, so it always has its words. */}
                  {copyKey
                    ? t(copyKey)
                    : (rowView(t, row as NonNullable<typeof row>, hazardType) as { readonly text: string }).text}
                </span>
              ))}
          </li>
        ))}
      </ul>
      <p>{t("card.conflict.act")}</p>
    </Notice>
  );
}
