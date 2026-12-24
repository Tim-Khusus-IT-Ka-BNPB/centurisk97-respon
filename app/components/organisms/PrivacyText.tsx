import { dateText } from "../../../src/copy/time";
import { PRIVACY } from "../../../src/domain/privacy";
import { cn } from "../../lib/cn";
import { PRIVACY_META, PRIVACY_SECTIONS, privacySectionId } from "../../lib/docs";
import { useText } from "../../lib/text";

const APP = { appName: "app.name" };

// The privacy text, read in place on the form and as its own page. The page numbers its sections.
export function PrivacyText({ headingLevel }: { readonly headingLevel: 2 | 3 }) {
  const t = useText();
  const page = headingLevel === 2;
  const Heading = page ? "h2" : "h3";
  return (
    // On the page only the words keep a reading measure: its hairlines run on to where the summary's panel ends.
    <div
      className={cn(
        "flex flex-col gap-4",
        page ? "leading-relaxed text-pretty [&_:is(p,ul)]:max-w-[65ch]" : "max-w-[65ch]",
      )}
    >
      {t("app.lang") === "id" ? null : <p className="text-meta text-muted">{t("privacy.translationNote")}</p>}
      <p>{t("privacy.intro", APP)}</p>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1 text-meta wrap-anywhere">
        {PRIVACY_META.map((part) => (
          <div key={part} className="contents">
            <dt className="text-muted">{t(`privacy.meta.${part}Label`)}</dt>
            <dd className="tabular-nums">
              {t(`privacy.meta.${part}`, { effectiveDate: dateText(t, PRIVACY.effectiveDate) })}
            </dd>
          </div>
        ))}
      </dl>
      {PRIVACY_SECTIONS.map(({ section, parts }, index) => {
        const items = parts.filter((part) => part.startsWith("item"));
        const id = privacySectionId(section, headingLevel);
        return (
          <section
            key={section}
            aria-labelledby={id}
            className={page ? "mt-6 flex flex-col gap-3 border-t border-line pt-8" : "flex flex-col gap-2 pt-2"}
          >
            <Heading
              id={id}
              className={
                page ? "scroll-mt-20 text-heading text-balance lg:scroll-mt-6" : "scroll-mt-4 text-body font-bold"
              }
            >
              {page ? (
                <>
                  <span className="me-2 text-muted tabular-nums">{index + 1}.</span>{" "}
                </>
              ) : null}
              {t(`privacy.${section}.title`)}
            </Heading>
            {parts
              .filter((part) => part === "p1")
              .map((part) => (
                <p key={part}>{t(`privacy.${section}.${part}`, APP)}</p>
              ))}
            {items.length > 0 ? (
              <ul className={cn("flex list-disc flex-col ps-5", page ? "gap-2 marker:text-muted" : "gap-1")}>
                {items.map((part) => (
                  <li key={part}>{t(`privacy.${section}.${part}`, APP)}</li>
                ))}
              </ul>
            ) : null}
            {parts
              .filter((part) => part === "p2")
              .map((part) => (
                <p key={part}>{t(`privacy.${section}.${part}`, APP)}</p>
              ))}
          </section>
        );
      })}
    </div>
  );
}
