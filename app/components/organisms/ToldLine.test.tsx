import { render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";
import { ToldLine } from "./ToldLine";

afterEach(() => vi.restoreAllMocks());

test("an answer drawn with the page leaves it as it opened; the next one comes into sight", () => {
  const scrolled = vi.spyOn(Element.prototype, "scrollIntoView");
  const container = document.body.appendChild(document.createElement("div"));
  const line = (answer: string) => (
    <>
      <button type="button">Setuju</button>
      <ToldLine answer={answer}>{answer}</ToldLine>
    </>
  );
  container.innerHTML = renderToString(line("satu"));
  const view = render(line("satu"), { container, hydrate: true });
  expect([document.activeElement, scrolled.mock.calls]).toEqual([document.body, []]);
  screen.getByRole("button").focus();
  view.rerender(line("dua"));
  expect(scrolled.mock.contexts).toEqual([screen.getByText("dua")]);
  // The pressed button is still there, so the focus is too.
  expect(document.activeElement).toBe(screen.getByRole("button"));
});
