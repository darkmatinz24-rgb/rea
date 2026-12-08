import { test, expect } from "@playwright/test";
import { retargetSourceClip } from "../src/animation-retargeting.js";

function rig(boneNames, skinned = true) {
  const bones = boneNames.map((name) => ({ name, isBone: true }));
  const mesh = skinned
    ? { name: "FixtureSkin", isSkinnedMesh: true, skeleton: { bones } }
    : null;
  const root = {
    traverse(callback) {
      bones.forEach(callback);
      if (mesh) callback(mesh);
    },
    updateWorldMatrix() {},
  };
  return { root, bones, mesh };
}

const canonicalize = (name) =>
  name.replace(/^(source|target)[_:]/i, "").toLowerCase();

test("retargets an arbitrary source clip using canonical bone-name matches", () => {
  const source = rig(["source_Hips", "source_LeftArm", "source_RightArm"]);
  const target = rig(["target_Hips", "target_LeftArm", "target_RightArm"]);
  const inputClip = {
    name: "Imported Walk",
    tracks: [{ name: "source_Hips.position" }],
  };
  let call;

  const result = retargetSourceClip({
    sourceRoot: source.root,
    targetRoot: target.root,
    clip: inputClip,
    canonicalizeBoneName: canonicalize,
    retargetClip: (...args) => {
      call = args;
      return {
        name: "Retargeted Walk",
        tracks: [{ name: "target_Hips.position" }],
      };
    },
  });

  expect(result.error).toBeUndefined();
  expect(result.clip.name).toBe("Retargeted Walk");
  expect(result.diagnostics.matched).toBe(3);
  expect(result.diagnostics.coverage).toBe(1);
  expect(call[0]).toBe(target.mesh);
  // Three.js SkeletonUtils requires the source SkinnedMesh/Object3D, not its Skeleton.
  expect(call[1]).toBe(source.mesh);
  expect(call[2]).toBe(inputClip);
  expect(call[3].names).toEqual({
    target_Hips: "source_Hips",
    target_LeftArm: "source_LeftArm",
    target_RightArm: "source_RightArm",
  });
});

test("rejects ambiguous source bone names instead of selecting one arbitrarily", () => {
  const source = rig(["source_Hips", "source_LeftArm", "source_LeftArm"]);
  const target = rig([
    "target_Hips",
    "target_LeftArm",
    "target_RightArm",
  ]);
  const result = retargetSourceClip({
    sourceRoot: source.root,
    targetRoot: target.root,
    clip: { name: "Ambiguous", tracks: [{ name: "source_Hips.quaternion" }] },
    canonicalizeBoneName: canonicalize,
    retargetClip: () => ({
      name: "Retargeted",
      tracks: [{ name: "target_Hips.quaternion" }],
    }),
  });

  expect(result.clip).toBeNull();
  expect(result.diagnostics.matched).toBe(1);
  expect(result.diagnostics.ambiguousTargetBones).toEqual(["target_LeftArm"]);
  expect(result.diagnostics.duplicateSourceBones).toEqual([
    "source_LeftArm",
    "source_LeftArm",
  ]);
});

test("rejects a source rig below the humanoid bone-coverage threshold", () => {
  const source = rig(["source_Hips"]);
  const target = rig(["target_Hips", "target_LeftArm", "target_RightArm"]);
  const result = retargetSourceClip({
    sourceRoot: source.root,
    targetRoot: target.root,
    clip: { name: "Sparse", tracks: [{ name: "source_Hips.quaternion" }] },
    canonicalizeBoneName: canonicalize,
    retargetClip: () => {
      throw new Error("Retargeter must not run below the coverage gate");
    },
  });

  expect(result.clip).toBeNull();
  expect(result.error).toContain("coverage is below");
  expect(result.diagnostics.matched).toBe(1);
  expect(result.diagnostics.total).toBe(3);
});

test("rejects non-skinned source and target assets with a diagnostic", () => {
  const source = rig(["source_Hips"], false);
  const target = rig(["target_Hips"]);
  const result = retargetSourceClip({
    sourceRoot: source.root,
    targetRoot: target.root,
    clip: { name: "No Rig", tracks: [] },
    canonicalizeBoneName: canonicalize,
    retargetClip: () => null,
  });

  expect(result.clip).toBeNull();
  expect(result.error).toContain("skinned humanoid mesh");
});
