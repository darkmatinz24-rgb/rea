import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import * as SkeletonUtils from "three/addons/utils/SkeletonUtils.js";
import { parseClipJSON, retargetClipToObject } from "@three-ws/retarget";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { TakeRecorder, renderTakes, downloadAll } from "./recorder.js";

const canvas = document.querySelector("#stage"),
  status = document.querySelector("#status"),
  loading = document.querySelector("#loading");
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x111a27);
scene.fog = new THREE.Fog(0x111a27, 18, 42);
const camera = new THREE.PerspectiveCamera(
  42,
  innerWidth / innerHeight,
  0.1,
  100,
);
camera.position.set(0, 4.5, 11);
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  preserveDrawingBuffer: true,
  powerPreference: "high-performance",
});
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
renderer.setSize(innerWidth, innerHeight);
const controls = new OrbitControls(camera, canvas);
controls.enabled = false;
controls.enableDamping = true;
controls.dampingFactor = 0.075;
controls.minDistance = 1.8;
controls.maxDistance = Infinity;
controls.minPolarAngle = 0.1;
controls.maxPolarAngle = Math.PI - 0.1;
camera.far = 10000;
camera.updateProjectionMatrix();
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1;
const hemi = new THREE.HemisphereLight(0xbfd9ff, 0x263044, 1.6);
scene.add(hemi);
const key = new THREE.DirectionalLight(0xffe4c2, 3.2);
key.position.set(-4, 9, 5);
key.castShadow = true;
key.shadow.mapSize.set(1024, 1024);
key.shadow.camera.left = -10;
key.shadow.camera.right = 10;
key.shadow.camera.top = 10;
key.shadow.camera.bottom = -10;
scene.add(key);
let lightingPreset = "day",
  fogAmount = 0,
  rain = null,
  rainPositions = null,
  rainVelocity = null;
let freeLook = false,
  cameraShake = false,
  slowMotion = false,
  currentPreset = "wide",
  baseCameraRoll = 0;
const fogColors = { day: 0x9aa9b5, golden: 0xd69a69, night: 0x101a32 };
function applyLighting(name) {
  lightingPreset = name;
  const presets = {
    day: {
      bg: 0x9aaebd,
      sky: 0xc9e4ff,
      ground: 0x34414d,
      hemi: 1.9,
      sun: 3.1,
      sunColor: 0xfff0d5,
      exposure: 1.05,
    },
    golden: {
      bg: 0x9a654b,
      sky: 0xffc58c,
      ground: 0x49302a,
      hemi: 1.15,
      sun: 2.45,
      sunColor: 0xff9b55,
      exposure: 1.12,
    },
    night: {
      bg: 0x080f20,
      sky: 0x263d72,
      ground: 0x10182b,
      hemi: 0.42,
      sun: 0.72,
      sunColor: 0x8aaeff,
      exposure: 0.78,
    },
  };
  const p = presets[name] || presets.day;
  scene.background.setHex(p.bg);
  hemi.color.setHex(p.sky);
  hemi.groundColor.setHex(p.ground);
  hemi.intensity = p.hemi;
  key.color.setHex(p.sunColor);
  key.intensity = p.sun;
  renderer.toneMappingExposure = p.exposure;
  updateFog();
}
function updateFog() {
  const color = fogColors[lightingPreset] || fogColors.day;
  if (fogAmount <= 0) scene.fog = null;
  else {
    const near = Math.max(2, 18 - fogAmount * 0.15),
      far = Math.max(near + 5, 80 - fogAmount * 0.55);
    scene.fog = new THREE.Fog(color, near, far);
  }
}
function createRain() {
  if (rain) return;
  const count = 650,
    positions = new Float32Array(count * 3);
  rainVelocity = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = (Math.random() - 0.5) * 34;
    positions[i * 3 + 1] = Math.random() * 19;
    positions[i * 3 + 2] = (Math.random() - 0.5) * 30;
    rainVelocity[i] = 13 + Math.random() * 9;
  }
  rainPositions = positions;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const streak = document.createElement("canvas");
  streak.width = 8;
  streak.height = 48;
  const ctx = streak.getContext("2d"),
    gradient = ctx.createLinearGradient(0, 0, 0, 48);
  gradient.addColorStop(0, "rgba(255,255,255,0)");
  gradient.addColorStop(0.35, "rgba(255,255,255,.85)");
  gradient.addColorStop(1, "rgba(255,255,255,.1)");
  ctx.fillStyle = gradient;
  ctx.fillRect(3, 0, 2, 48);
  const texture = new THREE.CanvasTexture(streak),
    material = new THREE.PointsMaterial({
      color: 0xa9c9e8,
      size: 0.22,
      map: texture,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      sizeAttenuation: true,
    });
  rain = new THREE.Points(geometry, material);
  rain.frustumCulled = false;
  scene.add(rain);
}
function setWeather(enabled) {
  if (enabled) createRain();
  else if (rain) {
    scene.remove(rain);
    rain.geometry.dispose();
    rain.material.map?.dispose();
    rain.material.dispose();
    rain = null;
    rainPositions = null;
    rainVelocity = null;
  }
  document
    .querySelectorAll("[data-weather]")
    .forEach((b) =>
      b.classList.toggle("active", (b.dataset.weather === "rain") === enabled),
    );
}
function updateRain(dt) {
  if (!rain || !rainPositions) return;
  for (let i = 0; i < rainVelocity.length; i++) {
    const j = i * 3;
    rainPositions[j + 1] -= rainVelocity[i] * dt;
    rainPositions[j] -= dt * 0.8;
    if (rainPositions[j + 1] < -0.5) {
      rainPositions[j] = (Math.random() - 0.5) * 34;
      rainPositions[j + 1] = 17 + Math.random() * 4;
      rainPositions[j + 2] = (Math.random() - 0.5) * 30;
    }
  }
  rain.geometry.attributes.position.needsUpdate = true;
}

