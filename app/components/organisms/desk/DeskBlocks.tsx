import { Fragment } from "react";
import { Form, Link } from "react-router";
import { BLOCK_LISTS, type BlockList, type DeskBlocks } from "../../../../src/contract/blocks";
import type { DeskSummary } from "../../../../src/contract/desk";
import type { ErrorEnvelope } from "../../../../src/contract/errors";
import { limitText } from "../../../lib/status";
import { useText } from "../../../lib/text";
import { Button } from "../../atoms/Button";
import { Icon } from "../../atoms/Icon";
import { Notice } from "../../molecules/Notice";
import { Pagination } from "../../molecules/Pagination";
import { DeskShell } from "./DeskShell";
import { ALL_FILTERS, whenShort } from "./parts";

type Strike = DeskBlocks["blocks"][number]["strikes"][number];

const BASE = "/desk/blocks";
const chip =
  "inline-flex min-h-target-min items-center rounded-control border border-line px-3 text-ink no-underline aria-[current=page]:border-primary aria-[current=page]:bg-selected aria-[current=page]:font-semibold";
const listHref = (list: BlockList, page = 1) => `${BASE}?list=${list}${page === 1 ? "" : `&page=${page}`}`;

// The refused messages behind a block or a flag, newest first, each with why and when.
function Strikes({ strikes }: { readonly strikes: readonly Strike[] }) {
  const t = useText();
  return (
    <ol className="flex flex-col gap-2">
      {strikes.map((one) => (
        <li key={`${one.at.utc}-${one.text}`} className="flex flex-col gap-0.5 border-s-2 border-line ps-3">
          <span className="text-meta text-muted">
            {t(`desk.blocks.reason.${one.reason}`)}, {whenShort(t, one.at)}
          </span>
          <span className="break-words">{one.text}</span>
        </li>
      ))}
    </ol>
  );
}

// What the latest refused message showed of its sender: the browser and phone it named, and roughly
// where its address is and on whose network.
function Sender({ latest }: { readonly latest: Strike | undefined }) {
  const t = useText();
  const seen = (["device", "area", "network"] as const)
    .map((key) => [key, latest?.[key] ?? null] as const)
    .filter((pair): pair is readonly [(typeof pair)[0], string] => pair[1] !== null);
  if (seen.length === 0) return null;
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-meta">
      {seen.map(([key, value]) => (
        <Fragment key={key}>
          <dt className="text-muted">{t(`desk.blocks.sender.${key}`)}</dt>
          <dd className="break-words">{value}</dd>
        </Fragment>
      ))}
    </dl>
  );
}

