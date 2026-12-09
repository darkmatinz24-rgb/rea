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
    [/^(lefteye|eyeleft|eyel|eyeballleft)$/, 1],
    [/(left|_l)eye|eye(left|_l)/, 0.9],
  ]);
  const rightEye = chooseBone(candidates, [
    [/^(righteye|eyeright|eyer|eyeballright)$/, 1],
    [/(right|_r)eye|eye(right|_r)/, 0.9],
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
    report: {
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
    return { available: true, center, radius: ANCHOR_RADII[kind] };
  }
  if (!anchors.head)
    return { available: false, reason: anchors.report.head.reason };
  anchors.head.updateWorldMatrix(true, false);
  anchors.head.getWorldPosition(center);
  return {
    available: true,
    center,
    radius: ANCHOR_RADII[kind],
  };
}
