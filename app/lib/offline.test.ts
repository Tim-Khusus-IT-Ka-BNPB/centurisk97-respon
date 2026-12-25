import { afterEach, describe, expect, test, vi } from "vitest";
import { envelope } from "../../src/api/envelope";
import {
  type DeskAnswer,
  dropKeptOf,
  dropReport,
  hasNoSender,
  isAtDesk,
  isFresh,
  isStored,
  type KeptPhoto,
  keepReport,
  keepsTap,
  keptPhotoForm,
  keptReports,
  newReport,
  type OfflineReport,
  photoText,
  postKept,
  postKeptPhoto,
  postLive,
  removeReport,
  sendKept,
  sendLive,
  sendWhileOpen,
  turnsDownTap,
  waitingReports,
  watchKept,
  whyItWaits,
} from "./offline";

const report = (clientId: string, takenAtMs = Date.now()): OfflineReport => ({
  clientId,
  lat: 5.1,
  lon: 97,
  accuracyM: 12,
  takenAtMs,
});
const SENT = { ticketNumber: "LA-241126-01", trackingToken: "t", contact: { level: "national" as const } };
// What the phone keeps of it.
const TICKET = { ticketNumber: SENT.ticketNumber, contact: SENT.contact };
const refusedWith = (status: number) => ({
  kind: "refused" as const,
  status,
  envelope: envelope("request.refused"),
  retryAfterMs: 0,
});
// The page goes out of view and comes back, as when its phone sleeps.
const putAway = () => {
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  document.dispatchEvent(new Event("visibilitychange"));
  hidden.mockRestore();
  document.dispatchEvent(new Event("visibilitychange"));
};
const storageFull = () =>
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("full");
  });

