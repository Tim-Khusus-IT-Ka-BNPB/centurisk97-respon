import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, test } from "vitest";
import { useKeptFocus } from "./keptFocus";

afterEach(cleanup);

// A list whose one control goes with its press, and a box beside it.
function List({ next }: { readonly next: string }) {
  const [gone, setGone] = useState(false);
  const keepFocus = useKeptFocus(() => document.getElementById(next));
  return (
    <>
      <ul onFocus={keepFocus}>
        <li id="count" tabIndex={-1}>
          Jumlah
        </li>
        {gone ? null : <button type="button">Hapus</button>}
      </ul>
      <input aria-label="Pesan" onChange={() => setGone(true)} />
    </>
  );
}
const goes = () => fireEvent.change(screen.getByLabelText("Pesan"), { target: { value: "a" } });

test("the focus of a control that goes is taken by what stands in for it", () => {
  render(<List next="count" />);
  screen.getByRole("button").focus();
  goes();
  expect(document.activeElement).toBe(screen.getByText("Jumlah"));
});

test("a focus already elsewhere stays there, and with nothing to stand in it falls as it would", () => {
  render(<List next="count" />);
  screen.getByRole("button").focus();
  screen.getByLabelText("Pesan").focus();
  goes();
  expect(document.activeElement).toBe(screen.getByLabelText("Pesan"));
  cleanup();
  render(<List next="none" />);
  screen.getByRole("button").focus();
  goes();
  expect(document.activeElement).toBe(document.body);
});
