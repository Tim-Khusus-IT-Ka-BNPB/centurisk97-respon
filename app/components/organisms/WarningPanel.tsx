import { Button, Icon, Notice } from "@centurisk97/platform/kit";
import { type FormEvent, type RefObject, useEffect, useRef, useState } from "react";
import type { PlaceResults } from "../../../src/contract/card";
import { ALL_HAZARDS, MAX_DISTRICTS, WARNING_HAZARDS } from "../../../src/domain/warnings";
import { type Answer, getJson, postJson, postOnly, putJson } from "../../lib/clientApi";
import { SECTION_TITLE } from "../../lib/look";
import { isLost, withinTimeout } from "../../lib/network";
import { devicePush, type PushBrowser, type PushPhone } from "../../lib/push";
import { limitText } from "../../lib/status";
import { useText } from "../../lib/text";

type District = { readonly code: string; readonly name: string; readonly regencyName?: string };
type View = { readonly districts: District[]; readonly hazards: number | null; readonly threshold: number | null };

type Panel =
  | { readonly kind: "checking" | "unsupported" | "shut" | "denied" }
  | { readonly kind: "on"; readonly view: View }
  // Picking: a phone warned of nothing, or one changing what it has.
  | { readonly kind: "picking"; readonly before: View | null };

type Said = "stopped" | "failed" | "needDistrict" | "needHazard" | "denied" | null;

// An answer that a dead line never brings is one that did not come.
const inTime = async <T,>(asked: Promise<Answer<T>>): Promise<Answer<T>> => {
  const answer = await withinTimeout(asked);
  return isLost(answer) ? { kind: "unreachable" } : answer;
};

type Found = District & { readonly regencyName: string };

const districtsOf = (items: PlaceResults["items"]): Found[] => [
  ...new Map(
    items
      .filter((item) => item.level !== "regency")
      .map((item) => {
        const code = item.level === "district" ? item.code : item.code.slice(0, 8);
        const name = item.level === "district" ? item.name : (item.districtName as string);
        return [code, { code, name, regencyName: item.regencyName }] as const;
      }),
  ).values(),
];

// What the last press of the search came to; typing another word leaves it behind.
type Search =
  | { readonly kind: "asked" }
  | { readonly kind: "found"; readonly districts: readonly Found[] }
  | { readonly kind: "said"; readonly words: string };

