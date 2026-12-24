import { existsSync } from "node:fs";
import { describe, expect, test } from "vitest";
import type { DraftBody } from "../../src/contract/draft";
import { SAMPLE_DRAFTS } from "../../src/testing/samples";
import { SIGAP_POSES, sigapSmall, sigapSrc } from "./sigap";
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

  const answered = (fieldId: string, id: string): DraftBody["noted"][number] => ({
    fieldId,
    state: "value",
    value: { kind: "options", optionIds: [id], otherText: null },
    origin: "tappedOption",
  });

  test.each([
    ["victims", "yes", "sedih"],
    ["trapped", "heardOf", "sedih"],
    ["medicalHelp", "seriousInjuries", "sedih"],
    ["needs", "readyMeals", "status"],
  ])("once %s is answered %s he stays %s, on the summary too", (fieldId, id, pose) => {
    const summary = { ...SAMPLE_DRAFTS.summary, notices: [notice("lifeLine")], noted: [answered(fieldId, id)] };
    expect(sigapPose(summary)).toBe(pose);
  });

  test("a question about people hurt or missing has his serious face, not the thinking one", () => {
    const step = { key: "victims" as const, n: 5, total: 6 };
    expect(sigapPose({ ...SAMPLE_DRAFTS.choice, notices: [], step })).toBe("ht");
  });

  test.each(SIGAP_POSES)("his pose %s is there in both sizes", (pose) => {
    expect([sigapSrc(pose), sigapSmall(pose)].every((file) => existsSync(`public${file}`))).toBe(true);
  });
});
