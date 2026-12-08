function canonicalKey(name, canonicalizeBoneName) {
  const canonical = canonicalizeBoneName
    ? canonicalizeBoneName(name)
    : name;
  return String(canonical || name)
    .replace(/^mixamorig[:_]?/i, "")
    .replace(/[^a-z0-9]/gi, "")
    .toLowerCase();
}

function collectBones(root) {
  const bones = [];
  root?.traverse?.((node) => {
    if (node.isBone) bones.push(node);
  });
  return bones;
}

function collectSkinnedMeshes(root) {
  const meshes = [];
  root?.traverse?.((node) => {
    if (node.isSkinnedMesh && node.skeleton) meshes.push(node);
  });
  return meshes;
}

export function retargetSourceClip({
  sourceRoot,
  targetRoot,
  clip,
  canonicalizeBoneName,
  retargetClip,
  minCoverage = 0.5,
}) {
  if (typeof retargetClip !== "function")
    return { clip: null, error: "Retarget engine is unavailable." };
  if (!sourceRoot || !targetRoot || !clip)
    return { clip: null, error: "A source rig, target rig, and clip are required." };

  const sourceMeshes = collectSkinnedMeshes(sourceRoot);
  const targetMeshes = collectSkinnedMeshes(targetRoot);
  if (!sourceMeshes.length || !targetMeshes.length)
    return {
      clip: null,
      error: "Both source and target GLBs must contain a skinned humanoid mesh.",
      diagnostics: {
        sourceSkinnedMeshes: sourceMeshes.length,
        targetSkinnedMeshes: targetMeshes.length,
      },
    };

  const sourceBones = collectBones(sourceRoot);
  const targetBones = collectBones(targetRoot);
  const sourceByCanonical = new Map();
  const duplicateSourceBones = [];
  for (const bone of sourceBones) {
    const key = canonicalKey(bone.name, canonicalizeBoneName);
    if (!key) continue;
    if (sourceByCanonical.has(key)) duplicateSourceBones.push(bone.name);
    else sourceByCanonical.set(key, bone);
  }

  const names = {};
  const unmatchedTargetBones = [];
  const matchedCanonical = new Set();
  for (const bone of targetBones) {
    const key = canonicalKey(bone.name, canonicalizeBoneName);
    const sourceBone = sourceByCanonical.get(key);
    if (sourceBone) {
      names[bone.name] = sourceBone.name;
      matchedCanonical.add(key);
    } else unmatchedTargetBones.push(bone.name);
  }

  const coverage = targetBones.length
    ? matchedCanonical.size / targetBones.length
    : 0;
  const diagnostics = {
    sourceSkinnedMeshes: sourceMeshes.length,
    targetSkinnedMeshes: targetMeshes.length,
    sourceBones: sourceBones.length,
    targetBones: targetBones.length,
    matched: matchedCanonical.size,
    total: targetBones.length,
    coverage,
    dropped: unmatchedTargetBones,
    duplicateSourceBones,
    sourceMesh: sourceMeshes[0].name || "Source skinned mesh",
    targetMesh: targetMeshes[0].name || "Target skinned mesh",
  };
  if (coverage < minCoverage) {
    return {
      clip: null,
      error:
        "Bone coverage is below the humanoid retarget threshold (" +
        Math.round(coverage * 100) +
        "%; need " +
        Math.round(minCoverage * 100) +
        "%).",
      diagnostics,
    };
  }

  const hips = sourceBones.find((bone) =>
    /^(hips?|pelvis)$/i.test(canonicalKey(bone.name, canonicalizeBoneName)),
  );
  sourceRoot.updateWorldMatrix?.(true, true);
  targetRoot.updateWorldMatrix?.(true, true);
  try {
    const retargeted = retargetClip(
      targetMeshes[0],
      sourceMeshes[0].skeleton,
      clip,
      {
        names,
        hip: hips?.name || "Hips",
        useFirstFramePosition: true,
        preserveBoneMatrix: true,
        preserveBonePositions: true,
      },
    );
    if (!retargeted?.tracks?.length)
      return {
        clip: null,
        error: "The retargeter returned an empty animation clip.",
        diagnostics,
      };
    return { clip: retargeted, diagnostics };
  } catch (error) {
    return {
      clip: null,
      error: error?.message || "The animation clip could not be retargeted.",
      diagnostics,
    };
  }
}
