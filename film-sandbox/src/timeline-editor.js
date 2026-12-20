import { saveTimelineDraft, getTimelineDraft } from "./storage.js";

const EPS = 0.0001;
const clone = (value) => JSON.parse(JSON.stringify(value));
const num = (value, fallback = 0) =>
  Number.isFinite(Number(value)) ? Number(value) : fallback;
let idCounter = 0;

function createTimelineId() {
  idCounter += 1;
  return "timeline-" + Date.now().toString(36) + "-" + idCounter.toString(36);
}

function ensureCollectionIds(items, used) {
  if (!Array.isArray(items)) return;
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    let id = typeof item.timelineId === "string" ? item.timelineId.trim() : "";
    if (!id || used.has(id)) {
      id = createTimelineId();
      item.timelineId = id;
    }
    used.add(id);
  }
}

function ensureTimelineItemIds(scene) {
  const used = new Set();
  ensureCollectionIds(scene.cameraShots, used);
  for (const actor of scene.actors || []) {
    ensureCollectionIds(actor.clips, used);
    ensureCollectionIds(actor.poseKeyframes, used);
  }
  ensureCollectionIds(scene.events, used);
  ensureCollectionIds(scene.dialogueCues, used);
  ensureCollectionIds(scene.audioClips, used);
}

function lane(id, label, kind, color, items) {
  return { id, label, kind, color, items };
}

export function collectTimelineTracks(scene) {
  if (!scene) return [];
  ensureTimelineItemIds(scene);
  const tracks = [];
  const cameras = (scene.cameraShots || []).map((item, index) => ({
    id: "camera:" + item.timelineId,
    timelineId: item.timelineId,
    collection: "cameraShots",
    index,
    kind: "range",
    start: num(item.start),
    end: num(item.end, num(item.start) + 1),
    label: item.preset || item.mode || "Camera shot",
  }));
  if (cameras.length) tracks.push(lane("camera", "CAMERA", "camera", "#5b9ee8", cameras));

  for (const actor of scene.actors || []) {
    const clips = (actor.clips || []).map((item, index) => ({
      id: "actor:" + actor.id + ":clip:" + item.timelineId,
      timelineId: item.timelineId,
      collection: "actorClips",
      actorId: actor.id,
      index,
      kind: "range",
      start: num(item.start),
      end: num(item.end, num(item.start) + 1),
      label: (item.anim || item.name || "Animation") + (num(item.sourceStart) > 0 ? " · IN " + num(item.sourceStart).toFixed(2) + "s" : ""),
    }));
    if (clips.length) tracks.push(lane("actor:" + actor.id, "ACTOR · " + actor.id, "actor", "#42bfa1", clips));

    const poses = (actor.poseKeyframes || []).map((item, index) => ({
      id: "pose:" + actor.id + ":" + item.timelineId,
      timelineId: item.timelineId,
      collection: "poseKeyframes",
      actorId: actor.id,
      index,
      kind: "point",
      time: num(item.time ?? item.start),
      label: item.name || item.label || "Pose",
    }));
    if (poses.length) tracks.push(lane("pose:" + actor.id, "POSE · " + actor.id, "pose", "#a78bfa", poses));
  }

  const groups = { animation: [], prop: [], camera: [], effects: [] };
  (scene.events || []).forEach((item, index) => {
    const type = String(item.type || "event");
    const descriptor = {
      id: "event:" + item.timelineId,
      timelineId: item.timelineId,
      collection: "events",
      index,
      kind: "point",
      time: num(item.time),
      label: item.clip || type,
    };
    const group = type === "propAction"
      ? "prop"
      : ["assetAnimation", "actorAction", "animation", "action"].includes(type)
        ? "animation"
        : /^camera/i.test(type) ? "camera" : "effects";
    groups[group].push(descriptor);
  });
  for (const [key, label, color] of [
    ["animation", "ANIMATION CUES", "#34c9b1"],
    ["prop", "PROP ACTIONS", "#d6a45e"],
    ["camera", "CAMERA CUES", "#5b9ee8"],
    ["effects", "VFX / SOUND / EVENTS", "#e58a72"],
  ]) {
    if (groups[key].length) tracks.push(lane(key, label, key, color, groups[key]));
  }

  const dialogue = (scene.dialogueCues || []).map((item, index) => ({
    id: "cue:" + item.timelineId,
    timelineId: item.timelineId,
    collection: "dialogueCues",
    index,
    kind: "range",
    start: num(item.start),
    end: num(item.end, num(item.start) + 0.5),
    label: item.coverage || "Dialogue cue",
  }));
  if (dialogue.length) tracks.push(lane("dialogue", "DIALOGUE / COVERAGE", "dialogue", "#c084fc", dialogue));

  const audio = (scene.audioClips || []).map((item, index) => ({
    id: "audio:" + item.timelineId,
    timelineId: item.timelineId,
    collection: "audioClips",
    index,
    kind: "range",
    start: num(item.start),
    end: num(item.end, num(item.start) + 1),
    label: (item.label || item.name || "Audio clip") + " · IN " + num(item.sourceStart).toFixed(2) + "s" + (item.sourceEnd == null ? "" : " · OUT " + num(item.sourceEnd).toFixed(2) + "s"),
    waveform: Array.isArray(item.waveform) ? item.waveform : [],
  }));
  if (audio.length) tracks.push(lane("audio", "AUDIO MEDIA", "audio", "#e2a85c", audio));

  if (scene.manualPerformance?.length) {
    const frames = [...scene.manualPerformance].sort((a, b) => num(a.time) - num(b.time));
    tracks.push(lane("manual", "MANUAL PERFORMANCE", "manual", "#f0b45d", [{
      id: "manual:take",
      timelineId: "manual-take",
      collection: "manualPerformance",
      index: 0,
      kind: "range",
      start: num(frames[0].time),
      end: Math.max(num(frames.at(-1).time), num(frames[0].time) + 1 / 24),
      label: "Recorded direction · " + frames.length + " samples",
    }]));
  }
  return tracks;
}

