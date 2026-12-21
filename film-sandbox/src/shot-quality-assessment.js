const DEFAULT_SENSOR_HEIGHT_MM = 18;

function rotateForward(rotation) {
  const q = rotation || { x: 0, y: 0, z: 0, w: 1 };
  const x = Number(q.x), y = Number(q.y), z = Number(q.z), w = Number(q.w);
  if (![x, y, z, w].every(Number.isFinite)) return null;
  // Quaternion * (0, 0, -1) * quaternion inverse.
  return [
    -2 * (x * z + w * y),
    -2 * (y * z - w * x),
    -(1 - 2 * (x * x + y * y)),
  ];
}

export function assessCameraShot({ shot, marker = null, route = null } = {}) {
  const start = Number(shot?.start), end = Number(shot?.end);
  const duration = Number.isFinite(start) && Number.isFinite(end) && end > start
    ? end - start : null;
  if (!marker) {
    return {
      status: "unknown",
      duration,
      focalLengthMm: null,
      fovDegrees: null,
      coverage: "unknown",
      message: "No imported camera marker is linked; framing cannot be assessed automatically.",
    };
  }
  const rawLens = Number(marker.lensMm);
  const focalLengthMm = Number.isFinite(rawLens) && rawLens > 0
    ? Math.min(400, Math.max(8, rawLens)) : 35;
  const fovDegrees = 2 * Math.atan(DEFAULT_SENSOR_HEIGHT_MM / focalLengthMm) * 180 / Math.PI;
  const forward = rotateForward(marker.rotation);
  const points = Array.isArray(route?.points) ? route.points : [];
  let coverage = "unknown";
  let message = "No usable vehicle route is available to check camera direction.";
  if (forward && points.length >= 2 &&
      [marker.position?.x, marker.position?.y, marker.position?.z].every(Number.isFinite)) {
    let nearest = null, nearestDistance = Infinity;
    for (const point of points) {
      if (![point?.x, point?.y, point?.z].every(Number.isFinite)) continue;
      const dx = point.x - marker.position.x;
      const dy = point.y - marker.position.y;
      const dz = point.z - marker.position.z;
      const distance = Math.hypot(dx, dy, dz);
      if (distance > 1e-5 && distance < nearestDistance) {
        nearestDistance = distance;
        nearest = [dx / distance, dy / distance, dz / distance];
      }
    }
    if (nearest) {
      const alignment = forward[0] * nearest[0] + forward[1] * nearest[1] + forward[2] * nearest[2];
      coverage = alignment >= 0.35 ? "toward-route" : alignment < -0.1 ? "away-from-route" : "oblique";
      message = coverage === "toward-route"
        ? "Camera direction is broadly aligned with the nearest route point."
        : coverage === "away-from-route"
          ? "Camera appears to face away from the nearest route point. Review this framing."
          : "Camera is oblique to the nearest route point. Check the composition in preview.";
    }
  }
  return {
    status: coverage === "away-from-route" ? "attention" : coverage === "unknown" ? "unknown" : "review",
    duration,
    focalLengthMm,
    fovDegrees,
    coverage,
    message,
  };
}

export function assessProjectedFrame(projectedCorners) {
  if (!Array.isArray(projectedCorners) || projectedCorners.length < 8 ||
      !projectedCorners.every((point) =>
        point && [point.x, point.y, point.z].every(Number.isFinite))) {
    return { status: "unknown", message: "Vehicle bounds are unavailable for frame checking." };
  }
  const minX = Math.min(...projectedCorners.map((point) => point.x));
  const maxX = Math.max(...projectedCorners.map((point) => point.x));
  const minY = Math.min(...projectedCorners.map((point) => point.y));
  const maxY = Math.max(...projectedCorners.map((point) => point.y));
  const inDepth = projectedCorners.some((point) => point.z >= -1 && point.z <= 1);
  const overlaps = inDepth && maxX >= -1 && minX <= 1 && maxY >= -1 && minY <= 1;
  const centerInside = (minX + maxX) / 2 >= -1 && (minX + maxX) / 2 <= 1 &&
    (minY + maxY) / 2 >= -1 && (minY + maxY) / 2 <= 1;
  if (!inDepth) return { status: "behind-camera", message: "Vehicle bounds are outside the camera depth range." };
  if (!overlaps) return { status: "off-frame", message: "Vehicle is outside the camera frame at this timeline position." };
  if (!centerInside) return { status: "edge", message: "Vehicle only partially overlaps the frame; adjust camera framing." };
  return { status: "in-frame", message: "Vehicle bounds overlap the camera frame at this timeline position." };
}
