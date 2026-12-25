import { act, fireEvent, render, screen } from "@testing-library/react";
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