function getCollection(scene, descriptor) {
  if (descriptor.collection === "actorClips" || descriptor.collection === "poseKeyframes") {
    const actor = (scene.actors || []).find((item) => item.id === descriptor.actorId);
    if (!actor) return null;
    const key = descriptor.collection === "actorClips" ? "clips" : "poseKeyframes";
    return actor[key] || (actor[key] = []);
  }
  if (descriptor.collection === "manualPerformance") return scene.manualPerformance || [];
  return scene[descriptor.collection] || (scene[descriptor.collection] = []);
}

function resolveItem(scene, descriptor) {
  const list = getCollection(scene, descriptor);
  if (!list) return null;
  if (descriptor.collection === "manualPerformance") return list.length ? list : null;
  if (descriptor.timelineId) return list.find((item) => item?.timelineId === descriptor.timelineId) || null;
  return list[descriptor.index] || null;
}

function pointTimeKey(collection, item) {
  return collection === "events" ? "time" : ("time" in item ? "time" : "start");
}

function itemBounds(scene, descriptor) {
  const item = resolveItem(scene, descriptor);
  if (!item) return null;
  if (descriptor.collection === "manualPerformance") {
    const times = item.map((frame) => num(frame.time));
    return times.length ? { start: Math.min(...times), end: Math.max(...times) } : null;
  }
  if (descriptor.kind === "point") {
    const time = num(item[pointTimeKey(descriptor.collection, item)]);
    return { start: time, end: time };
  }
  return { start: num(item.start), end: num(item.end, num(item.start) + 1) };
}

export function moveTimelineItem(scene, descriptor, delta) {
  if (!descriptor || !Number.isFinite(Number(delta))) return false;
  const duration = Math.max(1, num(scene.duration, 600));
  const item = resolveItem(scene, descriptor);
  if (!item) return false;
  if (descriptor.collection === "manualPerformance") {
    const times = item.map((frame) => num(frame.time));
    const shift = Math.max(-Math.min(...times), Math.min(Number(delta), duration - Math.max(...times)));
    item.forEach((frame) => { frame.time = Math.max(0, Math.min(duration, num(frame.time) + shift)); });
    return true;
  }
  if (descriptor.kind === "point") {
    const key = pointTimeKey(descriptor.collection, item);
    item[key] = Math.max(0, Math.min(duration, num(item[key]) + Number(delta)));
  } else {
    const length = Math.min(duration - EPS, Math.max(EPS, num(item.end) - num(item.start)));
    item.start = Math.max(0, Math.min(duration - length, num(item.start) + Number(delta)));
    item.end = item.start + length;
  }
  return true;
}

