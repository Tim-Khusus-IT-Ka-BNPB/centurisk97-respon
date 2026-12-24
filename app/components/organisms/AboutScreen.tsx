import { buttonStyles, DocSection, Emblem, Icon, SectionNav } from "@centurisk97/platform/kit";
import { Link } from "react-router";
import { cn } from "../../lib/cn";
import { READING } from "../../lib/look";
import { useText } from "../../lib/text";
import { ContactLines } from "./ContactLines";
import { LifeLine } from "./LifeLine";

const APP = { appName: "app.name" };
const SECTIONS = ["who", "promise", "flow", "trust", "contact"] as const;
type AboutSection = (typeof SECTIONS)[number];
// Section addresses the trim retired, landing on the section that took them over.
const RETIRED: Partial<Record<AboutSection, readonly string[]>> = {
  who: ["about-what"],
  contact: ["about-emergency"],
};
const PROMISES = [1, 2, 3] as const;
const FLOW = ["receive", "check", "act"] as const;

// About: who runs the service, what it promises, what happens to a report, why to trust it, and how
// to reach BNPB. How to report lives in help.
export function AboutScreen() {
  const t = useText();
  const title = (id: AboutSection) => t(`about.${id}.title`, APP);
  return (
    <div className={cn("flex flex-col gap-10 md:gap-14", READING)}>
      <div className="flex flex-wrap items-center gap-4">
        <Link to="/report" className={buttonStyles({ variant: "accent", size: "main", className: "w-full md:w-auto" })}>
          <Icon name="send" />
          {t("about.action")}
        </Link>
        <p className="text-muted">{t("about.action.note")}</p>
      </div>
      <SectionNav label={t("nav.onThisPage")} items={SECTIONS.map((id) => ({ id: `about-${id}`, label: title(id) }))}>
        <DocSection id="about-who" title={title("who")} retired={RETIRED.who}>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:gap-5">
            <Emblem size={40} className="size-14" />
            <p className="max-w-[54ch] text-pretty text-card md:text-page md:leading-normal">{t("about.who.body")}</p>
          </div>
        </DocSection>
        <DocSection id="about-promise" title={title("promise")}>
          <ul className="flex flex-col">
            {PROMISES.map((n) => (
              <li
                key={n}
                className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 border-t border-line py-4 md:grid-cols-[auto_13rem_minmax(0,1fr)] md:gap-x-4"
              >
                <Icon name="check" className="mt-0.5 size-5 text-primary" />
                <strong className="text-card font-bold">{t(`about.promise.${n}.title`)}</strong>
                <span className="col-start-2 text-pretty md:col-start-3">{t(`about.promise.${n}.body`)}</span>
              </li>
            ))}
          </ul>
        </DocSection>
        <DocSection id="about-flow" title={title("flow")}>
          <ol className="flex flex-col pt-1">
            {FLOW.map((step, index) => (
              <li
                key={step}
                className="stage-line relative grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 pb-8 last:pb-0 not-last:before:bg-primary/40! md:grid-cols-[auto_13rem_minmax(0,1fr)]"
              >
                <span
                  aria-hidden="true"
                  className="flex size-8 items-center justify-center rounded-full border-2 border-primary bg-bg text-meta font-bold text-primary tabular-nums"
                >
                  {index + 1}
                </span>
                <strong className="self-center text-heading md:self-start">{t(`about.flow.${step}.title`)}</strong>
                <span className="col-start-2 max-w-[60ch] text-pretty md:col-start-3 md:pt-1">
                  {t(`about.flow.${step}.body`)}
                </span>
              </li>
            ))}
          </ol>
        </DocSection>
        <DocSection id="about-trust" title={title("trust")}>
          <p className="max-w-[62ch] text-pretty">{t("about.trust.body")}</p>
          <Link to="/privacy" className={buttonStyles({ variant: "link", className: "-ms-2 self-start" })}>
            <Icon name="shield" />
            {t("about.trust.link")}
          </Link>
        </DocSection>
        <DocSection id="about-contact" title={title("contact")} retired={RETIRED.contact}>
          <p className="max-w-[62ch] text-pretty">{t("about.contact.body")}</p>
          <ContactLines
            className="md:grid-cols-2"
            rows={[
              { label: t("home.contact.callCenterLabel"), value: t("home.contact.callCenter"), link: "tel" },
              { label: t("home.contact.emailLabel"), value: t("home.contact.email"), link: "mail" },
            ]}
          />
          <LifeLine />
        </DocSection>
      </SectionNav>
    </div>
  );
}
