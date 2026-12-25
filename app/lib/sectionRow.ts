// On a phone the kit's SectionNav is a row of sections that slides sideways. One the keyboard moves to slides in whole;
// one pressed stays under the finger.
export function slideToSections(target: Document): () => void {
  const slide = (event: FocusEvent) => {
    const link = event.target as Element;
    if (link.matches("[data-section-link]:focus-visible")) link.scrollIntoView({ block: "nearest", inline: "nearest" });
  };
  target.addEventListener("focusin", slide);
  return () => target.removeEventListener("focusin", slide);
}
