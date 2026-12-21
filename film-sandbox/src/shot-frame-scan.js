/** Consolidate deterministic per-time camera projection samples into review intervals. */
export function summarizeShotFrameScan(samples, start, end) {
  if (!Array.isArray(samples) || !Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    return { status: "unknown", sampleCount: 0, checkedDuration: 0, inFrameSamples: 0, offFrameIntervals: [], edgeIntervals: [] };
  }
  const valid = samples.filter((sample) => sample && Number.isFinite(sample.time) &&
    sample.time >= start && sample.time <= end &&
    ["in-frame", "edge", "off-frame", "behind-camera"].includes(sample.status))
    .sort((a, b) => a.time - b.time);
  if (!valid.length) return { status: "unknown", sampleCount: 0, checkedDuration: 0, inFrameSamples: 0, offFrameIntervals: [], edgeIntervals: [] };
  const collect = (statuses) => {
    const intervals = [];
    let current = null;
    for (const sample of valid) {
      if (statuses.includes(sample.status)) {
        if (!current) current = { start: sample.time, end: sample.time };
        else current.end = sample.time;
      } else if (current) {
        intervals.push(current); current = null;
      }
    }
    if (current) intervals.push(current);
    return intervals;
  };
  const offFrameIntervals = collect(["off-frame", "behind-camera"]);
  const edgeIntervals = collect(["edge"]);
  const inFrameSamples = valid.filter((sample) => sample.status === "in-frame").length;
  const hasUnknown = samples.some((sample) => !sample || !Number.isFinite(sample.time) ||
    (sample.time >= start && sample.time <= end &&
      !["in-frame", "edge", "off-frame", "behind-camera"].includes(sample.status)));
  const status = offFrameIntervals.length ? "attention" : edgeIntervals.length ? "review" :
    inFrameSamples === valid.length && !hasUnknown ? "clear" : "unknown";
  return {
    status, sampleCount: valid.length, checkedDuration: valid.length > 1 ? valid[valid.length - 1].time - valid[0].time : 0,
    inFrameSamples, offFrameIntervals, edgeIntervals,
  };
}
