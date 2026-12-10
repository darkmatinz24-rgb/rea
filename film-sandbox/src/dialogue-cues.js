const COVERAGE_TYPES = new Set([
  "speaker",
  "reaction",
  "twoShot",
  "overShoulder",
]);
const LISTENER_COVERAGE_TYPES = new Set([
  "reaction",
  "twoShot",
  "overShoulder",
]);

function fail(message) {
  throw new Error("Dialogue cue " + message);
}

export function validateDialogueCues(cues, { duration, actorIds } = {}) {
  if (!Array.isArray(cues)) fail("track must be an array.");
  if (!Number.isFinite(duration) || duration <= 0)
    fail("validation requires a positive scene duration.");
  const knownActors = new Set(actorIds || []);
  if (!knownActors.size) fail("validation requires known scene actor IDs.");

  const ids = new Set();
  return cues.map((cue, index) => {
    if (!cue || typeof cue !== "object" || Array.isArray(cue))
      fail(index + 1 + " must be an object.");
    const id = typeof cue.id === "string" ? cue.id.trim() : "";
    if (!id) fail(index + 1 + " needs a stable non-empty ID.");
    if (ids.has(id)) fail('ID "' + id + '" is duplicated.');
    ids.add(id);

    const start = cue.start;
    const end = cue.end;
    if (
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      start < 0 ||
      end <= start ||
      end > duration
    )
      fail('"' + id + '" needs a valid interval within the scene duration.');

    if (!COVERAGE_TYPES.has(cue.coverage))
      fail('"' + id + '" has an unsupported coverage type.');
    const anchor = cue.anchor === undefined ? "head" : cue.anchor;
    if (!["body", "head", "face", "eyes"].includes(anchor))
      fail('"' + id + '" has an unsupported framing anchor.');
    const speakerActorId =
      typeof cue.speakerActorId === "string" ? cue.speakerActorId.trim() : "";
    if (!speakerActorId || !knownActors.has(speakerActorId))
      fail('"' + id + '" references a missing speaker actor.');

    const listenerActorId =
      cue.listenerActorId == null
        ? null
        : typeof cue.listenerActorId === "string"
          ? cue.listenerActorId.trim()
          : fail('"' + id + '" listener actor ID must be a string.');
    if (cue.listenerActorId != null && !listenerActorId)
      fail('"' + id + '" listener actor ID must be non-empty when provided.');
    if (
      LISTENER_COVERAGE_TYPES.has(cue.coverage) &&
      (!listenerActorId || !knownActors.has(listenerActorId))
    )
      fail(
        '"' +
          id +
          '" requires a valid listener actor for ' +
          cue.coverage +
          ".",
      );
    if (
      listenerActorId &&
      (!knownActors.has(listenerActorId) || listenerActorId === speakerActorId)
    )
      fail('"' + id + '" has an invalid listener actor reference.');

    const priority = cue.priority === undefined ? 0 : cue.priority;
    if (!Number.isInteger(priority) || priority < 0 || priority > 100)
      fail('"' + id + '" priority must be an integer from 0 to 100.');

    const defaultTransition = Math.min(0.25, (end - start) / 2);
    const transitionIn =
      cue.transitionIn === undefined ? defaultTransition : cue.transitionIn;
    const transitionOut =
      cue.transitionOut === undefined ? defaultTransition : cue.transitionOut;
    if (
      !Number.isFinite(transitionIn) ||
      !Number.isFinite(transitionOut) ||
      transitionIn < 0 ||
      transitionOut < 0 ||
      transitionIn > 3 ||
      transitionOut > 3
    )
      fail(
        '"' + id + '" transition durations must be between 0 and 3 seconds.',
      );
    if (transitionIn + transitionOut > end - start + 1e-9)
      fail('"' + id + '" transition durations cannot exceed the cue interval.');

    return {
      ...cue,
      id,
      start,
      end,
      speakerActorId,
      ...(listenerActorId ? { listenerActorId } : {}),
      priority,
      anchor,
      transitionIn,
      transitionOut,
    };
  });
}

// Resolve from authored time, never from event-fire history or editor selection.
// Highest priority wins; ties prefer the most recently started cue, then ID.
export function resolveDialogueCue(cues, time) {
  if (!Array.isArray(cues))
    throw new TypeError("Dialogue cues must be an array.");
  if (!Number.isFinite(time))
    throw new TypeError("Timeline time must be finite.");
  return (
    cues
      .filter((cue) => time >= cue.start && time < cue.end)
      .sort(
        (a, b) =>
          b.priority - a.priority ||
          b.start - a.start ||
          (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
      )[0] || null
  );
}

export function getDialogueCueActivationTime(cues, activeCue, time) {
  if (!Array.isArray(cues))
    throw new TypeError("Dialogue cues must be an array.");
  if (!activeCue || typeof activeCue.id !== "string")
    throw new TypeError("An active dialogue cue is required.");
  if (!Number.isFinite(time))
    throw new TypeError("Timeline time must be finite.");

  const boundaries = [
    ...new Set(
      cues
        .flatMap((cue) => [cue.start, cue.end])
        .filter((boundary) => Number.isFinite(boundary) && boundary <= time),
    ),
  ].sort((a, b) => a - b);
  let activationTime = activeCue.start;
  for (const boundary of boundaries) {
    if (boundary < activeCue.start) continue;
    const epsilon = Number.EPSILON * Math.max(1, Math.abs(boundary)) * 8;
    const before = resolveDialogueCue(cues, boundary - epsilon);
    const after = resolveDialogueCue(cues, boundary + epsilon);
    if (after?.id === activeCue.id && before?.id !== activeCue.id)
      activationTime = boundary;
  }
  return activationTime;
}