const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(80, 80),
  new THREE.MeshStandardMaterial({ color: 0x182333, roughness: 0.92 }),
);
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);
const grid = new THREE.GridHelper(50, 50, 0x35506b, 0x26384c);
grid.position.y = 0.012;
grid.material.transparent = true;
grid.material.opacity = 0.24;
scene.add(grid);
const flash = new THREE.PointLight(0xffffff, 0, 9);
flash.position.set(0, 3, 0);
scene.add(flash);
const audio = new (window.AudioContext || window.webkitAudioContext)(),
  audioOut = audio.createMediaStreamDestination(),
  noiseBuffer = audio.createBuffer(1, audio.sampleRate, audio.sampleRate),
  noiseSource = audio.createBufferSource(),
  noiseGain = audio.createGain();
const noiseSamples = noiseBuffer.getChannelData(0);
for (let i = 0; i < noiseSamples.length; i++)
  noiseSamples[i] = Math.random() * 2 - 1;
noiseSource.buffer = noiseBuffer;
noiseSource.loop = true;
noiseGain.gain.value = 0.01;
noiseSource.connect(noiseGain);
noiseGain.connect(audioOut);
noiseSource.start();
const recorder = new TakeRecorder(canvas, audio, audioOut, (state, message) => {
  if (state === "recording") {
    document.querySelector("#director").classList.add("recording");
    document.querySelector("#recording-dot").hidden = false;
    status.textContent = "Recording";
  } else if (state === "error") {
    document.querySelector("#director").classList.remove("recording");
    document.querySelector("#recording-dot").hidden = true;
    document.querySelector("#rec").classList.remove("recording");
    document.querySelector("#rec").textContent = "● REC";
    status.textContent = message || "Recording failed";
  } else {
    document.querySelector("#director").classList.remove("recording");
    document.querySelector("#recording-dot").hidden = true;
    document.querySelector("#rec").classList.remove("recording");
    document.querySelector("#rec").textContent = "● REC";
    void renderTakes();
    status.textContent = "Take saved locally";
  }
});
let shot,
  actors = new Map(),
  importedProps = [],
  nextImportedActor = 1,
  autoForward = false,
  movementSpeed = 2,
  playhead = 0,
  playing = false,
  lastFrame = performance.now(),
  accum = 0,
  selected = "hero1",
  cameraOverride = null,
  actorOverrides = new Map(),
  fired = new Set(),
  flashUntil = 0,
  recordFromZero = true;
