import type { IconName } from "@centurisk97/platform/kit";
import type { DeskSummary } from "../../../../src/contract/desk";
import type { Text } from "../../../../src/copy/text";

export type MenuItem = {
  readonly to: string;
  readonly icon: IconName;
  readonly label: string;
  // How many wait there, and of what.
  readonly count?: number | undefined;
  readonly unit?: string;
  // How many of it stopped, said in words.
  readonly stopped?: number;
  // Leads out of the desk, to a page anyone sees.
  readonly leaves?: true;
};

export type MenuGroup = { readonly label: string; readonly items: readonly MenuItem[] };

// The desk's menu under the report queues: a new page is one line here, in the group of the work it is for. An item
// this account may not open is left out, and so is a group with none.
export function deskMenu(t: Text, summary: DeskSummary | null): readonly MenuGroup[] {
  const may = (yes: boolean | undefined, item: MenuItem) => (yes ? [item] : []);
  const stopped = summary?.sourcesStopped ?? null;
  return [
    {
      label: t("desk.nav.handling"),
      items: [
        {
          to: "/desk/cases",
          icon: "clipboardCheck" as const,
          label: t("desk.cases.title"),
          count: summary?.casesProposed,
          unit: t("desk.cases.waiting"),
        },
        {
          to: "/desk/missing",
          icon: "userSearch" as const,
          label: t("missing.desk.title"),
          count: summary?.missingOpen,
        },
      ],
    },
    {
      label: t("desk.nav.watch"),
      items: [
        { to: "/desk/landslides", icon: "mountain" as const, label: t("desk.slides.title") },
        ...may(summary?.mayReadResponse, {
          to: "/desk/response",
          icon: "clock",
          label: t("desk.response.title"),
        }),
        ...may(stopped !== null, {
          to: "/desk/sources",
          icon: "database",
          label: t("desk.sources.title"),
          stopped: stopped ?? 0,
        }),
      ],
    },
    {
      label: t("desk.nav.manage"),
      items: [
        ...may(summary?.mayEditNumbers, { to: "/desk/numbers", icon: "phone", label: t("desk.nav.numbers") }),
        ...may(summary?.mayManageBlocks, {
          to: "/desk/blocks",
          icon: "messageCircleX",
          label: t("desk.nav.blocks"),
          count: summary?.blocksActive,
          unit: t("desk.blocks.unit"),
        }),
      ],
    },
    {
      label: t("desk.nav.public"),
      items: [
        { to: "/poster", icon: "scan" as const, label: t("desk.nav.poster"), leaves: true as const },
        { to: "/", icon: "send" as const, label: t("desk.nav.reportForm"), leaves: true as const },
      ],
    },
  ].filter(({ items }) => items.length > 0);
}
