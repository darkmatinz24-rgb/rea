const EPSILON = 0.0001;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export function validateAudioClip(clip, duration = 600) {
  if (!clip || typeof clip !== "object") throw new Error("Audio clip must be an object.");
  const start = Number(clip.start);
  const end = Number(clip.end);
  const sourceStart = Math.max(0, Number(clip.sourceStart) || 0);
  const sourceEnd = clip.sourceEnd == null ? null : Number(clip.sourceEnd);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start || end > duration + EPSILON)
    throw new Error("Audio clip timeline bounds are invalid.");
  if (sourceEnd != null && (!Number.isFinite(sourceEnd) || sourceEnd <= sourceStart))
    throw new Error("Audio source out-point must be after its in-point.");
  if (typeof clip.assetId !== "string" || !clip.assetId.trim()) throw new Error("Audio clip needs a local asset ID.");
  return {
    ...clip,
    timelineId: typeof clip.timelineId === "string" && clip.timelineId ? clip.timelineId : createAudioTimelineId(),
    assetId: String(clip.assetId || ""),
    start, end, sourceStart,
    ...(sourceEnd == null ? {} : { sourceEnd }),
    speed: clamp(Number.isFinite(Number(clip.speed)) ? Number(clip.speed) : 1, 0.25, 4),
    gain: clamp(Number.isFinite(Number(clip.gain)) ? Number(clip.gain) : 1, 0, 2),
    fadeIn: clamp(Number(clip.fadeIn) || 0, 0, end - start),
    fadeOut: clamp(Number(clip.fadeOut) || 0, 0, end - start),
    loop: clip.loop === true,
  };
}
let audioIdCounter = 0;
function createAudioTimelineId() {
  audioIdCounter += 1;
  return "audio-" + Date.now().toString(36) + "-" + audioIdCounter.toString(36);
}

