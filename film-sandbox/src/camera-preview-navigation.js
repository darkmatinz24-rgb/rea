/**
 * Resolve the active and adjacent camera shots for the cinematic preview.
 * Gaps resolve to the nearest preceding shot; before the first shot resolves
 * to the first shot so navigation always has a useful starting point.
 */
export function getCameraPreviewNavigation(shots, time) {
  if (!Array.isArray(shots) || !shots.length || !Number.isFinite(Number(time)))
    return { index: -1, previousIndex: -1, nextIndex: -1 };
  const ordered = shots
    .map((shot, index) => ({ shot, index }))
    .filter(({ shot }) => shot && Number.isFinite(Number(shot.start)) && Number.isFinite(Number(shot.end)) && Number(shot.end) > Number(shot.start))
    .sort((a, b) => Number(a.shot.start) - Number(b.shot.start));
  if (!ordered.length) return { index: -1, previousIndex: -1, nextIndex: -1 };
  const value = Number(time);
  let active = ordered.findIndex(({ shot }) => value >= Number(shot.start) && value < Number(shot.end));
  if (active < 0) {
    const preceding = ordered.reduce((found, item, index) =>
      Number(item.shot.start) <= value ? index : found, -1);
    active = preceding >= 0 ? preceding : 0;
  }
  return {
    index: ordered[active].index,
    previousIndex: active > 0 ? ordered[active - 1].index : -1,
    nextIndex: active < ordered.length - 1 ? ordered[active + 1].index : -1,
  };
}
