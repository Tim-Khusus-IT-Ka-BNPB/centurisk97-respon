// On a phone the kit's SectionNav is a row of sections that slides sideways, and stops only where one of them starts. One
// the keyboard moves to slides to that start, so it is seen whole; one pressed stays under the finger.
export function slideToSections(target: Document): () => void {
  const slide = (event: FocusEvent) => {
    const link = event.target as Element;
    if (link.matches("[data-section-link]:focus-visible")) link.scrollIntoView({ block: "nearest", inline: "start" });
  };
  target.addEventListener("focusin", slide);
  return () => target.removeEventListener("focusin", slide);
}
