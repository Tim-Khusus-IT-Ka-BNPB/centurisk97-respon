import { Icon, SectionNav } from "@centurisk97/platform/kit";
import { dateText } from "../../../src/copy/time";
import { PRIVACY } from "../../../src/domain/privacy";
import { cn } from "../../lib/cn";
import { PRIVACY_SECTIONS, PRIVACY_SUMMARY_ID, privacySectionId } from "../../lib/docs";
import { READING } from "../../lib/look";
import { useText } from "../../lib/text";
import { PrivacySummary } from "./PrivacySummary";
import { PrivacyText } from "./PrivacyText";

// The privacy page: its version and date first, then the summary, what this version
// changed, and the text word for word beside a numbered index of its sections.
export function PrivacyScreen() {
  const t = useText();
  return (
    <div className={cn("flex flex-col gap-8 md:gap-10", READING)}>
      <p className="text-meta text-muted tabular-nums">
        {t("privacy.status.version", {
          version: t("privacy.version"),
          effectiveDate: dateText(t, PRIVACY.effectiveDate),
        })}
      </p>
      <SectionNav
        label={t("nav.onThisPage")}
        items={[
          { id: PRIVACY_SUMMARY_ID, label: t("privacy.summary.title") },
          ...PRIVACY_SECTIONS.map(({ section }, index) => ({
            id: privacySectionId(section, 2),
            label: t(`privacy.${section}.title`),
            number: index + 1,
          })),
        ]}
      >
        <PrivacySummary />
        {/* What this version changed, right after the promises it describes. */}
        <p className="flex max-w-[65ch] items-start gap-2.5">
          <Icon name="info" className="mt-0.5 size-5 shrink-0 text-muted" />
          <span>
            <strong>{t("privacy.changed.title")}</strong> {t("privacy.changed.body")}
          </span>
        </p>
        <PrivacyText headingLevel={2} />
      </SectionNav>
    </div>
  );
}
