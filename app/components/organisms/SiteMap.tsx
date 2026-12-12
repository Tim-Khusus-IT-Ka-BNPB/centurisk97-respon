import {
  BrandLockup,
  FooterAddress,
  FooterChannels,
  FooterColumn,
  FooterLink,
  KrisLogo,
  SiteFooter,
  useHydrated,
} from "@centurisk97/platform/kit";
import { inIosApp } from "../../lib/device";
import { APP_STORES, CONTACT_SOCIAL, contactHref } from "../../lib/docs";
import { FOOTER_ABOUT, FOOTER_HELP, FOOTER_SERVICES, type NavItem } from "../../lib/nav";
import { SiteLink } from "../../lib/siteLink";
import { useText } from "../../lib/text";

// What respon puts in the kit's footer, the site map that closes every public page: the BNPB block, then the
// service, help and about columns. The only number in it is the call center's, never 112, so no tap in a pocket
// rings it. The apps' stores are offered only outside the apps.
export function SiteMap() {
  const t = useText();
  const inApp = useHydrated() && inIosApp();
  const callCenter = t("home.contact.callCenter");
  const lines = (items: readonly NavItem[]) =>
    items.map(({ to, label }) => (
      <FooterLink key={to} href={to} link={SiteLink}>
        {t(label)}
      </FooterLink>
    ));
  return (
    <SiteFooter
      label={t("nav.footer.label")}
      lead={
        <>
          <BrandLockup tone="hero" name={t("app.brand")} organisation={t("home.contact.organisation")} />
          <KrisLogo place="footer" alt={t("app.krisLogo")} />
          <FooterAddress
            organisation={t("home.contact.organisation")}
            address={t("home.contact.address")}
            email={{ href: contactHref("mail", t("home.contact.email")), label: t("home.contact.email") }}
          />
          {inApp ? null : (
            <div className="standalone:hidden">
              <h3 className="pt-3 text-meta font-semibold text-on-hero">{t("nav.footer.apps")}</h3>
              <ul className="mt-3 flex flex-wrap items-center gap-3">
                {APP_STORES.map(({ key, href, badge, size }) => (
                  <li key={href}>
                    <a
                      href={href}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex min-h-target-min items-center rounded-lg"
                    >
                      <img
                        src={badge}
                        alt={t(key)}
                        width={size.width}
                        height={size.height}
                        className={`${size.look} w-auto`}
                      />
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      }
    >
      <FooterColumn id="footer-services" title={t("nav.footer.services")}>
        {lines(FOOTER_SERVICES)}
      </FooterColumn>
      <FooterColumn id="footer-help" title={t("nav.footer.help")}>
        {lines(FOOTER_HELP)}
        <FooterLink href={contactHref("tel", callCenter)} icon="headset">
          {t("nav.footer.callCenter")}
        </FooterLink>
      </FooterColumn>
      <FooterColumn
        id="footer-about"
        title={t("nav.footer.about")}
        after={
          <FooterChannels
            title={t("home.contact.channels")}
            channels={CONTACT_SOCIAL.map(({ key, href }) => ({ href, name: t(key) }))}
          />
        }
      >
        {lines(FOOTER_ABOUT)}
      </FooterColumn>
    </SiteFooter>
  );
}