export function moveTimelineItems(scene, descriptors, delta) {
  if (!Array.isArray(descriptors) || !descriptors.length || !Number.isFinite(Number(delta))) return false;
  const bounds = descriptors.map((descriptor) => itemBounds(scene, descriptor)).filter(Boolean);
  if (!bounds.length) return false;
  const duration = Math.max(1, num(scene.duration, 600));
  const minimum = Math.min(...bounds.map((item) => item.start));
  const maximum = Math.max(...bounds.map((item) => item.end));
  const shift = Math.max(-minimum, Math.min(Number(delta), duration - maximum));
  if (Math.abs(shift) < EPS) return false;
  let changed = false;
  for (const descriptor of descriptors) changed = moveTimelineItem(scene, descriptor, shift) || changed;
  return changed;
}


export function rippleMoveTimelineItem(scene, descriptor, delta) {
  if (!descriptor || descriptor.kind !== "range" || descriptor.collection === "manualPerformance" || !Number.isFinite(Number(delta))) return false;
  const list = getCollection(scene, descriptor);
  const item = resolveItem(scene, descriptor);
  if (!item || !Array.isArray(list)) return false;
  const ordered = list.filter((entry) => entry && Number.isFinite(Number(entry.start)) && Number.isFinite(Number(entry.end)) && Number(entry.end) > Number(entry.start)).slice().sort((a, b) => Number(a.start) - Number(b.start));
  const index = ordered.indexOf(item);
  if (index < 0) return false;
  const duration = Math.max(1, num(scene.duration, 600));
  const previous = ordered.slice(0, index);
  const downstream = ordered.slice(index);
  const downstreamEnd = Math.max(...downstream.map((entry) => Number(entry.end)));
  const previousEnd = previous.length ? Math.max(...previous.map((entry) => Number(entry.end))) : 0;
  const requested = Number(delta);
  const minimum = previous.length ? previousEnd - Number(item.start) : -Number(item.start);
  const maximum = duration - downstreamEnd;
  if (maximum < minimum - EPS) return false;
  const shift = Math.max(minimum, Math.min(requested, maximum));
  if (Math.abs(shift) < EPS) return false;
  for (const entry of downstream) {
    entry.start = Number(entry.start) + shift;
    entry.end = Number(entry.end) + shift;
  }
  return true;
}

export function slipTimelineItem(scene, descriptor, delta) {
  if (!descriptor || !["actorClips", "audioClips"].includes(descriptor.collection) || descriptor.kind !== "range" || !Number.isFinite(Number(delta))) return false;
  const item = resolveItem(scene, descriptor);
  if (!item) return false;
  const current = Math.max(0, num(item.sourceStart));
  if (descriptor.collection === "audioClips") {
    const sourceEnd = Math.max(current + EPS, num(item.sourceEnd, current + (num(item.end) - num(item.start)) * Math.max(0.25, num(item.speed, 1))));
    const shift = Math.max(-current, Math.min(Number(delta), 600 - sourceEnd));
    if (Math.abs(shift) < EPS) return false;
    item.sourceStart = Number((current + shift).toFixed(4));
    item.sourceEnd = Number((sourceEnd + shift).toFixed(4));
    return true;
  }
  const next = Math.max(0, Math.min(600, current + Number(delta)));
  if (Math.abs(next - current) < EPS) return false;
  item.sourceStart = Number(next.toFixed(4));
  return true;
}

