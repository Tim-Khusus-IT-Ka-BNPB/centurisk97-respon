import { expect, test } from "vitest";
import { isRenewed } from "./estimate";
import { DAY_MS } from "./time";

test("an estimate is worked out again for three days after its report was sent, until an officer decided it", () => {
  const sentMs = Date.UTC(2026, 11, 21);
  const soon = sentMs + 3 * DAY_MS - 1;
  for (const status of ["new", "seen", "under_review", "forwarded", "in_handling"] as const) {
    expect(isRenewed(status, sentMs, soon), status).toBe(true);
    expect(isRenewed(status, sentMs, soon + 1), status).toBe(false);
  }
  for (const status of ["closed", "invalid"] as const) expect(isRenewed(status, sentMs, sentMs), status).toBe(false);
});