afterEach(() => {
  for (const one of keptReports()) dropReport(one.clientId);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("reports kept on the phone", () => {
  test("kept once each by id, in order, and dropped by id", () => {
    keepReport(report("a"));
    keepReport(report("b"));
    keepReport({ ...report("a"), hazardType: "flood" });
    expect(keptReports().map((one) => [one.clientId, one.hazardType])).toEqual([
      ["b", undefined],
      ["a", "flood"],
    ]);
    dropReport("b");
    dropReport("a");
    expect(localStorage.getItem("respon-offline-reports")).toBeNull();
  });

  test("storage that cannot be read breaks nothing", () => {
    localStorage.setItem("respon-offline-reports", "{not json");
    expect(keptReports()).toEqual([]);
    localStorage.setItem("respon-offline-reports", '{"a":1}');
    expect(keptReports()).toEqual([]);
  });

  test("a phone that will not store a report keeps it while the page is open, and stores it when it can", () => {
    keepReport(report("stored"));
    const full = storageFull();
    expect(keepReport(report("a"))).toBe(true);
    expect(keepReport(report("b"))).toBe(true);
    expect(keepReport({ ...report("a"), hazardType: "flood" })).toBe(true);
    // One that is stored stays as it was, and the caller is told.
    expect(keepReport({ ...report("stored"), hazardType: "flood" })).toBe(false);
    expect(keptReports().map((one) => [one.clientId, one.hazardType])).toEqual([
      ["stored", undefined],
      ["b", undefined],
      ["a", "flood"],
    ]);
    dropReport("b");
    full.mockRestore();
    expect(keepReport({ ...report("a"), victims: "yes" })).toBe(true);
    expect(keptReports().map((one) => one.clientId)).toEqual(["stored", "a"]);
    expect(JSON.parse(localStorage.getItem("respon-offline-reports") as string)).toHaveLength(2);
  });

  test("a report comes before photos: theirs give their room, stay with the page, and are stored again once there is room", () => {
    const own = Storage.prototype.setItem;
    let room = 100_000;
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
      if (value.length > room) throw new Error("full");
      own.call(this, key, value);
    });
    const photos = [{ jpeg: "A".repeat(1000), fix: null }];
    const stored = () =>
      JSON.parse(localStorage.getItem("respon-offline-reports") as string).map((one: OfflineReport) => [
        one.clientId,
        one.photos?.length ?? 0,
      ]);
    const kept = () => keptReports().map((one) => [one.clientId, one.photos?.length ?? 0]);
    for (const id of ["a", "b"]) keepReport({ ...report(id), photos });
    room = 2000;
    expect(keepReport(report("new"))).toBe(true);
    // The oldest gave its photos, and no more than were needed.
    expect(stored()).toEqual([
      ["a", 0],
      ["b", 1],
      ["new", 0],
    ]);
    expect(kept()).toEqual([
      ["a", 1],
      ["b", 1],
      ["new", 0],
    ]);
    // What it tells later is stored without them too; the photos of one stored whole are its own.
    expect(keepReport({ ...report("a"), victims: "yes", photos })).toBe(true);
    expect(keepReport({ ...report("new"), photos })).toBe(false);
    expect(stored()).toEqual([
      ["b", 1],
      ["new", 0],
      ["a", 0],
    ]);
    dropReport("b");
    expect(stored()).toEqual([
      ["new", 0],
      ["a", 1],
    ]);
    // With no room for a report alone, only the page holds it.
    room = 10;
    expect(keepReport(report("last"))).toBe(true);
    expect([isStored("a"), isStored("last")]).toEqual([true, false]);
    room = 100_000;
    dropReport("new");
    expect(isStored("last")).toBe(true);
  });

  test("one whose age nobody can tell goes after the others, and holds back none of them", async () => {
    // Made by a clock put right since, on a page that is closed.
    keepReport({ ...report("untold", Date.now() - 86_400_000), clockBehind: true });
    for (const id of ["a", "b"]) keepReport(report(id));
    const post = vi.fn(async (_one: OfflineReport) => ({ kind: "ok" as const, body: SENT }));
    await sendKept(post as never, vi.fn());
    expect(post.mock.calls.map(([one]) => one.clientId)).toEqual(["a", "b", "untold"]);
  });

  test("one kept while the phone slept, by a clock put right since, is of no known age until this page measured hours", async () => {
    vi.useFakeTimers();
    const at = { lat: 5.1, lon: 97, accuracy: 12, readAt: 1 };
    const now = Date.now();
    vi.setSystemTime(now + 3 * 86_400_000);
    const slept = newReport(at, "sender-1");
    vi.advanceTimersByTime(1);
    putAway();
    vi.setSystemTime(now);
    vi.advanceTimersByTime(1);
    const made = newReport(at, "sender-1");
    for (const one of [slept, made]) keepReport(one);
    expect([slept, made].map(isFresh)).toEqual([false, true]);
    const post = vi.fn(async (_one: OfflineReport) => ({ kind: "unreachable" as const }));
    const order = async () => {
      post.mockClear();
      await sendKept(post, vi.fn());
      return post.mock.calls[0]?.[0].clientId;
    };
    expect(await order()).toBe(made.clientId);
    vi.advanceTimersByTime(2 * 3_600_000 + 1);
    expect(await order()).toBe(slept.clientId);
  });

  test("sent oldest first: a sent one goes, a refused one stays with why, the network's failure and too soon wait", async () => {
    for (const id of ["a", "b", "taken", "c", "d"]) keepReport(report(id));
    const answers = {
      a: { kind: "ok", body: SENT },
      b: refusedWith(422),
      // The desk has its id, under who this phone was before: it is off the phone, and holds up none behind it.
      taken: refusedWith(409),
      c: refusedWith(429),
    } as const;
    const post = vi.fn(async (one: OfflineReport) => answers[one.clientId as "a"] ?? { kind: "unreachable" as const });
    const none = vi.fn();
    const told = vi.fn((_answer?: DeskAnswer) => undefined);
    const leave = watchKept(told);
    expect(await sendKept(post as never, none)).toEqual({
      sent: [SENT],
      left: 3,
    });
    expect([isAtDesk("taken"), told.mock.calls.filter(([one]) => one)]).toEqual([
      true,
      [[{ clientId: "a", sent: TICKET }], [{ clientId: "taken", sent: null }]],
    ]);
    leave();
    // Too soon after the last: the page may say so.
    expect([whyItWaits("c"), whyItWaits("d")]).toEqual([envelope("request.refused"), null]);
    const why = envelope("request.refused");
    expect(keptReports().map((one) => [one.clientId, one.refused])).toEqual([
      ["c", undefined],
      ["d", undefined],
      ["b", why],
    ]);
    dropReport("c");
    post.mockClear();
    expect(await sendKept(post as never, none)).toEqual({
      sent: [],
      left: 2,
    });
    expect(post.mock.calls.map(([one]) => one.clientId)).toEqual(["d"]);
    expect(none).not.toHaveBeenCalled();
  });

  test("a report the service could not take for its own fault stays for next time", async () => {
    keepReport(report("down"));
    const post = vi.fn(async () => refusedWith(503));
    expect(await sendKept(post, vi.fn())).toEqual({ sent: [], left: 1 });
    expect(keptReports().map((one) => one.clientId)).toEqual(["down"]);
    dropReport("down");
  });

  test("a sent report's photos go after it, in order; one that waits keeps the report for next time", async () => {
    const photo = (jpeg: string) => ({ jpeg, fix: null });
    keepReport({ ...report("a"), photos: [photo("AQ=="), photo("Ag=="), photo("Aw==")] });
    const post = vi.fn(async () => ({ kind: "ok" as const, body: SENT }));
    const sent: string[] = [];
    let line = false;
    const postPhoto = vi.fn(async (clientId: string, index: number) => {
      sent.push(`${clientId}:${index}`);
      if (index === 1) return refusedWith(422);
      return index === 2 && !line ? { kind: "unreachable" as const } : { kind: "ok" as const, body: { photos: 1 } };
    });
    // The report is with the desk, and is told so at once and once, while its photos still wait here.
    const arrived = vi.fn(
      (answer?: DeskAnswer) => answer && !answer.photosRefused && expect(postPhoto).not.toHaveBeenCalled(),
    );
    const leave = watchKept(arrived);
    expect(await sendKept(post, postPhoto)).toEqual({
      sent: [SENT],
      left: 1,
    });
    expect(arrived.mock.calls).toEqual([[{ clientId: "a", sent: TICKET }]]);
    line = true;
    expect(await sendKept(post, postPhoto)).toEqual({
      sent: [SENT],
      left: 0,
    });
    // Then how many of its photos the desk did not take, and that nothing waits any more.
    expect(arrived.mock.calls.slice(1)).toEqual([[{ clientId: "a", sent: TICKET, photosRefused: 1 }], [undefined]]);
    leave();
    expect(sent).toEqual(["a:0", "a:1", "a:2", "a:0", "a:1", "a:2"]);
  });

  test("one that waits for the phone's own limit holds back none after it; a full network holds them all", async () => {
    for (const id of ["late", "now"]) keepReport(report(id));
    const limited = (code: Parameters<typeof envelope>[0]) => ({ ...refusedWith(429), envelope: envelope(code) });
    let first = limited("limit.address.oneTap");
    const post = vi.fn(async (one: OfflineReport) =>
      one.clientId === "late" ? first : { kind: "ok" as const, body: SENT },
    );
    expect(await sendKept(post, vi.fn())).toMatchObject({ sent: [], left: 2 });
    expect(whyItWaits("late")).toBeNull();
    first = limited("limit.oneTap.device");
    expect(await sendKept(post, vi.fn())).toMatchObject({ sent: [SENT], left: 1 });
    expect(whyItWaits("late")).toEqual(envelope("limit.oneTap.device"));
    // Why it waited is over with its next try.
    first = refusedWith(503);
    await sendKept(post, vi.fn());
    expect(whyItWaits("late")).toBeNull();
  });

  test("photos the desk did not take while no page listened are told to the next that does, once", async () => {
    keepReport({ ...report("lost"), photos: [{ jpeg: "AQ==", fix: null }] });
    const saved = keptReports()[0]?.takenAtMs;
    const postPhoto = vi.fn(async (..._told: unknown[]) => refusedWith(422));
    await sendKept(async () => ({ kind: "ok" as const, body: SENT }), postPhoto);
    // Each goes with when the report was saved, by the clock of the camera.
    expect(postPhoto.mock.calls).toEqual([["lost", 0, { jpeg: "AQ==", fix: null }, saved]]);
    const told = [vi.fn(), vi.fn()];
    // Nor of one the desk had already, gone from here with no ticket.
    keepReport(report("had"));
    await sendKept(async () => refusedWith(409), postPhoto);
    for (const leave of told.map((one) => watchKept(one))) leave();
    expect(told.map((one) => one.mock.calls)).toEqual([
      [[{ clientId: "lost", sent: TICKET, photosRefused: 1 }], [{ clientId: "had", sent: null }]],
      [],
    ]);
  });

  test("a photo taken while its report is on its way goes with it", async () => {
    keepReport(report("a"));
    const post = vi.fn(async (one: OfflineReport) => {
      keepReport({ ...one, photos: [{ jpeg: "AQ==", fix: null }] });
      return { kind: "ok" as const, body: SENT };
    });
    const postPhoto = vi.fn(async () => ({ kind: "ok" as const, body: { photos: 1 } }));
    expect((await sendKept(post, postPhoto)).left).toBe(0);
    expect(postPhoto).toHaveBeenCalledWith("a", 0, { jpeg: "AQ==", fix: null }, expect.any(Number));
  });

  test("a photo taken off while the ones before it go leaves the rest to go, each in its own place", async () => {
    const photo = (jpeg: string) => ({ jpeg, fix: null });
    keepReport({ ...report("a"), photos: [photo("AQ=="), photo("Ag=="), photo("Aw==")] });
    const post = vi.fn(async () => ({ kind: "ok" as const, body: SENT }));
    const sent: string[] = [];
    const postPhoto = vi.fn(async (_clientId: string, index: number, { jpeg }: KeptPhoto) => {
      sent.push(`${index}:${jpeg}`);
      // While the second goes, the first is taken off the page: it is with the desk already.
      if (index === 1) keepReport({ ...report("a"), photos: [photo("Ag=="), photo("Aw==")] });
      return { kind: "ok" as const, body: { photos: index + 1 } };
    });
    expect((await sendKept(post, postPhoto)).left).toBe(0);
    expect(sent).toEqual(["0:AQ==", "1:Ag==", "2:Aw=="]);
  });

  test("one turned down keeps no photos, is not sent again though it was pressed, and one that had arrived is over", async () => {
    const photos = [{ jpeg: "AQ==", fix: null }];
    keepReport({ ...report("no"), photos });
    keepReport({ ...report("there"), photos, arrived: true });
    const post = vi.fn(async ({ clientId }: OfflineReport) => refusedWith(clientId === "no" ? 422 : 409));
    const postPhoto = vi.fn();
    const why = envelope("request.refused");
    expect(await sendKept(post, postPhoto, "no")).toMatchObject({
      sent: [],
      left: 1,
    });
    expect(postPhoto).not.toHaveBeenCalled();
    expect(waitingReports()).toEqual([{ ...report("no", expect.any(Number) as never), refused: why }]);
    const send = vi.fn(async () => undefined);
    sendWhileOpen(send)();
    expect(send).not.toHaveBeenCalled();
    expect(await removeReport("no")).toBe(true);
    expect(waitingReports()).toEqual([]);
  });

  test("photos that wait never hold back the next report", async () => {
    keepReport({ ...report("a"), photos: [{ jpeg: "AQ==", fix: null }] });
    keepReport(report("b"));
    const post = vi.fn(async (_one: OfflineReport) => ({ kind: "ok" as const, body: SENT }));
    const run = await sendKept(post, async () => refusedWith(429));
    expect(post.mock.calls.map(([one]) => one.clientId)).toEqual(["a", "b"]);
    expect(run).toEqual({ sent: [SENT, SENT], left: 1 });
    expect(keptReports().map((one) => one.clientId)).toEqual(["a"]);
  });

  test("two pages asking at once share one run", async () => {
    keepReport(report("a"));
    const post = vi.fn(async () => ({ kind: "ok" as const, body: SENT }));
    const [first, second] = await Promise.all([sendKept(post, vi.fn()), sendKept(post, vi.fn())]);
    expect(first).toBe(second);
    expect(post).toHaveBeenCalledTimes(1);
    expect((await sendKept(post, vi.fn())).sent).toEqual([]);
  });
});

