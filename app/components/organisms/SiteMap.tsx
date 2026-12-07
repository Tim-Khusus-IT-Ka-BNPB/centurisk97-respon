import {
  BrandLockup,
  FooterAddress,
  FooterChannels,
  FooterColumn,
  FooterLink,
  KrisLogo,
  SiteFooter,
} from "@centurisk97/platform/kit";
import { CONTACT_SOCIAL, contactHref } from "../../lib/docs";
import { FOOTER_ABOUT, FOOTER_HELP, FOOTER_SERVICES, type NavItem } from "../../lib/nav";
import { SiteLink } from "../../lib/siteLink";
import { useText } from "../../lib/text";

// What respon puts in the kit's footer, the site map that closes every public page: the BNPB block, then the
// service, help and about columns. The only number in it is the call center's, never 112, so no tap in a pocket
// rings it.
export function SiteMap() {
  const t = useText();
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
