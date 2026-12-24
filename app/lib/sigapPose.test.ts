import { describe, expect, test } from "vitest";
import type { DraftBody } from "../../src/contract/draft";
import { SAMPLE_DRAFTS } from "../../src/testing/samples";
import { sigapPose } from "./sigapPose";

const notice = (kind: DraftBody["notices"][number]["kind"]) => ({
  kind,
  copyKey: "draft.life.note",
  params: {},
  retryAt: null,
});

describe("how Sigap stands beside the live question", () => {
  test("as its step asks, with his tablet where no pose of its own is told", () => {
    const pose = (draft: DraftBody) => sigapPose({ ...draft, notices: [] });
    expect(pose(SAMPLE_DRAFTS.placeSearch)).toBe("teropong");
    expect(pose(SAMPLE_DRAFTS.choice)).toBe("pikir");
    expect(pose(SAMPLE_DRAFTS.numberForm)).toBe("tablet");
  });

  test("grave once a danger was told, an emergency too, and else with his radio in an emergency", () => {
    const emergency = { ...SAMPLE_DRAFTS.choice, flow: "emergency" as const, notices: [] };
    expect(sigapPose(emergency)).toBe("ht");
    expect(sigapPose({ ...emergency, notices: [notice("danger")] })).toBe("sedih");
  });
});