describe("a kept report taken off the phone by its reporter", () => {
  const photo = { jpeg: "AQ==", fix: null };
  const ids = () => waitingReports().map((one) => one.clientId);

  test("is gone for good: a photo read for it late brings nothing back, and pages that show it are told", async () => {
    const told = vi.fn();
    const leave = watchKept(told);
    keepReport(report("off-1"));
    keepReport(report("off-2"));
    expect(await removeReport("off-1")).toBe(true);
    expect(told.mock.calls).toEqual([[undefined]]);
    expect(ids()).toEqual(["off-2"]);
    expect(keepReport({ ...report("off-1"), photos: [photo], arrived: true })).toBe(false);
    expect(keptReports().map((one) => one.clientId)).toEqual(["off-2"]);
    // Asked again, it is off this phone all the same.
    expect(await removeReport("off-1")).toBe(true);
    // Another page of this phone changed it.
    told.mockClear();
    dispatchEvent(new StorageEvent("storage"));
    expect(told).toHaveBeenCalledTimes(1);
    leave();
    dispatchEvent(new StorageEvent("storage"));
    dropReport("off-2");
    expect(told).toHaveBeenCalledTimes(1);
  });

  test("what another page of this phone did is told here: its ticket once, and one the desk has is not taken off", async () => {
    const ticket = { ticketNumber: "LA-241126-02", contact: { level: "national" as const } };
    const told = vi.fn();
    const leave = watchKept(told);
    const stored = (...reports: readonly OfflineReport[]) => JSON.stringify(reports);
    const elsewhere = (key: string, oldValue: string | null, newValue: string | null) => {
      told.mockClear();
      dispatchEvent(new StorageEvent("storage", { key, oldValue, newValue }));
      return told.mock.calls;
    };
    const key = "respon-offline-reports";
    const [waiting, sent] = [report("there-1"), { ...report("there-1"), arrived: ticket }];
    expect(elsewhere("another", null, stored(sent))).toEqual([]);
    expect(isAtDesk("there-1")).toBe(false);
    expect(elsewhere(key, null, stored(waiting))).toEqual([[]]);
    // By now the page that sent it took it out of the store: the ticket is what it stored then.
    expect(elsewhere(key, stored(waiting), stored(sent))).toEqual([[{ clientId: "there-1", sent: ticket }], []]);
    expect(elsewhere(key, stored(sent), stored(sent, report("next")))).toEqual([[]]);
    expect(await removeReport("there-1")).toBe(false);
    leave();
    // An earlier version noted no ticket.
    keepReport({ ...report("there-2"), arrived: true });
    expect([isAtDesk("there-2"), await removeReport("there-2")]).toEqual([true, false]);
    expect(isAtDesk("there-3")).toBe(false);
  });

  test("one that another page took off while it was on its way is not brought back by a refusal", async () => {
    keepReport(report("off-there"));
    const post = async () => {
      localStorage.clear();
      return refusedWith(422);
    };
    expect(await sendKept(post, vi.fn())).toMatchObject({ left: 0 });
    expect(keptReports()).toEqual([]);
  });

  test("one behind the report on its way is never sent", async () => {
    keepReport(report("first"));
    keepReport(report("behind"));
    const post = vi.fn(async (_one: OfflineReport) => {
      expect(await removeReport("behind")).toBe(true);
      return { kind: "ok" as const, body: SENT };
    });
    expect((await sendKept(post, vi.fn())).left).toBe(0);
    expect(post.mock.calls.map(([one]) => one.clientId)).toEqual(["first"]);
  });

  test("one on its way waits for the desk's answer: taken off only when the desk does not have it", async () => {
    const answers = [
      { kind: "ok" as const, body: SENT },
      refusedWith(422),
      { kind: "unreachable" as const },
      // It arrived, though its photos wait here still.
      { kind: "ok" as const, body: SENT },
    ];
    for (const [at, gone] of [false, true, true, false].entries()) {
      const id = `going-${at}`;
      keepReport({ ...report(id), photos: at === 3 ? [photo] : [] });
      const told = vi.fn();
      const leave = watchKept(told);
      let removing: Promise<boolean> = Promise.resolve(false);
      const post = async () => {
        await Promise.resolve();
        removing = removeReport(id);
        await Promise.resolve();
        expect(ids()).toEqual([id]);
        return answers[at] as (typeof answers)[number];
      };
      await sendKept(post, async () => ({ kind: "unreachable" }));
      expect(await removing, id).toBe(gone);
      expect(told.mock.calls[0], id).toEqual([
        [{ clientId: id, sent: TICKET }, undefined, undefined, { clientId: id, sent: TICKET }][at],
      ]);
      expect(ids()).toEqual([]);
      leave();
    }
    expect(keptReports().map((one) => one.clientId)).toEqual(["going-3"]);
  });

  test("one the desk has is no longer told as waiting while its photos go, nor told as sent again after", async () => {
    keepReport({ ...report("seen"), photos: [photo] });
    const told = vi.fn();
    const leave = watchKept(told);
    const post = async () => ({ kind: "ok" as const, body: SENT });
    const postPhoto = async () => {
      expect(ids()).toEqual([]);
      // Nor by the page opened next, should this one be closed now.
      expect(JSON.parse(localStorage.getItem("respon-offline-reports") as string)).toMatchObject([
        {
          clientId: "seen",
          photos: [photo],
          arrived: { ticketNumber: "LA-241126-01", contact: { level: "national" } },
        },
      ]);
      return { kind: "unreachable" as const };
    };
    await sendKept(post, postPhoto);
    await sendKept(post, postPhoto);
    expect(told.mock.calls).toEqual([[{ clientId: "seen", sent: TICKET }]]);
    expect(ids()).toEqual([]);
    leave();
  });
});

