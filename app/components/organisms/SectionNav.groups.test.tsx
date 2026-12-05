import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { SectionNav } from "./SectionNav";

afterEach(cleanup);

const ITEMS = [
  { id: "prepare-gempa", label: "Gempa bumi" },
  { id: "prepare-banjir", label: "Banjir" },
  { id: "prepare-tas", label: "Tas siaga bencana dan barang yang perlu disiapkan" },
];
const draw = (props: Partial<Parameters<typeof SectionNav>[0]> = {}) =>
  render(
    <SectionNav label="Topik" items={ITEMS} {...props}>
      {ITEMS.map((item) => (
        <section key={item.id} id={item.id} />
      ))}
    </SectionNav>,
  );
const nav = () => screen.getByRole("navigation", { name: "Topik" });
const chip = (name: string) => screen.getByRole("link", { name: new RegExp(name) });

test("with no new prop the index is as help, about and privacy draw it", () => {
  draw();
  expect(nav().className.split(" ")[0]).toBe("sticky");
  expect(chip("Banjir").className).toContain("whitespace-nowrap");
  expect(chip("Banjir").getAttribute("aria-describedby")).toBeNull();
  // The label row and one row per item, nothing else.
  expect(nav().querySelectorAll("li")).toHaveLength(ITEMS.length + 1);
});

test("groups name their runs: a label on a wide screen, a divider and a description on the phone", () => {
  draw({
    groups: [
      { first: "prepare-gempa", label: "Jenis bencana" },
      { first: "prepare-tas", label: "Bersiap sebelum bencana" },
    ],
  });
  expect(chip("Gempa").getAttribute("aria-describedby")).toBe("prepare-gempa-group");
  expect(document.getElementById("prepare-gempa-group")?.textContent).toBe("Jenis bencana");
  expect(chip("Tas siaga").getAttribute("aria-describedby")).toBe("prepare-tas-group");
  expect(chip("Banjir").getAttribute("aria-describedby")).toBeNull();
  // The first group needs no divider before it; the second has one.
  const starts = [...nav().querySelectorAll("li[aria-hidden='true']")].slice(1);
  expect(starts.map((start) => start.querySelector(".w-px") !== null)).toEqual([false, true]);
});

test("long names wrap inside the screen, and the row holds only on a tall screen", () => {
  draw({ wrap: true, stickyFrom: "30em" });
  expect(chip("Tas siaga").className).toContain("whitespace-normal");
  expect(chip("Tas siaga").className).not.toContain("whitespace-nowrap");
  expect(nav().className.split(" ").slice(0, 2)).toEqual(["[@media(min-height:30em)]:sticky", "lg:sticky"]);
});
