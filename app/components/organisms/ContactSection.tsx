import { Icon } from "@centurisk97/platform/kit";
import { CONTACT_ROWS, CONTACT_SOCIAL } from "../../lib/docs";
import { SECTION_TITLE } from "../../lib/look";
import { useText } from "../../lib/text";
import { ContactLines } from "./ContactLines";

export function ContactSection() {
  const t = useText();
  return (
    <section
      aria-labelledby="contact-heading"
      className="grid grid-cols-[minmax(0,1fr)] gap-x-10 gap-y-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]"
    >
      <div className="flex flex-col gap-1.5">
        <h2 id="contact-heading" className={SECTION_TITLE}>
          {t("home.contact.title")}
        </h2>
        <p className="text-muted">{t("home.contact.organisation")}</p>
      </div>
      <div className="flex flex-col gap-4">
        <ContactLines
          className="sm:grid-cols-2 sm:[&>:last-child]:col-span-2"
          rows={CONTACT_ROWS.map(({ label, value, link }) => ({ label: t(label), value: t(value), link }))}
        />
        <div className="flex flex-col gap-1 border-t border-line pt-4">
          <h3 className="text-meta text-muted">{t("home.contact.channels")}</h3>
          <ul className="flex flex-wrap gap-x-6">
            {CONTACT_SOCIAL.map(({ key, href }) => (
              <li key={key}>
                <a
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-target-min items-center gap-1.5 font-medium text-ink no-underline underline-offset-4 wrap-anywhere hover:text-primary hover:underline"
                >
                  {t(key)}
                  <Icon name="arrowUpRight" className="size-4 text-muted" />
                </a>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
