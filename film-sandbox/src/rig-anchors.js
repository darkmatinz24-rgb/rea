const ANCHOR_RADII = { head: 0.38, face: 0.3, eyes: 0.2 };

function normalizeBoneName(value) {
  return String(value || "")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[^a-z0-9]/gi, "")
    .toLowerCase();
}

function chooseBone(bones, patterns) {
  let best = null;
  let bestScore = 0;
  for (const bone of bones) {
    const name = normalizeBoneName(bone.name);
    for (const [pattern, score] of patterns) {
      if (pattern.test(name) && score > bestScore) {
        best = bone;
        bestScore = score;
      }
    }
  }
  return best ? { bone: best, confidence: bestScore } : null;
}

function worldScaleFactor(object, scratch) {
  object.getWorldScale(scratch.scale);
  return Math.max(
    Math.abs(scratch.scale.x),
    Math.abs(scratch.scale.y),
    Math.abs(scratch.scale.z),
    0.001,
  );
}

export function discoverRigAnchors(model, bones = []) {
  const candidates = Array.isArray(bones) ? bones : [];
  const head = chooseBone(candidates, [
    [/^(head|mixamorighead)$/, 1],
    [/(^|mixamorig)head$/, 0.95],
    [/skull|cranium/, 0.85],
    [/headtop/, 0.65],
  ]);
  const neck = chooseBone(candidates, [
    [/^(neck|mixamorigneck)$/, 1],
    [/(^|mixamorig)neck$/, 0.95],
    [/neck/, 0.75],
  ]);
  const jaw = chooseBone(candidates, [
    [/^(jaw|lowerjaw|mandible)$/, 1],
    [/jaw|mandible/, 0.85],
  ]);
  const leftEye = chooseBone(candidates, [
    [/^(lefteye|leye|eyeleft|eyel|eyeballleft|eyeballl)$/, 1],
    [/(left|l)eye|eye(left|l)$/, 0.9],
  ]);
  const rightEye = chooseBone(candidates, [
    [/^(righteye|reye|eyeright|eyer|eyeballright|eyeballr)$/, 1],
    [/(right|r)eye|eye(right|r)$/, 0.9],
  ]);
  const leftHand = chooseBone(candidates, [
    [/^(lefthand|handleft|handl|lhand|mixamoriglefthand)$/, 1],
    [/(left|l)hand$/, 0.9],
  ]);
  const rightHand = chooseBone(candidates, [
    [/^(righthand|handright|handr|rhand|mixamorigrighthand)$/, 1],
    [/(right|r)hand$/, 0.9],
  ]);
  const describe = (candidate) => ({
    available: Boolean(candidate),
    confidence: candidate?.confidence || 0,
    boneName: candidate?.bone?.name || null,
    reason: candidate
      ? "Matched rig bone metadata"
      : "No compatible rig bone found",
  });
  return {
    model,
    head: head?.bone || null,
    neck: neck?.bone || null,
    jaw: jaw?.bone || null,
    leftEye: leftEye?.bone || null,
    rightEye: rightEye?.bone || null,
    leftHand: leftHand?.bone || null,
    rightHand: rightHand?.bone || null,
    report: {
      hands: {
        available: Boolean(leftHand && rightHand),
        left: describe(leftHand),
        right: describe(rightHand),
      },
      head: describe(head),
      neck: describe(neck),
      jaw: describe(jaw),
      eyes: {
        available: Boolean(leftEye && rightEye),
        confidence:
          leftEye && rightEye
            ? Math.min(leftEye.confidence, rightEye.confidence)
            : 0,
        boneName:
          leftEye && rightEye
            ? leftEye.bone.name + " + " + rightEye.bone.name
            : null,
        reason:
          leftEye && rightEye
            ? "Both eye bones were matched"
            : "A left and right eye bone are required",
      },
    },
  };
}

export function resolveRigAnchor(anchors, kind, THREE, scratch) {
  if (!anchors || !["head", "face", "eyes"].includes(kind))
    return { available: false, reason: "Unknown or unavailable anchor" };
  const center = scratch.center;
  if (
    kind === "eyes" ||
    (kind === "face" && anchors.leftEye && anchors.rightEye)
  ) {
    if (!anchors.leftEye || !anchors.rightEye)
      return { available: false, reason: anchors.report.eyes.reason };
    anchors.leftEye.updateWorldMatrix(true, false);
    anchors.rightEye.updateWorldMatrix(true, false);
    anchors.leftEye.getWorldPosition(center);
    anchors.rightEye.getWorldPosition(scratch.otherCenter);
    center.add(scratch.otherCenter).multiplyScalar(0.5);
    const scale = Math.max(
      worldScaleFactor(anchors.leftEye, scratch),
      worldScaleFactor(anchors.rightEye, scratch),
    );
    return { available: true, center, radius: ANCHOR_RADII[kind] * scale };
  }
  if (!anchors.head)
    return { available: false, reason: anchors.report.head.reason };
  anchors.head.updateWorldMatrix(true, false);
  anchors.head.getWorldPosition(center);
  const scale = worldScaleFactor(anchors.head, scratch);
  const radius = ANCHOR_RADII[kind] * scale;
  // A head bone pivot is commonly at the base of the skull. Offset toward
  // the head's local up axis so framing targets the head volume, not its neck.
  anchors.head.getWorldQuaternion(scratch.quaternion);
  scratch.offset.set(0, radius * 0.45, 0).applyQuaternion(scratch.quaternion);
  center.add(scratch.offset);
  return { available: true, center, radius };
}
