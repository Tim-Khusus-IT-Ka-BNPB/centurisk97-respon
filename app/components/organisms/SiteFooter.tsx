import { BrandLockup, Icon, KrisLogo } from "@centurisk97/platform/kit";
import type { ReactNode } from "react";
import { cn } from "../../lib/cn";
import { CONTACT_SOCIAL, contactHref } from "../../lib/docs";
import { FOOTER_ABOUT, FOOTER_HELP, FOOTER_SERVICES, type NavItem } from "../../lib/nav";
import { useText } from "../../lib/text";
import { PlaceLink } from "./PlaceLink";

// A handle or an address has no space to wrap at: at large text it breaks anywhere, never widening the page.
const link =
  "inline-flex min-h-target-min items-center gap-2 text-body text-on-hero-muted no-underline underline-offset-4 wrap-anywhere hover:text-on-hero hover:underline";

const channel =
  "block min-h-target-min py-2.5 text-body text-on-hero-muted no-underline underline-offset-4 wrap-anywhere hover:text-on-hero hover:underline";

// A channel's name with its arrow held to its last letter: the arrow ends the name wherever it wraps, and a
// handle too long for the line (large text, a narrow phone) still breaks rather than widen the page.
function ChannelName({ name }: { readonly name: string }) {
  const letters = Array.from(name);
  return (
    <>
      {letters.slice(0, -1).join("")}
      <span className="whitespace-nowrap">
        {letters.at(-1)}
        <Icon name="arrowUpRight" className="ms-1 inline size-4 align-[-0.125em]" />
      </span>
    </>
  );
}

function Column({
  id,
  title,
  items,
  children,
  after,
}: {
  readonly id: string;
  readonly title: string;
  readonly items: readonly NavItem[];
  readonly children?: ReactNode;
  // What follows the column's links under a heading of its own.
  readonly after?: ReactNode;
}) {
  const t = useText();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h2 id={id} className="text-body font-bold text-on-hero">
        {title}
      </h2>
      <ul className="flex flex-col">
        {items.map(({ to, label }) => (
          <li key={to}>
            <PlaceLink to={to} marked={false} className={() => link}>
              {t(label)}
            </PlaceLink>
          </li>
        ))}
        {children}
      </ul>
      {after}
    </section>
  );
}

// The site map that closes every public page: the BNPB block, then the service, help and about
// columns. The only number in it is the call center's, never 112, so no tap in a pocket rings it.
export function SiteFooter({ width }: { readonly width: string }) {
  const t = useText();
  const callCenter = t("home.contact.callCenter");
  return (
    <footer className="bg-hero text-on-hero-muted [--focus:var(--on-hero)]">
      <nav
        aria-label={t("nav.footer.label")}
        className={cn(
          "mx-auto grid gap-8 px-4 py-10 md:grid-cols-3 md:px-6 md:py-14 lg:grid-cols-[minmax(0,1.3fr)_repeat(3,minmax(0,1fr))]",
          width,
        )}
      >
        <div className="flex flex-col gap-4 md:col-span-3 lg:col-span-1">
          <BrandLockup tone="hero" name={t("app.brand")} organisation={t("home.contact.organisation")} />
          <KrisLogo place="footer" alt={t("app.krisLogo")} />
          <address className="flex flex-col gap-1 text-meta not-italic">
            <span className="font-semibold text-on-hero">{t("home.contact.organisation")}</span>
            <span>{t("home.contact.address")}</span>
            <a href={contactHref("mail", t("home.contact.email"))} className={cn(link, "text-meta")}>
              {t("home.contact.email")}
            </a>
          </address>
        </div>
        <Column id="footer-services" title={t("nav.footer.services")} items={FOOTER_SERVICES} />
        <Column id="footer-help" title={t("nav.footer.help")} items={FOOTER_HELP}>
          <li>
            <a href={contactHref("tel", callCenter)} className={link}>
              <Icon name="headset" className="size-5 shrink-0" />
              {t("nav.footer.callCenter")}
            </a>
          </li>
        </Column>
        <Column
          id="footer-about"
          title={t("nav.footer.about")}
          items={FOOTER_ABOUT}
          after={
            <>
              <h3 className="pt-3 text-meta font-semibold text-on-hero">{t("home.contact.channels")}</h3>
              {/* Each channel keeps its own row. Its arrow rides on the name's last word, so a wrapped name
                  ends with it, never at the column's far edge. */}
              <ul className="flex flex-col gap-1">
                {CONTACT_SOCIAL.map(({ key, href }) => (
                  <li key={key}>
                    <a href={href} target="_blank" rel="noopener noreferrer" className={channel}>
                      <ChannelName name={t(key)} />
                    </a>
                  </li>
                ))}
              </ul>
            </>
          }
        />
      </nav>
    </footer>
  );
}
