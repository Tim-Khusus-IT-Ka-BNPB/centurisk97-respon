import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, test, vi } from "vitest";
import { SELECTABLE_HAZARD_TYPES } from "../../../src/domain/hazards";
import { HAZARD_SIGNS, hasSign } from "../../lib/hazardSigns";
import { renderPage, text } from "../../testing/render";
import { HazardSign, HazardSignButton, signStyles } from "./HazardSign";

const signs = SELECTABLE_HAZARD_TYPES.filter(hasSign);

describe("the hazard signs", () => {
  test("every type a report offers has a sign of its own, and the legacy other has none", async () => {
    expect(signs).toEqual(SELECTABLE_HAZARD_TYPES);
    expect(Object.keys(HAZARD_SIGNS).sort()).toEqual([...SELECTABLE_HAZARD_TYPES].sort());
    expect(hasSign("other")).toBe(false);
    expect(hasSign("toString")).toBe(false);
    renderPage(signs.map((hazard) => <HazardSignButton key={hazard} hazard={hazard} />));
    const buttons = await screen.findAllByRole("button");
    // Read by its name alone: the picture says nothing itself.
    expect(buttons.map((button) => button.textContent)).toEqual(signs.map((id) => text(`hazard.${id}.label`)));
    const drawn = buttons.map((button) => button.querySelector("svg"));
    for (const picture of drawn) expect(picture?.getAttribute("aria-hidden")).toBe("true");
    expect(new Set(drawn.map((picture) => picture?.innerHTML)).size).toBe(signs.length);
  });

  test("a sign sends its value with the form, in its own words and with a second line", async () => {
    const sent = vi.fn((event: SubmitEvent) => {
      event.preventDefault();
      return new FormData(event.target as HTMLFormElement, event.submitter).get("optionIds");
    });
    renderPage(
      <form onSubmit={(event) => sent(event.nativeEvent as SubmitEvent)}>
        <HazardSignButton hazard="flood" name="optionIds" value="flood" label="Ya, banjir" note="Air naik" />
      </form>,
    );
    fireEvent.click(await screen.findByRole("button", { name: /^Ya, banjir ?Air naik$/ }));
    expect(sent).toHaveReturnedWith("flood");
  });

  test("while its form is sent it says so, and a second press sends nothing", async () => {
    const sent = vi.fn();
    renderPage(
      <form onSubmit={sent}>
        <HazardSignButton hazard="flood" note="Air naik" busyLabel="Menyimpan" />
      </form>,
    );
    const button = await screen.findByRole("button", { name: "Menyimpan" });
    expect(button.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(button);
    expect(sent).not.toHaveBeenCalled();
  });

  test("the same plate is the face of a link and of a radio, which keep their own names and state", async () => {
    renderPage(
      <>
        <a href="/feed" className={signStyles}>
          <HazardSign hazard="tsunami" tall />
        </a>
        <label className={signStyles}>
          <input type="radio" name="kind" value="earthquake" className="sr-only" />
          <HazardSign hazard="earthquake" />
        </label>
      </>,
    );
    const link = await screen.findByRole("link", { name: text("hazard.tsunami.label") });
    expect(within(link).queryByRole("img")).toBeNull();
    const radio = screen.getByRole("radio", { name: text("hazard.earthquake.label") });
    fireEvent.click(screen.getByText(text("hazard.earthquake.label")));
    expect((radio as HTMLInputElement).checked).toBe(true);
  });
});
