import { screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { CONTACT_ROWS, CONTACT_SOCIAL } from "../../lib/docs";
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

test("the address opens on a map and the site in a new tab, while a call and a mail stay here", async () => {
  renderPage(<ContactSection />);
  await screen.findByText(text("home.contact.channels"));
  const opened = CONTACT_ROWS.map(({ value }) => {
    const link = screen.getByRole("link", { name: text(value) });
    return [link.getAttribute("href")?.split("?")[0], link.getAttribute("target")];
  });
  expect(opened).toEqual([
    ["tel:117", null],
    ["tel:02129827793", null],
    ["mailto:persuratan@bnpb.go.id", null],
    ["https://bnpb.go.id", "_blank"],
    ["https://www.google.com/maps/search/", "_blank"],
  ]);
});
