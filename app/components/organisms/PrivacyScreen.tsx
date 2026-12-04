import { localDateText } from "../../../src/copy/time";
import { PRIVACY } from "../../../src/domain/privacy";
import { PRIVACY_SECTIONS } from "../../lib/docs";
import { useText } from "../../lib/text";
import { Notice } from "../molecules/Notice";
import { PrivacyText } from "./PrivacyText";
import { SectionNav } from "./SectionNav";

// The privacy page: the draft status first, at body size, then the text word for word beside a
// numbered index of its sections.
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
        items={PRIVACY_SECTIONS.map(({ section }, index) => ({
          id: `privacy-${section}-2`,
          label: t(`privacy.${section}.title`),
          number: index + 1,
        }))}
      >
        <PrivacyText headingLevel={2} />
      </SectionNav>
    </div>
  );
}
