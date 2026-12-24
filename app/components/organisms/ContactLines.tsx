import { cn } from "../../lib/cn";
import { contactHref } from "../../lib/docs";

export type ContactLine = {
  readonly label: string;
  readonly value: string;
  readonly link: Parameters<typeof contactHref>[0];
};

// Ways to reach an office on hairlines: what each is over the value, which is its link across the whole line, so a
// short number is no small target. A web page or a map opens in its own tab.
export function ContactLines({
  rows,
  className,
}: {
  readonly rows: readonly ContactLine[];
  readonly className?: string;
}) {
  return (
    <dl className={cn("grid grid-cols-[minmax(0,1fr)] gap-x-8", className)}>
      {rows.map(({ label, value, link }) => (
        <div key={label} className="flex min-w-0 flex-col border-t border-line pt-3 pb-2">
          <dt className="text-meta text-muted">{label}</dt>
          <dd className="min-w-0 tabular-nums wrap-anywhere">
            <a
              href={contactHref(link, value)}
              {...(link === "web" || link === "map" ? { target: "_blank", rel: "noopener noreferrer" } : {})}
              className="flex min-h-target-min items-center text-card font-semibold text-primary no-underline underline-offset-4 hover:underline"
            >
              {value}
            </a>
          </dd>
        </div>
      ))}
    </dl>
  );
}
