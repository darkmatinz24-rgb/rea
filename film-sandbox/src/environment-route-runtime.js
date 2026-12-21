/** Deterministic distance-based sampling for imported SLI environment routes. */
export function validateEnvironmentRouteEvent(event) {
  if (!event || event.type !== "environmentRoute") throw new Error("Expected an environmentRoute event.");
  const start = Number(event.time), end = Number(event.end), speed = Number(event.speed);
  if (!Number.isFinite(start) || start < 0 || !Number.isFinite(end) || end <= start) throw new Error("Environment Route events need a valid time and a later end time.");
  if (typeof event.routeId !== "string" || !event.routeId.trim()) throw new Error("Environment Route events need a routeId.");
  if (typeof event.propId !== "string" || !event.propId.trim()) throw new Error("Environment Route events need a propId.");
  if (!Number.isFinite(speed) || speed <= 0 || speed > 100) throw new Error("Environment Route speed must be greater than 0 and at most 100 metres per second.");
  if (event.loop !== undefined && typeof event.loop !== "boolean") throw new Error("Environment Route loop must be true or false.");
  if (event.forwardAxis !== undefined && !["+z", "-z"].includes(event.forwardAxis)) throw new Error("Environment Route forwardAxis must be +z or -z.");
  return { ...event, time: start, end, speed };
}

export function sampleEnvironmentRoute(route, elapsedSeconds, speed, loopOverride) {
  const points = route?.points;
  if (!Array.isArray(points) || points.length < 2) return null;
  const vertices = points.map((point) => [Number(point.x), Number(point.y), Number(point.z)]);
  if (vertices.some((point) => point.some((value) => !Number.isFinite(value)))) return null;
  const segments = []; let totalLength = 0;
  for (let index = 0; index < vertices.length - 1; index++) {
    const a = vertices[index], b = vertices[index + 1];
    const delta = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const length = Math.hypot(...delta); if (length <= 1e-8) continue;
    segments.push({ a, delta, length, start: totalLength, tangent: delta.map((value) => value / length) });
    totalLength += length;
  }
  if (totalLength <= 1e-8 || !segments.length) return null;
  const shouldLoop = loopOverride === undefined ? Boolean(route.loop) : loopOverride;
  const distance = Math.max(0, Number(elapsedSeconds) || 0) * Math.max(0, Number(speed) || 0);
  const travelled = shouldLoop ? distance % totalLength : Math.min(distance, totalLength);
  const segment = segments.find((item, index) => index === segments.length - 1 || travelled < item.start + item.length - 1e-8) || segments[segments.length - 1];
  const amount = Math.max(0, Math.min(1, (travelled - segment.start) / segment.length));
  return { position: segment.a.map((value, axis) => value + segment.delta[axis] * amount), tangent: [...segment.tangent], distance: travelled, totalLength, progress: travelled / totalLength, complete: !shouldLoop && distance >= totalLength };
}