describe("what a tap that was not taken becomes", () => {
  const refusal = (status: number, code: Parameters<typeof envelope>[0]) => ({
    kind: "refused" as const,
    status,
    envelope: envelope(code),
    retryAfterMs: 0,
  });
  test.each([
    [503, "request.unavailable", true],
    [500, "request.unavailable", true],
    [429, "limit.address.oneTap", true],
    [429, "limit.oneTap.device", false],
    [429, "limit.oneTap.number", false],
    [422, "request.invalidFields", false],
    // Its number is not on this phone, nobody is known here, or the desk is signed in here.
    [404, "emergency.noSender", false, true],
    [401, "auth.signInFirst", false, true],
    [404, "draft.notFound", false, true],
    [404, "report.notFound", false],
  ] as const)("%i %s keeps every report: %s", (status, code, all, itself: boolean = all) => {
    expect(keepsTap(refusal(status, code))).toBe(all);
    expect(turnsDownTap(refusal(status, code))).toBe(!itself);
  });

  test("one with nobody to go under waits, says why at once, and holds back none after it", async () => {
    for (const id of ["theirs", "ours"]) keepReport(report(id));
    const post = async (one: OfflineReport) =>
      one.clientId === "theirs" ? refusal(401, "auth.signInFirst") : { kind: "ok" as const, body: SENT };
    const told = vi.fn((_answer?: DeskAnswer) => hasNoSender("theirs"));
    const leave = watchKept(told);
    expect(await sendKept(post, vi.fn())).toMatchObject({ sent: [SENT], left: 1 });
    expect(told.mock.results[0]?.value).toBe(true);
    expect(waitingReports()).toEqual([expect.objectContaining({ clientId: "theirs" })]);
    expect(whyItWaits("theirs")?.error).toMatchObject({ copyKey: "emergency.kept.noSender" });
    // Its number entered again, it goes.
    expect((await sendKept(async () => ({ kind: "ok" as const, body: SENT }), vi.fn())).left).toBe(0);
    expect(hasNoSender("theirs")).toBe(false);
    leave();
  });

  test("one sent at once with nobody to go under is kept with why", async () => {
    vi.stubGlobal("fetch", async () => Response.json(envelope("emergency.noSender"), { status: 404 }));
    await sendLive(report("live"));
    expect([waitingReports().length, hasNoSender("live")]).toEqual([1, true]);
  });

  test("all made under a number go with it, those whose photos still wait too, and no other", () => {
    keepReport({ ...report("one-a"), sender: "a" });
    keepReport({ ...report("two-a"), sender: "a", arrived: true, photos: [{ jpeg: "AQ==", fix: null }] });
    keepReport({ ...report("one-b"), sender: "b" });
    keepReport(report("before"));
    dropKeptOf("a");
    expect(keptReports().map((one) => one.clientId)).toEqual(["one-b", "before"]);
    // An answer still on its way brings nothing back.
    expect(keepReport({ ...report("one-a"), sender: "a" })).toBe(false);
  });

  test("it is kept before it goes, so a page closed without an answer loses nothing, and dropped at a final answer", async () => {
    let answer: (response: Response) => void = () => undefined;
    vi.stubGlobal("fetch", () => new Promise<Response>((resolve) => (answer = resolve)));
    const stored = () => JSON.parse(localStorage.getItem("respon-offline-reports") ?? "[]").length;
    // The reporter may be on another page by the time it ends.
    const shown = vi.fn((_answer?: DeskAnswer) => waitingReports().length);
    const writes = vi.spyOn(Storage.prototype, "setItem");
    const leave = watchKept(shown);
    for (const [status, body, left] of [
      [201, SENT, 0],
      [429, envelope("limit.oneTap.device"), 0],
      [503, envelope("request.unavailable"), 1],
    ] as const) {
      const sending = sendLive(report("pressed"));
      // On its way: this page neither tells it as waiting nor sends it a second time.
      expect([stored(), waitingReports()]).toEqual([1, []]);
      const post = vi.fn();
      expect((await sendKept(post, vi.fn())).left).toBe(1);
      expect(post).not.toHaveBeenCalled();
      answer(Response.json(body, { status }));
      expect((await sending).kind).toBe(status === 201 ? "ok" : "refused");
      expect([stored(), shown.mock.results.at(-1)?.value]).toEqual([left, left]);
      // One the desk took is told here, and noted for the other pages of this phone before it goes.
      expect(shown.mock.calls.filter(([one]) => one)).toEqual(
        status === 201 ? [[{ clientId: "pressed", sent: TICKET }]] : [],
      );
      expect(writes.mock.calls.some(([, value]) => value.includes(JSON.stringify(TICKET)))).toBe(status === 201);
      shown.mockClear();
      writes.mockClear();
    }
    leave();
  });

  test("an answer that takes over 15 s is not waited for, a photo's over 60 s", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", () => new Promise(() => undefined));
    let answered: unknown = null;
    void postLive(report("a")).then((answer) => (answered = answer));
    await vi.advanceTimersByTimeAsync(14_999);
    expect(answered).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    expect(answered).toEqual({ kind: "unreachable" });
    answered = null;
    void postKeptPhoto("a", 0, { jpeg: "AQ==", fix: null }, 1).then((answer) => (answered = answer));
    await vi.advanceTimersByTimeAsync(59_999);
    expect(answered).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    expect(answered).toEqual({ kind: "unreachable" });
  });
});

