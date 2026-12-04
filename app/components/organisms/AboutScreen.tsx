import { Link } from "react-router";
import { contactHref } from "../../lib/docs";
import { licencePage, PHOTOS } from "../../lib/photos";
import { useText } from "../../lib/text";
import { buttonStyles } from "../atoms/Button";
import { Emblem } from "../atoms/Emblem";
import { Icon } from "../atoms/Icon";
import { StepNumber } from "../atoms/StepNumber";
import { ContactItem } from "../molecules/ContactItem";
import { LifeLine } from "../molecules/Notice";
import { DocSection, SectionNav } from "./SectionNav";

const APP = { appName: "app.name" };
const SECTIONS = ["who", "promise", "flow", "trust", "contact", "photos"] as const;
type AboutSection = (typeof SECTIONS)[number];
// Section addresses the trim retired, landing on the section that took them over.
const RETIRED: Partial<Record<AboutSection, readonly string[]>> = {
  who: ["about-what"],
  contact: ["about-emergency"],
};
const PROMISES = [1, 2, 3] as const;
const FLOW = ["receive", "check", "act"] as const;

function Credits() {
  const t = useText();
  return (
    <>
      <p className="max-w-[65ch] text-muted">{t("about.photos.lead")}</p>
      <ul className="flex flex-col gap-3 text-meta">
        {PHOTOS.map((photo) => {
          const licence = licencePage(photo);
          return (
            <li key={photo.id} className="flex flex-col gap-1">
              <strong className="text-body">{t(`about.photos.${photo.id}`)}</strong>
              <span className="flex flex-wrap gap-x-3 gap-y-1 text-muted">
                <span>{t("about.photos.by", { author: photo.author })}</span>
                {licence === null ? (
                  <span>{t("about.photos.publicDomain")}</span>
                ) : (
                  <a href={licence} rel="license noopener noreferrer" target="_blank" className="underline">
                    {photo.licence}
                  </a>
                )}
                <a href={photo.source} rel="noopener noreferrer" target="_blank" className="underline">
                  {t("about.photos.source")}
                </a>
              </span>
            </li>
          );
        })}
      </ul>
    </>
  );
}

// About: who runs the service, what it promises, what happens to a report, why to trust it, and how
// to reach BNPB. How to report lives in help.
export function AboutScreen() {
  const t = useText();
  const title = (id: AboutSection) => t(`about.${id}.title`, APP);
  const email = t("home.contact.email");
  return (
    <div className="flex flex-col gap-10 md:gap-12">
      <div className="flex flex-wrap items-center gap-4">
        <Link
          to="/report"
          className={buttonStyles({ variant: "primary", size: "main", className: "w-full md:w-auto" })}
        >
          <Icon name="send" />
          {t("about.action")}
        </Link>
        <p className="text-muted">{t("about.action.note")}</p>
      </div>
      <SectionNav label={t("nav.onThisPage")} items={SECTIONS.map((id) => ({ id: `about-${id}`, label: title(id) }))}>
        <DocSection id="about-who" title={title("who")} retired={RETIRED.who}>
          <div className="flex items-start gap-4">
            <Emblem size={40} className="mt-1" />
            <p className="max-w-[65ch]">{t("about.who.body")}</p>
          </div>
        </DocSection>
        <DocSection id="about-promise" title={title("promise")}>
          <ul className="flex flex-col gap-5 card-surface p-5 md:p-6">
            {PROMISES.map((n) => (
              <li key={n} className="flex gap-3">
                <Icon name="check" className="mt-1 shrink-0 text-primary" />
                <div className="flex flex-col gap-1">
                  <strong className="text-card">{t(`about.promise.${n}.title`)}</strong>
                  <span>{t(`about.promise.${n}.body`)}</span>
                </div>
              </li>
            ))}
          </ul>
        </DocSection>
        <DocSection id="about-flow" title={title("flow")}>
          <ol className="flex flex-col">
            {FLOW.map((step, index) => (
              <li key={step} className="stage-line relative flex gap-4 pb-6 last:pb-0">
                <StepNumber value={index + 1} />
                <div className="flex flex-col gap-1 pt-1">
                  <strong className="text-card">{t(`about.flow.${step}.title`)}</strong>
                  <span className="max-w-[60ch]">{t(`about.flow.${step}.body`)}</span>
                </div>
              </li>
            ))}
          </ol>
        </DocSection>
        <DocSection id="about-trust" title={title("trust")}>
          <p className="max-w-[65ch]">{t("about.trust.body")}</p>
          <Link to="/privacy" className={buttonStyles({ variant: "link", className: "-ms-2 self-start" })}>
            <Icon name="shield" />
            {t("about.trust.link")}
          </Link>
        </DocSection>
        <DocSection id="about-contact" title={title("contact")} retired={RETIRED.contact}>
          <p className="max-w-[65ch]">{t("about.contact.body")}</p>
          <dl className="grid gap-3 md:grid-cols-2">
            <ContactItem
              icon="headset"
              label={t("home.contact.callCenterLabel")}
              value={t("home.contact.callCenter")}
              href={contactHref("tel", t("home.contact.callCenter"))}
            />
            <ContactItem
              icon="mail"
              label={t("home.contact.emailLabel")}
              value={email}
              href={contactHref("mail", email)}
            />
          </dl>
          <LifeLine />
        </DocSection>
        <DocSection id="about-photos" title={title("photos")}>
          <Credits />
        </DocSection>
      </SectionNav>
    </div>
  );
}
