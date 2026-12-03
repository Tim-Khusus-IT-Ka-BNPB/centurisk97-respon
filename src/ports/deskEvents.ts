// Something changed in these areas: a ticket, with the revision it is now at, or something counted beside them.
export type DeskChange = {
  readonly ticket: string | null;
  readonly revision: number | null;
  readonly areas: readonly string[];
};

export type DeskListener = {
  changed(change: DeskChange): void;
  // Changes may have passed unheard: read everything again.
  missed(): void;
  // The server is stopping.
  closing(): void;
};

// What an open desk hears from. An account holds only so many open at once, and a stopping server takes none: null
// then, else how to leave.
export type DeskEvents = { subscribe(account: string, listener: DeskListener): (() => void) | null };