describe("while a page is open", () => {
  // Chance at its lowest: 30 s between two tries.
  const open = (send: () => Promise<void>, chance = 0) => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(chance);
    return sendWhileOpen(send);
  };

  test("what waits here goes at once, on signal, and every 30 to 60 s, until the page is left", async () => {
    const send = vi.fn(async () => undefined);
    keepReport(report("a"));
    let leave = open(send);
    expect(send).toHaveBeenCalledTimes(1);
    dispatchEvent(new Event("online"));
    expect(send).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(29_999);
    expect(send).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(1);
    expect(send).toHaveBeenCalledTimes(3);
    vi.advanceTimersByTime(30_000);
    expect(send).toHaveBeenCalledTimes(4);
    leave();
    vi.advanceTimersByTime(120_000);
    dispatchEvent(new Event("online"));
    expect(send).toHaveBeenCalledTimes(4);
    leave = open(send, 0.99);
    expect(send).toHaveBeenCalledTimes(5);
    vi.advanceTimersByTime(59_699);
    expect(send).toHaveBeenCalledTimes(5);
    vi.advanceTimersByTime(1);
    expect(send).toHaveBeenCalledTimes(6);
    leave();
  });

  test("nothing kept, nothing sent; a report kept later goes at the next try", () => {
    const send = vi.fn(async () => undefined);
    const leave = open(send);
    vi.advanceTimersByTime(30_000);
    expect(send).not.toHaveBeenCalled();
    keepReport(report("a"));
    vi.advanceTimersByTime(30_000);
    expect(send).toHaveBeenCalledTimes(1);
    leave();
  });

  test("one kept for over 14 days goes only once its reporter sends it, and then like any other", async () => {
    const send = vi.fn(async () => undefined);
    const leave = open(send);
    const post = vi.fn(async (_one: OfflineReport) => ({ kind: "unreachable" as const }));
    const old = Date.now() - 14 * 86_400_000 - 60_000;
    keepReport(report("old", old));
    keepReport(report("older", old));
    dispatchEvent(new Event("online"));
    expect(send).not.toHaveBeenCalled();
    expect(await sendKept(post, vi.fn())).toMatchObject({ left: 2 });
    expect(post).not.toHaveBeenCalled();
    await sendKept(post, vi.fn(), "older");
    expect(post.mock.calls.map(([one]) => one.clientId)).toEqual(["older"]);
    dispatchEvent(new Event("online"));
    expect(send).toHaveBeenCalledTimes(1);
    dropReport("older");
    // The desk has this one: its photos still go.
    keepReport({ ...report("photos", old), arrived: true });
    dispatchEvent(new Event("online"));
    expect(send).toHaveBeenCalledTimes(2);
    leave();
  });

  test("one made on this page keeps its own age: a clock put right since holds nothing back", async () => {
    const send = vi.fn(async () => undefined);
    const leave = open(send);
    const fetched = vi.fn(async (_url: string, _init: RequestInit) => Promise.reject(new TypeError("offline")));
    vi.stubGlobal("fetch", fetched);
    const now = Date.now();
    vi.setSystemTime(now - 300 * 86_400_000);
    const made = newReport({ lat: 5.1, lon: 97, accuracy: 12, readAt: 1 }, "sender-1");
    const told = { lat: 5.1, lon: 97, accuracyM: 12, sender: "sender-1" };
    expect(made).toMatchObject({ ...told, takenAtMs: now - 300 * 86_400_000 });
    keepReport(made);
    vi.setSystemTime(now);
    vi.advanceTimersByTime(9000);
    dispatchEvent(new Event("online"));
    expect(send).toHaveBeenCalledTimes(1);
    await postKept(made);
    // One an earlier page made has none to tell.
    await postKept(report("a"));
    const [own, earlier] = fetched.mock.calls.map(([, init]) => JSON.parse(String(init.body)));
    expect(own).toMatchObject({ takenAtMs: made.takenAtMs, sentAtMs: now + 9000, ageMs: 9000 });
    expect(earlier).not.toHaveProperty("ageMs");
    // It is too old once over 14 days have gone by here, as any other.
    vi.advanceTimersByTime(14 * 86_400_000);
    send.mockClear();
    dispatchEvent(new Event("online"));
    expect(send).not.toHaveBeenCalled();
    leave();
  });

  test("one this page kept while the phone slept for hours is as old as the phone's clock says", async () => {
    vi.useFakeTimers();
    const made = newReport({ lat: 5.1, lon: 97, accuracy: 12, readAt: 1 }, "sender-1");
    putAway();
    vi.setSystemTime(Date.now() + 2 * 3_600_000);
    expect(isFresh(made)).toBe(true);
    // The page's own measure stood still.
    vi.setSystemTime(Date.now() + 1);
    expect(isFresh(made)).toBe(false);
  });

  test("one a page in view all along kept is as old as that page measured, whatever its clock was set to since", async () => {
    vi.useFakeTimers();
    const fetched = vi.fn(async (_url: string, _init: RequestInit) => Promise.reject(new TypeError("offline")));
    vi.stubGlobal("fetch", fetched);
    putAway();
    vi.advanceTimersByTime(1);
    const made = newReport({ lat: 5.1, lon: 97, accuracy: 12, readAt: 1 }, "sender-1");
    vi.setSystemTime(Date.now() + 5 * 3_600_000);
    expect(isFresh(made)).toBe(true);
    await postKept(made);
    putAway();
    expect(isFresh(made)).toBe(false);
    await postKept(made);
    await postKept(report("a"));
    expect(fetched.mock.calls.map(([, init]) => JSON.parse(String(init.body)).wasInView)).toEqual([true, false, false]);
  });

  test("the one its reporter pressed goes first, and has a run of its own when it came too late for one", async () => {
    keepReport(report("older"));
    keepReport(report("shown"));
    const post = vi.fn(async (_one: OfflineReport) => ({ kind: "unreachable" as const }));
    const tried = () => post.mock.calls.map(([one]) => one.clientId);
    await sendKept(post, vi.fn(), "shown");
    expect(tried()).toEqual(["shown"]);
    await sendKept(post, vi.fn());
    expect(tried()).toEqual(["shown", "older"]);
    // Pressed while the older one is on its way, which then does not get through.
    const [, pressed] = await Promise.all([sendKept(post, vi.fn()), sendKept(post, vi.fn(), "shown")]);
    expect(tried()).toEqual(["shown", "older", "older", "shown"]);
    expect(pressed.left).toBe(2);
  });

  test("a service that asks to wait longer is left alone until then", async () => {
    const send = vi.fn(async () => undefined);
    const fetched = vi.fn(async () =>
      Response.json(envelope("limit.address.oneTap"), { status: 429, headers: { "retry-after": "600" } }),
    );
    vi.stubGlobal("fetch", fetched);
    vi.useFakeTimers();
    keepReport(report("a"));
    await postKept(report("a"));
    const leave = open(send);
    dispatchEvent(new Event("online"));
    vi.advanceTimersByTime(599_999);
    expect(send).not.toHaveBeenCalled();
    vi.advanceTimersByTime(30_000);
    expect(send).toHaveBeenCalledTimes(1);
    // The next answer that asks for nothing lets it go again.
    fetched.mockImplementation(async () => Response.json(envelope("request.unavailable"), { status: 503 }));
    await postKept(report("a"));
    dispatchEvent(new Event("online"));
    expect(send).toHaveBeenCalledTimes(2);
    leave();
  });
});

