// The kit's sheet lies over the page and hears a key only while the focus is in it. Here, from the part of the page that
// holds one: Escape closes it wherever the focus is, and Tab past its last row or before its first closes it, for the
// focus goes on to what it covers. A focus the page itself moves, as to a new question, leaves it open.
// A ref with a way to stop is never called with nothing.
export function sheetKeys(holder: HTMLElement | null): () => void {
  const press = ({ key }: KeyboardEvent) => {
    const sheet = (holder as HTMLElement).querySelector<HTMLDetailsElement>("details[open]");
    if (sheet === null) return;
    if (key === "Escape") {
      sheet.open = false;
      sheet.querySelector("summary")?.focus();
    }
    // The focus moves right after the key.
    if (key === "Tab")
      setTimeout(() => {
        if (!sheet.contains(document.activeElement)) sheet.open = false;
      });
  };
  document.addEventListener("keydown", press);
  return () => document.removeEventListener("keydown", press);
}