export function createAudioTimelineController(context, destination) {
  const decoded = new Map();
  const active = new Map();
  let disposed = false;

  function stop(id) {
    const entry = active.get(id);
    if (!entry) return;
    active.delete(id);
    try { entry.source.stop(); } catch {}
    try { entry.source.disconnect(); entry.gain.disconnect(); } catch {}
  }
  function stopAll() { for (const id of [...active.keys()]) stop(id); }
  function setBuffer(id, buffer) { if (buffer) decoded.set(id, buffer); else decoded.delete(id); }

  function startClip(clip, buffer, time, scale) {
    const sceneElapsed = Math.max(0, time - clip.start);
    const sourceOffset = clip.sourceStart + sceneElapsed * clip.speed;
    const sourceLimit = clip.sourceEnd == null ? buffer.duration : Math.min(buffer.duration, clip.sourceEnd);
    const effectiveOffset = clip.loop && sourceLimit > clip.sourceStart
      ? clip.sourceStart + ((sourceOffset - clip.sourceStart) % (sourceLimit - clip.sourceStart))
      : sourceOffset;
    if (effectiveOffset >= sourceLimit) return;
    const source = context.createBufferSource();
    const gain = context.createGain();
    source.buffer = buffer;
    source.playbackRate.value = clip.speed * scale;
    source.loop = clip.loop;
    if (clip.loop) {
      source.loopStart = Math.min(clip.sourceStart, buffer.duration);
      source.loopEnd = sourceLimit > source.loopStart ? sourceLimit : buffer.duration;
    }
    const now = context.currentTime;
    const clipElapsed = sceneElapsed;
    const fadeInRemaining = Math.max(0, clip.fadeIn - clipElapsed);
    const clipRemaining = Math.max(0, clip.end - time);
    const fadeOutStart = Math.max(0, clipRemaining - clip.fadeOut);
    const currentFadeIn = clip.fadeIn > 0 ? clamp(clipElapsed / clip.fadeIn, 0, 1) : 1;
    const fadeOutAmount = clip.fadeOut > 0 && clipRemaining <= clip.fadeOut
      ? clamp(clipRemaining / clip.fadeOut, 0, 1) : 1;
    const initial = clip.gain * Math.min(currentFadeIn, fadeOutAmount);
    gain.gain.setValueAtTime(initial, now);
    if (fadeInRemaining > 0)
      gain.gain.linearRampToValueAtTime(clip.gain, now + fadeInRemaining / Math.max(0.05, scale));
    if (clip.fadeOut > 0 && clipRemaining > 0) {
      const fadeOutAt = now + fadeOutStart / Math.max(0.05, scale);
      const fadeOutGain = clip.gain * (clip.fadeIn > 0
        ? clamp((clipElapsed + fadeOutStart) / clip.fadeIn, 0, 1)
        : 1);
      gain.gain.setValueAtTime(fadeOutGain, fadeOutAt);
      gain.gain.linearRampToValueAtTime(0, now + clipRemaining / Math.max(0.05, scale));
    }
    source.connect(gain);
    gain.connect(context.destination);
    gain.connect(destination);
    const sourceDuration = Math.max(0, sourceLimit - effectiveOffset);
    const sceneRemaining = Math.max(0, clip.end - time);
    const duration = Math.min(sourceDuration / Math.max(0.05, clip.speed * scale), sceneRemaining / Math.max(0.05, scale));
    active.set(clip.timelineId, { source, gain, startedAt: now, sourceOffset: effectiveOffset, speed: clip.speed * scale, clipStart: clip.start, sceneTime: time, loop: clip.loop, loopStart: clip.sourceStart, loopEnd: sourceLimit });
    source.onended = () => {
      const current = active.get(clip.timelineId);
      if (current?.source === source) active.delete(clip.timelineId);
      try { source.disconnect(); gain.disconnect(); } catch {}
    };
    source.start(now, Math.min(effectiveOffset, Math.max(0, buffer.duration - 0.001)));
    if (!clip.loop && duration > 0) source.stop(now + duration + 0.01);
  }

  function sync(scene, time, playing, scale = 1, force = false) {
    if (disposed) return;
    const clips = Array.isArray(scene?.audioClips) ? scene.audioClips : [];
    if (!playing) { stopAll(); return; }
    const desired = new Map();
    for (const raw of clips) {
      let clip;
      try { clip = validateAudioClip(raw, Number(scene.duration) || 600); } catch { continue; }
      if (time < clip.start || time >= clip.end) continue;
      const buffer = decoded.get(clip.assetId);
      if (!buffer) continue;
      desired.set(clip.timelineId, { clip, buffer });
    }
    for (const [id, entry] of active) {
      const wanted = desired.get(id);
      let expected = wanted ? entry.sourceOffset + (context.currentTime - entry.startedAt) * entry.speed : NaN;
      let actual = wanted ? wanted.clip.sourceStart + (time - wanted.clip.start) * wanted.clip.speed : NaN;
      if (wanted?.clip.loop) {
        const span = Math.max(EPSILON, entry.loopEnd - entry.loopStart);
        expected = entry.loopStart + (((expected - entry.loopStart) % span) + span) % span;
        actual = entry.loopStart + (((actual - entry.loopStart) % span) + span) % span;
      }
      if (!wanted || force || Math.abs(entry.speed - wanted.clip.speed * scale) > 0.01 || Math.abs(expected - actual) > 0.18) stop(id);
    }
    for (const [id, item] of desired) {
      if (!active.has(id)) startClip(item.clip, item.buffer, time, scale);
    }
  }

  return {
    setBuffer,
    sync,
    stopAll,
    dispose() { disposed = true; stopAll(); decoded.clear(); },
    get loadedAssetCount() { return decoded.size; },
  };
}

export function buildWaveformPeaks(buffer, count = 160) {
  const channels = Math.max(1, buffer.numberOfChannels || 1);
  const length = buffer.length;
  const peaks = new Array(Math.max(1, Math.min(512, Math.floor(count)))).fill(0);
  for (let bucket = 0; bucket < peaks.length; bucket++) {
    const from = Math.floor(bucket * length / peaks.length);
    const to = Math.max(from + 1, Math.floor((bucket + 1) * length / peaks.length));
    let peak = 0;
    const stride = Math.max(1, Math.ceil((to - from) / 4096));
    for (let channel = 0; channel < channels; channel++) {
      const data = buffer.getChannelData(channel);
      for (let i = from; i < Math.min(to, length); i += stride) peak = Math.max(peak, Math.abs(data[i] || 0));
    }
    peaks[bucket] = Number(peak.toFixed(3));
  }
  return peaks;
}