describe("a report the service asks to wait with", () => {
  test("waits by itself, unless it is pressed: another goes meanwhile", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 86_400_000);
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) =>
      JSON.parse(String(init.body)).clientId === "asked"
        ? Response.json(envelope("limit.oneTap.device"), { status: 429, headers: { "retry-after": "600" } })
        : Response.json(SENT, { status: 201 }),
    );
    const post = vi.fn(postKept);
    const tried = () => post.mock.calls.map(([one]) => one.clientId);
    keepReport(report("asked"));
    await sendKept(post, vi.fn());
    const send = vi.fn(async () => void (await sendKept(post, vi.fn())));
    const leave = sendWhileOpen(send);
    expect(send).not.toHaveBeenCalled();
    keepReport(report("other"));
    dispatchEvent(new Event("online"));
    await vi.waitFor(() => expect(tried()).toEqual(["asked", "other"]));
    await sendKept(post, vi.fn(), "asked");
    expect(tried()).toEqual(["asked", "other", "asked"]);
    vi.setSystemTime(Date.now() + 600_000);
    dispatchEvent(new Event("online"));
    expect(send).toHaveBeenCalledTimes(2);
    await vi.waitFor(() => expect(tried()).toHaveLength(4));
    leave();
  });
});

describe("a photo the service asks to wait with", () => {
  test("waits by itself: reports still go, and it goes again once its time has passed", async () => {
    vi.useFakeTimers();
    // Past any wait the tests before this one were asked for.
    vi.setSystemTime(Date.now() + 86_400_000);
    const photo = { jpeg: "AQ==", fix: null };
    const fetched = vi.fn(async () =>
      Response.json(envelope("limit.message.hour"), { status: 429, headers: { "retry-after": "600" } }),
    );
    vi.stubGlobal("fetch", fetched);
    expect((await postKeptPhoto("a", 0, photo, 1)).kind).toBe("refused");
    keepReport(report("b"));
    const send = vi.fn(async () => undefined);
    sendWhileOpen(send)();
    expect(send).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(599_999);
    expect(await postKeptPhoto("a", 0, photo, 1)).toEqual({ kind: "unreachable" });
    expect(fetched).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    fetched.mockImplementation(async () => Response.json({ photos: 1 }));
    expect((await postKeptPhoto("a", 0, photo, 1)).kind).toBe("ok");
  });
});

