import { buttonStyles, DocSection, Icon } from "@centurisk97/platform/kit";
import { Link } from "react-router";
import { cn } from "../../lib/cn";
import {
  contactHref,
  PRIVACY_SUMMARY,
  PRIVACY_SUMMARY_ID,
  type PrivacySection,
  privacySectionId,
  privacySectionNumber,
} from "../../lib/docs";
import { useText } from "../../lib/text";

// Options, not the page's one primary: full width on a phone.
const CONTROL = buttonStyles({ variant: "secondary", className: "w-full md:w-auto wrap-anywhere" });

// The link to the section that governs a line, read as that section's number and title.
function SectionLink({ section }: { readonly section: PrivacySection }) {
  const t = useText();
  return (
    <a
      href={`#${privacySectionId(section, 2)}`}
      className="inline-flex min-h-target-min items-center gap-1 self-start text-meta font-semibold text-primary underline-offset-4 hover:underline"
    >
      <span className="tabular-nums">{privacySectionNumber(section)}.</span> {t(`privacy.${section}.title`)}
      <Icon name="chevronRight" className="size-4 shrink-0" />
    </a>
  );
}

// "Ringkasnya" on the privacy page only (never in the form's copy of the text): five promises, each
// pointing to the section that governs it, then what the reader can do, each with a real control.
export function PrivacySummary() {
  const t = useText();
  const call = t("home.contact.callCenter");
  const email = t("home.contact.email");
  return (
    <div className="card-surface p-5 md:p-7">
      <DocSection id={PRIVACY_SUMMARY_ID} title={t("privacy.summary.title")} icon="fileText">
        {/* The governs line belongs to the head: 8 px under the title, read before the promises. */}
        <p className="-mt-2 flex items-start gap-2 text-muted">
          <Icon name="info" className="mt-0.5 size-5 shrink-0" />
          {t("privacy.summary.lead")}
        </p>
        <ul className="flex flex-col gap-5 pt-2">
          {PRIVACY_SUMMARY.map(({ line, section }) => (
            <li key={line} className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
              <Icon name="check" className="row-span-2 mt-0.5 size-5 text-primary" />
              <p className="text-ink">{t(`privacy.summary.${line}`)}</p>
              <SectionLink section={section} />
            </li>
          ))}
        </ul>
        <div className="flex flex-col gap-4 border-t border-line pt-6">
          <h3 className="text-card font-bold">{t("privacy.summary.actions")}</h3>
          <div className="grid grid-cols-1 gap-4 wrap-anywhere md:grid-cols-2">
            <div className="flex flex-col gap-3">
              <p className="text-ink">{t("privacy.summary.a1")}</p>
              <SectionLink section="rights" />
              <div className="flex flex-wrap gap-2">
                <a href={contactHref("tel", call)} className={CONTROL}>
                  <Icon name="headset" />
                  {t("nav.call117")}
                </a>
                <a href={contactHref("mail", email)} className={cn(CONTROL, "max-[22rem]:px-2")}>
                  <Icon name="mail" />
                  {email}
                </a>
              </div>
            </div>
            <div className="flex flex-col gap-3">
              <p className="text-ink">{t("privacy.summary.a2")}</p>
              <Link to="/reports" className={CONTROL}>
                <Icon name="inbox" />
                {t("nav.reports")}
              </Link>
            </div>
          </div>
        </div>
      </DocSection>
    </div>
  );
}
