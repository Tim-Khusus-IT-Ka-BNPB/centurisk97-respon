import { screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { CONTACT_SOCIAL } from "../../lib/docs";
import { renderPage, text } from "../../testing/render";
import { ContactSection } from "./ContactSection";

test("each official channel opens its own page in a new tab", async () => {
  renderPage(<ContactSection />);
  await screen.findByText(text("home.contact.channels"));
  const opened = CONTACT_SOCIAL.map(({ key }) => {
    const link = screen.getByRole("link", { name: text(key) });
    return [link.getAttribute("href"), link.getAttribute("target"), link.getAttribute("rel")];
  });
  expect(opened).toEqual(CONTACT_SOCIAL.map(({ href }) => [href, "_blank", "noopener noreferrer"]));
});
