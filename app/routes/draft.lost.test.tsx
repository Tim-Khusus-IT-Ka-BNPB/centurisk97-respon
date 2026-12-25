import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ComponentType } from "react";
import { createRoutesStub, Outlet, useRevalidator } from "react-router";
import { expect, test } from "vitest";
import { SAMPLE_DRAFTS } from "../../src/testing/samples";
import type { DraftPageData } from "../lib/draftTypes";
import { ALL_TEXTS } from "../testing/render";
import type { Args } from "../testing/routes";
import DraftRoute, * as draft from "./draft";

const Nothing = () => null;

// The page read again in place, as after a language is picked.
let readAgain = () => {};
function Page() {
  const { revalidate } = useRevalidator();
  readAgain = () => void revalidate();
  return <Outlet />;
}

test("an answer that did not go waits for Kirim lagi while the page is read again, until it is found to have gone", async () => {
  let { revision } = SAMPLE_DRAFTS.numberForm;
  const page = () =>
    ({
      kind: "draft",
      draft: { ...SAMPLE_DRAFTS.numberForm, revision },
      envelope: null,
      turnKey: "k-1",
      searching: false,
      texts: ALL_TEXTS,
    }) as DraftPageData;
  const Stub = createRoutesStub([
    {
      Component: Page,
      children: [
        {
          path: "/report/d",
          Component: DraftRoute as unknown as ComponentType,
          HydrateFallback: Nothing,
          loader: page,
          action: ({ request }) =>
            draft.clientAction({ request, serverAction: () => Promise.reject(new TypeError("offline")) } as Args),
          shouldRevalidate: draft.shouldRevalidate,
        },
      ],
    },
  ]);
  render(<Stub initialEntries={["/report/d"]} />);
  fireEvent.click(await screen.findByRole("button", { name: "Tidak ada semua" }));
  await screen.findByRole("button", { name: "Kirim lagi" });
  await act(async () => readAgain());
  expect(screen.getByRole("button", { name: "Kirim lagi" })).toBeTruthy();
  revision += 1;
  await act(async () => readAgain());
  expect(screen.queryByRole("button", { name: "Kirim lagi" })).toBeNull();
});

test("a page read again in place is no return: only what a turn left it is told, and never above what is being done", async () => {
  const notice = (kind: "lifeLine" | "resumed") => ({ kind, copyKey: `notice.${kind}`, params: {}, retryAt: null });
  const RETURNED = [notice("lifeLine"), notice("resumed")];
  let notices: ReturnType<typeof notice>[] = [];
  const Stub = createRoutesStub([
    {
      Component: Page,
      children: [
        {
          path: "/report/d",
          Component: DraftRoute as unknown as ComponentType,
          HydrateFallback: Nothing,
          loader: () =>
            ({
              kind: "draft",
              draft: { ...SAMPLE_DRAFTS.photos, notices },
              envelope: null,
              turnKey: "k-1",
              searching: false,
              texts: ALL_TEXTS,
            }) as DraftPageData,
        },
      ],
    },
  ]);
  const column = () => within(document.querySelector("[data-card-kind]")?.parentElement as HTMLElement);
  const told = () => [
    screen.queryByText("Laporan dilanjutkan dari jawaban terakhir Anda.") !== null,
    column().queryByRole("link", { name: "Telepon 112" }) !== null,
  ];
  render(<Stub initialEntries={["/report/d"]} />);
  await screen.findByRole("main");
  expect(told()).toEqual([false, false]);
  notices = RETURNED;
  await act(async () => readAgain());
  expect(told()).toEqual([false, false]);
  notices = [notice("lifeLine")];
  await act(async () => readAgain());
  expect(told()).toEqual([false, true]);
  // What it was opened with stays too: a report come back to says so until it is left.
  cleanup();
  notices = RETURNED;
  render(<Stub initialEntries={["/report/d"]} />);
  await screen.findByRole("main");
  expect(told()).toEqual([true, true]);
  await act(async () => readAgain());
  expect(told()).toEqual([true, true]);
});