describe("a wait the service asked for", () => {
  // The clock is put 30 days back, or goes on while this page's own measure slept: the other of the two ends the wait.
  test.each([
    ["the phone's clock is put back", () => vi.setSystemTime(Date.now() - 30 * 86_400_000), 600_000],
    ["the phone sleeps through it", () => vi.setSystemTime(Date.now() + 600_000), 0],
  ])("ends for every report, for one alone and for photos when %s", async (_when, turn, leftMs) => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 86_400_000);
    // Nothing a test before this one was asked for still holds.
    vi.stubGlobal("fetch", async () => Response.json(envelope("request.unavailable"), { status: 503 }));
    await postKept(report("before"));
    const asked = (code: Parameters<typeof envelope>[0]) => async () =>
      Response.json(envelope(code), { status: 429, headers: { "retry-after": "600" } });
    const photo = () => postKeptPhoto("a", 0, { jpeg: "AQ==", fix: null }, 1);
    vi.stubGlobal("fetch", asked("limit.message.hour"));
    await photo();
    const send = vi.fn(async () => undefined);
    const tried = () => {
      send.mockClear();
      sendWhileOpen(send)();
      return send.mock.calls.length;
    };
    // Only the last one asked for all to wait.
    for (const code of ["limit.oneTap.device", "limit.address.oneTap"] as const) {
      const one = report(code);
      keepReport(one);
      vi.stubGlobal("fetch", asked(code));
      await postKept(one);
      if (code === "limit.address.oneTap") dropReport("limit.oneTap.device");
      expect(tried(), code).toBe(0);
      turn();
      // Kept by the clock as it is now, it is not too old to go.
      keepReport({ ...one, takenAtMs: Date.now() });
      if (leftMs > 0) {
        vi.advanceTimersByTime(leftMs - 1);
        expect(tried(), code).toBe(0);
        vi.advanceTimersByTime(1);
      }
      expect(tried(), code).toBe(1);
    }
    vi.stubGlobal("fetch", async () => Response.json({ photos: 1 }));
    expect((await photo()).kind).toBe("ok");
  });
});

