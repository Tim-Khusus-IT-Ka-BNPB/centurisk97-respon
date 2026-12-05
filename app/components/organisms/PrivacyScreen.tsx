import { localDateText } from "../../../src/copy/time";
import { PRIVACY } from "../../../src/domain/privacy";
import { PRIVACY_SECTIONS, PRIVACY_SUMMARY_ID, privacySectionId } from "../../lib/docs";
import { useText } from "../../lib/text";
import { Icon } from "../atoms/Icon";
import { Notice } from "../molecules/Notice";
import { PrivacySummary } from "./PrivacySummary";
import { PrivacyText } from "./PrivacyText";
import { SectionNav } from "./SectionNav";

// The privacy page: the draft status first, at body size, then the summary, what this version
// changed, and the text word for word beside a numbered index of its sections.
export function PrivacyScreen() {
  const t = useText();
  return (
    <div className="flex flex-col gap-8 md:gap-10">
      <Notice kind="danger">
        <strong>{t("privacy.status.title")}</strong>
        <span className="tabular-nums">
          {t("privacy.status.version", {
            version: t("privacy.version"),
            effectiveDate: localDateText(PRIVACY.effectiveDate),
          })}
        </span>
        <span>{t("privacy.draftNote")}</span>
      </Notice>
      <SectionNav
        label={t("nav.onThisPage")}
        items={[
          { id: PRIVACY_SUMMARY_ID, label: t("privacy.summary.title"), icon: "check" },
          ...PRIVACY_SECTIONS.map(({ section }, index) => ({
            id: privacySectionId(section, 2),
            label: t(`privacy.${section}.title`),
            number: index + 1,
          })),
        ]}
      >
        <PrivacySummary />
        {/* What this version changed, right after the promises it describes. */}
        <p className="flex items-start gap-2 text-ink">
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