const PRESETS = {
  wide: { offset: [0, 4.4, 12], look: [0, 1, 0], fov: 43 },
  medium: { offset: [0, 3, 7], look: [0, 1.1, 0], fov: 39 },
  close: { offset: [0, 2.1, 3.7], look: [0, 1.2, 0], fov: 34 },
  low: { offset: [0, 1.15, 7], look: [0, 1, 0], fov: 42 },
  dutch: { offset: [-1, 3.4, 7], look: [0, 1, 0], fov: 42, roll: 0.12 },
};
const v = (a) => new THREE.Vector3(...a);
const MODEL_URL =
  "https://raw.githubusercontent.com/mrdoob/three.js/r160/examples/models/gltf/RobotExpressive/RobotExpressive.glb";
function playImpactSound() {
  const now = audio.currentTime,
    osc = audio.createOscillator(),
    gain = audio.createGain();
  osc.type = "triangle";
  osc.frequency.setValueAtTime(115, now);
  osc.frequency.exponentialRampToValueAtTime(42, now + 0.16);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(0.45, now + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.2);
  osc.connect(gain);
  gain.connect(audio.destination);
  gain.connect(audioOut);
  osc.start(now);
  osc.stop(now + 0.21);
}
async function load() {
  shot = await fetch("./scenes/shot-01.json").then((r) => {
    if (!r.ok) throw Error("Scene JSON failed to load");
    return r.json();
  });
  const loader = new GLTFLoader();
  const gltf = await loader.loadAsync(MODEL_URL);
  for (const def of shot.actors) {
    const model = SkeletonUtils.clone(gltf.scene);
    model.traverse((o) => {
      if (o.isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
        if (def.id === "enemy1") {
          const tint = (m) => {
            const copy = m.clone();
            if (copy.color) copy.color.set(0x65aaff);
            return copy;
          };
          o.material = Array.isArray(o.material)
            ? o.material.map(tint)
            : tint(o.material);
        }
      }
    });
    model.position.fromArray(def.spawn.pos);
    model.rotation.y = def.spawn.rotY || 0;
    scene.add(model);
    const mixer = new THREE.AnimationMixer(model),
      clips = new Map(gltf.animations.map((c) => [c.name, c]));
    actors.set(def.id, {
      def,
      model,
      mixer,
      clips,
      actions: new Map(),
      active: null,
      activeName: null,
      movementOffset: new THREE.Vector3(),
    });
  }
  loading.hidden = true;
  buildUI();
  applyLighting("day");
  applyCamera("wide", "hero1");
  applyTime(0, true);
  void renderTakes();
  status.textContent = "Ready · Shot 01";
}
function refreshActorList() {
  const actorBox = document.querySelector("#actor-list");
  actorBox.replaceChildren();
  for (const [id, a] of actors) {
    const b = document.createElement("button");
    b.className = "actor-choice" + (id === selected ? " active" : "");
    b.textContent =
      a.def.label || (id === "hero1" ? "Hero" : id === "enemy1" ? "Enemy" : id);
    b.onclick = () => {
      selected = id;
      actorBox
        .querySelectorAll("button")
        .forEach((x) => x.classList.toggle("active", x === b));
      if (freeLook)
        controls.target
          .copy(a.model.position)
          .add(new THREE.Vector3(0, 1.1, 0));
      else applyCamera(currentPreset, selected);
      drawAnimations();
    };
    actorBox.append(b);
  }
}
function buildUI() {
  refreshActorList();
  drawAnimations();
  document
    .querySelectorAll("[data-tab]")
    .forEach((b) =>
      b.addEventListener("click", () => openPanel(b.dataset.tab)),
    );
  document.querySelector("#drawer-close").onclick = closePanel;
  document
    .querySelectorAll("[data-weather]")
    .forEach(
      (b) => (b.onclick = () => setWeather(b.dataset.weather === "rain")),
    );
  document.querySelectorAll("[data-lighting]").forEach(
    (b) =>
      (b.onclick = () => {
        applyLighting(b.dataset.lighting);
        document
          .querySelectorAll("[data-lighting]")
          .forEach((x) => x.classList.toggle("active", x === b));
      }),
  );
  const fog = document.querySelector("#fog-density");
  fog.oninput = () => {
    fogAmount = Number(fog.value);
    document.querySelector("#fog-value").textContent = fogAmount + "%";
    updateFog();
  };
  document.querySelectorAll("[data-camera]").forEach(
    (b) =>
      (b.onclick = () => {
        currentPreset = b.dataset.camera;
        cameraOverride = currentPreset;
        cameraOverrideAt =
          shot.cameraShots.find((x) => x.start > playhead + 1e-4)?.start ??
          Infinity;
        applyCamera(currentPreset, selected);
        document
          .querySelectorAll("[data-camera]")
          .forEach((x) => x.classList.toggle("active", x === b));
      }),
  );
  document.querySelector("#free-look").onchange = (e) =>
    setFreeLook(e.target.checked);
  document.querySelector("#camera-shake").onchange = (e) =>
    (cameraShake = e.target.checked);
  document.querySelector("#auto-forward").onchange = (e) =>
    (autoForward = e.target.checked);
  const speed = document.querySelector("#movement-speed");
  speed.oninput = () => {
    movementSpeed = Number(speed.value);
    document.querySelector("#movement-speed-value").textContent =
      movementSpeed.toFixed(1) + " u/s";
  };
  document.querySelector("#import-character").onclick = () =>
    document.querySelector("#character-file").click();
  document.querySelector("#import-prop").onclick = () =>
    document.querySelector("#prop-file").click();
  document.querySelector("#character-file").onchange = (e) => {
    const file = e.target.files?.[0];
    if (file) importCharacter(file);
    e.target.value = "";
  };
  document.querySelector("#prop-file").onchange = (e) => {
    const file = e.target.files?.[0];
    if (file) importProp(file);
    e.target.value = "";
  };
  document.querySelector("#slow-mo").onchange = (e) =>
    (slowMotion = e.target.checked);
  document.querySelector("#play").onclick = play;
  document.querySelector("#pause").onclick = pause;
  document.querySelector("#restart").onclick = restart;
  document.querySelector("#timeline").oninput = (e) => {
    pause();
    playhead = Number(e.target.value);
    fired.clear();
    shot.events.forEach((event, index) => {
      if (event.time <= playhead) fired.add(index);
    });
    applyTime(playhead, true);
    updateTimeline();
  };
  document.querySelector("#rec").onclick = startRecording;
  document.querySelector("#recording-dot").onclick = stopRecording;
  document.querySelector("#download-all").onclick = () =>
    downloadAll().catch((e) => (status.textContent = e.message));
  document.querySelector("#takes-toggle").onclick = () => {
    const list = document.querySelector("#take-list");
    list.hidden = !list.hidden;
    document.querySelector("#takes-toggle").textContent = list.hidden
      ? "Show takes"
      : "Hide takes";
  };
  document
    .querySelectorAll("[data-lighting]")
    .forEach((b) => b.classList.toggle("active", b.dataset.lighting === "day"));
  document
    .querySelectorAll("[data-camera]")
    .forEach((b) => b.classList.toggle("active", b.dataset.camera === "wide"));
}
function openPanel(name) {
  document
    .querySelectorAll("[data-tab]")
    .forEach((b) => b.classList.toggle("active", b.dataset.tab === name));
  document
    .querySelectorAll(".workflow-panel")
    .forEach((p) => (p.hidden = p.id !== "panel-" + name));
  document.querySelector("#drawer-title").textContent = name.toUpperCase();
  document.querySelector("#workflow-drawer").hidden = false;
}
function closePanel() {
  document.querySelector("#workflow-drawer").hidden = true;
  document
    .querySelectorAll("[data-tab]")
    .forEach((b) => b.classList.remove("active"));
}
function setFreeLook(enabled) {
  freeLook = enabled;
  controls.enabled = enabled;
  if (enabled) {
    const target = actors.get(selected)?.model.position || new THREE.Vector3();
    controls.target.copy(target).add(new THREE.Vector3(0, 1.1, 0));
    controls.update();
    status.textContent = "Free Look · drag to orbit";
  } else {
    cameraOverride = currentPreset;
    cameraOverrideAt = Infinity;
    applyCamera(currentPreset, selected);
    status.textContent = "Cinematic camera · " + currentPreset;
  }
}
function updateTimeline() {
  const slider = document.querySelector("#timeline");
  if (slider && shot) {
    slider.max = shot.duration;
    slider.value = playhead;
    document.querySelector("#timeline-time").textContent =
      playhead.toFixed(1) + "s / " + shot.duration.toFixed(1) + "s";
  }
}
function startRecording() {
  const b = document.querySelector("#rec");
  if (recorder.recorder?.state === "recording") {
    stopRecording();
    return;
  }
  void (async () => {
    try {
      await audio.resume();
      const count = document.querySelector("#countdown");
      if (recordFromZero) restart();
      count.hidden = false;
      for (const n of ["3", "2", "1"]) {
        count.textContent = n;
        await new Promise((r) => setTimeout(r, 700));
      }
      count.hidden = true;
      await recorder.start();
      b.classList.add("recording");
      b.textContent = "■ STOP";
      play();
    } catch (e) {
      document.querySelector("#countdown").hidden = true;
      status.textContent = e.message;
    }
  })();
}
function stopRecording() {
  if (recorder.recorder?.state === "recording") {
    recorder.stop();
    pause();
  }
}
function drawAnimations() {
  const box = document.querySelector("#animation-actions");
  box.replaceChildren();
  const a = actors.get(selected);
  const desired = [
    { label: "Idle", match: (n) => /^idle/i.test(n) },
    { label: "Walk", match: (n) => /walk|walking/i.test(n) },
    { label: "Run", match: (n) => /run|running/i.test(n) },
    { label: "Punch", match: (n) => /punch/i.test(n) },
  ];
  desired.forEach((item) => {
    const name = [...a.clips.keys()].find(item.match);
    const b = document.createElement("button");
    b.className = "action-button";
    b.textContent = item.label;
    b.disabled = !name;
    b.title = name
      ? "Play " + name
      : "This character has no " + item.label + " clip";
    b.onclick = () => {
      actorOverrides.set(selected, {
        name,
        until:
          a.def.clips.find((c) => c.start > playhead + 1e-4)?.start ?? Infinity,
      });
      playActor(a, name, 0.18, true);
      status.textContent = selected + " · " + item.label + " override";
      box
        .querySelectorAll("button")
        .forEach((x) => x.classList.toggle("active", x === b));
    };
    box.append(b);
  });
}
function showToast(message) {
  const toast = document.querySelector("#toast");
  toast.textContent = message;
  toast.hidden = false;
  toast.classList.add("toast-error");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => {
    toast.hidden = true;
  }, 4200);
}
function prepareImportedModel(model) {
  model.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
}
function importCharacter(file) {
  const url = URL.createObjectURL(file),
    loader = new GLTFLoader();
  loader.load(
    url,
    async (gltf) => {
      URL.revokeObjectURL(url);
      try {
        const model = gltf.scene;
        prepareImportedModel(model);
        const clips = new Map(gltf.animations.map((clip) => [clip.name, clip]));
        if (!clips.size) {
          const canonicalSources = [
            { name: "Idle", file: "idle.json" },
            { name: "Walking", file: "walk.json" },
            { name: "Running", file: "run.json" },
            { name: "Punch", file: "punch.json" },
          ];
          const retargeted = await Promise.all(
            canonicalSources.map(async (source) => {
              try {
                const response = await fetch(
                  "https://three.ws/animations/clips/" + source.file,
                );
                if (!response.ok)
                  throw new Error(
                    "Animation source unavailable: " + source.file,
                  );
                const clip = parseClipJSON(await response.json(), source.name);
                const result = retargetClipToObject(clip, model);
                if (!result.clip) {
                  console.warn(
                    "Retarget coverage too low for",
                    source.name,
                    result.coverage,
                  );
                  return null;
                }
                return [source.name, result.clip];
              } catch (error) {
                console.warn("Animation retarget skipped:", source.name, error);
                return null;
              }
            }),
          );
          for (const entry of retargeted)
            if (entry) clips.set(entry[0], entry[1]);
        }
        const id = "custom-character-" + nextImportedActor++;
        const origin =
          actors.get(selected)?.model.position || new THREE.Vector3();
        model.position.copy(origin).add(new THREE.Vector3(1.5, 0, 0));
        model.rotation.y = actors.get(selected)?.model.rotation.y || 0;
        scene.add(model);
        const def = {
          id,
          label: file.name.replace(/\.glb$/i, ""),
          spawn: { pos: model.position.toArray(), rotY: model.rotation.y },
          clips: [],
          transform: [
            { time: 0, pos: model.position.toArray() },
            { time: shot.duration, pos: model.position.toArray() },
          ],
        };
        actors.set(id, {
          def,
          model,
          mixer: new THREE.AnimationMixer(model),
          clips,
          actions: new Map(),
          active: null,
          activeName: null,
          movementOffset: new THREE.Vector3(),
        });
        selected = id;
        refreshActorList();
        drawAnimations();
        status.textContent = "Imported character · " + file.name;
        if (!clips.size)
          showToast(
            "Character loaded, but no compatible animation could be retargeted.",
          );
      } catch (error) {
        console.error(error);
        showToast("Character import failed: " + error.message);
      }
    },
    undefined,
    (error) => {
      URL.revokeObjectURL(url);
      console.error(error);
      showToast("Character GLB failed to load.");
    },
  );
}
function importProp(file) {
  const url = URL.createObjectURL(file),
    loader = new GLTFLoader();
  loader.load(
    url,
    (gltf) => {
      URL.revokeObjectURL(url);
      try {
        const model = gltf.scene;
        prepareImportedModel(model);
        const anchor =
          actors.get(selected)?.model.position || new THREE.Vector3();
        model.position.copy(anchor).add(new THREE.Vector3(0, 0, -2));
        scene.add(model);
        importedProps.push({ name: file.name, model });
        const list = document.querySelector("#world-props");
        list.querySelector(".asset-empty")?.remove();
        const item = document.createElement("div");
        item.className = "asset-item";
        item.textContent = file.name;
        list.append(item);
        status.textContent = "Imported prop · " + file.name;
      } catch (error) {
        console.error(error);
        showToast("Prop import failed: " + error.message);
      }
    },
    undefined,
    (error) => {
      URL.revokeObjectURL(url);
      console.error(error);
      showToast("Prop GLB failed to load.");
    },
  );
}
function playActor(a, name, fade = 0.2, loop = false) {
  const clip = a.clips.get(name);
  if (!clip) {
    status.textContent = "Animation not found: " + name;
    return;
  }
  const next = a.mixer.clipAction(clip);
  next.reset();
  next.enabled = true;
  next.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
  next.clampWhenFinished = !loop;
  next.fadeIn(fade);
  a.active?.fadeOut(fade);
  next.play();
  a.active = next;
  a.activeName = name;
}
function ease(t, type) {
  return type === "inOut"
    ? t * t * (3 - 2 * t)
    : type === "in"
      ? t * t
      : type === "out"
        ? 1 - (1 - t) * (1 - t)
        : t;
}
function transformAt(def, t) {
  const keys = def.transform || [];
  if (!keys.length) return;
  let a = keys[0],
    b = keys[keys.length - 1];
  for (let i = 0; i < keys.length - 1; i++)
    if (t >= keys[i].time && t <= keys[i + 1].time) {
      a = keys[i];
      b = keys[i + 1];
      break;
    }
  const span = Math.max(0.0001, b.time - a.time),
    u = ease(THREE.MathUtils.clamp((t - a.time) / span, 0, 1), b.ease);
  return v(a.pos || def.spawn.pos).lerp(v(b.pos || a.pos || def.spawn.pos), u);
}
function scriptedCamera(t) {
  return (
    shot.cameraShots.find((s) => t >= s.start && t < s.end) ||
    shot.cameraShots.at(-1)
  );
}
function applyCamera(preset, targetId) {
  const p = PRESETS[preset] || PRESETS.wide,
    target =
      actors.get(targetId || "hero1")?.model.position || new THREE.Vector3();
  camera.position.copy(target).add(v(p.offset));
  camera.lookAt(target.clone().add(v(p.look)));
  camera.fov = p.fov;
  baseCameraRoll = p.roll || 0;
  camera.rotation.z = baseCameraRoll;
  camera.updateProjectionMatrix();
  controls.target.copy(target).add(v(p.look));
  if (controls.enabled) controls.update();
  currentPreset = preset;
}
function updateCamera(t) {
  const s = scriptedCamera(t);
  if (cameraOverride && t >= cameraOverrideAt) {
    cameraOverride = null;
    cameraOverrideAt = Infinity;
  }
  if (!cameraOverride)
    applyCamera(s.preset, selected || s.target || shot.camera.target);
}
let cameraOverrideAt = Infinity;
function fireEvents(from, to) {
  for (let i = 0; i < shot.events.length; i++) {
    const e = shot.events[i];
    if (e.time > from && e.time <= to && !fired.has(i)) {
      fired.add(i);
      if (e.type === "lightFlash") {
        flash.intensity = 7;
        flashUntil = performance.now() + (e.duration || 0.2) * 1000;
      } else if (e.type === "sfx") {
        playImpactSound();
      }
    }
  }
}
function applyTime(t, force = false) {
  for (const [id, a] of actors) {
    const def = a.def;
    const pos = transformAt(def, t);
    if (pos)
      a.model.position.copy(pos).add(a.movementOffset || new THREE.Vector3());
    const clip =
      def.clips.find((c) => t >= c.start && t < c.end) ||
      def.clips.filter((c) => c.end <= t).at(-1);
    if (clip) {
      let overrideEnded = false;
      if (actorOverrides.has(id)) {
        const override = actorOverrides.get(id);
        if (t >= override.until) {
          actorOverrides.delete(id);
          overrideEnded = true;
        } else if (a.activeName !== override.name)
          playActor(a, override.name, 0.15, true);
      }
      if (
        !actorOverrides.has(id) &&
        (force || overrideEnded || a.activeName !== clip.anim)
      )
        playActor(a, clip.anim, clip.fadeIn ?? 0.18, !!clip.loop);
    }
  }
  if (cameraOverride && t >= cameraOverrideAt) {
    cameraOverride = null;
    cameraOverrideAt = Infinity;
  }
  const s = scriptedCamera(t);
  if (!freeLook && !cameraOverride) {
    currentPreset = s.preset;
    applyCamera(s.preset, s.target || shot.camera.target);
    document
      .querySelectorAll("[data-camera]")
      .forEach((b) =>
        b.classList.toggle("active", b.dataset.camera === s.preset),
      );
  }
  if (flash.intensity && performance.now() > flashUntil) flash.intensity = 0;
}
function restart() {
  playhead = 0;
  playing = false;
  fired.clear();
  actorOverrides.clear();
  cameraOverride = null;
  cameraOverrideAt = Infinity;
  for (const a of actors.values()) {
    a.movementOffset?.set(0, 0, 0);
    a.active?.stop();
    a.active = null;
    a.activeName = null;
  }
  applyTime(0, true);
  status.textContent = "Restarted";
}
function play() {
  if (playhead >= shot.duration) restart();
  playing = true;
  void audio.resume();
  status.textContent = "Playing";
}
function pause() {
  playing = false;
  status.textContent = "Paused";
}
const clock = new THREE.Clock();
function loop(now) {
  requestAnimationFrame(loop);
  const elapsed = Math.min((now - lastFrame) / 1000, 0.1);
  lastFrame = now;
  const step = 1 / shot.fps;
  accum += elapsed;
  if (playing && accum >= step) {
    const dt = Math.min(accum, 0.25) * (slowMotion ? 0.35 : 1);
    accum = 0;
    const old = playhead;
    playhead = Math.min(shot.duration, playhead + dt);
    fireEvents(old, playhead);
    applyTime(playhead);
    if (playhead >= shot.duration) {
      playing = false;
      status.textContent = "Shot complete";
    }
  }
  const animationDelta = elapsed * (slowMotion ? 0.35 : 1);
  for (const a of actors.values()) {
    a.mixer.update(animationDelta);
    const locomotion = /walk|walking|run|running/i.test(a.activeName || "");
    if (autoForward && a === actors.get(selected) && locomotion) {
      const forward = new THREE.Vector3(0, 0, 1)
        .applyQuaternion(a.model.quaternion)
        .normalize();
      a.movementOffset.addScaledVector(forward, movementSpeed * animationDelta);
      a.model.position.addScaledVector(forward, movementSpeed * animationDelta);
    }
  }
  updateRain(elapsed);
  if (controls.enabled) controls.update();
  camera.rotation.z =
    baseCameraRoll + (cameraShake ? Math.sin(now * 0.035) * 0.003 : 0);
  document.querySelector("#timer").textContent =
    String(Math.floor(playhead / 60)).padStart(2, "0") +
    ":" +
    String(Math.floor(playhead % 60)).padStart(2, "0");
  updateTimeline();
  renderer.render(scene, camera);
  recorder.captureFrame();
}
window.addEventListener("resize", () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
  renderer.setSize(innerWidth, innerHeight);
  controls.update();
});
load()
  .then(() => {
    lastFrame = performance.now();
    requestAnimationFrame(loop);
  })
  .catch((e) => {
    loading.textContent = "Studio load failed: " + e.message;
    console.error(e);
  });
