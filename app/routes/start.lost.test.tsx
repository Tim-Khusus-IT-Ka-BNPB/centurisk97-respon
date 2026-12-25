import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ComponentType } from "react";
import { createRoutesStub, Outlet, useRevalidator } from "react-router";
import { expect, test } from "vitest";
import { SAMPLE_ME } from "../../src/testing/samples";
import type { StartActionData, StartPageData } from "../lib/startTypes";
import { ALL_TEXTS } from "../testing/render";
import type { Args } from "../testing/routes";
import StartRoute, * as start from "./start";

const profile = SAMPLE_ME.knownReporters[0] as (typeof SAMPLE_ME.knownReporters)[number];
const page: StartPageData = {
  me: { ...SAMPLE_ME, knownReporters: [profile] },
  view: "form",
  profileId: null,
  editing: false,
  emergency: false,
  texts: ALL_TEXTS,
};
const answer = (extra: Partial<StartActionData>): StartActionData => ({
  view: "form",
  values: { role: "citizen", name: "Uji Satu", number: "80000000001", officerRegency: "", officerPosition: "" },
  profileId: null,
  editing: false,
  readBack: null,
  envelope: null,
  removed: null,
  removedSender: null,
  removeFailed: null,
  focusNumber: false,
  ...extra,
});

const Nothing = () => null;

// The page read again in place, as after a language is picked.
let readAgain = () => {};
function Page() {
  const { revalidate } = useRevalidator();
  readAgain = () => void revalidate();
  return <Outlet />;
}

// The start page in its router; each post meets the next of these, "lost" being a connection that drops.
function open(data: StartPageData, answers: (StartActionData | "lost")[]) {
  let read = 0;
  const Stub = createRoutesStub([
    {
      Component: Page,
      children: [
        {
          path: "/report",
          Component: StartRoute as unknown as ComponentType,
          HydrateFallback: Nothing,
          loader: () => {
            read += 1;
            return data;
          },
          action: ({ request }) => {
            const next = answers.shift();
            const serverAction = () =>
              next === "lost" ? Promise.reject(new TypeError("Failed to fetch")) : Promise.resolve(next);
            return start.clientAction({ request, serverAction } as Args);
          },
          shouldRevalidate: start.shouldRevalidate,
        },
      ],
    },
  ]);
  render(<Stub initialEntries={["/report"]} />);
  return { reads: () => read };
}
const typed = (label: string) => (screen.getByLabelText(label) as HTMLInputElement).value;
const alert = () => screen.findByText(/Isian Anda masih ada|isian Anda masih ada/);

test("a form that did not go stays as typed, says so beside its buttons, and goes again as it then stands", async () => {
  const { reads } = open(page, ["lost", answer({ view: "readBack", readBack: "+62 800 0000 0001" }), "lost"]);
  fireEvent.change(await screen.findByLabelText("Nama"), { target: { value: "Uji Satu" } });
  fireEvent.change(screen.getByLabelText("Nomor HP"), { target: { value: "80000000001" } });
  fireEvent.click(screen.getByRole("button", { name: "Setuju" }));
  const line = await alert();
  expect([typed("Nama"), typed("Nomor HP")]).toEqual(["Uji Satu", "80000000001"]);
  expect((screen.getByLabelText("Warga") as HTMLInputElement).checked).toBe(true);
  // Told where the reporter pressed, and not over the form, which is longer than a phone's screen.
  await waitFor(() => expect(document.activeElement).toBe(line));
  const again = screen.getByRole("button", { name: "Kirim lagi" }) as HTMLButtonElement;
  expect(again.form).toBe((screen.getByLabelText("Nama") as HTMLInputElement).form);
  fireEvent.click(again);
  expect(await screen.findByText("+62 800 0000 0001")).toBeTruthy();
  // The number read back stays too, with everything it carries.
  fireEvent.click(screen.getByRole("button", { name: "Ya" }));
  await alert();
  expect(screen.getByText("+62 800 0000 0001")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Kirim lagi" })).toBeTruthy();
  expect((document.querySelector('input[name="number"]') as HTMLInputElement).value).toBe("80000000001");
  expect(reads()).toBe(1);
});

test("the page read again in place stays at its step, with what was typed and what did not go", async () => {
  const { reads } = open(page, [answer({ view: "readBack", readBack: "+62 800 0000 0001" }), "lost", "lost"]);
  fireEvent.change(await screen.findByLabelText("Nama"), { target: { value: "Uji Satu" } });
  fireEvent.click(screen.getByRole("button", { name: "Setuju" }));
  await screen.findByText("+62 800 0000 0001");
  await act(async () => readAgain());
  expect(reads()).toBe(2);
  expect(screen.getByText("+62 800 0000 0001")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Ya" }));
  const line = await alert();
  await act(async () => readAgain());
  expect(reads()).toBe(3);
  expect(screen.getByRole("button", { name: "Kirim lagi" })).toBeTruthy();
  // Told again when the next try does not go either: the button pressed had the focus.
  const again = screen.getByRole("button", { name: "Kirim lagi" });
  again.focus();
  fireEvent.click(again);
  await waitFor(() => expect(document.activeElement).toBe(line));
});

test("a step from the numbers known here stays at its question when it does not go", async () => {
  open({ ...page, view: "confirm", profileId: profile.profileId }, ["lost"]);
  fireEvent.click(await screen.findByRole("button", { name: "Ya" }));
  await alert();
  expect(screen.getByRole("heading", { name: "Melapor sebagai Uji Satu (Warga)?" })).toBeTruthy();
});

test("the numbers known here are read again once one is gone or an open report stands in the way, and no sooner", async () => {
  const at = (search: string) => new URL(`https://respon.test/report${search}`);
  const again = (actionResult: unknown, currentUrl = at(""), nextUrl = at("")) =>
    start.shouldRevalidate({ actionResult, currentUrl, nextUrl, defaultShouldRevalidate: true } as Args);
  expect(again(undefined)).toBe(true);
  expect(again(answer({ view: "list", removed: "0800****0001" }))).toBe(true);
  expect(again(answer({ view: "replaceConfirm" }))).toBe(true);
  expect(again(answer({ view: "readBack" }))).toBe(false);
  expect(again({ networkLost: true, unsent: new FormData() })).toBe(false);
  // What was told leaves the address and nothing is asked for it; a step from there is.
  expect(again(undefined, at("?discarded=report&new=1"), at("?new=1"))).toBe(false);
  expect(again(undefined, at("?discarded=report"), at("?new=1"))).toBe(true);
});