export function trimTimelineItem(scene, descriptor, edge, time) {
  if (!descriptor || descriptor.kind !== "range" || descriptor.collection === "manualPerformance") return false;
  const item = resolveItem(scene, descriptor);
  if (!item) return false;
  const value = Math.max(0, Math.min(Math.max(1, num(scene.duration, 600)), num(time)));
  if (edge === "start") {
    const nextStart = Math.min(value, num(item.end) - EPS);
    if (descriptor.collection === "audioClips") item.sourceStart = num(item.sourceStart) + (nextStart - num(item.start)) * Math.max(0.25, num(item.speed, 1));
    item.start = nextStart;
  } else if (edge === "end") {
    const nextEnd = Math.max(num(item.start) + EPS, value);
    if (descriptor.collection === "audioClips") item.sourceEnd = num(item.sourceStart) + (nextEnd - num(item.start)) * Math.max(0.25, num(item.speed, 1));
    item.end = nextEnd;
  }
  else return false;
  return true;
}

export function splitTimelineItem(scene, descriptor, time) {
  if (!descriptor || descriptor.kind !== "range" || descriptor.collection === "manualPerformance") return false;
  const list = getCollection(scene, descriptor);
  const item = resolveItem(scene, descriptor);
  const value = num(time);
  if (!item || value <= num(item.start) + EPS || value >= num(item.end) - EPS) return false;
  const copy = clone(item);
  copy.timelineId = createTimelineId();
  if (descriptor.collection === "audioClips") {
    const sourceSplit = num(item.sourceStart) + (value - num(item.start)) * Math.max(0.25, num(item.speed, 1));
    copy.sourceStart = sourceSplit;
    item.sourceEnd = sourceSplit;
  }
  copy.start = value;
  item.end = value;
  list.splice(list.indexOf(item) + 1, 0, copy);
  return true;
}

export function duplicateTimelineItem(scene, descriptor, offset = 1) {
  if (!descriptor || descriptor.collection === "manualPerformance") return false;
  const list = getCollection(scene, descriptor);
  const item = resolveItem(scene, descriptor);
  if (!item) return false;
  const copy = clone(item);
  copy.timelineId = createTimelineId();
  const duration = Math.max(1, num(scene.duration, 600));
  if (descriptor.kind === "point") {
    const key = pointTimeKey(descriptor.collection, copy);
    copy[key] = Math.max(0, Math.min(duration, num(copy[key]) + offset));
  } else {
    const length = Math.min(duration - EPS, Math.max(EPS, num(copy.end) - num(copy.start)));
    copy.start = Math.max(0, Math.min(duration - length, num(copy.start) + offset));
    copy.end = copy.start + length;
  }
  list.splice(list.indexOf(item) + 1, 0, copy);
  return true;
}

export function deleteTimelineItem(scene, descriptor) {
  if (!descriptor) return false;
  if (descriptor.collection === "manualPerformance") {
    if (!scene.manualPerformance?.length) return false;
    scene.manualPerformance = [];
    return true;
  }
  const list = getCollection(scene, descriptor);
  const item = resolveItem(scene, descriptor);
  if (!item || (descriptor.collection === "cameraShots" && list.length <= 1)) return false;
  list.splice(list.indexOf(item), 1);
  return true;
}

export function deleteTimelineItems(scene, descriptors) {
  if (!Array.isArray(descriptors) || !descriptors.length) return false;
  const ordered = [...descriptors].sort((a, b) => {
    if (a.collection !== b.collection || a.actorId !== b.actorId) return 0;
    return num(b.index) - num(a.index);
  });
  let changed = false;
  for (const descriptor of ordered) changed = deleteTimelineItem(scene, descriptor) || changed;
  return changed;
}

export function createTimelineHistory(limit = 80) {
  const undo = [];
  const redo = [];
  return {
    push(scene) {
      undo.push(clone(scene));
      if (undo.length > limit) undo.shift();
      redo.length = 0;
    },
    undo(current) {
      if (!undo.length) return null;
      redo.push(clone(current));
      return undo.pop();
    },
    redo(current) {
      if (!redo.length) return null;
      undo.push(clone(current));
      return redo.pop();
    },
    clear() { undo.length = 0; redo.length = 0; },
    get canUndo() { return !!undo.length; },
    get canRedo() { return !!redo.length; },
  };
}

