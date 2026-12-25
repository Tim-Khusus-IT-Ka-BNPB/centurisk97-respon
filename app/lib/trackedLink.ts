// The fragment of the tracking link open in this tab, its secret in it. The way back from the choice of a language or a
// theme is an address the server answers with, so it may not carry the secret: the page puts it back from here. Kept for
// this tab alone, and gone with it.
const KEY = "respon-tracked";

export function keepLink(hash: string): void {
  try {
    sessionStorage.setItem(KEY, hash);
  } catch {
    // Storage refused: the link still opens its report, and only that way back loses it.
  }
}

export function keptLink(): string | null {
  try {
    return sessionStorage.getItem(KEY);
  } catch {
    return null;
  }
}

// Someone removed from this device takes the link opened on it with them.
export function dropLink(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Storage refused: none was kept.
  }
}
