// The desk's line to the server as a test speaks on it (jsdom has none of its own).
export class FakeEventSource extends EventTarget {
  static readonly CLOSED = 2;
  static made: FakeEventSource[] = [];
  readyState = 0;
  constructor(readonly url: string) {
    super();
    FakeEventSource.made.push(this);
  }
  close() {
    this.readyState = FakeEventSource.CLOSED;
  }
  // The browser's own news of the line.
  opens() {
    this.readyState = 1;
    this.dispatchEvent(new Event("open"));
  }
  fails(givenUp = false) {
    this.readyState = givenUp ? FakeEventSource.CLOSED : 0;
    this.dispatchEvent(new Event("error"));
  }
  // The server's.
  says(event: "changed" | "missed", data: unknown = {}) {
    this.dispatchEvent(new MessageEvent(event, { data: JSON.stringify(data) }));
  }
}

export const line = () => FakeEventSource.made.at(-1) as FakeEventSource;