export function createTimelineEditor({ root, getScene, onChange, onSeek, getPlayhead }) {
  if (!root) throw Error("Timeline editor root is required.");
  const history = createTimelineHistory();
  let zoom = 1;
  let snapStep = 0.25;
  let multiSelectMode = false;
  let rippleMode = false;
  let slipMode = false;
  const selected = new Set();
  const pps = () => 58 * zoom;
  const labelWidth = () => parseFloat(getComputedStyle(root).getPropertyValue("--timeline-label-width")) || 112;
  const quantize = (time) => snapStep > 0 ? Math.round(time / snapStep) * snapStep : time;
  const make = (tag, className, content) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (content != null) node.textContent = content;
    return node;
  };

  root.replaceChildren();
  root.className = "timeline-editor";
  const toolbar = make("div", "timeline-toolbar");
  const actions = make("div", "timeline-actions");
  const button = (label, callback) => {
    const node = make("button", "timeline-tool", label);
    node.type = "button";
    node.onclick = callback;
    actions.append(node);
    return node;
  };
  const undo = button("↶ Undo", () => restore(history.undo(getScene())));
  const redo = button("↷ Redo", () => restore(history.redo(getScene())));
  const duplicate = button("Duplicate", () => {
    const ids = [...selected];
    if (ids.length !== 1) return;
    edit((scene) => duplicateTimelineItem(scene, find(scene, ids[0]), 1), false, true);
  });
  const split = button("Split", () => {
    const ids = [...selected];
    if (ids.length !== 1) return;
    edit((scene) => splitTimelineItem(scene, find(scene, ids[0]), getPlayhead()), false, true);
  });
  const multiSelect = button("Multi-select: Off", () => {
    multiSelectMode = !multiSelectMode;
    multiSelect.textContent = multiSelectMode ? "Multi-select: On" : "Multi-select: Off";
  });
  const ripple = button("Ripple: Off", () => {
    rippleMode = !rippleMode;
    ripple.textContent = rippleMode ? "Ripple: On" : "Ripple: Off";
  });
  const slip = button("Slip: Off", () => {
    slipMode = !slipMode;
    slip.textContent = slipMode ? "Slip: On" : "Slip: Off";
  });
  const remove = button("Delete", () => {
    const descriptors = editableSelection(getScene());
    edit((scene) => deleteTimelineItems(scene, descriptors), true);
  });
  const snapLabel = make("label", "timeline-zoom", "SNAP");
  const snapSelect = make("select", "timeline-snap");
  snapSelect.setAttribute("aria-label", "Timeline snap interval");
  for (const [value, label] of [["0.0", "Off"], ["0.1", "0.1s"], ["0.25", "0.25s"], ["0.5", "0.5s"], ["1", "1s"]]) {
    const option = make("option", "", label);
    option.value = value;
    snapSelect.append(option);
  }
  snapSelect.value = "0.25";
  snapSelect.onchange = () => { snapStep = Number(snapSelect.value); };
  snapLabel.append(snapSelect);

  const zoomLabel = make("label", "timeline-zoom", "ZOOM");
  const zoomInput = make("input");
  zoomInput.type = "range";
  zoomInput.min = ".5";
  zoomInput.max = "3";
  zoomInput.step = ".1";
  zoomInput.value = "1";
  zoomInput.setAttribute("aria-label", "Timeline zoom");
  zoomInput.oninput = () => { zoom = Number(zoomInput.value); render(); };
  zoomLabel.append(zoomInput);
  toolbar.append(actions, snapLabel, zoomLabel);

  const summary = make("div", "timeline-summary");
  const viewport = make("div", "timeline-viewport");
  viewport.tabIndex = 0;
  viewport.setAttribute("aria-label", "Multi-track scene timeline");
  const canvas = make("div", "timeline-canvas");
  viewport.append(canvas);
  root.append(toolbar, summary, viewport);

  function tracks(scene) { return collectTimelineTracks(scene); }
  function find(scene, id) {
    return tracks(scene).flatMap((track) => track.items).find((item) => item.id === id) || null;
  }
  function settings(scene, trackId) {
    return scene.timelineSettings?.tracks?.[trackId] || {};
  }
  function isLocked(scene, descriptor) {
    const track = tracks(scene).find((item) => item.items.some((clip) => clip.id === descriptor.id));
    return track ? settings(scene, track.id).locked === true : false;
  }
  function editableSelection(scene) {
    return [...selected].map((id) => find(scene, id)).filter((item) => item && !isLocked(scene, item));
  }
  function updateButtons() {
    const scene = getScene();
    const editable = editableSelection(scene);
    undo.disabled = !history.canUndo;
    redo.disabled = !history.canRedo;
    duplicate.disabled = editable.length !== 1 || selected.size !== 1;
    split.disabled = editable.length !== 1 || selected.size !== 1 || editable[0]?.kind !== "range" || editable[0]?.collection === "manualPerformance";
    remove.disabled = editable.length === 0;
  }
  function save(scene) {
    const key = String(scene.id || scene.name || "active-scene");
    saveTimelineDraft({ id: "timeline:" + key, scene: clone(scene), updatedAt: Date.now() }).catch(() => {
      summary.textContent = "Timeline active · recovery storage unavailable";
    });
  }
  function publish(scene) {
    onChange(scene);
    save(scene);
    render();
  }
  function edit(callback, clearSelection = false, selectNew = false) {
    const before = clone(getScene());
    const draft = clone(before);
    if (!callback(draft)) return;
    history.push(before);
    if (clearSelection) selected.clear();
    else if (selectNew) {
      const oldIds = new Set(tracks(before).flatMap((track) => track.items.map((item) => item.id)));
      const created = tracks(draft).flatMap((track) => track.items).find((item) => !oldIds.has(item.id));
      if (created) { selected.clear(); selected.add(created.id); }
    }
    publish(draft);
  }
  function restore(scene) {
    if (scene) {
      selected.clear();
      publish(scene);
    } else updateButtons();
  }
  function seek(time) {
    const scene = getScene();
    onSeek(Math.max(0, Math.min(Number(scene.duration) || 10, time)));
  }
  function setTrackSetting(trackId, key, value) {
    const before = clone(getScene());
    const draft = clone(before);
    draft.timelineSettings ||= {};
    draft.timelineSettings.tracks ||= {};
    draft.timelineSettings.tracks[trackId] ||= {};
    draft.timelineSettings.tracks[trackId][key] = value;
    history.push(before);
    publish(draft);
  }
  function render() {
    const scene = getScene();
    if (!scene) return;
    const allTracks = tracks(scene);
    const duration = Math.max(1, num(scene.duration, 10));
    const scale = pps();
    const labelWidthValue = labelWidth();
    const width = Math.max(460, duration * scale);
    canvas.style.width = (width + labelWidthValue) + "px";
    canvas.replaceChildren();

    const ruler = make("div", "timeline-ruler");
    ruler.style.width = width + "px";
    const step = zoom >= 2 ? 1 : zoom >= 1 ? 2 : 5;
    for (let time = 0; time <= duration + 0.0001; time += step) {
      const tick = make("span", "timeline-tick", time + "s");
      tick.style.left = time * scale + "px";
      ruler.append(tick);
    }
    ruler.onpointerdown = (event) => {
      const rect = ruler.getBoundingClientRect();
      seek(quantize(Math.max(0, Math.min(duration, (event.clientX - rect.left) / scale))));
    };
    canvas.append(ruler);

    for (const track of allTracks) {
      const trackState = settings(scene, track.id);
      const row = make("div", "timeline-lane" + (trackState.hidden ? " timeline-lane-hidden" : ""));
      const head = make("div", "timeline-lane-head");
      head.style.borderLeftColor = track.color;
      const title = make("span", "timeline-lane-title", track.label);
      const visibility = make("button", "timeline-track-control", trackState.hidden ? "Show" : "Hide");
      visibility.type = "button";
      visibility.setAttribute("aria-label", (trackState.hidden ? "Show " : "Hide ") + track.label);
      visibility.onclick = (event) => { event.stopPropagation(); setTrackSetting(track.id, "hidden", !trackState.hidden); };
      const lock = make("button", "timeline-track-control", trackState.locked ? "Unlock" : "Lock");
      lock.type = "button";
      lock.setAttribute("aria-label", (trackState.locked ? "Unlock " : "Lock ") + track.label);
      lock.onclick = (event) => { event.stopPropagation(); setTrackSetting(track.id, "locked", !trackState.locked); };
      head.append(title, visibility, lock);
      const body = make("div", "timeline-lane-body" + (trackState.hidden ? " timeline-lane-body-hidden" : ""));
      body.style.width = width + "px";
      if (!trackState.hidden) {
        for (const item of track.items) {
          const start = item.kind === "point" ? item.time : item.start;
          const end = item.kind === "point" ? start : item.end;
          const clip = make("button", "timeline-clip" + (selected.has(item.id) ? " selected" : "") + (item.kind === "point" ? " point" : "") + (trackState.locked ? " locked" : ""));
          clip.type = "button";
          clip.dataset.timelineItemId = item.id;
          clip.style.left = start * scale + "px";
          clip.style.width = Math.max(item.kind === "point" ? 13 : 18, (end - start) * scale) + "px";
          clip.style.setProperty("--clip-color", track.color);
          clip.title = item.label + " · " + start.toFixed(2) + "s";
          if (item.collection === "audioClips" && Array.isArray(item.waveform) && item.waveform.length) {
            const waveform = make("span", "timeline-waveform");
            waveform.setAttribute("aria-hidden", "true");
            for (const peak of item.waveform.slice(0, 96)) {
              const bar = make("i", "timeline-waveform-bar");
              bar.style.height = Math.max(8, Math.min(100, Number(peak) * 100)) + "%";
              waveform.append(bar);
            }
            clip.append(waveform);
          }
          clip.append(make("span", "timeline-clip-label", item.label));
          if (item.kind === "range" && !trackState.locked) {
            for (const edge of ["start", "end"]) {
              const handle = make("span", "timeline-trim timeline-trim-" + edge);
              handle.dataset.edge = edge;
              clip.append(handle);
            }
          }
          clip.onpointerdown = (event) => {
            event.stopPropagation();
            const modifierSelection = event.ctrlKey || event.metaKey || event.shiftKey;
            const wasSelected = selected.has(item.id);
            clip.dataset.wasSelected = String(wasSelected);
            clip.dataset.modifierSelection = String(modifierSelection);
            if (modifierSelection) {
              if (wasSelected) selected.delete(item.id);
              else selected.add(item.id);
            } else if (multiSelectMode) {
              if (!wasSelected) selected.add(item.id);
            } else if (!wasSelected) {
              selected.clear();
              selected.add(item.id);
            }
            renderSelection();
            updateButtons();
            if (!trackState.locked && selected.has(item.id)) {
              begin(event, clip, item, slipMode && ["actorClips", "audioClips"].includes(item.collection) ? "slip" : event.target.closest(".timeline-trim")?.dataset.edge || "move");
            }
          };
          clip.onclick = (event) => {
            event.stopPropagation();
            if (clip.dataset.dragged === "true") { clip.dataset.dragged = "false"; return; }
            if (multiSelectMode && clip.dataset.wasSelected === "true" && clip.dataset.modifierSelection !== "true") {
              selected.delete(item.id);
              render();
              return;
            }
            if (!multiSelectMode && !event.ctrlKey && !event.metaKey && !event.shiftKey) seek(start);
          };
          body.append(clip);
        }
      }
      body.onpointerdown = (event) => {
        if (event.target.closest(".timeline-clip")) return;
        const rect = body.getBoundingClientRect();
        seek(quantize(Math.max(0, Math.min(duration, (event.clientX - rect.left) / scale))));
      };
      row.append(head, body);
      canvas.append(row);
    }
    const marker = make("div", "timeline-playhead");
    marker.style.left = (labelWidthValue + num(getPlayhead()) * scale) + "px";
    canvas.append(marker);
    summary.textContent = allTracks.length + " TRACKS · " + allTracks.reduce((count, track) => count + track.items.length, 0) + " CLIPS / CUES · " + selected.size + " SELECTED · " + duration.toFixed(1) + "s";
    updateButtons();
  }
  function renderSelection() {
    canvas.querySelectorAll(".timeline-clip").forEach((clip) => {
      const id = clip.dataset.timelineItemId;
      clip.classList.toggle("selected", selected.has(id));
    });
  }
  function begin(event, target, item, mode) {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    const origin = event.clientX;
    const initial = item.kind === "point" ? item.time : item.start;
    const initialEnd = item.end;
    const scale = pps();
    const ids = mode === "move" ? [...selected] : [item.id];
    let moved = false;
    try { target.setPointerCapture(event.pointerId); } catch {}
    const move = (nextEvent) => {
      if (nextEvent.pointerId !== event.pointerId) return;
      const delta = (nextEvent.clientX - origin) / scale;
      if (Math.abs(delta) > 3 / scale) moved = true;
      const next = Math.max(0, quantize(initial + delta));
      if (mode === "slip") target.querySelector(".timeline-clip-label")?.style.setProperty("transform", "translateX(" + (nextEvent.clientX - origin) + "px)");
      else if (mode === "move") target.style.left = next * scale + "px";
      else if (mode === "start") {
        const value = Math.min(next, initialEnd - 0.02);
        target.style.left = value * scale + "px";
        target.style.width = Math.max(18, (initialEnd - value) * scale) + "px";
      } else target.style.width = Math.max(18, (Math.max(next, initial + 0.02) - initial) * scale) + "px";
    };
    const finish = (nextEvent) => {
      if (nextEvent.pointerId !== event.pointerId) return;
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", finish);
      target.removeEventListener("pointercancel", finish);
      if (!moved) return;
      target.dataset.dragged = "true";
      const delta = quantize((nextEvent.clientX - origin) / scale);
      if (mode === "slip") {
        const descriptor = find(getScene(), item.id);
        if (descriptor && !isLocked(getScene(), descriptor)) edit((scene) => slipTimelineItem(scene, descriptor, delta));
      } else if (mode === "move") {
        const descriptors = ids.map((id) => find(getScene(), id)).filter((descriptor) => descriptor && !isLocked(getScene(), descriptor));
        if (rippleMode && descriptors.length === 1) {
          edit((scene) => rippleMoveTimelineItem(scene, descriptors[0], delta));
        } else {
          edit((scene) => moveTimelineItems(scene, descriptors, delta));
        }
      } else {
        edit((scene) => {
          const descriptor = find(scene, item.id);
          if (!descriptor) return false;
          return trimTimelineItem(scene, descriptor, mode, Math.max(0, quantize(initial + delta)));
        });
      }
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", finish);
    target.addEventListener("pointercancel", finish);
  }

  viewport.onkeydown = (event) => {
    if (event.target.matches("input,textarea,select")) return;
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
      event.preventDefault();
      restore(history.undo(getScene()));
    } else if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "y") {
      event.preventDefault();
      restore(history.redo(getScene()));
    } else if (event.key === "Delete" || event.key === "Backspace") {
      event.preventDefault();
      remove.click();
    } else if (event.key === "Escape") {
      selected.clear();
      render();
    }
  };

  async function recover() {
    try {
      const scene = getScene();
      const saved = await getTimelineDraft("timeline:" + String(scene.id || scene.name || "active-scene"));
      if (!saved?.scene || JSON.stringify(saved.scene) === JSON.stringify(scene)) return;
      const bar = make("div", "timeline-recovery", "A recovered timeline draft is available.");
      const yes = make("button", "timeline-tool", "Restore");
      const no = make("button", "timeline-tool", "Dismiss");
      yes.onclick = () => {
        history.push(clone(getScene()));
        selected.clear();
        publish(clone(saved.scene));
        bar.remove();
      };
      no.onclick = () => bar.remove();
      bar.append(yes, no);
      root.insertBefore(bar, viewport);
    } catch {}
  }

  render();
  void recover();
  return {
    render,
    setPlayhead() {
      const marker = canvas.querySelector(".timeline-playhead");
      if (marker) marker.style.left = (labelWidth() + num(getPlayhead()) * pps()) + "px";
    },
    setScene() {
      history.clear();
      selected.clear();
      render();
      void recover();
    },
  };
}