function DistrictSearch({
  onPick,
  picked,
  field,
}: {
  readonly onPick: (district: District) => void;
  readonly picked: readonly District[];
  readonly field: RefObject<HTMLInputElement | null>;
}) {
  const t = useText();
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState<Search | null>(null);
  // The search whose answer is waited for: an earlier one's comes to nothing.
  const latest = useRef<Search | null>(null);
  const settle = (next: Search | null) => {
    latest.current = next;
    setSearch(next);
  };
  const find = async () => {
    if (search?.kind === "asked") return;
    const word = query.trim();
    if (word.length < 3) {
      settle({ kind: "said", words: t("info.search.short") });
      field.current?.focus();
      return;
    }
    const asked: Search = { kind: "asked" };
    settle(asked);
    const answer = await inTime(getJson<PlaceResults>(`/places/search?q=${encodeURIComponent(word)}`));
    if (latest.current !== asked) return;
    if (answer.kind === "refused" && answer.status === 429)
      return settle({ kind: "said", words: limitText(t, answer.envelope, Date.now()) });
    if (answer.kind !== "ok") return settle({ kind: "said", words: t("info.search.unreachable") });
    const districts = districtsOf(answer.body.items);
    settle(districts.length === 0 ? { kind: "said", words: t("info.warn.search.none") } : { kind: "found", districts });
  };
  if (picked.length >= MAX_DISTRICTS) return <p className="text-meta text-muted">{t("info.warn.full")}</p>;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex min-w-0 flex-1 flex-col gap-1.5">
          <span className="font-semibold">{t("info.warn.search.label")}</span>
          <input
            ref={field}
            type="search"
            value={query}
            maxLength={60}
            onChange={(event) => {
              setQuery(event.target.value);
              settle(null);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                void find();
              }
            }}
            className="min-h-target rounded-control border border-control bg-surface px-3 text-ink"
          />
        </label>
        <Button
          type="button"
          variant="secondary"
          busyLabel={search?.kind === "asked" ? t("common.loading") : null}
          onClick={() => void find()}
        >
          {t("info.warn.search.submit")}
        </Button>
      </div>
      <p role="status" className="text-meta text-muted empty:hidden">
        {search?.kind === "said" ? search.words : null}
      </p>
      {search?.kind === "found" ? (
        <ul className="flex flex-col gap-2">
          {search.districts.map((district) => {
            const isPicked = picked.some((one) => one.code === district.code);
            return (
              <li
                key={district.code}
                className="flex items-center justify-between gap-3 rounded-control border border-line px-3 py-1.5"
              >
                {t("info.warn.district", { name: district.name, regency: district.regencyName })}
                {/* A second press adds nothing and takes nothing off: that is the chosen one's own button above. */}
                <Button
                  type="button"
                  variant="secondary"
                  size="min"
                  aria-disabled={isPicked ? true : undefined}
                  className="shrink-0 aria-disabled:cursor-default aria-disabled:border-transparent aria-disabled:bg-selected aria-disabled:text-primary"
                  onClick={isPicked ? undefined : () => onPick(district)}
                >
                  <Icon name={isPicked ? "check" : "plus"} className="size-4" />
                  {t(isPicked ? "feed.filter.selected" : "info.warn.add")}
                </Button>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

function Picker({
  before,
  onSave,
  onCancel,
  said,
  busy,
}: {
  readonly busy: boolean;
  readonly before: View | null;
  readonly onSave: (districts: District[], hazards: number, threshold: number) => void;
  readonly onCancel: () => void;
  readonly said: Said;
}) {
  const t = useText();
  const [districts, setDistricts] = useState<District[]>(before?.districts ?? []);
  const [hazards, setHazards] = useState(before?.hazards ?? ALL_HAZARDS);
  const [threshold, setThreshold] = useState(before?.threshold ?? 1);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSave(districts, hazards, threshold);
  };
  // It opens in place of the button pressed, which held the focus.
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => form.current?.focus(), []);
  const place = useRef<HTMLInputElement>(null);
  // Over the chosen ones, for the focus of a button that goes: one taken off, or the last that could be added.
  const chosen = useRef<HTMLLegendElement>(null);
  return (
    <form
      ref={form}
      tabIndex={-1}
      aria-labelledby="info-warn"
      onSubmit={submit}
      className="grid scroll-mt-24 grid-cols-[minmax(0,1fr)] gap-x-10 gap-y-6 border-t border-line pt-5 outline-none md:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)]"
      noValidate
    >
      <fieldset className="flex min-w-0 flex-col gap-2 md:max-lg:col-span-2">
        <legend ref={chosen} tabIndex={-1} className="mb-2 font-semibold">
          {t("info.warn.picked", { count: districts.length })}
        </legend>
        {districts.length > 0 ? (
          <ul className="flex flex-wrap gap-2">
            {districts.map((district) => (
              <li key={district.code}>
                <Button
                  type="button"
                  variant="secondary"
                  size="min"
                  aria-label={t("info.warn.remove", { name: district.name })}
                  onClick={() => {
                    setDistricts(districts.filter((one) => one.code !== district.code));
                    chosen.current?.focus();
                  }}
                >
                  {district.name}
                  <Icon name="circleX" className="size-4" />
                </Button>
              </li>
            ))}
          </ul>
        ) : null}
        <DistrictSearch
          picked={districts}
          field={place}
          onPick={(district) => {
            setDistricts([...districts, district]);
            if (districts.length + 1 >= MAX_DISTRICTS) chosen.current?.focus();
          }}
        />
        {said === "needDistrict" ? <p className="text-meta text-danger">{t("info.warn.needDistrict")}</p> : null}
      </fieldset>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 font-semibold">{t("info.warn.hazards")}</legend>
        {WARNING_HAZARDS.map(([code, bit]) => (
          <label key={code} className="flex min-h-target-min items-center gap-3">
            <input
              type="checkbox"
              className="size-5"
              checked={(hazards & bit) !== 0}
              onChange={() => setHazards(hazards ^ bit)}
            />
            {t(`info.warn.hazard.${code}`)}
          </label>
        ))}
        {said === "needHazard" ? <p className="text-meta text-danger">{t("info.warn.needHazard")}</p> : null}
      </fieldset>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 font-semibold">{t("info.warn.threshold")}</legend>
        {[1, 2, 3].map((level) => (
          <label key={level} className="flex min-h-target-min items-center gap-3">
            <input
              type="radio"
              name="threshold"
              className="size-5"
              checked={threshold === level}
              onChange={() => setThreshold(level)}
            />
            {t(`info.warn.threshold.${level}`)}
          </label>
        ))}
      </fieldset>
      <div className="col-span-full flex flex-wrap gap-3">
        <Button type="submit" variant="primary" disabled={busy}>
          <Icon name="bell" className="size-5" />
          {before ? t("info.warn.update") : t("info.warn.save")}
        </Button>
        <Button type="button" variant="secondary" onClick={onCancel}>
          {t("info.warn.cancel")}
        </Button>
      </div>
    </form>
  );
}

// A phone warned of up to three districts' outlook (M07 TASK-002). Needs the page's service worker,
// so it shows only once the page runs in the browser.
export function WarningPanel({ push: given }: { readonly push?: PushBrowser }) {
  const t = useText();
  const [push] = useState(() => given ?? devicePush());
  const [panel, setPanel] = useState<Panel>({ kind: "checking" });
  const [said, setSaid] = useState<Said>(null);
  const [busy, setBusy] = useState(false);
  // A phone warned of nothing sees one button; its questions come once it is pressed.
  const [asking, setAsking] = useState(false);
  // What was pressed goes away with the form or the state it closes, so the focus goes to the panel's title.
  const title = useRef<HTMLHeadingElement>(null);
  const toTitle = () => title.current?.focus();

  useEffect(() => {
    let live = true;
    const settle = (next: Panel) => live && setPanel(next);
    void (async () => {
      // Shut first: a browser is never asked to be installed for warnings that are off.
      const key = await getJson<{ publicKey: string | null }>("/warnings/key");
      if (key.kind !== "ok" || key.body.publicKey === null) return settle({ kind: "shut" });
      if (!(await push.supported())) return settle({ kind: "unsupported" });
      if (push.denied()) return settle({ kind: "denied" });
      const current = await push.current();
      if (current === null) return settle({ kind: "picking", before: null });
      const view = await postJson<View>("/warnings/status", { endpoint: current.phone.endpoint });
      settle(
        view.kind === "ok" && view.body.districts.length > 0
          ? { kind: "on", view: view.body }
          : { kind: "picking", before: null },
      );
    })();
    return () => {
      live = false;
    };
  }, [push]);

  const save = async (districts: District[], hazards: number, threshold: number) => {
    if (districts.length === 0) return setSaid("needDistrict");
    if (hazards === 0) return setSaid("needHazard");
    setBusy(true);
    setSaid(null);
    const key = await getJson<{ publicKey: string | null }>("/warnings/key");
    const subscribed =
      key.kind === "ok" && key.body.publicKey !== null
        ? ((await push.current()) ?? (await push.subscribe(key.body.publicKey)))
        : null;
    if (subscribed === null) {
      setBusy(false);
      return setSaid(push.denied() ? "denied" : "failed");
    }
    const phone: PushPhone = subscribed.phone;
    const kept = await putJson<View>("/warnings", {
      ...phone,
      districts: districts.map((district) => district.code),
      hazards,
      threshold,
    });
    setBusy(false);
    if (kept.kind !== "ok") return setSaid("failed");
    setPanel({ kind: "on", view: kept.body });
    toTitle();
  };

  // A phone that lost its subscription some other way is warned of nothing already.
  const stop = async () => {
    setBusy(true);
    const current = await push.current();
    if (current !== null) {
      const stopped = await postOnly("/warnings/stop", { endpoint: current.phone.endpoint });
      if (stopped.kind !== "ok") {
        setBusy(false);
        return setSaid("failed");
      }
      await current.stop();
    }
    setBusy(false);
    setSaid("stopped");
    setAsking(false);
    setPanel({ kind: "picking", before: null });
    toTitle();
  };

  // Warnings this service cannot send are not offered at all (externally blocked features are removed).
  if (panel.kind === "checking" || panel.kind === "shut") return null;
  const closed = panel.kind === "picking" && panel.before === null && !asking;
  return (
    <section aria-labelledby="info-warn" aria-busy={busy} className="bg-shoal">
      <div className="mx-auto flex max-w-[72rem] flex-col gap-5 px-4 py-8 md:px-6 lg:py-10">
        <div className="grid grid-cols-[minmax(0,1fr)] items-center gap-x-12 gap-y-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
          <div className="flex flex-col gap-1.5">
            <h2 ref={title} id="info-warn" tabIndex={-1} className={SECTION_TITLE}>
              {t("info.warn.title")}
            </h2>
            <p className="max-w-[65ch] text-pretty text-muted">{t("info.warn.lead")}</p>
          </div>
          {closed ? (
            <Button
              type="button"
              variant="primary"
              size="main"
              className="md:justify-self-start"
              onClick={() => {
                setSaid(null);
                setAsking(true);
              }}
            >
              <Icon name="bell" className="size-5" />
              {t("info.warn.save")}
            </Button>
          ) : null}
          {panel.kind === "on" ? (
            <div className="flex flex-col gap-3">
              <p className="font-semibold">
                {t("info.warn.on", {
                  districts: panel.view.districts.map((district) => district.name).join(", "),
                  level: t(`info.warn.threshold.${panel.view.threshold}`),
                })}
              </p>
              <div className="flex flex-wrap gap-3">
                <Button variant="secondary" onClick={() => setPanel({ kind: "picking", before: panel.view })}>
                  {t("info.warn.change")}
                </Button>
                <Button variant="secondary" disabled={busy} onClick={() => void stop()}>
                  <Icon name="bellOff" className="size-5" />
                  {t("info.warn.stop")}
                </Button>
              </div>
            </div>
          ) : null}
        </div>
        {panel.kind === "unsupported" ? <Notice kind="info">{t("info.warn.unsupported")}</Notice> : null}
        {panel.kind === "denied" || said === "denied" ? <Notice kind="error">{t("info.warn.denied")}</Notice> : null}
        {said === "failed" ? <Notice kind="error">{t("info.warn.failed")}</Notice> : null}
        {said === "stopped" ? <Notice kind="info">{t("info.warn.stopped")}</Notice> : null}
        {panel.kind === "picking" && !closed ? (
          <Picker
            before={panel.before}
            said={said}
            busy={busy}
            onSave={(districts, hazards, threshold) => void save(districts, hazards, threshold)}
            onCancel={() => {
              if (panel.before) setPanel({ kind: "on", view: panel.before });
              else setAsking(false);
              toTitle();
            }}
          />
        ) : null}
      </div>
    </section>
  );
}