describe("a phone whose clock is wrong", () => {
  const [HOUR, DAY] = [3_600_000, 86_400_000];
  const at = { lat: 5.1, lon: 97, accuracy: 12, readAt: 1 };
  // A page opened anew knows only what the phone stored, and when the service drew it: just now, or before, as a copy
  // the worker kept.
  const open = async (drawnAtMs: number, kept = false) => {
    vi.resetModules();
    const page = await import("./offline");
    page.noteServiceTime(drawnAtMs, kept);
    return page;
  };
  const told = async (send: () => Promise<unknown>) => {
    const fetched = vi.fn(async (_url: string, _init: RequestInit) => Promise.reject(new TypeError("offline")));
    vi.stubGlobal("fetch", fetched);
    await send();
    return JSON.parse(String(fetched.mock.calls[0]?.[1].body));
  };
  const now = Date.now();
  afterEach(() => localStorage.clear());

  test("behind the service's time, it makes a report that goes by itself, of now and with no time saved", async () => {
    vi.useFakeTimers();
    await open(now);
    // The battery ran flat; the page opened with no signal was kept before the last one.
    vi.setSystemTime(now - 30 * DAY);
    const offline = await open(now - HOUR, true);
    const made = offline.newReport(at, "sender-1");
    expect(made.clockBehind).toBe(true);
    offline.keepReport(made);
    // Sent at once it tells no time, as any other.
    expect(Object.keys(await told(() => offline.postLive(made))).sort()).toEqual(
      ["accuracyM", "clientId", "lat", "lon", "sender"].sort(),
    );
    vi.advanceTimersByTime(2 * HOUR);
    expect([offline.isFresh(made), offline.hasTime(made)]).toEqual([true, false]);
    vi.advanceTimersByTime(1);
    expect(offline.isFresh(made)).toBe(false);
    // The clock is put right, and another page is opened: nobody can say how old it is. It goes, and leaves the button
    // to an emergency now.
    vi.setSystemTime(now + 3 * HOUR);
    const later = await open(now + 3 * HOUR);
    const [kept] = later.keptReports() as [OfflineReport];
    expect([later.goesByItself(kept), later.isFresh(kept), later.hasTime(kept)]).toEqual([true, false, false]);
    const { clientId } = made;
    // The service, which knows the time, is told both of the phone's times and that the first was wrong.
    expect(await told(() => later.postKept(kept))).toEqual({
      ...{ clientId, lat: 5.1, lon: 97, accuracyM: 12, sender: "sender-1" },
      takenAtMs: now - 30 * DAY,
      clockBehind: true,
      sentAtMs: now + 3 * HOUR,
      wasInView: false,
    });
  });

  test("still as far behind, it tells how long one waited, on a page opened since too", async () => {
    vi.useFakeTimers();
    const kept = { ...report("a", now - 3 * DAY), clockBehind: true };
    const page = async (waitedMs: number, servedMs = now + waitedMs) => {
      vi.setSystemTime(kept.takenAtMs + waitedMs);
      return open(servedMs, servedMs === now);
    };
    expect((await page(2 * HOUR)).isFresh(kept)).toBe(true);
    expect((await page(2 * HOUR + 1)).isFresh(kept)).toBe(false);
    // With no signal it knows the time of the page before.
    expect((await page(5 * HOUR, now)).isFresh(kept)).toBe(false);
    expect((await page(14 * DAY)).goesByItself(kept)).toBe(true);
    expect((await page(14 * DAY + 1)).goesByItself(kept)).toBe(false);
    // Set back once more, it tells nothing.
    const again = await page(-HOUR);
    expect([again.isFresh(kept), again.goesByItself(kept)]).toEqual([false, true]);
  });

  test("up to an hour behind it still tells how long one waited, as on a phone that was given no time", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(now - HOUR);
    localStorage.setItem("respon-service-time", "no time");
    const page = await open(now);
    expect(page.newReport(at, "sender-1").clockBehind).toBeUndefined();
    vi.setSystemTime(now - HOUR - 1);
    expect(page.newReport(at, "sender-1").clockBehind).toBe(true);
    localStorage.clear();
    expect((await open(0)).newReport(at, "sender-1").clockBehind).toBeUndefined();
  });

  test("one page drawn by a service whose own clock ran ahead is put right by the next, and by no kept copy", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    const isBehind = (page: { newReport: typeof newReport }) => page.newReport(at, "sender-1").clockBehind === true;
    expect(isBehind(await open(now + 365 * DAY))).toBe(true);
    expect(isBehind(await open(now - DAY, true))).toBe(true);
    expect(isBehind(await open(now))).toBe(false);
    expect(localStorage.getItem("respon-service-time")).toBe(String(now));
    // A kept copy is of an earlier time: it raises what is stored, and never lowers it.
    await open(now + 1, true);
    await open(now - DAY, true);
    expect(localStorage.getItem("respon-service-time")).toBe(String(now + 1));
  });

  test.each(["no time", "Infinity", "1e400", "-5", '{"a":1}'])("a stored time of %s is none", async (stored) => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    localStorage.setItem("respon-service-time", stored);
    expect((await open(now, true)).newReport(at, "sender-1").clockBehind).toBeUndefined();
    expect(localStorage.getItem("respon-service-time")).toBe(String(now));
  });

  test("a phone that stores nothing knows the time for as long as the page is open", async () => {
    vi.useFakeTimers();
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("refused");
    });
    const page = await open(now);
    vi.setSystemTime(now - DAY);
    expect(page.newReport(at, "sender-1").clockBehind).toBe(true);
  });

  test("put far ahead since, it holds back none the service's own time knows to be new", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(now + 30 * DAY);
    const made = report("ahead", now);
    // Opened with no signal, the page was drawn before it was made: only the phone's clock can say.
    expect((await open(now - HOUR)).goesByItself(made)).toBe(false);
    expect((await open(now + HOUR)).goesByItself(made)).toBe(true);
    expect((await open(now + 14 * DAY)).goesByItself(made)).toBe(true);
    expect((await open(now + 14 * DAY + 1)).goesByItself(made)).toBe(false);
  });

  test("put right since it ran ahead, it tells no time still to come", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
    const page = await open(now);
    expect([now + HOUR, now + HOUR + 1].map((one) => page.hasTime(report("a", one)))).toEqual([true, false]);
    expect(page.goesByItself(report("a", now + 30 * DAY))).toBe(true);
  });
});

describe("a photo kept on the phone", () => {
  test("is kept as text and goes as a JPEG with its place, the phone's offset and its fix", async () => {
    const bytes = Uint8Array.from({ length: 70_000 }, (_, n) => n % 256);
    const jpeg = photoText(bytes);
    const fix = { lat: 5.1, lon: 97, accuracy: 12, readAt: 1000 };
    const form = keptPhotoForm(2, { jpeg, fix }, 420, 900);
    const file = form.get("photo") as File;
    expect([file.name, file.type]).toEqual(["foto.jpg", "image/jpeg"]);
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(bytes);
    expect(Object.fromEntries([...form.entries()].filter(([name]) => name !== "photo"))).toEqual({
      index: "2",
      offset: "420",
      savedAt: "900",
      lat: "5.1",
      lon: "97",
      accuracy: "12",
      readAt: "1000",
    });
    expect([...keptPhotoForm(0, { jpeg, fix: null }, 0, 900).keys()]).toEqual(["photo", "index", "offset", "savedAt"]);
  });
});