// One button of a list of many: its name says which item it acts on, for those who hear it.
function Act({
  fields,
  label,
  item,
}: {
  readonly fields: Readonly<Record<string, string>>;
  readonly label: string;
  readonly item: string;
}) {
  return (
    <Form method="post">
      {Object.entries(fields).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <Button variant="secondary">
        {label}
        <span className="sr-only">, {item}</span>
      </Button>
    </Form>
  );
}

// "Obrolan diblokir": the devices and accounts Sigap's chat is closed to, or those that tried to misuse
// it this week, a page at a time, each with the latest messages behind it.
export function DeskBlocksView({
  view,
  summary,
  saved,
  envelope,
}: {
  readonly view: DeskBlocks;
  readonly summary: DeskSummary | null;
  readonly saved: "lifted" | "blocked" | null;
  readonly envelope: ErrorEnvelope | null;
}) {
  const t = useText();
  const unknown = t("desk.blocks.noNumber");
  return (
    <DeskShell place={{ filters: ALL_FILTERS, current: null, summary }} account={summary?.account.label ?? ""}>
      <div className="flex flex-col gap-1">
        <h1 className="text-page font-bold">{t("desk.blocks.title")}</h1>
        <p className="max-w-[65ch] text-muted">{t("desk.blocks.lead")}</p>
      </div>
      {saved !== null && envelope === null ? (
        <div role="status">
          <Notice kind="info">
            <p>{t(`desk.blocks.saved.${saved}`)}</p>
          </Notice>
        </div>
      ) : null}
      {envelope === null ? null : (
        <Notice kind={envelope.error.code.startsWith("limit.") ? "limit" : "error"}>
          <p>{limitText(t, envelope, Date.now())}</p>
        </Notice>
      )}
      <nav aria-label={t("desk.blocks.lists")} className="flex flex-wrap gap-2">
        {BLOCK_LISTS.map((one) => (
          <Link key={one} to={listHref(one)} aria-current={one === view.list ? "page" : undefined} className={chip}>
            {t(`desk.blocks.tab.${one}`, { n: view.counts[one] })}
          </Link>
        ))}
      </nav>
      {view.list === "blocked" ? (
        <section aria-labelledby="blocked" className="flex flex-col gap-3">
          <h2 id="blocked" className="text-card font-bold">
            {t("desk.blocks.active")}
          </h2>
          {view.blocks.length === 0 ? (
            <p className="flex items-start gap-3 text-muted">
              <Icon name="inbox" className="mt-0.5" />
              {t("desk.blocks.noneActive")}
            </p>
          ) : (
            <ul className="flex flex-col gap-4">
              {view.blocks.map((one) => (
                <li key={one.id} className="flex flex-col gap-3 card-surface p-4 md:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex min-w-0 flex-col gap-1">
                      <p className="font-bold">
                        {t(`desk.blocks.subject.${one.subject}`, { number: one.number ?? unknown })}
                      </p>
                      <p className="text-meta text-muted">
                        {one.blockedBy === null
                          ? t("desk.blocks.byStrikes", { until: whenShort(t, one.endsAt) })
                          : t("desk.blocks.byOfficer", { until: whenShort(t, one.endsAt), officer: one.blockedBy })}
                      </p>
                      <Sender latest={one.strikes[0]} />
                    </div>
                    <Act
                      fields={{ action: "lift", id: one.id }}
                      label={t("desk.blocks.lift")}
                      item={t(`desk.blocks.subject.${one.subject}`, { number: one.number ?? unknown })}
                    />
                  </div>
                  {one.strikes.length > 0 ? <Strikes strikes={one.strikes} /> : null}
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : (
        <section aria-labelledby="flagged" className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <h2 id="flagged" className="text-card font-bold">
              {t("desk.blocks.flagged")}
            </h2>
            <p className="max-w-[65ch] text-meta text-muted">{t("desk.blocks.flaggedLead")}</p>
          </div>
          {view.flagged.length === 0 ? (
            <p className="flex items-start gap-3 text-muted">
              <Icon name="inbox" className="mt-0.5" />
              {t("desk.blocks.noneFlagged")}
            </p>
          ) : (
            <ul className="flex flex-col gap-4">
              {view.flagged.map((one) => (
                <li key={`${one.subject}:${one.key}`} className="flex flex-col gap-3 card-surface p-4 md:p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex min-w-0 flex-col gap-1">
                      <p className="font-bold">
                        {t(`desk.blocks.subject.${one.subject}`, { number: one.number ?? unknown })}
                      </p>
                      <p className="text-meta text-muted">{t("desk.blocks.strikes", { n: one.total })}</p>
                      <Sender latest={one.strikes[0]} />
                    </div>
                    <Act
                      fields={{ action: "block", subject: one.subject, key: one.key }}
                      label={t(`desk.blocks.block.${one.subject}`)}
                      item={t(`desk.blocks.subject.${one.subject}`, { number: one.number ?? unknown })}
                    />
                  </div>
                  <Strikes strikes={one.strikes} />
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      <p className="max-w-[65ch] text-meta text-muted">
        {t("desk.blocks.whereNote")}{" "}
        <a href="https://db-ip.com" className="underline" rel="noreferrer">
          DB-IP
        </a>
        .
      </p>
      <Pagination
        page={view.page}
        pages={view.pageCount}
        hrefFor={(page) => listHref(view.list, page)}
        labels={{
          summary: t("desk.page", { page: view.page, pages: view.pageCount }),
          previous: t("desk.previous"),
          next: t("desk.next"),
        }}
      />
    </DeskShell>
  );
}
