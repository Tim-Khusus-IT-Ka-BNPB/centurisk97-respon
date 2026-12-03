import { describe, expect, test } from "vitest";
import type { DeskListener } from "../ports/deskEvents";
import { DESKS_PER_ACCOUNT, deskHub } from "./deskHub";

const CHANGE = { ticket: "LA-241126-01", revision: 3, areas: ["11.08"] };

function listener() {
  const heard: unknown[] = [];
  const own: DeskListener = {
    changed: (change) => heard.push(change),
    missed: () => heard.push("missed"),
    closing: () => heard.push("closing"),
  };
  return { heard, own };
}

describe("the open desks", () => {
  test("each hears every change, until it leaves", () => {
    const hub = deskHub();
    const [one, other] = [listener(), listener()];
    const leave = hub.events.subscribe("a", one.own) as () => void;
    hub.events.subscribe("b", other.own);
    hub.hear(JSON.stringify(CHANGE));
    leave();
    hub.missed();
    hub.close();
    expect([one.heard, other.heard]).toEqual([[CHANGE], [CHANGE, "missed", "closing"]]);
    expect(hub.events.subscribe("c", one.own)).toBeNull();
  });

  test("a desk that leaves as it is told takes nothing from the next", () => {
    const hub = deskHub();
    const other = listener();
    let leave = (): void => undefined;
    const going = listener();
    leave = hub.events.subscribe("a", { ...going.own, closing: () => leave() }) as () => void;
    hub.events.subscribe("b", other.own);
    hub.close();
    expect(other.heard).toEqual(["closing"]);
  });

  test("what is no change is told to no one", () => {
    const hub = deskHub();
    const one = listener();
    hub.events.subscribe("a", one.own);
    for (const payload of [
      "",
      "{",
      "{}",
      '{"ticket":1,"revision":2,"areas":[]}',
      '{"ticket":null,"revision":1.5,"areas":[]}',
    ])
      hub.hear(payload);
    hub.hear('{"ticket":null,"revision":null,"areas":["11"]}');
    expect(one.heard).toEqual([{ ticket: null, revision: null, areas: ["11"] }]);
  });

  test("an account holds only so many open, and another account is not held back by it", () => {
    const hub = deskHub();
    const leaves = Array.from({ length: DESKS_PER_ACCOUNT }, () => hub.events.subscribe("a", listener().own));
    expect(leaves).not.toContain(null);
    expect(hub.events.subscribe("a", listener().own)).toBeNull();
    expect(hub.events.subscribe("b", listener().own)).not.toBeNull();
    leaves[0]?.();
    expect(hub.events.subscribe("a", listener().own)).not.toBeNull();
  });
});
