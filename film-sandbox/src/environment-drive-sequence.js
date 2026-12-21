/**
 * Build a starter vehicle-drive scene from an imported SLI environment.
 * Existing scene events are preserved; camera shots are replaced intentionally
 * so the imported marker sequence becomes the active directing sequence.
 */
export function buildEnvironmentDriveSequence({
  scene,
  route,
  propId,
  cameraMarkers,
  duration = scene?.duration,
  speed = 12,
}) {
  if (!scene || typeof scene !== "object" || Array.isArray(scene))
    throw new Error("A scene draft is required.");
  if (!route || typeof route.id !== "string" || !route.id.trim() ||
      !Array.isArray(route.points) || route.points.length < 2)
    throw new Error("Choose an imported route with at least two points.");
  if (typeof propId !== "string" || !propId.trim())
    throw new Error("Choose an imported vehicle prop.");
  if (!Array.isArray(cameraMarkers) || !cameraMarkers.length)
    throw new Error("The imported stage needs at least one camera marker.");
  if (!Number.isFinite(duration) || duration < 1 || duration > 600)
    throw new Error("Scene duration must be between 1 and 600 seconds.");
  if (!Number.isFinite(speed) || speed <= 0 || speed > 100)
    throw new Error("Vehicle speed must be greater than 0 and at most 100 m/s.");

  const usableMarkers = cameraMarkers.filter((marker) =>
    marker && typeof marker.id === "string" && marker.id.trim()
  );
  if (!usableMarkers.length)
    throw new Error("No valid imported camera markers are available.");

  const shots = usableMarkers.map((marker, index) => {
    const start = duration * index / usableMarkers.length;
    const end = duration * (index + 1) / usableMarkers.length;
    return {
      id: "environment-drive-shot-" + (index + 1),
      start,
      end,
      preset: "wide",
      environmentMarkerId: marker.id,
      ...(index > 0
        ? { transition: { duration: Math.min(1.25, (duration / usableMarkers.length) * 0.3), easing: "smooth" } }
        : {}),
    };
  });

  const events = Array.isArray(scene.events) ? scene.events.filter((event) =>
    !(event?.type === "environmentRoute" && event?.propId === propId)
  ) : [];

  events.push({
    time: 0,
    end: duration,
    type: "environmentRoute",
    routeId: route.id,
    propId,
    speed,
    loop: false,
    forwardAxis: "+z",
  });

  return {
    ...scene,
    duration,
    events,
    cameraShots: shots,
  };
}
