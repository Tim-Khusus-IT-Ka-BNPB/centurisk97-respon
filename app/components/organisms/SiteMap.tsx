import { BrandLockup, FooterLink, Icon, KrisLogo, SiteFooter, useHydrated } from "@centurisk97/platform/kit";
import type { ReactNode } from "react";
import { cn } from "../../lib/cn";
import { inIosApp } from "../../lib/device";
import { APP_STORES, CONTACT_SOCIAL, contactHref } from "../../lib/docs";
import { FOOTER_PLACES } from "../../lib/nav";
import { SiteLink } from "../../lib/siteLink";
import { useText } from "../../lib/text";

// The kit's footer with its parts one under the other on hairlines, close together: in columns of their own they
// ran longer than most pages on a phone.
const CLOSE =
  "contents [&>footer>nav]:flex [&>footer>nav]:flex-col [&>footer>nav]:gap-3.5 [&>footer>nav]:py-6 md:[&>footer>nav]:py-8";

// Two columns on a phone, the same six for the places and the channels on a wide screen, and one where the text is
// so large that no two fit. A short word (Balinese "Indik") is still a full target.
const CELLS =
  "grid grid-cols-[repeat(auto-fill,minmax(min(100%,8.5rem),1fr))] gap-x-4 *:flex lg:grid-cols-6 [&_a]:min-w-target-min [&_a]:leading-snug";

function NewTab({
  href,
  className,
  children,
}: {
  readonly href: string;
  readonly className: string;
  readonly children: ReactNode;
}) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={className}>
      {children}
    </a>
  );
}

// The footer that closes every public page: BNPB, its marks, the apps and how to reach it, then every place of the
// site, then BNPB's channels. The only number in it is the call center's, never 112, so no tap in a pocket rings
// it. The apps' stores are offered only outside the apps.
export function SiteMap() {
  const t = useText();
  const inApp = useHydrated() && inIosApp();
  return (
    <div className={CLOSE}>
      <SiteFooter
        label={t("nav.footer.label")}
        lead={
          <>
            <div className="flex flex-wrap items-center gap-x-8 gap-y-3 [&_span]:text-balance">
              <BrandLockup tone="hero" name={t("app.brand")} organisation={t("home.contact.organisation")} />
              <KrisLogo place="footer" alt={t("app.krisLogo")} />
              {inApp ? null : (
                <ul
                  aria-label={t("nav.footer.apps")}
                  className="flex flex-wrap items-center gap-3 lg:ms-auto standalone:hidden"
                >
                  {APP_STORES.map(({ key, href, badge, size }) => (
                    <li key={href}>
                      <NewTab href={href} className="flex min-h-target-min items-center rounded-lg">
                        <img
                          src={badge}
                          alt={t(key)}
                          width={size.width}
                          height={size.height}
                          className={cn(size.look, "w-auto")}
                        />
                      </NewTab>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <address className="flex flex-wrap items-center gap-x-8 text-meta not-italic">
              <span className="text-balance">{t("home.contact.address")}</span>
              <ul className="flex flex-wrap gap-x-6 *:flex [&_a]:text-meta [&_a]:font-medium [&_a]:text-on-hero">
                <FooterLink href={contactHref("tel", t("home.contact.callCenter"))}>
                  {t("nav.footer.callCenter")}
                </FooterLink>
                <FooterLink href={contactHref("mail", t("home.contact.email"))}>{t("home.contact.email")}</FooterLink>
              </ul>
            </address>
          </>
        }
      >
        <ul className={cn(CELLS, "border-t border-on-hero/20 pt-3")}>
          {FOOTER_PLACES.map(({ to, label }) => (
            <FooterLink key={to} href={to} link={SiteLink}>
              {t(label)}
            </FooterLink>
          ))}
        </ul>
        <section aria-labelledby="footer-channels" className="border-t border-on-hero/20 pt-4">
          <h2 id="footer-channels" className="mb-1 text-body font-bold text-on-hero">
            {t("home.contact.channels")}
          </h2>
          <ul className={CELLS}>
            {CONTACT_SOCIAL.map(({ key, href }) => {
              // The channel by its name; its handle is read out, and stands in full on Nomor penting.
              const name = t(key).replace(/ @.*/, "");
              const last = name.lastIndexOf(" ") + 1;
              return (
                <FooterLink key={key} href={href} link={NewTab}>
                  <span>
                    {name.slice(0, last)}
                    {/* The arrow keeps to the name's last word where the name wraps. */}
                    <span className="whitespace-nowrap">
                      {name.slice(last)}
                      <Icon name="arrowUpRight" className="ms-1.5 inline size-4 align-[-0.125em]" />
                    </span>
                    <span className="sr-only">{t(key).slice(name.length)}</span>
                  </span>
                </FooterLink>
              );
            })}
          </ul>
        </section>
      </SiteFooter>
    </div>
  );
}
