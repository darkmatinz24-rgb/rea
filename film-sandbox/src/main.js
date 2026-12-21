import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import * as SkeletonUtils from "three/addons/utils/SkeletonUtils.js";
import { retargetSourceClip } from "./animation-retargeting.js";
import { createTimelineEditor } from "./timeline-editor.js";
import { getPhysicsReplayStepCount } from "./physics-replay.js";
import { getSceneTimeDelta } from "./scene-clock.js";
import { validateCameraShots, resolveCameraShot } from "./camera-shot-contract.js";
import { resolveCameraTargetRef } from "./camera-target-resolver.js";
import { normalizeCameraTransition, sampleCameraTransition } from "./camera-transition.js";
import { rankCameraAuthorities } from "./camera-priority.js";
import { listAudioAssets, saveAudioAsset } from "./audio-storage.js";
import { createAudioTimelineController, buildWaveformPeaks, validateAudioClip } from "./audio-timeline.js";
import {
  validateInteractionEvents,
  resolveInteractionStates,
  evaluateInteractionContact,
} from "./interaction-system.js";
import {
  validateDialogueCues,
  resolveDialogueCue,
  getDialogueCueActivationTime,
} from "./dialogue-cues.js";
import { discoverRigAnchors, resolveRigAnchor } from "./rig-anchors.js";
import {
  validateMultiSubjectTracking,
  solveMultiSubjectComposition,
} from "./multi-subject-composition.js";
import {
  validateObjectActionCues,
  resolveObjectActionCue,
  resolveObjectTrackingTarget,
  validateObjectTargetDescriptor,
} from "./object-action-tracking.js";
import {
  createPredictiveMotionTracker,
  validatePredictiveMotionConfig,
} from "./predictive-motion-tracking.js";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { TransformControls } from "three/addons/controls/TransformControls.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { BokehPass } from "three/addons/postprocessing/BokehPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { TakeRecorder, renderTakes, downloadAll } from "./recorder.js";
import {
  getAssetRecords,
  putAssetRecord,
  deleteAssetRecord,
} from "./asset-storage.js";
import { createSliSceneGroup, disposeSliSceneGroup } from "./sli-scene-import.js";
import { readEnvironmentPackage, cloneEnvironmentMetadata } from "./environment-package.js";
import { sampleEnvironmentRoute, validateEnvironmentRouteEvent } from "./environment-route-runtime.js";
import { buildEnvironmentDriveSequence } from "./environment-drive-sequence.js";
import { getCameraPreviewNavigation } from "./camera-preview-navigation.js";
import { assessCameraShot, assessProjectedFrame } from "./shot-quality-assessment.js";
import { summarizeShotFrameScan } from "./shot-frame-scan.js";

const canvas = document.querySelector("#stage"),
  status = document.querySelector("#status"),
  loading = document.querySelector("#loading");
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x111a27);
const fogColor = new THREE.Color(0x111a27);
scene.fog = new THREE.FogExp2(fogColor, 0.006);
const camera = new THREE.PerspectiveCamera(
  42,
  innerWidth / innerHeight,
  0.1,
  10000,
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
const transformControls = new TransformControls(camera, renderer.domElement);
transformControls.setSize(0.9);
scene.add(transformControls);
transformControls.enabled = false;
transformControls.visible = false;
const ikTargetProxy = new THREE.Object3D();
ikTargetProxy.name = "IK Target";
const ikTargetMarker = new THREE.Mesh(
  new THREE.SphereGeometry(0.075, 14, 10),
  new THREE.MeshBasicMaterial({
    color: 0x54e0bd,
    depthTest: false,
    transparent: true,
    opacity: 0.95,
  }),
);
ikTargetMarker.renderOrder = 1001;
ikTargetProxy.add(ikTargetMarker);
ikTargetProxy.visible = false;
scene.add(ikTargetProxy);
const ikTransformControls = new TransformControls(camera, renderer.domElement);
ikTransformControls.setMode("translate");
ikTransformControls.setSpace("world");
ikTransformControls.setSize(1.1);
ikTransformControls.enabled = false;
ikTransformControls.visible = false;
scene.add(ikTransformControls);
let ikGizmoRequested = false;
let selectedSceneObject = null;
let selectedSceneKind = null;
let selectionHelper = null;
let placementPending = null;
let surfaceAlignmentPending = null;
let directorMode = false;
let simulationTrackingMode = "freeOrbit";
let transformDragging = false;
const sceneRaycaster = new THREE.Raycaster();
const scenePointer = new THREE.Vector2();
controls.enableDamping = true;
controls.dampingFactor = 0.075;
controls.minDistance = 1.8;
controls.maxDistance = Infinity;
controls.minPolarAngle = 0.01;
controls.maxPolarAngle = Math.PI / 2 - 0.05;
camera.far = 10000;
camera.updateProjectionMatrix();
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bokehPass = new BokehPass(scene, camera, {
  focus: 10,
  aperture: 0.0002,
  maxblur: 0.01,
});
composer.addPass(bokehPass);
composer.addPass(new OutputPass());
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
  trackingMode = "freeOrbit",
  joystickInput = new THREE.Vector2(),
  cameraShake = false,
  slowMotion = false,
  currentPreset = "wide",
  baseCameraRoll = 0;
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
  if (!backgroundPlate && scene.background?.isColor) {
    scene.background.setHex(p.bg);
    fogColor.setHex(p.bg);
  }
  hemi.color.setHex(p.sky);
  hemi.groundColor.setHex(p.ground);
  hemi.intensity = p.hemi;
  key.color.setHex(p.sunColor);
  key.intensity = p.sun;
  renderer.toneMappingExposure = p.exposure;
  updateFog();
}
function updateFog() {
  scene.fog = new THREE.FogExp2(
    fogColor,
    0.006 + (Math.max(0, Math.min(100, fogAmount)) / 100) * 0.014,
  );
}
function sampleBackgroundFogColor(texture) {
  try {
    const image = texture.image,
      w = image.naturalWidth || image.width,
      h = image.naturalHeight || image.height;
    if (!w || !h) return;
    const sample = document.createElement("canvas");
    sample.width = 32;
    sample.height = 16;
    const ctx = sample.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(image, 0, 0, 32, 16);
    const pixels = ctx.getImageData(0, 0, 32, 16).data;
    let r = 0,
      g = 0,
      b = 0,
      n = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i + 3] < 8) continue;
      r += pixels[i];
      g += pixels[i + 1];
      b += pixels[i + 2];
      n++;
    }
    if (!n) return;
    fogColor
      .setRGB(r / n / 255, g / n / 255, b / n / 255)
      .convertSRGBToLinear();
    updateFog();
  } catch (error) {
    console.warn("Could not sample background image for fog color:", error);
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

// Fixed reusable pool: at most three simultaneous bursts / 288 particles.
const VFX_COUNT = 96,
  VFX_POOL_SIZE = 3;
const VFX = {
  sparks: {
    color: new THREE.Color(0xffb34d),
    size: 0.16,
    opacity: 1,
    life: [0.42, 0.82],
    gravity: 9.8,
    blend: THREE.AdditiveBlending,
  },
  smoke: {
    color: new THREE.Color(0x9aa6b4),
    size: 0.42,
    opacity: 0.42,
    life: [1.7, 2.5],
    gravity: -0.12,
    blend: THREE.NormalBlending,
  },
  dust: {
    color: new THREE.Color(0xc4a47b),
    size: 0.24,
    opacity: 0.72,
    life: [0.62, 1.15],
    gravity: 1.2,
    blend: THREE.NormalBlending,
  },
};
function createVFXPool() {
  return Array.from({ length: VFX_POOL_SIZE }, () => {
    const positions = new Float32Array(VFX_COUNT * 3),
      colors = new Float32Array(VFX_COUNT * 3);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    const material = new THREE.PointsMaterial({
      size: 0.2,
      vertexColors: true,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      sizeAttenuation: true,
      blending: THREE.AdditiveBlending,
    });
    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    points.visible = false;
    scene.add(points);
    return {
      points,
      positions,
      colors,
      velocity: new Float32Array(VFX_COUNT * 3),
      age: new Float32Array(VFX_COUNT),
      life: new Float32Array(VFX_COUNT),
      type: "sparks",
      active: false,
    };
  });
}
const vfxPool = createVFXPool();
let vfxCursor = 0;
function spawnVFX(type, actorId = selected) {
  if (directorMode) return false;
  const style = VFX[type],
    actor = actors.get(actorId) || actors.get(selected);
  if (!style || !actor) return false;
  const burst = vfxPool[vfxCursor++ % VFX_POOL_SIZE];
  burst.type = type;
  burst.active = true;
  burst.points.visible = true;
  burst.points.position.copy(actor.model.position);
  Object.assign(burst.points.material, {
    size: style.size,
    opacity: style.opacity,
    blending: style.blend,
  });
  burst.points.material.needsUpdate = true;
  for (let i = 0; i < VFX_COUNT; i++) {
    const j = i * 3,
      angle = Math.random() * Math.PI * 2;
    burst.age[i] = 0;
    burst.life[i] =
      style.life[0] + Math.random() * (style.life[1] - style.life[0]);
    burst.positions[j] = 0;
    burst.positions[j + 1] =
      type === "dust" ? 0.06 : 0.65 + Math.random() * 0.8;
    burst.positions[j + 2] = 0;
    const speed =
      type === "sparks"
        ? 2.5 + Math.random() * 6.5
        : type === "smoke"
          ? 0.18 + Math.random() * 0.55
          : 0.8 + Math.random() * 2.3;
    burst.velocity[j] = Math.cos(angle) * speed;
    burst.velocity[j + 1] =
      type === "sparks"
        ? 1.2 + Math.random() * 5.5
        : type === "smoke"
          ? 0.35 + Math.random() * 0.75
          : 0.25 + Math.random();
    burst.velocity[j + 2] = Math.sin(angle) * speed;
    burst.colors[j] = style.color.r;
    burst.colors[j + 1] = style.color.g;
    burst.colors[j + 2] = style.color.b;
  }
  burst.points.geometry.attributes.position.needsUpdate = true;
  burst.points.geometry.attributes.color.needsUpdate = true;
  burst.points.geometry.computeBoundingSphere();
  return true;
}
function updateVFX(dt) {
  for (const burst of vfxPool) {
    if (!burst.active) continue;
    const style = VFX[burst.type];
    let alive = false;
    for (let i = 0; i < VFX_COUNT; i++) {
      const age = (burst.age[i] += dt),
        j = i * 3;
      if (age >= burst.life[i]) {
        burst.positions[j + 1] = -1000;
        burst.colors[j] = burst.colors[j + 1] = burst.colors[j + 2] = 0;
        continue;
      }
      alive = true;
      const fade = 1 - age / burst.life[i];
      burst.velocity[j + 1] -= style.gravity * dt;
      burst.positions[j] += burst.velocity[j] * dt;
      burst.positions[j + 1] += burst.velocity[j + 1] * dt;
      burst.positions[j + 2] += burst.velocity[j + 2] * dt;
      if (burst.type !== "sparks") {
        const drag = Math.max(
          0,
          1 - dt * (burst.type === "smoke" ? 0.28 : 1.1),
        );
        burst.velocity[j] *= drag;
        burst.velocity[j + 2] *= drag;
      }
      burst.colors[j] = style.color.r * fade;
      burst.colors[j + 1] = style.color.g * fade;
      burst.colors[j + 2] = style.color.b * fade;
    }
    burst.points.geometry.attributes.position.needsUpdate = true;
    burst.points.geometry.attributes.color.needsUpdate = true;
    if (!alive) {
      burst.active = false;
      burst.points.visible = false;
    }
  }
}

const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(10000, 10000),
  new THREE.MeshStandardMaterial({ color: 0x182333, roughness: 0.92 }),
);
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);
const groundRaycaster = new THREE.Raycaster();
const groundRayOrigin = new THREE.Vector3();
const groundRayDown = new THREE.Vector3(0, -1, 0);
const grid = new THREE.GridHelper(10000, 1000, 0x35506b, 0x26384c);
grid.position.y = 0.012;
grid.material.transparent = true;
grid.material.opacity = 0.24;
scene.add(grid);
let environmentRoot = null,
  environmentMeshes = [],
  physicsSystem = null,
  physicsEnabled = false,
  physicsInitPromise = null,
  environmentBaseCenter = new THREE.Vector3(),
  environmentBaseMinY = 0,
  environmentMaxY = 0;
let skyboxTexture = null,
  floorTexture = null;
function stageGroundHits(raycaster) {
  return environmentRoot
    ? raycaster.intersectObjects(environmentMeshes, true)
    : raycaster.intersectObject(floor, false);
}

async function ensurePhysicsSystem() {
  if (!physicsInitPromise) {
    physicsInitPromise = import("./physics-engine.js").then(
      ({ createPhysicsSystem }) => createPhysicsSystem(),
    );
  }
  try {
    physicsSystem = await physicsInitPromise;
    physicsSystem.setEnabled(physicsEnabled);
    return physicsSystem;
  } catch (error) {
    physicsInitPromise = null;
    throw error;
  }
}
function selectedPhysicsProp() {
  return selectedSceneKind === "Prop"
    ? importedProps.find((prop) => prop.model === selectedSceneObject) || null
    : null;
}
function registerPhysicsProp(prop) {
  if (!prop || !physicsSystem || !physicsEnabled) return null;
  prop.onPhysicsSleep = () => void persistPhysicsSettings(prop);
  return physicsSystem.addProp(prop, prop.physics || {});
}
function registerPhysicsActor(actor) {
  if (!actor?.def?.id || !physicsSystem || !physicsEnabled) return false;
  const bounds = refreshActorCollision(actor) || ensureActorCollision(actor);
  return physicsSystem.addActorProxy(actor.def.id, bounds);
}
function updatePhysicsActorProxies() {
  if (!physicsEnabled || !physicsSystem) return;
  for (const actor of actors.values()) {
    const bounds = actor.collisionLocalBox?.clone().translate(actor.model.position)
      || refreshActorCollision(actor);
    if (!physicsSystem.updateActorProxy(actor.def.id, bounds))
      registerPhysicsActor(actor);
  }
}
const interactionRuntimeState = new Map();
const interactionPositionScratch = new THREE.Vector3();
const interactionRotationScratch = new THREE.Quaternion();
function updateSceneInteractions(time) {
  if (!physicsEnabled || !physicsSystem || !Array.isArray(shot?.interactionEvents)) return;
  const desired = resolveInteractionStates(shot.interactionEvents, time);
  for (const prop of importedProps) {
    if (!prop?.id || !physicsSystem.bodies.has(prop.id)) continue;
    const requested = desired.get(prop.id) || null;
    const previous = interactionRuntimeState.get(prop.id) || null;
    let state = requested;
    if (requested?.status === "held") {
      const actor = actors.get(requested.ownerActorId);
      const hand = actor?.smartAnchors?.[requested.anchor];
      if (!hand) {
        if (previous?.status === "held") physicsSystem.releaseProp(prop.id);
        interactionRuntimeState.set(prop.id, { status: "unavailable", eventId: requested.eventId, reason: "missing-hand-anchor" });
        continue;
      }
      hand.updateWorldMatrix(true, false);
      hand.getWorldPosition(interactionPositionScratch);
      hand.getWorldQuaternion(interactionRotationScratch);
      const acquisitionNeeded = previous?.status !== "held" ||
        previous.ownerActorId !== requested.ownerActorId;
      if (acquisitionNeeded && (requested.action === "pickup" || requested.action === "handoff")) {
        const contactActorId = requested.action === "handoff"
          ? requested.ownerActorId
          : requested.sourceActorId;
        const propBounds = ensurePropCollision(prop, true);
        const handDistance = propBounds?.isEmpty() ? Infinity : propBounds.distanceToPoint(interactionPositionScratch);
        const gate = evaluateInteractionContact({
          action: requested.action,
          actorId: requested.sourceActorId,
          receiverActorId: requested.ownerActorId,
          touchingActorIds: [contactActorId].filter((id) => physicsSystem.isActorTouchingProp(id, prop.id)),
          handDistance,
          maxReach: 0.85,
        });
        if (!gate.allowed) {
          // A failed handoff leaves the prop attached to its current owner;
          // a failed pickup remains blocked until contact and reach are valid.
          if (requested.action === "handoff" && previous?.status === "held") {
            const owner = actors.get(previous.ownerActorId);
            const ownerHand = owner?.smartAnchors?.[previous.anchor];
            if (ownerHand) {
              ownerHand.updateWorldMatrix(true, false);
              ownerHand.getWorldPosition(interactionPositionScratch);
              ownerHand.getWorldQuaternion(interactionRotationScratch);
              physicsSystem.attachProp(prop.id, interactionPositionScratch, interactionRotationScratch);
              interactionRuntimeState.set(prop.id, { ...previous, blockedBy: gate.reason, eventId: requested.eventId });
              continue;
            }
          }
          interactionRuntimeState.set(prop.id, { status: "blocked", eventId: requested.eventId, reason: gate.reason });
          continue;
        }
      }
      const attached = physicsSystem.attachProp(
        prop.id,
        interactionPositionScratch,
        interactionRotationScratch,
      );
      interactionRuntimeState.set(prop.id, attached
        ? { status: "held", ownerActorId: requested.ownerActorId, anchor: requested.anchor, eventId: requested.eventId }
        : { status: "unavailable", eventId: requested.eventId, reason: "physics-attachment-failed" });
      continue;
    }
    if (previous?.status === "held") {
      physicsSystem.releaseProp(prop.id, state?.releaseVelocity || { x: 0, y: 0, z: 0 });
    } else if (!state && previous?.status === "released") {
      physicsSystem.resetProp(prop.id);
    } else if (state?.status === "released" && previous?.eventId !== state.eventId) {
      physicsSystem.resetProp(prop.id);
      physicsSystem.releaseProp(prop.id, state.releaseVelocity || { x: 0, y: 0, z: 0 });
    }
    interactionRuntimeState.set(prop.id, state
      ? { status: state.status, eventId: state.eventId }
      : null);
  }
}
function evaluatePhysicsReplayFrame(time) {
  applyTime(time, true);
  applyPropAnimationTracks(time);
  applyAssetAnimationTracks(time);
  for (const actor of actors.values()) {
    restoreActorRestPose(actor);
    actor.mixer.update(0);
    applyActorPoseOffsets(actor);
    applyManualIKTargets(actor);
  }
  for (const prop of importedProps) prop.mixer?.update(0);
  updatePhysicsActorProxies();
  updateSceneInteractions(time);
}

function reconstructPhysicsAtTime(targetTime) {
  if (!physicsEnabled || !physicsSystem) return false;
  const stepCount = getPhysicsReplayStepCount(targetTime);
  physicsSystem.resetAllProps();
  interactionRuntimeState.clear();
  evaluatePhysicsReplayFrame(0);
  for (let step = 1; step <= stepCount; step++) {
    const time = step / 60;
    evaluatePhysicsReplayFrame(time);
    if (!physicsSystem.advanceFixedSteps(1))
      throw new Error("Rapier fixed-step replay could not advance.");
    updateSceneInteractions(time);
  }
  evaluatePhysicsReplayFrame(stepCount / 60);
  return true;
}

function syncPhysicsInspector() {
  const prop = selectedPhysicsProp();
  const fields = {
    "physics-body-type": prop?.physics?.type || "dynamic",
    "physics-mass": prop?.physics?.mass ?? 1,
    "physics-friction": prop?.physics?.friction ?? 0.7,
    "physics-restitution": prop?.physics?.restitution ?? 0.05,
  };
  for (const [id, value] of Object.entries(fields)) {
    const input = document.querySelector("#" + id);
    if (!input) continue;
    input.value = String(value);
    input.disabled = !prop || !physicsEnabled;
  }
  const reset = document.querySelector("#physics-reset-selected");
  if (reset) reset.disabled = !prop || !physicsEnabled;
  const drop = document.querySelector("#physics-drop-selected");
  if (drop)
    drop.disabled = !prop || !physicsEnabled || prop.physics?.type === "fixed";
  const statusLabel = document.querySelector("#physics-status");
  if (statusLabel) {
    statusLabel.textContent = !physicsEnabled
      ? "Physics is off. Enable it to simulate props."
      : prop
        ? "Editing physics for " +
          prop.name +
          ". Attached props and background planes are excluded."
        : "Physics is on. Select a prop to edit its physical properties.";
  }
}
async function setPhysicsEnabled(enabled) {
  const toggle = document.querySelector("#physics-enabled");
  if (toggle) toggle.disabled = true;
  try {
    if (enabled) {
      const system = await ensurePhysicsSystem();
      const gravityInput = document.querySelector("#physics-gravity");
      const gravityValue = Number(gravityInput?.value);
      system.setGravity(Number.isFinite(gravityValue) ? gravityValue : 9.81);
      system.setEnvironment(environmentMeshes, !!environmentRoot);
      physicsEnabled = true;
      for (const prop of importedProps) registerPhysicsProp(prop);
      for (const actor of actors.values()) registerPhysicsActor(actor);
      system.setEnabled(true);
      status.textContent = "Physics simulation enabled";
    } else {
      physicsEnabled = false;
      physicsSystem?.setEnabled(false);
      for (const prop of importedProps) void persistPhysicsSettings(prop);
      status.textContent = "Physics simulation paused";
    }
  } catch (error) {
    physicsEnabled = false;
    if (toggle) toggle.checked = false;
    showToast("Physics could not initialize: " + error.message);
    console.error(error);
  } finally {
    if (toggle) toggle.disabled = false;
    syncPhysicsInspector();
  }
}
function updateSelectedPhysicsSettings() {
  const prop = selectedPhysicsProp();
  if (!prop || !physicsSystem || !physicsEnabled) return;
  prop.physics = {
    type: document.querySelector("#physics-body-type").value,
    mass: THREE.MathUtils.clamp(
      Number(document.querySelector("#physics-mass").value) || 1,
      0.1,
      10000,
    ),
    friction: THREE.MathUtils.clamp(
      Number(document.querySelector("#physics-friction").value) || 0,
      0,
      2,
    ),
    restitution: THREE.MathUtils.clamp(
      Number(document.querySelector("#physics-restitution").value) || 0,
      0,
      1,
    ),
  };
  physicsSystem.updateSettings(prop.id, prop.physics);
  void persistPhysicsSettings(prop);
}
async function persistPhysicsSettings(prop) {
  try {
    const records = await getAssetRecords();
    const record = records.find((item) => item.id === prop.id);
    if (!record) return;
    await putAssetRecord({
      ...record,
      physics: prop.physics,
      transform: {
        position: prop.model.position.toArray(),
        rotation: [
          prop.model.rotation.x,
          prop.model.rotation.y,
          prop.model.rotation.z,
        ],
        scale: prop.model.scale.toArray(),
      },
      updatedAt: Date.now(),
    });
  } catch (error) {
    showToast("Physics settings could not be saved: " + error.message);
  }
}

function applyEnvironmentScale(value) {
  if (!environmentRoot) return;
  const scale = THREE.MathUtils.clamp(Number(value) || 1, 0.05, 5);
  environmentRoot.scale.setScalar(scale);
  environmentRoot.position.set(
    -environmentBaseCenter.x * scale,
    -environmentBaseMinY * scale,
    -environmentBaseCenter.z * scale,
  );
  environmentRoot.updateWorldMatrix(true, true);
  environmentMaxY = new THREE.Box3().setFromObject(environmentRoot).max.y;
  const out = document.querySelector("#environment-scale-value");
  if (out) out.textContent = scale.toFixed(2) + "×";
}
async function importEnvironment(file, packageManifest = null) {
  if (!file || !/\.glb$/i.test(file.name)) { showToast("Choose a .glb environment file."); return false; }
  try {
    const gltf = await new GLTFLoader().parseAsync(await file.arrayBuffer(), "");
    const content = gltf.scene;
    content.updateWorldMatrix(true, true);
    const bounds = new THREE.Box3().setFromObject(content);
    if (bounds.isEmpty()) throw Error("The GLB contains no renderable geometry.");
    const nextRoot = new THREE.Group();
    nextRoot.name = packageManifest?.name || "Imported 3D Environment";
    nextRoot.add(content);
    const nextMeshes = [];
    nextRoot.traverse((node) => { if (node.isMesh) { node.castShadow = true; node.receiveShadow = true; nextMeshes.push(node); } });
    if (!nextMeshes.length) throw Error("The GLB contains no meshes.");
    if (packageManifest) {
      const metadata = cloneEnvironmentMetadata(packageManifest);
      nextRoot.userData.filmEnvironment = metadata;
      const routeGroup = new THREE.Group(); routeGroup.name = "Environment Routes"; routeGroup.userData.editorHelper = true;
      for (const route of metadata.routes) {
        const points = route.points.map(point => new THREE.Vector3(point.x, point.y, point.z));
        const geometry = new THREE.BufferGeometry().setFromPoints(points);
        const line = new THREE.Line(geometry, new THREE.LineDashedMaterial({ color: route.purpose === "vehicle" ? 0x55d6be : 0xf2c66d, dashSize: 2, gapSize: 1 }));
        line.name = "Route · " + route.name; line.computeLineDistances(); line.userData.environmentRouteId = route.id; routeGroup.add(line);
      }
      nextRoot.add(routeGroup);
      const markerGroup = new THREE.Group(); markerGroup.name = "Camera Markers"; markerGroup.userData.editorHelper = true;
      for (const marker of metadata.cameraMarkers) {
        const node = new THREE.Group(); node.name = "Camera · " + marker.name;
        node.position.set(marker.position.x, marker.position.y, marker.position.z);
        node.quaternion.set(marker.rotation.x, marker.rotation.y, marker.rotation.z, marker.rotation.w);
        node.userData.environmentCameraMarker = { ...marker };
        const axes = new THREE.AxesHelper(1.25); axes.name = "Camera marker orientation"; node.add(axes); markerGroup.add(node);
      }
      nextRoot.add(markerGroup);
    }
    if (environmentRoot) { scene.remove(environmentRoot); disposeObjectResources(environmentRoot); }
    environmentRoot = nextRoot; environmentMeshes = nextMeshes;
    environmentBaseCenter.copy(bounds.getCenter(new THREE.Vector3())); environmentBaseMinY = bounds.min.y;
    scene.add(environmentRoot);
    if (floorTexture) { floor.material.map = null; floorTexture.dispose(); floorTexture = null; floor.material.needsUpdate = true; }
    floor.visible = false; grid.visible = false;
    applyEnvironmentScale(document.querySelector("#environment-scale")?.value || 1);
    if (physicsSystem && physicsEnabled) physicsSystem.setEnvironment(environmentMeshes, true);
    document.querySelector("#floor-texture-controls").hidden = true;
    status.textContent = (packageManifest ? "Production stage loaded · " : "3D environment loaded · ") + file.name;
    try {
      syncSceneEventControls();
      syncSmartTrackingControls(readSceneDraft());
    } catch (error) {
      console.warn("Environment directing controls could not refresh:", error);
    }
    if (packageManifest) window.dispatchEvent(new CustomEvent("film-sandbox-environment-imported", { detail: cloneEnvironmentMetadata(packageManifest) }));
    return true;
  } catch (error) { showToast("Environment import failed: " + error.message); console.error(error); return false; }
}

async function importEnvironmentPackage(manifestFile, geometryFile) {
  try {
    const { manifest, geometryFile: matchedGeometry } = await readEnvironmentPackage(manifestFile, geometryFile);
    const imported = await importEnvironment(matchedGeometry, manifest);
    if (imported) showToast("Imported production stage: " + manifest.name + " · " + manifest.routes.length + " routes · " + manifest.cameraMarkers.length + " camera markers.");
  } catch (error) { showToast("Environment package import failed: " + error.message); }
}
function importSkybox(file) {
  if (!file?.type.startsWith("image/"))
    return showToast("Choose a valid 360° image.");
  const url = URL.createObjectURL(file);
  new THREE.TextureLoader().load(
    url,
    (texture) => {
      texture.mapping = THREE.EquirectangularReflectionMapping;
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.needsUpdate = true;
      if (skyboxTexture) skyboxTexture.dispose();
      if (backgroundPlate) {
        backgroundPlate.dispose();
        backgroundPlate = null;
      }
      skyboxTexture = texture;
      scene.background = texture;
      scene.environment = texture;
      sampleBackgroundFogColor(texture);
      URL.revokeObjectURL(url);
      status.textContent = "360° skybox applied · " + file.name;
    },
    undefined,
    (error) => {
      URL.revokeObjectURL(url);
      showToast("Skybox failed to load.");
      console.error(error);
    },
  );
}
function importFloorTexture(file) {
  if (environmentRoot)
    return showToast(
      "Custom floor textures are available only on the default stage.",
    );
  if (!file?.type.startsWith("image/"))
    return showToast("Choose a valid floor image.");
  const url = URL.createObjectURL(file);
  new THREE.TextureLoader().load(
    url,
    (texture) => {
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
      const n = Number(document.querySelector("#floor-tiling")?.value || 4);
      texture.repeat.set(n, n);
      if (floorTexture) floorTexture.dispose();
      floorTexture = texture;
      floor.material.map = texture;
      floor.material.color.set(0xffffff);
      floor.material.needsUpdate = true;
      URL.revokeObjectURL(url);
      status.textContent = "Floor texture applied · " + file.name;
    },
    undefined,
    (error) => {
      URL.revokeObjectURL(url);
      showToast("Floor texture failed to load.");
      console.error(error);
    },
  );
}
function applyFloorSurface(value) {
  const n = THREE.MathUtils.clamp(Number(value) || 0, 0, 100);
  floor.material.roughness = 1 - n / 100;
  floor.material.metalness = (n / 100) * 0.65;
  floor.material.needsUpdate = true;
  const out = document.querySelector("#floor-surface-value");
  if (out) out.textContent = n + "%";
}
function snapObjectToSurface(
  model,
  point,
  normal = null,
  alignToSurface = false,
) {
  if (!model || !point?.isVector3) return false;
  if (alignToSurface && normal?.isVector3 && normal.lengthSq() > 0.5) {
    const up = new THREE.Vector3(0, 1, 0);
    model.quaternion.setFromUnitVectors(up, normal.clone().normalize());
  }
  model.position.copy(point);
  model.updateWorldMatrix(true, true);
  const bounds = new THREE.Box3().setFromObject(model);
  if (bounds.isEmpty()) return false;
  const surfaceNormal =
    alignToSurface && normal?.isVector3
      ? normal.clone().normalize()
      : new THREE.Vector3(0, 1, 0);
  const center = bounds.getCenter(new THREE.Vector3());
  const half = bounds.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  const support =
    half.x * Math.abs(surfaceNormal.x) +
    half.y * Math.abs(surfaceNormal.y) +
    half.z * Math.abs(surfaceNormal.z);
  const lowestProjection = center.dot(surfaceNormal) - support;
  model.position.addScaledVector(
    surfaceNormal,
    point.dot(surfaceNormal) - lowestProjection,
  );
  model.updateWorldMatrix(true, true);
  return true;
}
function alignCharacterToSurface(actor, point, normal) {
  if (!actor?.model || !point?.isVector3 || !normal?.isVector3) return false;
  const model = actor.model;
  const unitNormal = normal.clone().normalize();
  if (unitNormal.lengthSq() < 0.5) return false;
  // Preserve the actor's current heading while projecting it onto the new surface.
  const forward = new THREE.Vector3(0, 0, 1).applyQuaternion(model.quaternion);
  forward.addScaledVector(unitNormal, -forward.dot(unitNormal));
  if (forward.lengthSq() < 1e-6) {
    forward.set(0, 0, 1);
    forward.addScaledVector(unitNormal, -forward.dot(unitNormal));
  }
  forward.normalize();
  const right = new THREE.Vector3()
    .crossVectors(unitNormal, forward)
    .normalize();
  forward.crossVectors(right, unitNormal).normalize();
  const basis = new THREE.Matrix4().makeBasis(right, unitNormal, forward);
  model.quaternion.setFromRotationMatrix(basis);
  if (!snapObjectToSurface(model, point, unitNormal, false)) return false;
  // Re-seat along the surface normal using the oriented character bounds.
  model.updateWorldMatrix(true, true);
  const bounds = new THREE.Box3().setFromObject(model);
  if (bounds.isEmpty()) return false;
  const center = bounds.getCenter(new THREE.Vector3());
  const half = bounds.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  const support =
    half.x * Math.abs(unitNormal.x) +
    half.y * Math.abs(unitNormal.y) +
    half.z * Math.abs(unitNormal.z);
  const lowest = center.dot(unitNormal) - support;
  model.position.addScaledVector(unitNormal, point.dot(unitNormal) - lowest);
  model.updateWorldMatrix(true, true);
  actor.def.spawn = { pos: model.position.toArray(), rotY: model.rotation.y };
  actor.def.surfaceAlignment = {
    normal: unitNormal.toArray(),
    point: point.toArray(),
  };
  actor.def.transform = (actor.def.transform || []).map((key) => ({
    ...key,
    pos: model.position.toArray(),
  }));
  refreshActorCollision(actor);
  persistActorTransform(actor);
  syncTransformInspector();
  return true;
}
function importBackgroundPlane(file) {
  if (!file?.type.startsWith("image/"))
    return showToast("Choose a valid background image.");
  const url = URL.createObjectURL(file);
  new THREE.TextureLoader().load(
    url,
    (texture) => {
      texture.colorSpace = THREE.SRGBColorSpace;
      const plane = new THREE.Mesh(
        new THREE.PlaneGeometry(240, 135),
        new THREE.MeshBasicMaterial({
          map: texture,
          side: THREE.DoubleSide,
          toneMapped: false,
        }),
      );
      plane.name = "Matte Painting · " + file.name;
      plane.position.set(0, 32, -100);
      plane.userData.isBackgroundPlane = true;
      scene.add(plane);
      const backgroundProp = {
        id: "background-plane-" + Date.now(),
        name: "Background · " + file.name,
        model: plane,
        kind: "native",
        attachment: { backgroundPlane: true },
        collisionBox: new THREE.Box3(),
      };
      importedProps.push(backgroundProp);
      importedPropById.set(backgroundProp.id, backgroundProp);
      renderWorldProps();
      if (!directorMode) setDirectorMode(true);
      setSelectedSceneObject(plane, "Prop");
      URL.revokeObjectURL(url);
      status.textContent = "2.5D background plane added";
    },
    undefined,
    (error) => {
      URL.revokeObjectURL(url);
      showToast("Background image failed to load.");
      console.error(error);
    },
  );
}
const flash = new THREE.PointLight(0xffffff, 0, 9);
flash.position.set(0, 3, 0);
scene.add(flash);
const audio = new (window.AudioContext || window.webkitAudioContext)(),
  audioOut = audio.createMediaStreamDestination(),
  noiseBuffer = audio.createBuffer(1, audio.sampleRate, audio.sampleRate),
  noiseSource = audio.createBufferSource(),
  noiseGain = audio.createGain();
const audioTimeline = createAudioTimelineController(audio, audioOut);
const audioAssets = new Map();
const decodedAudioBuffers = new Map();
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
  timelineEditor = null,
  actors = new Map(),
  importedProps = [],
  importedPropById = new Map(),
  backgroundPlate = null,
  locatorPing = null,
  nextImportedActor = 1,
  autoForward = false,
  movementSpeed = 2,
  lensFov = 43,
  cinematicBlur = false,
  animationCategory = "locomotion",
  animationTargetKey = "",
  animationSourceAsset = null,
  playhead = 0,
  playing = false,
  lastFrame = performance.now(),
  selected = "hero1",
  cameraOverride = null,
  actorOverrides = new Map(),
  fired = new Set(),
  flashUntil = 0,
  recordFromZero = true,
  manualRecordingActive = false,
  manualRecordingStarting = false,
  manualPerformancePlayback = false,
  manualPerformanceFrames = [],
  manualElapsed = 0,
  manualSampleAccumulator = 0,
  cameraFovOverride = null,
  scriptedShake = null,
  activeCameraShotKey = null,
  lastDialogueCoverageCueId = null;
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
async function decodeAudioAsset(asset) {
  if (!asset?.blob) return null;
  if (decodedAudioBuffers.has(asset.id)) return audioAssets.get(asset.id) || asset;
  const bytes = await asset.blob.arrayBuffer();
  const buffer = await audio.decodeAudioData(bytes.slice(0));
  if (!Number.isFinite(buffer.duration) || buffer.duration <= 0 || buffer.duration > 300)
    throw new Error("Audio duration must be 5 minutes or less for reliable mobile playback.");
  const ready = { ...asset, duration: buffer.duration, waveform: buildWaveformPeaks(buffer) };
  audioAssets.set(asset.id, ready);
  decodedAudioBuffers.set(asset.id, buffer);
  audioTimeline.setBuffer(asset.id, buffer);
  await saveAudioAsset(ready);
  return ready;
}
async function loadSavedAudioAssets() {
  try {
    const records = await listAudioAssets();
    for (const asset of records) audioAssets.set(asset.id, asset);
    const referenced = new Set((shot?.audioClips || []).map((clip) => clip.assetId));
    for (const id of referenced) {
      const asset = audioAssets.get(id);
      if (!asset) continue;
      try { await decodeAudioAsset(asset); }
      catch (error) { console.warn("Referenced audio asset could not be decoded:", asset.name, error); }
    }
    renderAudioAssetSelect();
  } catch (error) {
    showToast("Local audio storage is unavailable: " + error.message);
  }
}
function renderAudioAssetSelect() {
  const select = document.querySelector("#audio-asset-select");
  if (!select) return;
  const previous = select.value;
  select.replaceChildren();
  const empty = document.createElement("option");
  empty.value = "";
  empty.textContent = audioAssets.size ? "Choose audio media" : "Import audio first";
  select.append(empty);
  for (const asset of audioAssets.values()) {
    const option = document.createElement("option");
    option.value = asset.id;
    option.textContent = asset.name + (Number.isFinite(asset.duration) ? " · " + asset.duration.toFixed(1) + "s" : " · not decoded");
    select.append(option);
  }
  if ([...audioAssets.keys()].includes(previous)) select.value = previous;
}
async function importAudioMedia(file) {
  if (!file) return;
  if (file.type && !file.type.startsWith("audio/")) throw new Error("Choose a supported audio file.");
  if (file.size > 20 * 1024 * 1024) throw new Error("Audio files must be 20 MB or smaller.");
  await audio.resume();
  const id = globalThis.crypto?.randomUUID?.() || "audio-asset-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
  const asset = { id, name: file.name, type: file.type, size: file.size, blob: file, createdAt: Date.now() };
  await saveAudioAsset(asset);
  await decodeAudioAsset(asset);
  renderAudioAssetSelect();
  document.querySelector("#audio-asset-select").value = id;
  status.textContent = "Audio imported locally · " + file.name;
}
function renderAudioClipSelect() {
  const select = document.querySelector("#audio-clip-select");
  if (!select) return;
  const previous = select.value;
  select.replaceChildren();
  const empty = document.createElement("option");
  empty.value = "";
  empty.textContent = shot?.audioClips?.length ? "Choose timeline clip" : "No audio clips yet";
  select.append(empty);
  for (const clip of shot?.audioClips || []) {
    const option = document.createElement("option");
    option.value = clip.timelineId;
    const missing = !audioAssets.has(clip.assetId);
    option.textContent = (clip.label || "Audio clip") + (missing ? " · MISSING MEDIA" : "") + " · " + Number(clip.start).toFixed(2) + "s";
    select.append(option);
  }
  if ((shot?.audioClips || []).some((clip) => clip.timelineId === previous)) select.value = previous;
  syncAudioClipFields();
}
function syncAudioClipFields() {
  const id = document.querySelector("#audio-clip-select")?.value;
  const clip = shot?.audioClips?.find((item) => item.timelineId === id);
  const loop = document.querySelector("#audio-clip-loop");
  if (loop) { loop.disabled = !clip; loop.checked = !!clip?.loop; }
  for (const [field, key] of [["gain","gain"],["speed","speed"],["fade-in","fadeIn"],["fade-out","fadeOut"]]) {
    const input = document.querySelector("#audio-clip-" + field);
    if (!input) continue;
    input.disabled = !clip;
    if (clip) input.value = String(clip[key] ?? (key === "gain" || key === "speed" ? 1 : 0));
  }
}
function updateAudioClipLoop(enabled) {
  const id = document.querySelector("#audio-clip-select")?.value;
  const clip = shot?.audioClips?.find((item) => item.timelineId === id);
  if (!clip) return;
  clip.loop = !!enabled;
  writeSceneDraft(shot);
  timelineEditor?.render();
  audioTimeline.sync(shot, playhead, playing, updateMixerTimeScales(), true);
}
function updateAudioClipField(key, rawValue) {
  const id = document.querySelector("#audio-clip-select")?.value;
  const clip = shot?.audioClips?.find((item) => item.timelineId === id);
  if (!clip) return;
  const value = Number(rawValue);
  if (!Number.isFinite(value)) return;
  const limits = { gain: [0, 2], speed: [0.25, 4], fadeIn: [0, clip.end - clip.start], fadeOut: [0, clip.end - clip.start] };
  clip[key] = Math.max(limits[key][0], Math.min(limits[key][1], value));
  writeSceneDraft(shot);
  timelineEditor?.render();
  audioTimeline.sync(shot, playhead, playing, updateMixerTimeScales(), true);
}
async function relinkAudioClip() {
  const clipId = document.querySelector("#audio-clip-select")?.value;
  const assetId = document.querySelector("#audio-asset-select")?.value;
  const clip = shot?.audioClips?.find((item) => item.timelineId === clipId);
  let asset = audioAssets.get(assetId);
  if (!clip || !asset) {
    showToast("Choose a timeline clip and an imported audio asset to relink.");
    return;
  }
  asset = await decodeAudioAsset(asset);
  if (!asset || asset.duration <= 0.05) {
    showToast("The selected audio file is too short to relink.");
    return;
  }
  clip.assetId = asset.id;
  clip.label = asset.name;
  clip.waveform = asset.waveform;
  clip.sourceStart = Math.min(Math.max(0, Number(clip.sourceStart) || 0), Math.max(0, asset.duration - 0.05));
  const existingOut = Number(clip.sourceEnd);
  clip.sourceEnd = Number.isFinite(existingOut) && existingOut > clip.sourceStart
    ? Math.min(existingOut, asset.duration)
    : asset.duration;
  if (clip.sourceEnd <= clip.sourceStart) clip.sourceEnd = asset.duration;
  writeSceneDraft(shot);
  timelineEditor?.render();
  renderAudioClipSelect();
  audioTimeline.sync(shot, playhead, playing, updateMixerTimeScales(), true);
  status.textContent = "Audio media relinked · " + asset.name;
}
async function addAudioClipFromAsset() {
  const id = document.querySelector("#audio-asset-select")?.value;
  let asset = audioAssets.get(id);
  if (!asset || !shot) {
    showToast("Import or select an audio asset first.");
    return;
  }
  asset = await decodeAudioAsset(asset);
  if (!asset) return;
  if (!Array.isArray(shot.audioClips)) shot.audioClips = [];
  const start = Math.max(0, Math.min(playhead, shot.duration - 0.05));
  const duration = Math.min(asset.duration, shot.duration - start);
  if (duration <= 0.05) {
    showToast("There is no remaining scene time for this audio clip.");
    return;
  }
  const clip = validateAudioClip({
    timelineId: "audio-clip-" + Date.now().toString(36),
    assetId: id,
    label: asset.name,
    start,
    end: start + duration,
    sourceStart: 0,
    sourceEnd: asset.duration,
    speed: 1,
    gain: 1,
    fadeIn: 0,
    fadeOut: 0,
    waveform: asset.waveform,
  }, shot.duration);
  shot.audioClips.push(clip);
  writeSceneDraft(shot);
  timelineEditor?.setScene();
  renderAudioClipSelect();
  status.textContent = "Audio clip added at " + start.toFixed(2) + "s";
}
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
  if (!Array.isArray(shot.events)) shot.events = [];
  if (!Array.isArray(shot.audioClips)) shot.audioClips = [];
  await loadSavedAudioAssets();
  shot.events = shot.events
    .filter(
      (event) =>
        event &&
        Number.isFinite(Number(event.time)) &&
        typeof event.type === "string",
    )
    .map((event) => ({ ...event, time: Number(event.time) }))
    .sort((a, b) => a.time - b.time);
  const loadedActorIds = (shot.actors || []).map((actor) => actor?.id);
  if (shot.camera?.target != null && !loadedActorIds.includes(shot.camera.target))
    throw new Error("Scene camera target references an unknown actor: " + shot.camera.target);
  shot.cameraShots = validateCameraShots(shot.cameraShots, {
    duration: shot.duration,
    actorIds: loadedActorIds,
  });
  const savedAssets = await getAssetRecords().catch((error) => {
    showToast("Local asset storage is unavailable: " + error.message);
    return [];
  });
  const removedDefaults = new Set(
    savedAssets.filter((x) => x.type === "removed-actor").map((x) => x.name),
  );
  const loader = new GLTFLoader();
  const gltf = await loader.loadAsync(MODEL_URL);
  for (const def of shot.actors) {
    if (removedDefaults.has(def.id)) continue;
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
    mixer.timeScale = slowMotion ? 0.2 : 1.0;
    const actor = {
      def,
      model,
      mixer,
      clips,
      actions: new Map(),
      active: null,
      activeName: null,
      movementOffset: new THREE.Vector3(),
    };
    actors.set(def.id, actor);
    setupActorRig(actor);
    try {
      const savedTransform = JSON.parse(
        localStorage.getItem("film-sandbox-transform:" + def.id) || "null",
      );
      if (savedTransform) {
        if (savedTransform.position)
          model.position.fromArray(savedTransform.position);
        if (savedTransform.quaternion)
          model.quaternion.fromArray(savedTransform.quaternion);
        else if (savedTransform.rotation)
          model.rotation.set(...savedTransform.rotation);
        if (savedTransform.scale) model.scale.fromArray(savedTransform.scale);
        if (savedTransform.spawn) actor.def.spawn = savedTransform.spawn;
        if (savedTransform.animationTransform)
          actor.def.transform = savedTransform.animationTransform;
        if (savedTransform.pose)
          actor.poseOffsets = actor.def.pose = savedTransform.pose;
        if (Array.isArray(savedTransform.poseKeyframes))
          actor.def.poseKeyframes = savedTransform.poseKeyframes;
        if (savedTransform.ikTargets)
          actor.ikTargets = savedTransform.ikTargets;
        if (savedTransform.animationSetup)
          actor.animationSetup = savedTransform.animationSetup;
      }
    } catch (error) {
      console.warn("Saved actor transform could not be restored:", error);
    }
    restoreActorRestPose(actor);
    applyActorPoseOffsets(actor);
    ensureActorCollision(actor);
    if (physicsEnabled) registerPhysicsActor(actor);
  }
  selected = actors.has("hero1") ? "hero1" : actors.keys().next().value || null;
  await restoreAssets(savedAssets);
  loading.hidden = true;
  buildUI();
  applyLighting("day");
  applyTime(0, true);
  restoreAnimationSetups();
  drawAnimations();
  const initialShotCamera = scriptedCamera(0);
  applyCamera(
    initialShotCamera.preset,
    initialShotCamera.target || shot.camera.target || selected,
  );
  setCameraMode("freeOrbit");
  const modeButton = document.querySelector("#director-mode-toggle");
  if (modeButton) {
    modeButton.textContent = "SIMULATION MODE · ON";
    modeButton.classList.remove("active");
  }
  void renderTakes();
  status.textContent = "Ready · Shot 01";
}
function syncIKGizmo() {
  const actor = actorForPoseEditor();
  const key = document.querySelector("#ik-target-limb")?.value;
  const chain = ikChainFor(actor, key);
  const target = actor?.ikTargets?.[key];
  const available = !!(
    chain &&
    Array.isArray(target) &&
    target.length === 3 &&
    target.every(Number.isFinite)
  );
  const visible = ikGizmoRequested && directorMode && available;
  const toggle = document.querySelector("#ik-viewport-toggle");
  if (toggle) {
    toggle.disabled = !available;
    toggle.textContent = visible
      ? "Hide Viewport Gizmo"
      : "Show Viewport Gizmo";
  }
  if (visible) {
    ikTargetProxy.position.fromArray(target);
    ikTargetProxy.visible = true;
    ikTransformControls.attach(ikTargetProxy);
    ikTransformControls.enabled = true;
    ikTransformControls.visible = true;
    transformControls.detach();
    transformControls.enabled = false;
    transformControls.visible = false;
    return;
  }

  ikTransformControls.detach();
  ikTransformControls.enabled = false;
  ikTransformControls.visible = false;
  ikTargetProxy.visible = false;
  if (directorMode && selectedSceneObject && !selectedSceneObjectIsLocked()) {
    transformControls.attach(selectedSceneObject);
    transformControls.enabled = true;
    transformControls.visible = true;
  }
}
function selectActorFromScene(actor, id) {
  if (!actor || !id) return;
  selected = id;
  animationTargetKey = "actor:" + id;
  setSelectedSceneObject(actor.model, "Character");
  refreshActorList();
  // Preserve the shot's declared camera target; selecting an actor in the
  // viewport must not silently replace an authored camera subject.
  if (
    trackingMode !== "freeOrbit" &&
    !scriptedCamera(playhead)?.target &&
    !shot.camera?.target
  )
    applyCamera(currentPreset, selected);
  drawAnimations();
  syncIKInspector();
  renderAttachmentControls();
  pingActor(actor);
}

function syncSliProposalControl() {
  const inspector = document.querySelector("#transform-inspector");
  if (!inspector) return;
  let button = document.querySelector("#propose-sli-transform");
  if (!button) {
    button = document.createElement("button");
    button.id = "propose-sli-transform";
    button.type = "button";
    button.className = "button subtle";
    button.textContent = "Propose transform to SLI";
    inspector.append(button);
  }
  button.hidden = selectedSceneKind !== "SLI Object";
  button.disabled = selectedSceneKind !== "SLI Object" || selectedSceneObjectIsLocked();
  button.onclick = () => {
    button.disabled = true;
    void requestSliObjectTransform()
      .then((result) => showToast(result.message || "SLI preview staged. Apply or cancel in SLI Studio."))
      .catch((error) => showToast(error?.message || "SLI transform proposal failed."))
      .finally(() => { button.disabled = selectedSceneKind !== "SLI Object" || selectedSceneObjectIsLocked(); });
  };
  let removeButton = document.querySelector("#propose-sli-removal");
  if (!removeButton) {
    removeButton = document.createElement("button");
    removeButton.id = "propose-sli-removal";
    removeButton.type = "button";
    removeButton.className = "button subtle danger";
    removeButton.textContent = "Propose removal to SLI";
    inspector.append(removeButton);
  }
  removeButton.hidden = selectedSceneKind !== "SLI Object";
  removeButton.disabled = selectedSceneKind !== "SLI Object" || selectedSceneObjectIsLocked();
  removeButton.onclick = () => {
    if (!window.confirm("Propose removing this SLI object and all descendants? SLI Studio will preview the change and require approval before saving.")) return;
    removeButton.disabled = true;
    void requestSliObjectRemoval()
      .then((result) => showToast(result.message || "SLI removal preview staged. Apply or cancel in SLI Studio."))
      .catch((error) => showToast(error?.message || "SLI removal proposal failed."))
      .finally(() => { removeButton.disabled = selectedSceneKind !== "SLI Object" || selectedSceneObjectIsLocked(); });
  };
  let duplicateButton = document.querySelector("#propose-sli-duplicate");
  if (!duplicateButton) {
    duplicateButton = document.createElement("button");
    duplicateButton.id = "propose-sli-duplicate";
    duplicateButton.type = "button";
    duplicateButton.className = "button subtle";
    duplicateButton.textContent = "Propose duplicate to SLI";
    inspector.append(duplicateButton);
  }
  duplicateButton.hidden = selectedSceneKind !== "SLI Object";
  duplicateButton.disabled = selectedSceneKind !== "SLI Object" || selectedSceneObjectIsLocked();
  duplicateButton.onclick = () => {
    if (!window.confirm("Propose duplicating this SLI object and its descendants? SLI Studio will preview the duplicate and require approval before saving.")) return;
    duplicateButton.disabled = true;
    void requestSliObjectDuplicate()
      .then((result) => showToast(result.message || "SLI duplicate preview staged. Apply or cancel in SLI Studio."))
      .catch((error) => showToast(error?.message || "SLI duplicate proposal failed."))
      .finally(() => { duplicateButton.disabled = selectedSceneKind !== "SLI Object" || selectedSceneObjectIsLocked(); });
  };
  let createButton = document.querySelector("#propose-sli-create");
  if (!createButton) {
    createButton = document.createElement("button");
    createButton.id = "propose-sli-create";
    createButton.type = "button";
    createButton.className = "button subtle";
    createButton.textContent = "Create cube in SLI";
    inspector.append(createButton);
  }
  createButton.hidden = !filmStudioParentOrigin || !sliProjectContext;
  createButton.disabled = !filmStudioParentOrigin || !sliProjectContext ||
    !sliImportedSceneGroup || sliImportedSceneRevision !== sliProjectContext.revision;
  createButton.onclick = () => {
    createButton.disabled = true;
    void requestSliObjectCreate("Cube")
      .then((result) => showToast(result.message || "SLI creation preview staged. Apply or cancel in SLI Studio."))
      .catch((error) => showToast(error?.message || "SLI object creation proposal failed."))
      .finally(() => {
        createButton.disabled = !filmStudioParentOrigin || !sliProjectContext ||
          !sliImportedSceneGroup || sliImportedSceneRevision !== sliProjectContext.revision;
      });
  };
}

function setSelectedSceneObject(object, kind = null) {
  selectedSceneObject = object || null;
  selectedSceneKind = kind;
  syncSliProposalControl();

  if (selectionHelper) {
    scene.remove(selectionHelper);
    selectionHelper.geometry.dispose();
    selectionHelper.material.dispose();
    selectionHelper = null;
  }

  syncTransformInspector();
  syncPhysicsInspector();
  syncPoseInspector();
  syncIKInspector();
  if (selectedSceneObject) {
    selectionHelper = new THREE.BoxHelper(selectedSceneObject, 0x54e0bd);
    selectionHelper.material.depthTest = false;
    selectionHelper.material.transparent = true;
    selectionHelper.material.opacity = 0.95;
    selectionHelper.renderOrder = 999;
    scene.add(selectionHelper);
  }

  if (directorMode && selectedSceneObject) {
    transformControls.attach(selectedSceneObject);
    transformControls.enabled = true;
    transformControls.visible = true;
  } else {
    transformControls.detach();
    transformControls.enabled = false;
    transformControls.visible = false;
  }

  const label = document.querySelector("#selected-object-label");
  if (label) {
    label.textContent =
      selectedSceneKind === "Background"
        ? "Background selected"
        : selectedSceneObject
          ? (kind || "Object") + " selected"
          : "Nothing selected";
  }

  const remove = document.querySelector("#delete-selected");
  if (remove) {
    remove.disabled = (!selectedSceneObject && kind !== "Background") || selectedSceneObjectIsLocked();
  }
  syncIKGizmo();
}
function getSceneObjectFromHit(object) {
  let node = object;
  while (node && node !== scene) {
    for (const [id, actor] of actors) {
      if (node === actor.model) {
        return { object: actor.model, kind: "Character", id, actor };
      }
    }
    for (const prop of importedProps) {
      if (node === prop.model) {
        return { object: prop.model, kind: "Prop", id: prop.id, prop };
      }
    }
    if (node.userData?.sliObject?.id && node.parent) {
      return { object: node, kind: "SLI Object", id: node.userData.sliObject.id, sliObject: node.userData.sliObject };
    }
    node = node.parent;
  }
  return null;
}
function disposeObjectResources(root) {
  const retainedGeometry = new Set();
  const retainedMaterials = new Set();
  const retainedTextures = new Set();

  const collect = (object, geometries, materials, textures) => {
    object.traverse((node) => {
      if (node.geometry) geometries.add(node.geometry);

      const nodeMaterials = Array.isArray(node.material)
        ? node.material
        : node.material
          ? [node.material]
          : [];

      for (const material of nodeMaterials) {
        materials.add(material);
        for (const value of Object.values(material)) {
          if (value?.isTexture) textures.add(value);
        }
      }

      if (node.skeleton?.boneTexture) {
        textures.add(node.skeleton.boneTexture);
      }
    });
  };

  scene.traverse((object) => {
    if (object !== root && !root.getObjectById(object.id)) {
      collect(object, retainedGeometry, retainedMaterials, retainedTextures);
    }
  });

  const geometries = new Set();
  const materials = new Set();
  const textures = new Set();
  collect(root, geometries, materials, textures);

  for (const geometry of geometries) {
    if (!retainedGeometry.has(geometry)) geometry.dispose();
  }
  for (const texture of textures) {
    if (!retainedTextures.has(texture)) texture.dispose();
  }
  for (const material of materials) {
    if (!retainedMaterials.has(material)) material.dispose();
  }
}
async function deleteSelectedSceneObject() {
  if (!selectedSceneObject && selectedSceneKind !== "Background") return;
  if (selectedSceneObjectIsLocked()) {
    showToast("This SLI object is locked in the source project.");
    return;
  }

  const object = selectedSceneObject;
  const kind = selectedSceneKind;
  setSelectedSceneObject(null);
  transformControls.detach();

  if (kind === "Background") {
    if (backgroundPlate) backgroundPlate.dispose();
    backgroundPlate = null;
    scene.background = new THREE.Color(0x111a27);
    status.textContent = "Background removed";
    return;
  }

  if (kind === "Character") {
    const entry = [...actors.entries()].find(
      ([, actor]) => actor.model === object,
    );
    if (entry) {
      await removeCharacter(entry[0]);
      return;
    }
  }

  if (kind === "Prop") {
    const index = importedProps.findIndex((prop) => prop.model === object);
    if (index >= 0) {
      const [prop] = importedProps.splice(index, 1);
      importedPropById.delete(prop.id);
      physicsSystem?.removeProp(prop.id);
      prop.model.parent?.remove(prop.model);
      disposeObjectResources(prop.model);
      if (prop.kind === "imported" || prop.primitive) {
        await deleteAssetRecord(prop.id).catch((error) =>
          showToast(error.message),
        );
      }
      renderWorldProps();
      renderAttachmentControls();
      status.textContent = "Prop deleted";
      return;
    }
  }

  if (kind === "SLI Object") {
    object.parent?.remove(object);
    disposeObjectResources(object);
    window.dispatchEvent(new CustomEvent("sli-project-object-removed", {
      detail: {
        projectId: sliImportedSceneGroup?.userData.sliProject?.id ?? null,
        revision: sliImportedSceneRevision,
        objectId: object.userData?.sliObject?.id ?? null,
        source: "film-sandbox-local-import"
      }
    }));
    status.textContent = "SLI imported object removed from Film Sandbox only";
    return;
  }

  object.parent?.remove(object);
  disposeObjectResources(object);
}
function setDirectorMode(enabled) {
  directorMode = !!enabled;
  const toggle = document.querySelector("#director-mode-toggle");

  if (toggle) {
    toggle.textContent = directorMode
      ? "DIRECTOR MODE · ON"
      : "SIMULATION MODE · ON";
    toggle.classList.toggle("active", directorMode);
  }

  if (directorMode) {
    simulationTrackingMode = trackingMode;
    playing = false;
    autoForward = false;
    const auto = document.querySelector("#auto-forward");
    if (auto) auto.checked = false;
    setCameraMode("freeOrbit");
    freeLook = true;
    controls.enabled = true;

    if (selectedSceneObject && !selectedSceneObjectIsLocked()) {
      transformControls.attach(selectedSceneObject);
      transformControls.enabled = true;
      transformControls.visible = true;
    }

    status.textContent = "Director Mode · arrange your scene";
  } else {
    transformControls.detach();
    transformControls.enabled = false;
    transformControls.visible = false;
    controls.enabled = false;
    freeLook = false;
    setCameraMode(simulationTrackingMode);
    status.textContent = "Simulation Mode · playback ready";
    play();
  }
  syncIKGizmo();
}
function raycastStage(event) {
  if (event.target !== canvas || event.button !== 0 || transformDragging)
    return;

  const rect = canvas.getBoundingClientRect();
  scenePointer.set(
    ((event.clientX - rect.left) / rect.width) * 2 - 1,
    -((event.clientY - rect.top) / rect.height) * 2 + 1,
  );
  sceneRaycaster.setFromCamera(scenePointer, camera);

  if (surfaceAlignmentPending && directorMode) {
    const hit = stageGroundHits(sceneRaycaster)[0];
    if (hit) {
      const actor = surfaceAlignmentPending;
      const normal = hit.face?.normal
        ? hit.face.normal
            .clone()
            .applyMatrix3(
              new THREE.Matrix3().getNormalMatrix(hit.object.matrixWorld),
            )
            .normalize()
        : new THREE.Vector3(0, 1, 0);
      if (alignCharacterToSurface(actor, hit.point, normal)) {
        selectActorFromScene(actor, actor.def.id);
        showToast("Character aligned to the selected surface.");
      } else showToast("Could not align this character to that surface.");
      surfaceAlignmentPending = null;
    }
    return;
  }
  if (placementPending && directorMode) {
    const hit = stageGroundHits(sceneRaycaster)[0];
    if (hit) {
      const pending = placementPending;
      const worldNormal = hit.face?.normal
        ? hit.face.normal
            .clone()
            .applyMatrix3(
              new THREE.Matrix3().getNormalMatrix(hit.object.matrixWorld),
            )
            .normalize()
        : new THREE.Vector3(0, 1, 0);
      const align =
        (pending.kind === "Prop" &&
          document.querySelector("#align-to-surface")?.checked) ||
        (pending.kind === "Character" &&
          document.querySelector("#align-characters-to-surface")?.checked);
      if (pending.actor && align)
        alignCharacterToSurface(pending.actor, hit.point, worldNormal);
      else snapObjectToSurface(pending.object, hit.point, worldNormal, align);
      pending.object.visible = true;
      pending.object.updateWorldMatrix(true, true);
      placementPending = null;

      if (pending.actor) {
        pending.actor.def.spawn = {
          pos: pending.object.position.toArray(),
          rotY: pending.object.rotation.y,
        };
        pending.actor.def.transform = [
          { time: 0, pos: pending.object.position.toArray() },
          { time: shot.duration, pos: pending.object.position.toArray() },
        ];
        persistActorTransform(pending.actor);
      } else if (pending.prop) {
        ensurePropCollision(pending.prop, true);
        registerPhysicsProp(pending.prop);
        if (pending.prop.primitive) {
          void putAssetRecord({
            id: pending.prop.id,
            type: "native-prop",
            name: pending.prop.name,
            primitive: pending.prop.primitive,
            transform: {
              position: pending.object.position.toArray(),
              rotation: [
                pending.object.rotation.x,
                pending.object.rotation.y,
                pending.object.rotation.z,
              ],
              scale: pending.object.scale.toArray(),
            },
            updatedAt: Date.now(),
          }).catch((error) =>
            showToast("Placed prop could not be saved: " + error.message),
          );
        }
      }

      if (pending.actor)
        selectActorFromScene(pending.actor, pending.actor.def.id);
      else setSelectedSceneObject(pending.object, pending.kind);
      status.textContent = "Asset placed";
    }
    return;
  }

  const hits = sceneRaycaster.intersectObjects(scene.children, true);
  for (const hit of hits) {
    if (hit.object === floor || hit.object === grid) continue;
    const found = getSceneObjectFromHit(hit.object);
    if (found) {
      if (found.actor) selectActorFromScene(found.actor, found.id);
      else setSelectedSceneObject(found.object, found.kind);
      return;
    }
  }

  if (hits.some((hit) => hit.object === floor || hit.object === grid)) {
    setSelectedSceneObject(null);
    return;
  }

  if (backgroundPlate) setSelectedSceneObject(null, "Background");
  else setSelectedSceneObject(null);
}
function refreshActorList() {
  const actorBox = document.querySelector("#actor-list");
  actorBox.replaceChildren();
  for (const [id, a] of actors) {
    const row = document.createElement("div");
    row.className = "actor-row";
    const b = document.createElement("button");
    b.className = "actor-choice" + (id === selected ? " active" : "");
    b.textContent =
      a.def.label || (id === "hero1" ? "Hero" : id === "enemy1" ? "Enemy" : id);
    b.onclick = () => selectActorFromScene(a, id);
    const remove = document.createElement("button");
    remove.className = "actor-remove";
    remove.type = "button";
    remove.textContent = "🗑";
    remove.title = "Remove " + b.textContent;
    remove.setAttribute("aria-label", "Remove " + b.textContent);
    remove.onclick = () => removeCharacter(id);
    row.append(b, remove);
    actorBox.append(row);
  }
}

const SCENE_LIBRARY_KEY = "film-sandbox-scenes-v1";
function cloneScene(value) {
  return JSON.parse(JSON.stringify(value));
}
function readSceneDraft() {
  const parsed = JSON.parse(document.querySelector("#scene-json").value);
  parsed.name =
    document.querySelector("#scene-name").value.trim() || "Untitled Scene";
  parsed.duration = Number(document.querySelector("#scene-duration").value);
  return parsed;
}
function validateSceneDraft(candidate) {
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate))
    throw new Error("Scene JSON must be an object.");
  if (
    !Number.isFinite(candidate.duration) ||
    candidate.duration < 1 ||
    candidate.duration > 600
  )
    throw new Error("Scene duration must be between 1 and 600 seconds.");
  if (!Array.isArray(candidate.events))
    throw new Error("Scene must contain an events array.");
  if (!Array.isArray(candidate.cameraShots) || !candidate.cameraShots.length)
    throw new Error("Scene must contain at least one camera shot.");
  candidate.cameraShots = candidate.cameraShots.map((cameraShot, index) => {
    if (
      !cameraShot ||
      typeof cameraShot !== "object" ||
      Array.isArray(cameraShot)
    )
      throw new Error("Camera shot " + (index + 1) + " must be an object.");
    const start = Number(cameraShot.start);
    const end = Number(cameraShot.end);
    if (
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      start < 0 ||
      end <= start
    )
      throw new Error(
        "Camera shot " + (index + 1) + " needs a valid start and end time.",
      );
    if (cameraShot.target != null && typeof cameraShot.target !== "string")
      throw new Error(
        "Camera shot " + (index + 1) + " target must be an actor ID.",
      );
    const tracking = cameraShot.smartTracking;
    if (
      tracking != null &&
      typeof tracking !== "boolean" &&
      (typeof tracking !== "object" || Array.isArray(tracking))
    )
      throw new Error(
        "Camera shot " +
          (index + 1) +
          " smartTracking must be a boolean or configuration object.",
      );
    if (tracking && typeof tracking === "object") {
      if (
        tracking.enabled !== undefined &&
        typeof tracking.enabled !== "boolean"
      )
        throw new Error("Smart tracking enabled must be true or false.");
      if (
        tracking.anchor !== undefined &&
        !["body", "head", "face", "eyes"].includes(tracking.anchor)
      )
        throw new Error(
          "Smart tracking anchor must be body, head, face, or eyes.",
        );
      const limits = {
        margin: [1.05, 2.5],
        minDistance: [1, 30],
        maxDistance: [1, 60],
        smoothing: [1, 12],
      };
      for (const [key, [min, max]] of Object.entries(limits)) {
        if (tracking[key] === undefined) continue;
        const value = Number(tracking[key]);
        if (!Number.isFinite(value) || value < min || value > max)
          throw new Error(
            "Smart tracking " +
              key +
              " must be between " +
              min +
              " and " +
              max +
              ".",
          );
      }
      if (tracking.predictiveMotion !== undefined)
        tracking.predictiveMotion = validatePredictiveMotionConfig(tracking.predictiveMotion);
      const minDistance = Number(tracking.minDistance ?? 2.5);
      const maxDistance = Number(
        tracking.maxDistance ?? Math.max(18, minDistance),
      );
      if (maxDistance < minDistance)
        throw new Error(
          "Smart tracking maxDistance must be at least minDistance.",
        );
    }
    return { ...cameraShot, start, end };
  });
  candidate.events = candidate.events
    .map((event) => {
      if (
        !event ||
        typeof event.type !== "string" ||
        !Number.isFinite(Number(event.time)) ||
        Number(event.time) < 0
      )
        throw new Error(
          "Every event needs a valid non-negative time and a type.",
        );
      return { ...event, time: Number(event.time) };
    })
    .sort((a, b) => a.time - b.time);
  if (candidate.events.some((event) => event.time > candidate.duration))
    throw new Error("An event starts after the scene duration.");
  for (const event of candidate.events) {
    if (event.type === "environmentRoute") {
      try { Object.assign(event, validateEnvironmentRouteEvent(event)); }
      catch (error) { throw new Error("Environment Route event: " + error.message); }
      if (event.end > candidate.duration) throw new Error("Environment Route event ends after the scene duration.");
    }
    if (event.type === "cameraMode" && !normalizeCameraMode(event.value))
      throw new Error(
        "Camera Mode events need value: freeOrbit, chase, side, or lookAt.",
      );
    if (
      event.type === "propAction" &&
      (typeof event.propId !== "string" ||
        !event.propId ||
        typeof event.clip !== "string" ||
        !event.clip)
    )
      throw new Error("Prop Animation events need a propId and clip name.");
    if (
      event.type === "assetAnimation" &&
      (!["actor", "prop"].includes(event.targetType) ||
        typeof event.targetId !== "string" ||
        !event.targetId ||
        typeof event.clip !== "string" ||
        !event.clip)
    )
      throw new Error(
        "Unified Animation events need an actor/prop target, targetId, and clip name.",
      );
  }
  if (!Array.isArray(candidate.actors) || !candidate.actors.length)
    throw new Error("Scene must contain at least one actor.");
  const sceneActorIds = candidate.actors.map((actor) => actor?.id);
  if (sceneActorIds.some((id) => typeof id !== "string" || !id.trim()) ||
      new Set(sceneActorIds).size !== sceneActorIds.length)
    throw new Error("Scene actors need unique, non-empty string IDs.");
  if (candidate.camera?.target != null &&
      (typeof candidate.camera.target !== "string" ||
       !sceneActorIds.includes(candidate.camera.target)))
    throw new Error("Scene camera target must reference an existing actor ID.");
  candidate.cameraShots = validateCameraShots(candidate.cameraShots, {
    duration: candidate.duration,
    actorIds: sceneActorIds,
  });
  candidate.cameraShots = candidate.cameraShots.map((cameraShot, index) => {
    if (cameraShot.environmentMarkerId !== undefined) {
      if (typeof cameraShot.environmentMarkerId !== "string" || !cameraShot.environmentMarkerId.trim())
        throw new Error("Camera shot " + (index + 1) + " environmentMarkerId must be a non-empty marker ID.");
      const markers = environmentRoot?.userData?.filmEnvironment?.cameraMarkers || [];
      if (!markers.some((marker) => marker.id === cameraShot.environmentMarkerId))
        throw new Error("Camera shot " + (index + 1) + " references an unavailable imported environment camera marker.");
    }
    if (cameraShot.multiSubjectTracking === undefined) return cameraShot;
    try {
      return {
        ...cameraShot,
        multiSubjectTracking: {
          ...validateMultiSubjectTracking(
            cameraShot.multiSubjectTracking,
            sceneActorIds,
          ),
          ...(cameraShot.multiSubjectTracking.predictiveMotion !== undefined
            ? { predictiveMotion: validatePredictiveMotionConfig(cameraShot.multiSubjectTracking.predictiveMotion) }
            : {}),
        },
      };
    } catch (error) {
      throw new Error("Camera shot " + (index + 1) + ": " + error.message);
    }
  });
  if (candidate.dialogueCues !== undefined)
    candidate.dialogueCues = validateDialogueCues(candidate.dialogueCues, {
      duration: candidate.duration,
      actorIds: candidate.actors.map((actor) => actor?.id),
    });
  if (candidate.objectActionCues !== undefined)
    candidate.objectActionCues = validateObjectActionCues(candidate.objectActionCues, {
      duration: candidate.duration,
      actorIds: candidate.actors.map((actor) => actor?.id),
    });
  if (candidate.interactionEvents !== undefined)
    candidate.interactionEvents = validateInteractionEvents(candidate.interactionEvents, {
      duration: candidate.duration,
      actorIds: candidate.actors.map((actor) => actor?.id),
    });
  candidate.cameraShots = candidate.cameraShots.map((cameraShot, index) => {
    if (cameraShot.objectTarget === undefined) return cameraShot;
    const target = cameraShot.objectTarget;
    if (!target || typeof target !== "object" || Array.isArray(target) ||
        typeof target.id !== "string" || !target.id.trim())
      throw new Error("Camera shot " + (index + 1) + " objectTarget needs a prop ID.");
    if (target.fallbackActorId !== undefined &&
        !candidate.actors.some((actor) => actor?.id === target.fallbackActorId))
      throw new Error("Camera shot " + (index + 1) + " objectTarget has an unknown fallback actor.");
    try {
      return {
        ...cameraShot,
        objectTarget: validateObjectTargetDescriptor(
          target,
          candidate.actors.map((actor) => actor?.id),
        ),
      };
    } catch (error) {
      throw new Error("Camera shot " + (index + 1) + ": " + error.message);
    }
  });
  candidate.audioClips = (Array.isArray(candidate.audioClips) ? candidate.audioClips : []).map((clip, index) => {
    try { return validateAudioClip(clip, candidate.duration); }
    catch (error) { throw new Error("Audio clip " + (index + 1) + ": " + error.message); }
  });
  return candidate;
}
function renderSceneEventList(candidate) {
  const list = document.querySelector("#scene-event-list");
  list.replaceChildren();
  if (!candidate.events.length) {
    const empty = document.createElement("p");
    empty.className = "scene-empty";
    empty.textContent = "No scripted events yet. Add one above.";
    list.append(empty);
    return;
  }
  candidate.events.forEach((event, index) => {
    const row = document.createElement("div");
    row.className = "scene-event-row";
    const label = document.createElement("span");
    label.textContent = event.time.toFixed(1) + "s · " + event.type;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "Remove";
    remove.setAttribute("aria-label", "Remove event " + (index + 1));
    remove.onclick = () => {
      try {
        const draft = readSceneDraft();
        draft.events.splice(index, 1);
        document.querySelector("#scene-json").value = JSON.stringify(
          draft,
          null,
          2,
        );
        renderSceneEventList(draft);
      } catch (error) {
        showToast("Fix the scene JSON before editing events: " + error.message);
      }
    };
    row.append(label, remove);
    list.append(row);
  });
}
function syncSceneEventControls() {
  const eventType = document.querySelector("#scene-event-type").value;
  const cameraField = document.querySelector("#scene-camera-mode-field");
  if (cameraField) cameraField.hidden = eventType !== "cameraMode";
  const propField = document.querySelector("#scene-prop-action-fields");
  if (propField) propField.hidden = eventType !== "propAction";
  const assetField = document.querySelector("#scene-asset-animation-fields");
  if (assetField) assetField.hidden = eventType !== "assetAnimation";
  const routeField = document.querySelector("#scene-route-fields");
  if (routeField) routeField.hidden = eventType !== "environmentRoute";
  if (eventType === "environmentRoute") {
    const routeSelect = document.querySelector("#scene-route-target");
    const previousRoute = routeSelect.value;
    routeSelect.replaceChildren();
    const routes = environmentRoot?.userData?.filmEnvironment?.routes || [];
    for (const route of routes) routeSelect.add(new Option(route.name || route.id, route.id));
    if (routes.some((route) => route.id === previousRoute)) routeSelect.value = previousRoute;
    else routeSelect.value = routes[0]?.id || "";
    const propSelect = document.querySelector("#scene-route-prop");
    const previousProp = propSelect.value;
    propSelect.replaceChildren();
    const props = importedProps.filter((prop) => !prop.attachment);
    for (const prop of props) propSelect.add(new Option(prop.name || prop.id, prop.id));
    if (props.some((prop) => prop.id === previousProp)) propSelect.value = previousProp;
    else propSelect.value = props[0]?.id || "";
    const endInput = document.querySelector("#scene-route-end");
    const startTime = Number(document.querySelector("#scene-event-time").value) || 0;
    const sceneDuration = Number(document.querySelector("#scene-duration").value) || 600;
    endInput.max = String(sceneDuration);
    endInput.value = String(Math.min(sceneDuration, Math.max(startTime + 0.1, Math.min(Number(endInput.value) || startTime + 4, startTime + 40))));
    return;
  }
  if (eventType === "propAction") {
    const targetSelect = document.querySelector("#scene-prop-target");
    const previousTarget = targetSelect.value;
    targetSelect.replaceChildren();
    const props = importedProps.filter(
      (prop) => prop.mixer && prop.clips?.size,
    );
    for (const prop of props)
      targetSelect.add(new Option(prop.name || prop.id, prop.id));
    if (props.some((prop) => prop.id === previousTarget))
      targetSelect.value = previousTarget;
    else targetSelect.value = props[0]?.id || "";
    const syncClips = () => {
      const prop = importedProps.find((item) => item.id === targetSelect.value);
      const clipSelect = document.querySelector("#scene-prop-clip");
      const previousClip = clipSelect.value;
      clipSelect.replaceChildren();
      for (const name of prop?.clips?.keys?.() || [])
        clipSelect.add(new Option(name, name));
      if (prop?.clips?.has(previousClip)) clipSelect.value = previousClip;
    };
    targetSelect.onchange = syncClips;
    syncClips();
  }
  if (eventType !== "assetAnimation") return;

  const targetSelect = document.querySelector("#scene-asset-target");
  const previousTarget = targetSelect.value;
  targetSelect.replaceChildren();
  const targets = [
    ...[...actors.values()]
      .filter((actor) => actor.clips?.size)
      .map((actor) => ({
        value: "actor:" + actor.def.id,
        label: (actor.def.label || actor.def.id) + " · Character",
      })),
    ...importedProps
      .filter((prop) => prop.mixer && prop.clips?.size)
      .map((prop) => ({
        value: "prop:" + prop.id,
        label: prop.name + " · Prop",
      })),
  ];
  for (const target of targets)
    targetSelect.add(new Option(target.label, target.value));
  if (targets.some((target) => target.value === previousTarget))
    targetSelect.value = previousTarget;
  else targetSelect.value = targets[0]?.value || "";
  const syncClips = () => {
    const [kind, id] = targetSelect.value.split(":", 2);
    const target =
      kind === "actor"
        ? actors.get(id)
        : importedProps.find((prop) => prop.id === id);
    const clipSelect = document.querySelector("#scene-asset-clip");
    const previousClip = clipSelect.value;
    clipSelect.replaceChildren();
    for (const name of target?.clips?.keys?.() || [])
      clipSelect.add(new Option(name, name));
    if (target?.clips?.has(previousClip)) clipSelect.value = previousClip;
  };
  targetSelect.onchange = syncClips;
  syncClips();
}
function syncSmartTrackingControls(candidate) {
  const shotSelect = document.querySelector("#smart-tracking-shot");
  const shots = Array.isArray(candidate.cameraShots)
    ? candidate.cameraShots
    : [];
  const previous = Number(shotSelect.value);
  shotSelect.replaceChildren();
  shots.forEach((item, index) => {
    const option = document.createElement("option");
    option.value = String(index);
    option.textContent =
      "Shot " +
      (index + 1) +
      " · " +
      Number(item.start || 0).toFixed(1) +
      "–" +
      Number(item.end || 0).toFixed(1) +
      "s";
    shotSelect.append(option);
  });
  const index =
    Number.isInteger(previous) && previous >= 0 && previous < shots.length
      ? previous
      : 0;
  if (shots.length) shotSelect.value = String(index);
  const entry = shots[index];
  const markerSelect = document.querySelector("#environment-camera-marker");
  if (markerSelect) {
    const previousMarker = entry?.environmentMarkerId || "";
    markerSelect.replaceChildren(new Option("Use regular camera direction", ""));
    const markers = environmentRoot?.userData?.filmEnvironment?.cameraMarkers || [];
    for (const marker of markers) markerSelect.add(new Option(marker.name || marker.id, marker.id));
    markerSelect.value = markers.some((marker) => marker.id === previousMarker) ? previousMarker : "";
    markerSelect.disabled = markers.length === 0;
  }
  const objectProp = document.querySelector("#object-tracking-prop");
  const objectFallback = document.querySelector("#object-tracking-fallback");
  if (objectProp) {
    const previousProp = entry?.objectTarget?.id || "";
    objectProp.replaceChildren(new Option("Use actor target", ""));
    for (const prop of importedProps)
      objectProp.add(new Option(prop.name || prop.id, prop.id));
    objectProp.value = previousProp;
  }
  if (objectFallback) {
    const previousFallback = entry?.objectTarget?.fallbackActorId || "";
    objectFallback.replaceChildren(new Option("No fallback", ""));
    for (const actor of actors.values())
      objectFallback.add(new Option(actor.def.label || actor.def.id, actor.def.id));
    objectFallback.value = previousFallback;
  }
  const raw = entry?.smartTracking;
  const config = raw && typeof raw === "object" ? raw : {};
  const enabled =
    raw === true || (!!raw && typeof raw === "object" && raw.enabled !== false);
  document.querySelector("#smart-tracking-enabled").checked = enabled;
  const anchorSelect = document.querySelector("#smart-tracking-anchor");
  if (anchorSelect) anchorSelect.value = config.anchor || "body";
  const predictiveConfig = config.predictiveMotion || {};
  const predictiveEnabled = document.querySelector("#smart-tracking-predictive-enabled");
  const predictiveHorizon = document.querySelector("#smart-tracking-predictive-horizon");
  const predictiveStrength = document.querySelector("#smart-tracking-predictive-strength");
  if (predictiveEnabled) predictiveEnabled.checked = predictiveConfig.enabled === true;
  if (predictiveHorizon) predictiveHorizon.value = String(predictiveConfig.horizon ?? 0.3);
  if (predictiveStrength) predictiveStrength.value = String(predictiveConfig.strength ?? 0.65);
  const horizonOutput = document.querySelector("#smart-tracking-predictive-horizon-value");
  const strengthOutput = document.querySelector("#smart-tracking-predictive-strength-value");
  if (horizonOutput) horizonOutput.textContent = Number(predictiveHorizon?.value ?? 0.3).toFixed(2) + " s";
  if (strengthOutput) strengthOutput.textContent = Math.round(Number(predictiveStrength?.value ?? 0.65) * 100) + "%";
  const diagnostics = document.querySelector("#smart-tracking-rig-diagnostics");
  if (diagnostics) {
    const targetActor = entry?.target ? actors.get(entry.target) : null;
    const report = targetActor?.smartAnchors?.report;
    if (!entry?.target) {
      diagnostics.textContent =
        "Choose a declared camera-shot target to inspect its rig.";
    } else if (!report) {
      diagnostics.textContent =
        "Rig diagnostics will appear when the shot target is loaded.";
    } else {
      const describe = (label, item) =>
        label +
        ": " +
        (item.available
          ? "available (" + Math.round(item.confidence * 100) + "% match)"
          : item.reason);
      diagnostics.textContent = [
        describe("Head", report.head),
        describe("Neck", report.neck),
        describe(
          "Face center",
          report.eyes.available ? report.eyes : report.head,
        ),
        describe("Eyes", report.eyes),
        describe("Jaw", report.jaw),
      ].join(" · ");
    }
  }
  const values = {
    margin: Number(config.margin) || 1.2,
    min: Number(config.minDistance) || 2.5,
    max: Number(config.maxDistance) || 18,
    smoothing: Number(config.smoothing) || 5,
  };
  for (const [key, value] of Object.entries(values)) {
    const input = document.querySelector("#smart-tracking-" + key);
    if (input) input.value = String(value);
    const output = document.querySelector("#smart-tracking-" + key + "-value");
    if (output) {
      output.textContent =
        key === "margin"
          ? value.toFixed(2) + "×"
          : key === "min" || key === "max"
            ? value.toFixed(1) + " m"
            : value.toFixed(1).replace(/\.0$/, "");
    }
  }
  const group = entry?.multiSubjectTracking || {};
  const groupSubjects = Array.isArray(group.subjects) ? group.subjects : [];
  const requiredGroupIds = groupSubjects
    .filter((subject) => subject.required !== false)
    .map((subject) => subject.actorId);
  const optionalGroupIds = groupSubjects
    .filter((subject) => subject.required === false)
    .map((subject) => subject.actorId);
  document.querySelector("#multi-subject-actors").value = requiredGroupIds.join(", ");
  document.querySelector("#multi-subject-optional-actors").value = optionalGroupIds.join(", ");
  const groupValues = {
    spacing: Number(group.spacing ?? 0.35),
    margin: Number(group.margin ?? 1.2),
    min: Number(group.minDistance ?? 2.5),
    max: Number(group.maxDistance ?? 24),
    smoothing: Number(group.smoothing ?? 5),
  };
  for (const [key, value] of Object.entries(groupValues)) {
    const input = document.querySelector("#multi-subject-" + key);
    if (input) input.value = String(value);
    const output = document.querySelector("#multi-subject-" + key + "-value");
    if (output) {
      output.textContent =
        key === "margin"
          ? value.toFixed(2) + "×"
          : key === "smoothing"
            ? value.toFixed(1).replace(/\\.0$/, "")
            : value.toFixed(1) + " m";
    }
  }
  const disabled = !enabled || !entry;
  document.querySelectorAll("#smart-tracking-fields input").forEach((input) => {
    input.disabled = disabled;
  });
  document.querySelector("#smart-tracking-enabled").disabled = !entry;
  if (anchorSelect) anchorSelect.disabled = disabled;
  shotSelect.disabled = !shots.length;
}

function syncDialogueCueControls(candidate) {
  const cues = Array.isArray(candidate.dialogueCues)
    ? candidate.dialogueCues
    : [];
  const cueSelect = document.querySelector("#dialogue-cue-select");
  const previousId = cueSelect.value;
  cueSelect.replaceChildren();
  if (!cues.length) cueSelect.add(new Option("No dialogue cues", ""));
  for (const cue of cues)
    cueSelect.add(
      new Option(
        cue.id +
          " · " +
          cue.coverage +
          " · " +
          cue.start.toFixed(1) +
          "–" +
          cue.end.toFixed(1) +
          "s",
        cue.id,
      ),
    );
  const selectedCue =
    cues.find((cue) => cue.id === previousId) || cues[0] || null;
  if (selectedCue) cueSelect.value = selectedCue.id;

  const actorSelects = [
    ["#dialogue-cue-speaker", false],
    ["#dialogue-cue-listener", true],
  ];
  const actorsInDraft = (candidate.actors || []).filter(
    (actor) => typeof actor?.id === "string" && actor.id,
  );
  for (const [selector, allowNone] of actorSelects) {
    const select = document.querySelector(selector);
    const previous = select.value;
    select.replaceChildren();
    if (allowNone) select.add(new Option("No listener", ""));
    for (const actor of actorsInDraft)
      select.add(new Option(actor.label || actor.name || actor.id, actor.id));
    if (actorsInDraft.some((actor) => actor.id === previous))
      select.value = previous;
    else if (allowNone) select.value = "";
    else select.value = actorsInDraft[0]?.id || "";
  }

  const values = {
    "#dialogue-cue-id": selectedCue?.id || "",
    "#dialogue-cue-start": selectedCue?.start ?? 0,
    "#dialogue-cue-end":
      selectedCue?.end ?? Math.min(2, candidate.duration || 10),
    "#dialogue-cue-speaker":
      selectedCue?.speakerActorId || actorsInDraft[0]?.id || "",
    "#dialogue-cue-listener": selectedCue?.listenerActorId || "",
    "#dialogue-cue-coverage": selectedCue?.coverage || "speaker",
    "#dialogue-cue-anchor": selectedCue?.anchor || "head",
    "#dialogue-cue-priority": selectedCue?.priority ?? 0,
    "#dialogue-cue-transition-in": selectedCue?.transitionIn ?? 0.25,
    "#dialogue-cue-transition-out": selectedCue?.transitionOut ?? 0.25,
  };
  for (const [selector, value] of Object.entries(values)) {
    const input = document.querySelector(selector);
    if (input) input.value = String(value);
  }
  const hasActors = actorsInDraft.length > 0;
  document.querySelector("#dialogue-cue-add").disabled = !hasActors;
  document.querySelector("#dialogue-cue-update").disabled =
    !selectedCue || !hasActors;
  document.querySelector("#dialogue-cue-remove").disabled = !selectedCue;
  const listener = document.querySelector("#dialogue-cue-listener");
  listener.disabled = !hasActors;
  document.querySelector("#dialogue-cue-status").textContent = cues.length
    ? cues.length +
      " authored cue(s). Same timeline time always resolves using cue priority and stable ID."
    : "No cues yet. Add explicit speaker and listener cues; no audio or speech recognition is used.";
}
function saveDialogueCueFromControls(updateExisting) {
  try {
    const draft = readSceneDraft();
    const cues = Array.isArray(draft.dialogueCues)
      ? [...draft.dialogueCues]
      : [];
    let id = document.querySelector("#dialogue-cue-id").value.trim();
    if (!id && !updateExisting) id = "dialogue-" + Date.now();
    if (!id) throw new Error("Enter a stable cue ID.");
    if (!updateExisting && cues.some((cue) => cue.id === id))
      throw new Error("That cue ID already exists.");
    const cue = {
      id,
      start: Number(document.querySelector("#dialogue-cue-start").value),
      end: Number(document.querySelector("#dialogue-cue-end").value),
      speakerActorId: document.querySelector("#dialogue-cue-speaker").value,
      coverage: document.querySelector("#dialogue-cue-coverage").value,
      anchor: document.querySelector("#dialogue-cue-anchor").value,
      priority: Number(document.querySelector("#dialogue-cue-priority").value),
      transitionIn: Number(
        document.querySelector("#dialogue-cue-transition-in").value,
      ),
      transitionOut: Number(
        document.querySelector("#dialogue-cue-transition-out").value,
      ),
    };
    const listenerActorId = document.querySelector(
      "#dialogue-cue-listener",
    ).value;
    if (listenerActorId) cue.listenerActorId = listenerActorId;
    if (updateExisting) {
      const selectedId = document.querySelector("#dialogue-cue-select").value;
      const index = cues.findIndex((item) => item.id === selectedId);
      if (index < 0) throw new Error("Select an existing cue to update.");
      if (cues.some((item, itemIndex) => itemIndex !== index && item.id === id))
        throw new Error("Another cue already uses that ID.");
      cues[index] = cue;
    } else cues.push(cue);
    draft.dialogueCues = validateDialogueCues(cues, {
      duration: draft.duration,
      actorIds: draft.actors.map((actor) => actor?.id),
    });
    document.querySelector("#scene-json").value = JSON.stringify(
      draft,
      null,
      2,
    );
    syncDialogueCueControls(draft);
    document.querySelector("#dialogue-cue-select").value = id;
    syncDialogueCueControls(draft);
    status.textContent =
      (updateExisting ? "Updated " : "Added ") +
      "dialogue cue · apply to preview";
  } catch (error) {
    showToast("Dialogue cue could not be saved: " + error.message);
    document.querySelector("#dialogue-cue-status").textContent = error.message;
  }
}
function removeSelectedDialogueCue() {
  try {
    const draft = readSceneDraft();
    const id = document.querySelector("#dialogue-cue-select").value;
    if (!id) throw new Error("Choose a dialogue cue to remove.");
    draft.dialogueCues = (draft.dialogueCues || []).filter(
      (cue) => cue.id !== id,
    );
    document.querySelector("#scene-json").value = JSON.stringify(
      draft,
      null,
      2,
    );
    syncDialogueCueControls(draft);
    status.textContent = "Removed dialogue cue · apply to preview";
  } catch (error) {
    showToast("Dialogue cue could not be removed: " + error.message);
  }
}

function updateSmartTrackingDraft() {
  try {
    const draft = readSceneDraft();
    const index = Number(document.querySelector("#smart-tracking-shot").value);
    const entry = draft.cameraShots[index];
    if (!entry) throw new Error("Choose a camera shot first.");
    const markerId = document.querySelector("#environment-camera-marker").value;
    if (markerId) entry.environmentMarkerId = markerId;
    else delete entry.environmentMarkerId;
    if (!document.querySelector("#smart-tracking-enabled").checked) {
      delete entry.smartTracking;
    } else {
      const minDistance = Number(
        document.querySelector("#smart-tracking-min").value,
      );
      const maxDistance = Math.max(
        minDistance,
        Number(document.querySelector("#smart-tracking-max").value),
      );
      document.querySelector("#smart-tracking-max").value = String(maxDistance);
      const anchor = document.querySelector("#smart-tracking-anchor").value;
      entry.smartTracking = {
        ...(anchor !== "body" ? { anchor } : {}),
        margin: Number(document.querySelector("#smart-tracking-margin").value),
        minDistance,
        maxDistance,
        smoothing: Number(
          document.querySelector("#smart-tracking-smoothing").value,
        ),
        ...(document.querySelector("#smart-tracking-predictive-enabled").checked
          ? {
              predictiveMotion: {
                enabled: true,
                horizon: Number(document.querySelector("#smart-tracking-predictive-horizon").value),
                strength: Number(document.querySelector("#smart-tracking-predictive-strength").value),
              },
            }
          : {}),
      };
    }
    document.querySelector("#scene-json").value = JSON.stringify(
      draft,
      null,
      2,
    );
    renderSceneEventList(draft);
    syncSmartTrackingControls(draft);
    status.textContent = "Smart tracking settings updated · apply to preview";
  } catch (error) {
    showToast("Smart tracking could not be updated: " + error.message);
  }
}
function syncObjectActionCueControls(candidate) {
  const actorSelect = document.querySelector("#object-action-actor");
  const receiverSelect = document.querySelector("#object-action-receiver");
  const propSelect = document.querySelector("#object-action-prop");
  const previousActor = actorSelect.value;
  const previousReceiver = receiverSelect.value;
  const previousProp = propSelect.value;
  actorSelect.replaceChildren();
  receiverSelect.replaceChildren(new Option("Not applicable", ""));
  propSelect.replaceChildren();
  for (const actor of candidate.actors || []) {
    const id = actor?.id;
    if (!id) continue;
    const label = actor.label || id;
    actorSelect.add(new Option(label, id));
    receiverSelect.add(new Option(label, id));
  }
  for (const prop of importedProps)
    propSelect.add(new Option(prop.name || prop.id, prop.id));
  if ([...actorSelect.options].some((option) => option.value === previousActor))
    actorSelect.value = previousActor;
  if ([...receiverSelect.options].some((option) => option.value === previousReceiver))
    receiverSelect.value = previousReceiver;
  if ([...propSelect.options].some((option) => option.value === previousProp))
    propSelect.value = previousProp;
  const receiverField = document.querySelector("#object-action-receiver");
  receiverField.disabled = document.querySelector("#object-action-action").value !== "handoff";
  const list = document.querySelector("#object-action-cue-list");
  list.replaceChildren();
  const cues = candidate.objectActionCues || [];
  if (!cues.length) {
    const empty = document.createElement("p");
    empty.className = "scene-empty";
    empty.textContent = "No object action cues authored yet.";
    list.append(empty);
    return;
  }
  for (const cue of cues) {
    const row = document.createElement("div");
    row.className = "scene-event-row";
    const label = document.createElement("span");
    label.textContent = cue.start.toFixed(1) + "–" + cue.end.toFixed(1) + "s · " +
      cue.action + " · " + cue.propId;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "Remove";
    remove.onclick = () => {
      try {
        const draft = readSceneDraft();
        draft.objectActionCues = (draft.objectActionCues || []).filter((item) => item.id !== cue.id);
        document.querySelector("#scene-json").value = JSON.stringify(draft, null, 2);
        syncObjectActionCueControls(draft);
      } catch (error) {
        showToast("Could not remove object cue: " + error.message);
      }
    };
    row.append(label, remove);
    list.append(row);
  }
}
function addObjectActionCueFromControls() {
  try {
    const draft = readSceneDraft();
    const action = document.querySelector("#object-action-action").value;
    const actorId = document.querySelector("#object-action-actor").value;
    const propId = document.querySelector("#object-action-prop").value;
    if (!actorId || !propId) throw new Error("Choose an actor and a prop first.");
    const cue = {
      id: "object-action-" + Date.now(),
      action,
      start: Number(document.querySelector("#object-action-start").value),
      end: Number(document.querySelector("#object-action-end").value),
      actorId,
      propId,
      priority: Number(document.querySelector("#object-action-priority").value),
    };
    if (action === "handoff") {
      cue.toActorId = document.querySelector("#object-action-receiver").value;
      if (!cue.toActorId) throw new Error("Choose the receiving actor for a handoff.");
    }
    draft.objectActionCues = validateObjectActionCues(
      [...(draft.objectActionCues || []), cue],
      { duration: draft.duration, actorIds: draft.actors.map((actor) => actor?.id) },
    );
    document.querySelector("#scene-json").value = JSON.stringify(draft, null, 2);
    syncObjectActionCueControls(draft);
    status.textContent = "Object action cue authored · apply to preview";
  } catch (error) {
    showToast("Object action cue could not be added: " + error.message);
  }
}
function updateObjectTrackingDraft() {
  try {
    const draft = readSceneDraft();
    const index = Number(document.querySelector("#smart-tracking-shot").value);
    const entry = draft.cameraShots[index];
    if (!entry) throw new Error("Choose a camera shot first.");
    const propId = document.querySelector("#object-tracking-prop").value;
    const fallbackActorId = document.querySelector("#object-tracking-fallback").value;
    if (!propId) delete entry.objectTarget;
    else entry.objectTarget = {
      id: propId,
      ...(fallbackActorId ? { fallbackActorId } : {}),
    };
    document.querySelector("#scene-json").value = JSON.stringify(draft, null, 2);
    syncSmartTrackingControls(draft);
    status.textContent = propId
      ? "Object target added to camera shot · apply to preview"
      : "Object target cleared · apply to preview";
  } catch (error) {
    showToast("Object target could not be updated: " + error.message);
  }
}
function writeSceneDraft(candidate) {
  document.querySelector("#scene-name").value =
    candidate.name || "Untitled Scene";
  document.querySelector("#scene-duration").value = String(
    candidate.duration || 10,
  );
  document.querySelector("#scene-json").value = JSON.stringify(
    candidate,
    null,
    2,
  );
  renderSceneEventList(candidate);
  syncSmartTrackingControls(candidate);
  syncDialogueCueControls(candidate);
  syncObjectActionCueControls(candidate);
}
function activateScene(candidate) {
  shot = validateSceneDraft(candidate);
  playhead = 0;
  predictiveMotionTracker.reset();
  playing = false;
  fired.clear();
  actorOverrides.clear();
  cameraOverride = null;
  cameraOverrideAt = Infinity;
  cameraFovOverride = null;
  scriptedShake = null;
  restart();
  document.querySelector("#timeline").max = String(shot.duration);
  updateTimeline();
  updateMixerTimeScales();
  status.textContent = "Scene applied · " + (shot.name || "Untitled Scene");
  writeSceneDraft(shot);
  timelineEditor?.setScene();
  renderAudioClipSelect();
  for (const clip of shot.audioClips || []) {
    const asset = audioAssets.get(clip.assetId);
    if (asset && !decodedAudioBuffers.has(asset.id))
      void decodeAudioAsset(asset).catch((error) => showToast("Audio media could not be loaded: " + error.message));
  }
}
function refreshSceneLibrary() {
  const select = document.querySelector("#scene-library");
  let saved = [];
  try {
    saved = JSON.parse(localStorage.getItem(SCENE_LIBRARY_KEY) || "[]");
    if (!Array.isArray(saved)) saved = [];
  } catch {
    saved = [];
  }
  select.replaceChildren();
  if (!saved.length) {
    const option = document.createElement("option");
    option.value = "";
    option.textContent = "No saved scenes";
    select.append(option);
    return;
  }
  saved
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .forEach((item) => {
      const option = document.createElement("option");
      option.value = item.id;
      option.textContent = item.name;
      select.append(option);
    });
}
function initSceneEditor() {
  writeSceneDraft(shot);
  timelineEditor = createTimelineEditor({
    root: document.querySelector("#timeline-editor"),
    getScene: () => shot,
    getPlayhead: () => playhead,
    onSeek: (time) => {
      pause();
      audioTimeline.sync(shot, time, false, 1, true);
      predictiveMotionTracker.reset();
      playhead = time;
      fired.clear();
      shot.events.forEach((event, index) => { if (event.time <= playhead) fired.add(index); });
      if (physicsEnabled && physicsSystem) {
        try {
          reconstructPhysicsAtTime(playhead);
        } catch (error) {
          physicsSystem.resetAllProps();
          interactionRuntimeState.clear();
          console.error("Physics timeline reconstruction failed:", error);
          showToast("Physics rewind could not be reconstructed: " + error.message);
        }
      }
      applyTime(playhead, true);
      applyPropAnimationTracks(playhead);
      applyAssetAnimationTracks(playhead);
      if (Array.isArray(shot.manualPerformance) && shot.manualPerformance.length) applyManualPerformanceAt(playhead);
      audioTimeline.sync(shot, playhead, false, 1, true);
      updateTimeline();
    },
    onChange: (next) => {
      predictiveMotionTracker.reset();
      shot = next;
      if (!Array.isArray(shot.audioClips)) shot.audioClips = [];
      audioTimeline.sync(shot, playhead, false, 1, true);
      for (const actor of actors.values()) {
        const definition = shot.actors.find((item) => item.id === actor.def.id);
        if (definition) actor.def = definition;
      }
      playhead = Math.min(playhead, shot.duration);
      writeSceneDraft(shot);
      renderAudioClipSelect();
      applyTime(playhead, true);
      applyPropAnimationTracks(playhead);
      applyAssetAnimationTracks(playhead);
      updateTimeline();
      if (Array.isArray(shot.manualPerformance) && shot.manualPerformance.length) applyManualPerformanceAt(playhead);
    },
  });
  refreshSceneLibrary();
  document.querySelector("#audio-import").onclick = () => document.querySelector("#audio-file").click();
  document.querySelector("#audio-file").onchange = async (event) => {
    try { await importAudioMedia(event.target.files?.[0]); }
    catch (error) { showToast("Audio import failed: " + error.message); }
    event.target.value = "";
  };
  document.querySelector("#audio-add-clip").onclick = async () => {
    try { await addAudioClipFromAsset(); }
    catch (error) { showToast("Audio clip could not be added: " + error.message); }
  };
  document.querySelector("#audio-relink-clip").onclick = async () => {
    try { await relinkAudioClip(); }
    catch (error) { showToast("Audio media could not be relinked: " + error.message); }
  };
  document.querySelector("#audio-clip-select").onchange = syncAudioClipFields;
  document.querySelector("#audio-clip-loop").onchange = (event) => updateAudioClipLoop(event.target.checked);
  for (const [id, key] of [["audio-clip-gain","gain"],["audio-clip-speed","speed"],["audio-clip-fade-in","fadeIn"],["audio-clip-fade-out","fadeOut"]]) {
    document.querySelector("#" + id).onchange = (event) => updateAudioClipField(key, event.target.value);
  }
  renderAudioClipSelect();
  document.querySelector("#scene-build-highway-sequence").onclick = () => {
    try {
      const draft = readSceneDraft();
      const metadata = environmentRoot?.userData?.filmEnvironment;
      if (!metadata) throw new Error("Import an SLI production environment first.");
      const routeControl = document.querySelector("#scene-route-target");
      const propControl = document.querySelector("#scene-route-prop");
      document.querySelector("#scene-event-type").value = "environmentRoute";
      syncSceneEventControls();
      const preferredRoute = metadata.routes.find((route) => route.purpose === "vehicle") || metadata.routes[0];
      if (preferredRoute) routeControl.value = preferredRoute.id;
      const preferredProp = importedProps.find((prop) => !prop.attachment);
      if (preferredProp) propControl.value = preferredProp.id;
      const route = metadata.routes.find((item) => item.id === routeControl.value);
      const propId = propControl.value;
      const sequence = buildEnvironmentDriveSequence({
        scene: draft,
        route,
        propId,
        cameraMarkers: metadata.cameraMarkers,
        duration: draft.duration,
        speed: 12,
      });
      activateScene(sequence);
      status.textContent = "Highway drive sequence ready · vehicle route and " +
        sequence.cameraShots.length + " camera-marker shots applied";
    } catch (error) {
      showToast("Highway sequence could not be built: " + error.message);
    }
  };
  document.querySelector("#scene-new").onclick = () => {
    const fresh = cloneScene(shot);
    fresh.name = "Untitled Scene";
    fresh.duration = 10;
    fresh.events = [];
    fresh.dialogueCues = [];
    fresh.audioClips = [];
    activateScene(fresh);
    status.textContent = "New scene created · add events and preview";
  };
  const sceneEventType = document.querySelector("#scene-event-type");
  sceneEventType.onchange = syncSceneEventControls;
  document.querySelector("#environment-camera-marker").onchange = updateSmartTrackingDraft;
  document.querySelector("#smart-tracking-shot").onchange = () => {
    try {
      syncSmartTrackingControls(readSceneDraft());
    } catch (error) {
      showToast("Could not read camera shots: " + error.message);
    }
  };
  document.querySelector("#dialogue-cue-select").onchange = () => {
    try {
      syncDialogueCueControls(readSceneDraft());
    } catch (error) {
      showToast("Could not read dialogue cues: " + error.message);
    }
  };
  document.querySelector("#dialogue-cue-add").onclick = () =>
    saveDialogueCueFromControls(false);
  document.querySelector("#dialogue-cue-update").onclick = () =>
    saveDialogueCueFromControls(true);
  document.querySelector("#dialogue-cue-remove").onclick =
    removeSelectedDialogueCue;
  document.querySelector("#smart-tracking-enabled").onchange =
    updateSmartTrackingDraft;
  document.querySelector("#smart-tracking-predictive-enabled").onchange =
    updateSmartTrackingDraft;
  document.querySelector("#object-tracking-apply").onclick =
    updateObjectTrackingDraft;
  document.querySelector("#object-action-action").onchange = () =>
    syncObjectActionCueControls(readSceneDraft());
  document.querySelector("#object-action-add").onclick = addObjectActionCueFromControls;
  document.querySelector("#smart-tracking-anchor").onchange =
    updateSmartTrackingDraft;
  document.querySelectorAll("#smart-tracking-fields input").forEach((input) => {
    input.oninput = () => {
      const min = document.querySelector("#smart-tracking-min");
      const max = document.querySelector("#smart-tracking-max");
      if (input === min && Number(max.value) < Number(min.value))
        max.value = min.value;
      if (input === max && Number(max.value) < Number(min.value))
        max.value = min.value;
      const horizonOutput = document.querySelector("#smart-tracking-predictive-horizon-value");
      const strengthOutput = document.querySelector("#smart-tracking-predictive-strength-value");
      if (horizonOutput) horizonOutput.textContent = Number(document.querySelector("#smart-tracking-predictive-horizon").value).toFixed(2) + " s";
      if (strengthOutput) strengthOutput.textContent = Math.round(Number(document.querySelector("#smart-tracking-predictive-strength").value) * 100) + "%";
      updateSmartTrackingDraft();
    };
  });
  syncSceneEventControls();
  document.querySelector("#scene-add-event").onclick = () => {
    try {
      const draft = readSceneDraft();
      const time = Number(document.querySelector("#scene-event-time").value);
      if (!Number.isFinite(time) || time < 0 || time > draft.duration)
        throw new Error("Event time must be within the scene duration.");
      const type = document.querySelector("#scene-event-type").value;
      const defaults = {
        actorAction: { actor: selected, action: "Punch", fadeIn: 0.08 },
        propAction: {
          propId: document.querySelector("#scene-prop-target").value,
          clip: document.querySelector("#scene-prop-clip").value,
          fadeIn: THREE.MathUtils.clamp(
            Number(document.querySelector("#scene-prop-fade").value) || 0.2,
            0,
            5,
          ),
          speed: THREE.MathUtils.clamp(
            Number(document.querySelector("#scene-prop-speed").value) || 1,
            0.05,
            4,
          ),
          loop: document.querySelector("#scene-prop-loop").checked,
        },
        environmentRoute: (() => {
          const loopMode = document.querySelector("#scene-route-loop").value;
          const end = Number(document.querySelector("#scene-route-end").value);
          if (!Number.isFinite(end) || end <= time || end > draft.duration)
            throw new Error("Vehicle route end time must be after its start and within the scene duration.");
          return {
            routeId: document.querySelector("#scene-route-target").value,
            propId: document.querySelector("#scene-route-prop").value,
            end,
            speed: Number(document.querySelector("#scene-route-speed").value),
            ...(loopMode === "auto" ? {} : { loop: loopMode === "true" }),
            forwardAxis: document.querySelector("#scene-route-forward").value,
          };
        })(),
        assetAnimation: (() => {
          const [targetType, targetId] = document
            .querySelector("#scene-asset-target")
            .value.split(":", 2);
          return {
            targetType,
            targetId,
            clip: document.querySelector("#scene-asset-clip").value,
            fadeIn: THREE.MathUtils.clamp(
              Number(document.querySelector("#scene-asset-fade").value) || 0.2,
              0,
              5,
            ),
            speed: THREE.MathUtils.clamp(
              Number(document.querySelector("#scene-asset-speed").value) || 1,
              0.05,
              4,
            ),
            loop: document.querySelector("#scene-asset-loop").checked,
          };
        })(),
        speedRamp: { speed: 0.25, duration: 2, rampIn: 0.2, rampOut: 0.2 },
        cameraShake: { intensity: 3, duration: 0.4 },
        cameraFOV: { value: 35 },
        cameraMode: {
          value: document.querySelector("#scene-camera-mode").value,
        },
        vfx: { effect: "sparks", actor: selected },
        lightFlash: { duration: 0.2 },
        sfx: {},
      };
      draft.events.push({ time, type, ...defaults[type] });
      draft.events.sort((a, b) => a.time - b.time);
      document.querySelector("#scene-json").value = JSON.stringify(
        draft,
        null,
        2,
      );
      renderSceneEventList(draft);
      status.textContent = "Added " + type + " event";
    } catch (error) {
      showToast("Could not add event: " + error.message);
    }
  };
  for (const [inputId, outputId, formatter] of [
    ["multi-subject-spacing", "multi-subject-spacing-value", (value) => value.toFixed(2) + " m"],
    ["multi-subject-margin", "multi-subject-margin-value", (value) => value.toFixed(2) + "×"],
    ["multi-subject-min", "multi-subject-min-value", (value) => value.toFixed(1) + " m"],
    ["multi-subject-max", "multi-subject-max-value", (value) => value.toFixed(1) + " m"],
    ["multi-subject-smoothing", "multi-subject-smoothing-value", (value) => value.toFixed(1).replace(/\\.0$/, "")],
  ]) {
    const input = document.querySelector("#" + inputId);
    const output = document.querySelector("#" + outputId);
    input.addEventListener("input", () => {
      if (output) output.textContent = formatter(Number(input.value));
    });
  }
  document.querySelector("#multi-subject-apply").onclick = () => {
    try {
      const draft = readSceneDraft();
      const shotIndex = Number(
        document.querySelector("#smart-tracking-shot").value,
      );
      if (!Number.isInteger(shotIndex) || !draft.cameraShots[shotIndex])
        throw new Error("Choose a camera shot first.");
      const requiredActorIds = document
        .querySelector("#multi-subject-actors")
        .value.split(",")
        .map((id) => id.trim())
        .filter(Boolean);
      const optionalActorIds = document
        .querySelector("#multi-subject-optional-actors")
        .value.split(",")
        .map((id) => id.trim())
        .filter(Boolean);
      const subjects = [
        ...requiredActorIds.map((actorId, index) => ({
          actorId,
          required: true,
          priority: Math.max(51, 100 - index),
        })),
        ...optionalActorIds.map((actorId, index) => ({
          actorId,
          required: false,
          priority: Math.max(0, 50 - index),
        })),
      ];
      const config = validateMultiSubjectTracking(
        {
          enabled: true,
          subjects,
          spacing: Number(
            document.querySelector("#multi-subject-spacing").value,
          ),
          margin: Number(document.querySelector("#multi-subject-margin").value),
          minDistance: Number(
            document.querySelector("#multi-subject-min").value,
          ),
          maxDistance: Number(
            document.querySelector("#multi-subject-max").value,
          ),
          smoothing: Number(
            document.querySelector("#multi-subject-smoothing").value,
          ),
        },
        draft.actors.map((actor) => actor?.id),
      );
      draft.cameraShots[shotIndex] = {
        ...draft.cameraShots[shotIndex],
        multiSubjectTracking: config,
      };
      document.querySelector("#scene-json").value = JSON.stringify(
        draft,
        null,
        2,
      );
      syncSmartTrackingControls(draft);
      document.querySelector("#multi-subject-status").textContent =
        "Group tracking added to Shot " +
        (shotIndex + 1) +
        ". Select Apply & Preview to activate it.";
      status.textContent =
        "Group tracking authored · apply the scene to preview";
    } catch (error) {
      showToast("Could not configure group tracking: " + error.message);
    }
  };
  document.querySelector("#scene-apply").onclick = () => {
    try {
      activateScene(readSceneDraft());
    } catch (error) {
      showToast("Scene not applied: " + error.message);
    }
  };
  document.querySelector("#scene-save").onclick = () => {
    try {
      const draft = validateSceneDraft(readSceneDraft());
      const saved = JSON.parse(localStorage.getItem(SCENE_LIBRARY_KEY) || "[]");
      const item = {
        id: String(Date.now()) + "-" + Math.random().toString(36).slice(2, 7),
        name: draft.name || "Untitled Scene",
        scene: draft,
        updatedAt: Date.now(),
      };
      saved.push(item);
      localStorage.setItem(SCENE_LIBRARY_KEY, JSON.stringify(saved));
      refreshSceneLibrary();
      document.querySelector("#scene-library").value = item.id;
      status.textContent = "Scene saved on this device";
    } catch (error) {
      showToast("Scene could not be saved: " + error.message);
    }
  };
  document.querySelector("#scene-load").onclick = () => {
    try {
      const id = document.querySelector("#scene-library").value;
      const saved = JSON.parse(localStorage.getItem(SCENE_LIBRARY_KEY) || "[]");
      const item = saved.find((entry) => entry.id === id);
      if (!item) throw new Error("Choose a saved scene first.");
      writeSceneDraft(cloneScene(item.scene));
      status.textContent = "Loaded draft · press Apply & Preview";
    } catch (error) {
      showToast("Scene could not be loaded: " + error.message);
    }
  };
  document.querySelector("#scene-export").onclick = () => {
    try {
      const draft = validateSceneDraft(readSceneDraft());
      const blob = new Blob([JSON.stringify(draft, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const filename =
        (draft.name || "scene")
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "") || "scene";
      link.href = url;
      link.download = filename + ".json";
      link.click();
      URL.revokeObjectURL(url);
      status.textContent = "Scene JSON exported";
    } catch (error) {
      showToast("Scene could not be exported: " + error.message);
    }
  };
  document.querySelector("#scene-import").onclick = () =>
    document.querySelector("#scene-json-file").click();
  document.querySelector("#scene-json-file").onchange = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const candidate = JSON.parse(await file.text());
      validateSceneDraft(candidate);
      writeSceneDraft(candidate);
      status.textContent = "Imported draft · press Apply & Preview";
    } catch (error) {
      showToast("Invalid scene file: " + error.message);
    }
    event.target.value = "";
  };
  document.querySelector("#scene-json").oninput = () => {
    try {
      const draft = readSceneDraft();
      renderSceneEventList(draft);
      syncSmartTrackingControls(draft);
    } catch {
      document.querySelector("#scene-event-list").textContent =
        "JSON has errors — correct it before applying.";
    }
  };
}

function buildUI() {
  refreshActorList();
  setupMovementJoystick();
  initSceneEditor();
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
  const lens = document.querySelector("#lens-fov");
  const lensValue = document.querySelector("#lens-fov-value");
  lens.oninput = () => {
    lensFov = THREE.MathUtils.clamp(Number(lens.value), 24, 85);
    cameraFovOverride = null;
    camera.fov = lensFov;
    camera.updateProjectionMatrix();
    lensValue.textContent = lensFov + "°";
  };
  const blurToggle = document.querySelector("#cinematic-blur");
  blurToggle.onchange = (e) => {
    cinematicBlur = e.target.checked;
    status.textContent = cinematicBlur
      ? "Cinematic blur enabled"
      : "Cinematic blur disabled";
  };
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
  document.querySelector("#tracking-mode").onchange = (e) =>
    setCameraMode(e.target.value);
  document.querySelector("#free-look").onchange = (e) =>
    setFreeLook(e.target.checked);
  document.querySelector("#camera-shake").onchange = (e) =>
    (cameraShake = e.target.checked);
  document.querySelectorAll("[data-vfx]").forEach((button) => {
    button.onclick = () => {
      const type = button.dataset.vfx;
      if (spawnVFX(type)) status.textContent = "VFX · " + type.toUpperCase();
    };
  });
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
  document.querySelector("#import-background").onclick = () =>
    document.querySelector("#background-file").click();
  document.querySelector("#background-file").onchange = (e) => {
    const file = e.target.files?.[0];
    if (file) applyBackgroundImage(file);
    e.target.value = "";
  };
  document.querySelector("#import-environment").onclick = () =>
    document.querySelector("#environment-file").click();
  document.querySelector("#import-environment-package").onclick = () => document.querySelector("#environment-package-files").click();
  document.querySelector("#environment-package-files").onchange = (e) => {
    const files = [...(e.target.files || [])];
    const manifest = files.find(file => /\\.json$/i.test(file.name));
    const geometry = files.find(file => /\\.glb$/i.test(file.name));
    if (manifest && geometry) void importEnvironmentPackage(manifest, geometry);
    else if (files.length) showToast("Select both the environment manifest JSON and matching GLB.");
    e.target.value = "";
  };
  document.querySelector("#environment-file").onchange = (e) => {
    const file = e.target.files?.[0];
    if (file) void importEnvironment(file);
    e.target.value = "";
  };
  document.querySelector("#environment-scale").oninput = (e) =>
    applyEnvironmentScale(e.target.value);
  document.querySelector("#import-skybox").onclick = () =>
    document.querySelector("#skybox-file").click();
  document.querySelector("#skybox-file").onchange = (e) => {
    const file = e.target.files?.[0];
    if (file) importSkybox(file);
    e.target.value = "";
  };
  document.querySelector("#import-floor-texture").onclick = () =>
    document.querySelector("#floor-texture-file").click();
  document.querySelector("#floor-texture-file").onchange = (e) => {
    const file = e.target.files?.[0];
    if (file) importFloorTexture(file);
    e.target.value = "";
  };
  document.querySelector("#floor-tiling").oninput = (e) => {
    const n = Number(e.target.value);
    if (floorTexture) floorTexture.repeat.set(n, n);
    document.querySelector("#floor-tiling-value").textContent = n + "×";
  };
  document.querySelector("#floor-surface").oninput = (e) =>
    applyFloorSurface(e.target.value);
  document.querySelector("#import-background-plane").onclick = () =>
    document.querySelector("#background-plane-file").click();
  document.querySelector("#background-plane-file").onchange = (e) => {
    const file = e.target.files?.[0];
    if (file) importBackgroundPlane(file);
    e.target.value = "";
  };
  document.querySelectorAll("[data-ground]").forEach((b) => {
    b.onclick = () => setGround(b.dataset.ground);
  });
  document.querySelector("#spawn-crate").onclick = () =>
    spawnNativeProp("crate");
  document.querySelector("#spawn-barrel").onclick = () =>
    spawnNativeProp("barrel");
  document.querySelector("#spawn-wall").onclick = () => spawnNativeProp("wall");
  document.querySelector("#physics-enabled").onchange = (event) =>
    void setPhysicsEnabled(event.target.checked);
  document.querySelector("#physics-gravity").onchange = (event) => {
    const parsed = Number(event.target.value);
    const gravity = THREE.MathUtils.clamp(
      Number.isFinite(parsed) ? parsed : 9.81,
      0,
      30,
    );
    event.target.value = gravity.toFixed(2);
    physicsSystem?.setGravity(gravity);
  };
  for (const id of [
    "physics-body-type",
    "physics-mass",
    "physics-friction",
    "physics-restitution",
  ]) {
    document
      .querySelector("#" + id)
      .addEventListener("change", updateSelectedPhysicsSettings);
  }
  document.querySelector("#physics-reset-selected").onclick = () => {
    const prop = selectedPhysicsProp();
    if (prop) physicsSystem?.resetProp(prop.id);
  };
  document.querySelector("#physics-drop-selected").onclick = () => {
    const prop = selectedPhysicsProp();
    if (!prop || !physicsEnabled || prop.physics?.type === "fixed") return;
    if (physicsSystem?.dropProp(prop.id, 3))
      showToast("Dropped " + prop.name + " from 3 metres.");
  };
  document.querySelector("#delete-selected").onclick = () =>
    void deleteSelectedSceneObject();
  document.querySelector("#director-mode-toggle").onclick = () =>
    setDirectorMode(!directorMode);
  document.querySelectorAll("#transform-inspector input").forEach((input) => {
    input.addEventListener("change", () => {
      if (!selectedSceneObject) return;
      const axis = input.dataset.axis;
      const value = Number(input.value);
      if (!Number.isFinite(value)) return syncTransformInspector();
      transformStart = { position: selectedSceneObject.position.clone() };
      if (input.dataset.group === "position")
        selectedSceneObject.position[axis] = value;
      else if (input.dataset.group === "rotation")
        selectedSceneObject.rotation[axis] = THREE.MathUtils.degToRad(value);
      else selectedSceneObject.scale[axis] = Math.max(0.001, value);
      selectedSceneObject.updateWorldMatrix(true, true);
      persistSelectedTransform();
    });
  });
  document.querySelectorAll("[data-transform-mode]").forEach((button) => {
    button.onclick = () => {
      transformControls.setMode(button.dataset.transformMode);
      document.querySelectorAll("[data-transform-mode]").forEach((item) => {
        item.classList.toggle("active", item === button);
      });
    };
  });
  document.querySelector("#pose-bone").onchange = syncPoseInspector;
  ["#pose-rotation-x", "#pose-rotation-y", "#pose-rotation-z"].forEach(
    (selector) => {
      document
        .querySelector(selector)
        .addEventListener("change", updateSelectedBonePose);
    },
  );
  document.querySelector("#pose-reset-joint").onclick = resetSelectedBonePose;
  document.querySelector("#pose-reset-all").onclick = () => {
    resetActorPose(actorForPoseEditor());
    syncPoseInspector();
  };
  document.querySelector("#pose-save").onclick = () =>
    void persistActorPose(actorForPoseEditor());
  document.querySelector("#pose-add-keyframe").onclick = () =>
    addPoseKeyframe();
  document.querySelector("#pose-clear-keyframes").onclick = () =>
    clearPoseKeyframes();
  document.querySelector("#ik-target-limb").onchange = syncIKInspector;
  document.querySelector("#ik-enable-target").onclick = toggleSelectedIKTarget;
  document.querySelector("#ik-viewport-toggle").onclick = () => {
    const actor = actorForPoseEditor();
    const key = document.querySelector("#ik-target-limb")?.value;
    if (!actor?.ikTargets?.[key] || !ikChainFor(actor, key)) return;
    if (!directorMode) {
      setDirectorMode(true);
      ikGizmoRequested = true;
    } else {
      ikGizmoRequested = !ikGizmoRequested;
    }
    syncIKInspector();
  };
  ["#ik-target-x", "#ik-target-y", "#ik-target-z"].forEach((selector) => {
    document
      .querySelector(selector)
      .addEventListener("change", updateSelectedIKTarget);
  });
  document.querySelector("#align-character-to-surface-now").onclick = () => {
    const actor = actorForPoseEditor();
    if (!actor) return showToast("Select a character first.");
    if (!directorMode) setDirectorMode(true);
    surfaceAlignmentPending = actor;
    showToast(
      "Tap a floor, slope, wall or ceiling to align the selected character.",
    );
  };
  document.querySelector("#align-characters-to-surface").onchange = (event) => {
    const status = document.querySelector("#character-surface-status");
    if (status)
      status.textContent = event.target.checked
        ? "New character placements will align to the clicked surface."
        : "New character placements will remain upright.";
  };
  document.querySelector("#attach-actor").onchange = renderBoneOptions;
  document.querySelector("#attach-to-bone").onclick = attachSelectedProp;
  document.querySelector("#detach-prop").onclick = detachSelectedProp;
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
  renderAttachmentControls();
  document.querySelector("#slow-mo").onchange = (e) =>
    setSlowMotion(e.target.checked);
  document.querySelector("#animation-category").onchange = (e) => {
    animationCategory = e.target.value;
    drawAnimations();
  };
  document.querySelector("#animation-target").onchange = (e) => {
    animationTargetKey = e.target.value;
    drawAnimations();
  };
  document.querySelector("#retarget-source-import").onclick = () =>
    document.querySelector("#retarget-source-file").click();
  document.querySelector("#retarget-source-file").onchange = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) await loadAnimationSource(file);
  };
  document.querySelector("#retarget-source-apply").onclick = () =>
    applyImportedAnimationToTarget();
  document.querySelector("#animation-play").onclick = () => {
    const target = getAnimationTarget(animationTargetKey);
    const name = document.querySelector("#animation-clip").value;
    if (!target || !name) return;
    if (target.animationTargetKind === "actor") {
      actorOverrides.set(target.def.id, {
        name,
        until:
          target.def.clips.find((clip) => clip.start > playhead + 1e-4)
            ?.start ?? Infinity,
      });
    }
    playAnimationTarget(
      target,
      name,
      0.18,
      document.querySelector("#animation-loop").checked,
    );
    const action = target.actions.get(name);
    if (action)
      action.timeScale =
        Number(document.querySelector("#animation-speed").value) || 1;
    void persistAnimationSetup(target);
    status.textContent = "Playing " + name + " · " + target.displayName;
  };
  document.querySelector("#animation-pause").onclick = () => {
    const target = getAnimationTarget(animationTargetKey);
    if (!target?.active) return;
    target.active.paused = !target.active.paused;
    document.querySelector("#animation-pause").textContent = target.active
      .paused
      ? "Resume"
      : "Pause";
    void persistAnimationSetup(target);
  };
  document.querySelector("#animation-stop").onclick = () => {
    const target = getAnimationTarget(animationTargetKey);
    if (!target?.active) return;
    target.mixer.stopAllAction();
    target.active = null;
    target.activeName = null;
    target.animationSetup = null;
    void persistAnimationSetup(target);
    status.textContent = "Animation stopped";
  };
  document.querySelector("#animation-restart").onclick = () => {
    const target = getAnimationTarget(animationTargetKey);
    const name = document.querySelector("#animation-clip").value;
    if (!target || !name) return;
    if (target.animationTargetKind === "actor") {
      actorOverrides.set(target.def.id, {
        name,
        until:
          target.def.clips.find((clip) => clip.start > playhead + 1e-4)
            ?.start ?? Infinity,
      });
    }
    playAnimationTarget(
      target,
      name,
      0,
      document.querySelector("#animation-loop").checked,
    );
    const action = target.actions.get(name);
    if (action)
      action.timeScale =
        Number(document.querySelector("#animation-speed").value) || 1;
    void persistAnimationSetup(target);
  };
  document.querySelector("#animation-speed").oninput = (e) => {
    const target = getAnimationTarget(animationTargetKey);
    if (target?.active) {
      target.active.timeScale = Number(e.target.value) || 1;
      void persistAnimationSetup(target);
    }
    document.querySelector("#animation-speed-value").textContent =
      Number(e.target.value).toFixed(2) + "×";
  };
  document.querySelector("#animation-loop").onchange = () => {
    const target = getAnimationTarget(animationTargetKey);
    if (!target?.active) return;
    const loop = document.querySelector("#animation-loop").checked;
    target.active.setLoop(
      loop ? THREE.LoopRepeat : THREE.LoopOnce,
      loop ? Infinity : 1,
    );
    target.active.clampWhenFinished = !loop;
    void persistAnimationSetup(target);
  };
  document.querySelector("#play").onclick = () => {
    if (directorMode) setDirectorMode(false);
    else play();
  };
  document.querySelector("#pause").onclick = pause;
  document.querySelector("#restart").onclick = restart;
  document.querySelector("#camera-preview-previous").onclick = () => navigateCameraPreview(-1);
  document.querySelector("#camera-preview-next").onclick = () => navigateCameraPreview(1);
  document.querySelector("#shot-quality-scan").onclick = scanCurrentCameraShot;
  document.querySelector("#camera-monitor-toggle").onclick = (event) => {
    const enabled = document.body.classList.toggle("camera-monitor-guides");
    event.currentTarget.setAttribute("aria-pressed", String(enabled));
    event.currentTarget.textContent = enabled ? "HIDE CAMERA GUIDES" : "SHOW CAMERA GUIDES";
  };
  document.querySelector("#timeline").oninput = (e) => {
    pause();
    playhead = Number(e.target.value);
    predictiveMotionTracker.reset();
    fired.clear();
    shot.events.forEach((event, index) => {
      if (event.time <= playhead) fired.add(index);
    });
    applyTime(playhead, true);
    applyPropAnimationTracks(playhead);
    applyAssetAnimationTracks(playhead);
    if (Array.isArray(shot.manualPerformance) && shot.manualPerformance.length) applyManualPerformanceAt(playhead);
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
  document.querySelector("#move-joystick").hidden = true;
}
function closePanel() {
  document.querySelector("#workflow-drawer").hidden = true;
  document.querySelector("#move-joystick").hidden = false;
  document
    .querySelectorAll("[data-tab]")
    .forEach((b) => b.classList.remove("active"));
}
function setFreeLook(enabled) {
  // This legacy toggle only enables/disables manual OrbitControls input.
  // Free Orbit itself remains trackless and never repositions the camera.
  freeLook = trackingMode === "freeOrbit" && !!enabled;
  controls.enabled = directorMode || freeLook;
  const toggle = document.querySelector("#free-look");
  if (toggle) toggle.checked = freeLook;
  status.textContent = freeLook
    ? "Static camera · manual orbit enabled"
    : "Static camera · locked";
}
function setupMovementJoystick() {
  const base = document.querySelector(".joystick-base");
  const knob = document.querySelector("#move-joystick-knob");
  if (!base || !knob) return;
  let pointerId = null;
  const update = (event) => {
    const rect = base.getBoundingClientRect();
    const radius = rect.width * 0.34;
    const dx = event.clientX - (rect.left + rect.width / 2);
    const dy = event.clientY - (rect.top + rect.height / 2);
    const length = Math.hypot(dx, dy);
    const scale = length > radius ? radius / length : 1;
    const x = dx * scale;
    const y = dy * scale;
    knob.style.transform = "translate(" + x + "px, " + y + "px)";
    joystickInput.set(x / radius, -y / radius);
  };
  const release = (event) => {
    if (pointerId !== event.pointerId) return;
    pointerId = null;
    joystickInput.set(0, 0);
    knob.style.transform = "translate(0, 0)";
    const actor = actors.get(selected);
    const idle = [...(actor?.clips.keys() || [])].find((name) =>
      /^idle/i.test(name),
    );
    if (!playing && actor && idle) playActor(actor, idle, 0.14, true);
  };
  base.addEventListener("pointerdown", (event) => {
    if (pointerId !== null) return;
    pointerId = event.pointerId;
    base.setPointerCapture(event.pointerId);
    update(event);
  });
  base.addEventListener("pointermove", (event) => {
    if (pointerId === event.pointerId) update(event);
  });
  base.addEventListener("pointerup", release);
  base.addEventListener("pointercancel", release);
  base.addEventListener("lostpointercapture", release);
}
function cameraPreviewShotLabel(cameraShot, index) {
  const markerId = cameraShot.environmentMarkerId;
  const marker = environmentRoot?.userData?.filmEnvironment?.cameraMarkers
    ?.find((item) => item.id === markerId);
  return marker?.name || cameraShot.name || cameraShot.preset || ("Shot " + (index + 1));
}
function syncCameraPreviewNavigation() {
  const previous = document.querySelector("#camera-preview-previous");
  const next = document.querySelector("#camera-preview-next");
  const label = document.querySelector("#camera-preview-active");
  const counter = document.querySelector("#camera-preview-count");
  const monitorShot = document.querySelector("#camera-monitor-shot");
  const monitorType = document.querySelector("#camera-monitor-type");
  if (!previous || !next || !label || !counter || !shot) return;
  const navigation = getCameraPreviewNavigation(shot.cameraShots || [], playhead);
  const active = navigation.index >= 0 ? shot.cameraShots[navigation.index] : null;
  previous.disabled = navigation.previousIndex < 0;
  next.disabled = navigation.nextIndex < 0;
  counter.textContent = navigation.index < 0
    ? "NO ACTIVE SHOT"
    : "SHOT " + String(navigation.index + 1).padStart(2, "0") + " / " + String(shot.cameraShots.length).padStart(2, "0");
  label.textContent = active
    ? cameraPreviewShotLabel(active, navigation.index) + " · " + Number(active.start).toFixed(1) + "–" + Number(active.end).toFixed(1) + "s"
    : "No camera shot at this time";
  if (monitorShot) monitorShot.textContent = active
    ? cameraPreviewShotLabel(active, navigation.index).toUpperCase()
    : "NO ACTIVE SHOT";
  if (monitorType) {
    const kind = active?.shotType || active?.type || active?.preset || "DIRECTOR";
    monitorType.textContent = String(kind).replace(/[-_]/g, " ").toUpperCase() + " · 16:9";
  }
  const quality = document.querySelector("#shot-quality-summary");
  const details = document.querySelector("#shot-quality-details");
  if (quality && details) {
    if (!active) {
      quality.textContent = "Select a camera shot to review.";
      details.textContent = "";
    } else {
      const metadata = environmentRoot?.userData?.filmEnvironment;
      const marker = metadata?.cameraMarkers?.find((item) => item.id === active.environmentMarkerId) || null;
      const route = metadata?.routes?.find((item) => item.purpose === "vehicle") || metadata?.routes?.[0] || null;
      const assessment = assessCameraShot({ shot: active, marker, route });
      quality.textContent = assessment.status === "attention" ? "ATTENTION · " + assessment.coverage.toUpperCase() : assessment.status === "unknown" ? "ASSESSMENT UNAVAILABLE" : "DIRECTION CHECK · " + assessment.coverage.toUpperCase();
      const activeRouteEvent = (shot.events || []).find((event) => event.type === "environmentRoute" && playhead >= Number(event.time) && playhead < Number(event.end));
      let frameAssessment = null;
      if (activeRouteEvent) {
        const vehicle = importedPropById.get(activeRouteEvent.propId);
        if (vehicle?.model) {
          vehicle.model.updateWorldMatrix(true, true);
          camera.updateMatrixWorld(true);
          const bounds = new THREE.Box3().setFromObject(vehicle.model);
          if (!bounds.isEmpty()) {
            const projected = [];
            for (const x of [bounds.min.x, bounds.max.x]) for (const y of [bounds.min.y, bounds.max.y]) for (const z of [bounds.min.z, bounds.max.z]) {
              projected.push(new THREE.Vector3(x, y, z).project(camera));
            }
            frameAssessment = assessProjectedFrame(projected);
          }
        }
      }
      details.textContent = [
        assessment.duration === null ? null : assessment.duration.toFixed(1) + " sec",
        assessment.focalLengthMm === null ? null : assessment.focalLengthMm.toFixed(0) + " mm · " + assessment.fovDegrees.toFixed(1) + "° FOV",
        assessment.message,
        frameAssessment ? "Vehicle frame check: " + frameAssessment.message : activeRouteEvent ? "Vehicle frame check unavailable." : "Vehicle frame check: no active route event at this time.",
      ].filter(Boolean).join(" · ");
      quality.dataset.status = frameAssessment?.status === "off-frame" || frameAssessment?.status === "edge" ? "attention" : assessment.status;
    }
  }
}
function scanCurrentCameraShot() {
  if (!shot) return;
  const navigation = getCameraPreviewNavigation(shot.cameraShots || [], playhead);
  const cameraShot = navigation.index >= 0 ? shot.cameraShots[navigation.index] : null;
  const metadata = environmentRoot?.userData?.filmEnvironment;
  const marker = metadata?.cameraMarkers?.find((item) => item.id === cameraShot?.environmentMarkerId);
  const routeEvent = (shot.events || []).find((event) =>
    event.type === "environmentRoute" && Number(event.time) < Number(cameraShot?.end) &&
    Number(event.end) > Number(cameraShot?.start) && event.propId
  );
  const vehicle = routeEvent ? importedPropById.get(routeEvent.propId) : null;
  const route = metadata?.routes?.find((item) => item.id === routeEvent?.routeId);
  const quality = document.querySelector("#shot-quality-summary");
  const details = document.querySelector("#shot-quality-details");
  if (!cameraShot || !marker || !routeEvent || !vehicle?.model || !route || !environmentRoot) {
    if (quality) quality.textContent = "SCAN UNAVAILABLE";
    if (details) details.textContent = "This scan needs an imported marker camera, a valid route event, and its vehicle prop.";
    return;
  }
  const start = Math.max(Number(cameraShot.start), Number(routeEvent.time));
  const end = Math.min(Number(cameraShot.end), Number(routeEvent.end));
  if (!(end > start)) {
    if (quality) quality.textContent = "NO ROUTE COVERAGE";
    if (details) details.textContent = "The vehicle route does not overlap this camera shot.";
    return;
  }
  const originalTime = playhead;
  const savedCamera = {
    position: camera.position.clone(), quaternion: camera.quaternion.clone(),
    fov: camera.fov, target: controls.target.clone(),
    baseQuaternion: cameraBaseQuaternion.clone(), shotKey: activeCameraShotKey,
    currentPreset, targetUnavailable: cameraTargetUnavailable,
    baseRoll: baseCameraRoll, cameraOverride, cameraOverrideAt,
  };
  const savedVehicle = { position: vehicle.model.position.clone(), quaternion: vehicle.model.quaternion.clone(), scale: vehicle.model.scale.clone() };
  const samples = [];
  const step = 0.5;
  try {
    const count = Math.max(1, Math.ceil((end - start) / step));
    for (let index = 0; index <= count; index++) {
      const time = Math.min(end - 1e-6, start + index * step);
      applyEnvironmentRouteTracks(time);
      updateCamera(time, true);
      vehicle.model.updateWorldMatrix(true, true);
      camera.updateMatrixWorld(true);
      const bounds = new THREE.Box3().setFromObject(vehicle.model);
      let frame = { status: "unknown" };
      if (!bounds.isEmpty()) {
        const corners = [];
        for (const x of [bounds.min.x, bounds.max.x]) for (const y of [bounds.min.y, bounds.max.y]) for (const z of [bounds.min.z, bounds.max.z])
          corners.push(new THREE.Vector3(x, y, z).project(camera));
        frame = assessProjectedFrame(corners);
      }
      samples.push({ time, status: frame.status });
    }
  } catch (error) {
    if (quality) quality.textContent = "SCAN FAILED";
    if (details) details.textContent = error.message || "The shot scan could not be completed.";
    return;
  } finally {
    applyEnvironmentRouteTracks(originalTime);
    vehicle.model.position.copy(savedVehicle.position);
    vehicle.model.quaternion.copy(savedVehicle.quaternion);
    vehicle.model.scale.copy(savedVehicle.scale);
    vehicle.model.updateWorldMatrix(true, true);
    camera.position.copy(savedCamera.position);
    camera.quaternion.copy(savedCamera.quaternion);
    camera.fov = savedCamera.fov;
    camera.updateProjectionMatrix();
    cameraBaseQuaternion.copy(savedCamera.baseQuaternion);
    activeCameraShotKey = savedCamera.shotKey;
    currentPreset = savedCamera.currentPreset;
    cameraTargetUnavailable = savedCamera.targetUnavailable;
    baseCameraRoll = savedCamera.baseRoll;
    cameraOverride = savedCamera.cameraOverride;
    cameraOverrideAt = savedCamera.cameraOverrideAt;
    controls.target.copy(savedCamera.target);
    camera.updateMatrixWorld(true);
    playhead = originalTime;
  }
  const summary = summarizeShotFrameScan(samples, start, end);
  if (quality) quality.textContent = summary.status === "attention"
    ? "ATTENTION · " + summary.offFrameIntervals.length + " OFF-FRAME INTERVAL(S)"
    : summary.status === "review" ? "REVIEW · " + summary.edgeIntervals.length + " EDGE INTERVAL(S)"
    : summary.status === "clear" ? "CLEAR · VEHICLE STAYS IN FRAME" : "SCAN INCOMPLETE";
  if (details) {
    const formatIntervals = (items) => items.map((item) => item.start.toFixed(1) + "–" + item.end.toFixed(1) + "s").join(", ");
    details.textContent = "Checked " + summary.checkedDuration.toFixed(1) + "s of " + (end - start).toFixed(1) + "s · " +
      summary.inFrameSamples + "/" + summary.sampleCount + " in-frame samples" +
      (summary.offFrameIntervals.length ? " · Off-frame: " + formatIntervals(summary.offFrameIntervals) : "") +
      (summary.edgeIntervals.length ? " · Edge: " + formatIntervals(summary.edgeIntervals) : "");
  }
  status.textContent = "Shot scan complete · " + cameraPreviewShotLabel(cameraShot, navigation.index);
}
function navigateCameraPreview(direction) {
  if (!shot) return;
  const navigation = getCameraPreviewNavigation(shot.cameraShots || [], playhead);
  const index = direction < 0 ? navigation.previousIndex : navigation.nextIndex;
  if (index < 0) return;
  pause();
  playhead = Number(shot.cameraShots[index].start) || 0;
  predictiveMotionTracker.reset();
  fired.clear();
  shot.events.forEach((event, eventIndex) => {
    if (event.time <= playhead) fired.add(eventIndex);
  });
  applyTime(playhead, true);
  applyPropAnimationTracks(playhead);
  applyAssetAnimationTracks(playhead);
  if (Array.isArray(shot.manualPerformance) && shot.manualPerformance.length)
    applyManualPerformanceAt(playhead);
  updateTimeline();
  status.textContent = "Cinematic preview · " + cameraPreviewShotLabel(shot.cameraShots[index], index);
}
function updateTimeline() {
  const slider = document.querySelector("#timeline");
  if (slider && shot) {
    slider.max = shot.duration;
    slider.value = playhead;
    document.querySelector("#timeline-time").textContent =
      playhead.toFixed(1) + "s / " + shot.duration.toFixed(1) + "s";
    syncCameraPreviewNavigation();
    timelineEditor?.setPlayhead();
  }
}
function manualBoneNodes(object) {
  const bones = [];
  object?.traverse?.((node) => {
    if (node.isBone) bones.push(node);
  });
  return bones;
}
function captureManualPerformanceFrame(time) {
  const captureObject = (object, bones) => ({
    position: object.position.toArray(),
    quaternion: object.quaternion.toArray(),
    scale: object.scale.toArray(),
    bones: bones.map((bone) => bone.quaternion.toArray()),
  });
  return {
    time,
    actors: [...actors.values()].map((actor) => ({
      id: actor.def.id,
      ...captureObject(actor.model, actor.bones || []),
    })),
    props: importedProps.map((prop) => ({
      id: prop.id,
      ...captureObject(prop.model, manualBoneNodes(prop.model)),
    })),
    camera: {
      position: camera.position.toArray(),
      quaternion: camera.quaternion.toArray(),
      fov: camera.fov,
      target: controls.target.toArray(),
    },
  };
}
function interpolateArray(a, b, amount) {
  return a.map((value, index) => THREE.MathUtils.lerp(value, b[index], amount));
}
function interpolateQuaternion(a, b, amount) {
  return new THREE.Quaternion(...a).slerp(new THREE.Quaternion(...b), amount);
}
function applyManualPerformanceAt(time) {
  const frames = shot?.manualPerformance;
  if (!Array.isArray(frames) || !frames.length) return false;
  let a = frames[0],
    b = frames[frames.length - 1];
  for (let index = 0; index < frames.length - 1; index++) {
    if (time >= frames[index].time && time <= frames[index + 1].time) {
      a = frames[index];
      b = frames[index + 1];
      break;
    }
  }
  const span = Math.max(0.0001, b.time - a.time);
  const amount = THREE.MathUtils.clamp((time - a.time) / span, 0, 1);
  const applyObject = (object, bones, first, second) => {
    if (!object || !first || !second) return;
    object.position.fromArray(
      interpolateArray(first.position, second.position, amount),
    );
    object.quaternion.copy(
      interpolateQuaternion(first.quaternion, second.quaternion, amount),
    );
    object.scale.fromArray(interpolateArray(first.scale, second.scale, amount));
    bones.forEach((bone, index) => {
      const qa = first.bones?.[index],
        qb = second.bones?.[index];
      if (qa && qb) bone.quaternion.copy(interpolateQuaternion(qa, qb, amount));
    });
    object.updateMatrixWorld(true);
  };
  const actorFramesA = new Map((a.actors || []).map((item) => [item.id, item]));
  const actorFramesB = new Map((b.actors || []).map((item) => [item.id, item]));
  for (const actor of actors.values())
    applyObject(
      actor.model,
      actor.bones || [],
      actorFramesA.get(actor.def.id),
      actorFramesB.get(actor.def.id),
    );
  const propFramesA = new Map((a.props || []).map((item) => [item.id, item]));
  const propFramesB = new Map((b.props || []).map((item) => [item.id, item]));
  for (const prop of importedProps)
    applyObject(
      prop.model,
      manualBoneNodes(prop.model),
      propFramesA.get(prop.id),
      propFramesB.get(prop.id),
    );
  if (a.camera && b.camera) {
    camera.position.fromArray(
      interpolateArray(a.camera.position, b.camera.position, amount),
    );
    camera.quaternion.copy(
      interpolateQuaternion(a.camera.quaternion, b.camera.quaternion, amount),
    );
    camera.fov = THREE.MathUtils.lerp(a.camera.fov, b.camera.fov, amount);
    camera.updateProjectionMatrix();
    controls.target.fromArray(
      interpolateArray(a.camera.target, b.camera.target, amount),
    );
  }
  return true;
}
function startRecording() {
  const b = document.querySelector("#rec");
  if (recorder.recorder?.state === "recording") {
    stopRecording();
    return;
  }
  if (manualRecordingStarting) return;
  manualRecordingStarting = true;
  void (async () => {
    const mode = document.querySelector("#rec-mode")?.value || "manual";
    try {
      await audio.resume();
      const count = document.querySelector("#countdown");
      if (mode === "script") {
        if (recordFromZero) restart();
      } else {
        playing = false;
        manualPerformanceFrames = [];
        manualElapsed = 0;
        manualSampleAccumulator = 0;
        playhead = 0;
        manualRecordingActive = false;
        manualPerformancePlayback = false;
      }
      count.hidden = false;
      for (const n of ["3", "2", "1"]) {
        count.textContent = n;
        await new Promise((r) => setTimeout(r, 700));
      }
      count.hidden = true;
      await recorder.start();
      if (mode === "manual") manualRecordingActive = true;
      b.classList.add("recording");
      b.textContent = "■ STOP";
      if (mode === "script") play();
      else {
        status.textContent = "Recording manual performance · direct the scene";
      }
    } catch (e) {
      manualRecordingActive = false;
      document.querySelector("#countdown").hidden = true;
      status.textContent = e.message;
    } finally {
      manualRecordingStarting = false;
    }
  })();
}
function stopRecording() {
  if (recorder.recorder?.state === "recording") {
    if (manualRecordingActive) {
      manualRecordingActive = false;
      const finalTime = Math.max(
        manualElapsed,
        1 / Math.max(1, shot.fps || 24),
      );
      manualPerformanceFrames.push(captureManualPerformanceFrame(finalTime));
      shot.manualPerformance = manualPerformanceFrames;
      shot.duration = Math.max(Number(shot.duration) || 0, finalTime);
      updateTimeline();
      status.textContent =
        "Manual performance captured · replay using Manual mode";
    }
    recorder.stop();
    pause();
  }
}

async function loadAnimationSource(file) {
  const diagnostics = document.querySelector("#retarget-diagnostics");
  diagnostics.textContent = "Loading source animation rig…";
  try {
    const rawBuffer = await file.arrayBuffer();
    if (!hasGlbSkin(rawBuffer))
      throw new Error("The source GLB must contain a skinned humanoid rig.");
    const retargetTools = await import("@three-ws/retarget");
    const normalized = retargetTools.canonicalizeGLBBones?.(rawBuffer);
    const parseBuffer = normalized?.buffer || rawBuffer;
    const loader = new GLTFLoader();
    const gltf = await loader.parseAsync(parseBuffer, "");
    const rig = inspectImportedRig(gltf.scene);
    if (!rig.skinnedMeshes)
      throw new Error("No skinned mesh was found in the source GLB.");
    if (!gltf.animations?.length)
      throw new Error("The source GLB contains no embedded animation clips.");
    animationSourceAsset = {
      name: file.name,
      scene: gltf.scene,
      animations: createClipRegistry(gltf.animations),
      canonicalizeBoneName: retargetTools.canonicalizeBoneName,
      diagnostics: rig,
    };
    const select = document.querySelector("#retarget-source-clip");
    select.replaceChildren();
    for (const name of animationSourceAsset.animations.keys())
      select.add(new Option(name, name));
    document.querySelector("#retarget-source-apply").disabled = false;
    diagnostics.textContent =
      file.name +
      " · " +
      rig.bones +
      " bones · " +
      rig.skinnedMeshes +
      " skinned mesh(es) · " +
      gltf.animations.length +
      " source clip(s). Choose a target character and clip.";
    status.textContent = "Animation source loaded · " + file.name;
  } catch (error) {
    animationSourceAsset = null;
    document.querySelector("#retarget-source-clip").replaceChildren();
    document.querySelector("#retarget-source-apply").disabled = true;
    diagnostics.textContent = error.message;
    showToast("Animation source could not be loaded: " + error.message);
  }
}
function applyImportedAnimationToTarget() {
  const diagnosticsNode = document.querySelector("#retarget-diagnostics");
  const target = getAnimationTarget(animationTargetKey);
  if (!animationSourceAsset)
    return showToast("Import a source animation GLB first.");
  if (!target || target.animationTargetKind !== "actor")
    return showToast("Select a target character in Animated Asset first.");
  const clipName = document.querySelector("#retarget-source-clip").value;
  const sourceClip = animationSourceAsset.animations.get(clipName);
  if (!sourceClip) return showToast("Select a valid source animation clip.");
  const retargetToolsPromise = import("@three-ws/retarget");
  void retargetToolsPromise
    .then((retargetTools) => {
      const result = retargetSourceClip({
        sourceRoot: animationSourceAsset.scene,
        targetRoot: target.model,
        clip: sourceClip,
        canonicalizeBoneName:
          animationSourceAsset.canonicalizeBoneName ||
          retargetTools.canonicalizeBoneName,
        retargetClip: SkeletonUtils.retargetClip,
        minCoverage: retargetTools.MIN_COVERAGE || 0.5,
      });
      if (!result.clip) {
        const detail = result.diagnostics
          ? " Matched " +
            result.diagnostics.matched +
            "/" +
            result.diagnostics.total +
            " target bones (" +
            Math.round(result.diagnostics.coverage * 100) +
            "%)."
          : "";
        diagnosticsNode.textContent = result.error + detail;
        showToast("Retargeting failed: " + result.error);
        return;
      }
      const baseName = animationSourceAsset.name.replace(/\.glb$/i, "");
      const name = baseName + " · " + clipName;
      let uniqueName = name;
      let suffix = 2;
      while (target.clips.has(uniqueName))
        uniqueName = name + " (" + suffix++ + ")";
      result.clip.name = uniqueName;
      target.clips.set(uniqueName, result.clip);
      target.rigInfo = target.rigInfo || inspectImportedRig(target.model);
      target.rigInfo.lastUserRetarget = result.diagnostics;
      document.querySelector("#animation-clip").value = uniqueName;
      diagnosticsNode.textContent =
        "Retargeted " +
        clipName +
        " → " +
        target.displayName +
        " · " +
        result.diagnostics.matched +
        "/" +
        result.diagnostics.total +
        " bones (" +
        Math.round(result.diagnostics.coverage * 100) +
        "% coverage).";
      drawAnimations();
      document.querySelector("#animation-clip").value = uniqueName;
      status.textContent = "Retargeted animation · " + uniqueName;
    })
    .catch((error) => {
      diagnosticsNode.textContent = error.message;
      showToast("Retargeting failed: " + error.message);
    });
}

function getAnimationTarget(key = animationTargetKey) {
  if (!key) return null;
  if (key.startsWith("actor:")) {
    const actor = actors.get(key.slice(6));
    if (!actor) return null;
    actor.animationTargetKind = "actor";
    actor.displayName = actor.def.label || actor.def.id;
    return actor;
  }
  if (key.startsWith("prop:")) {
    const prop = importedProps.find((item) => item.id === key.slice(5));
    if (!prop?.mixer) return null;
    prop.animationTargetKind = "prop";
    prop.displayName = prop.name;
    return prop;
  }
  return null;
}
function animationTargetOptions() {
  return [
    ...[...actors.values()].map((actor) => ({
      value: "actor:" + actor.def.id,
      label: (actor.def.label || actor.def.id) + " · Character",
    })),
    ...importedProps
      .filter((prop) => prop.mixer && prop.clips.size)
      .map((prop) => ({
        value: "prop:" + prop.id,
        label: prop.name + " · Animated object",
      })),
  ];
}
function drawAnimations() {
  const box = document.querySelector("#animation-actions");
  box.replaceChildren();
  const targetSelect = document.querySelector("#animation-target");
  const clipSelect = document.querySelector("#animation-clip");
  const options = animationTargetOptions();
  const previousTarget = animationTargetKey;
  targetSelect.replaceChildren();
  for (const option of options)
    targetSelect.add(new Option(option.label, option.value));
  if (options.some((option) => option.value === previousTarget))
    targetSelect.value = previousTarget;
  else {
    targetSelect.value = actors.has(selected)
      ? "actor:" + selected
      : options[0]?.value || "";
    animationTargetKey = targetSelect.value;
  }
  const target = getAnimationTarget(animationTargetKey);
  clipSelect.replaceChildren();
  if (!target) {
    clipSelect.add(new Option("No animated assets available", ""));
    for (const id of [
      "animation-play",
      "animation-pause",
      "animation-stop",
      "animation-restart",
    ])
      document.querySelector("#" + id).disabled = true;
    const empty = document.createElement("p");
    empty.className = "asset-empty";
    empty.textContent =
      "Import a character or animated GLB object to inspect its animation clips.";
    box.append(empty);
    return;
  }
  const names = [...target.clips.keys()];
  const setup = target.animationSetup;
  document.querySelector("#animation-loop").checked = setup?.loop ?? true;
  document.querySelector("#animation-speed").value = String(setup?.speed ?? 1);
  document.querySelector("#animation-speed-value").textContent =
    (setup?.speed ?? 1).toFixed(2) + "×";
  if (!names.length)
    clipSelect.add(new Option("No embedded animation clips", ""));
  else {
    for (const name of names) clipSelect.add(new Option(name, name));
    if (target.activeName && target.clips.has(target.activeName))
      clipSelect.value = target.activeName;
  }
  for (const id of [
    "animation-play",
    "animation-pause",
    "animation-stop",
    "animation-restart",
  ])
    document.querySelector("#" + id).disabled = !names.length;
  const info = document.createElement("p");
  info.className = "asset-empty";
  const rig = target.animationTargetKind === "actor" ? target.rigInfo : null;
  const retargetIssue = rig?.retargetDiagnostics?.[0];
  const normalizationLabel = rig?.normalization?.applied
    ? " · Rig names normalized"
    : "";
  info.textContent = names.length
    ? names.length +
      " clip(s) · " +
      target.animationTargetKind +
      (rig
        ? " · " +
          rig.bones +
          " bones / " +
          rig.skinnedMeshes +
          " skinned meshes" +
          normalizationLabel
        : "") +
      " · " +
      (target.activeName ? "Active: " + target.activeName : "Ready")
    : "No playable clips detected. " +
      (retargetIssue?.coverage != null
        ? "Retarget coverage: " +
          Math.round(retargetIssue.coverage * 100) +
          "% (" +
          (retargetIssue.matched ?? 0) +
          "/" +
          (retargetIssue.total ?? 0) +
          " bones). "
        : retargetIssue?.reason
          ? retargetIssue.reason + ". "
          : "") +
      "Detected " +
      (rig?.bones ?? 0) +
      " bones and " +
      (rig?.skinnedMeshes ?? 0) +
      " skinned meshes.";
  box.append(info);
  const a = actors.get(selected);
  if (!a) return;
  const categories = {
    locomotion: [
      { label: "Idle", match: (n) => /idle/i.test(n), loop: true },
      { label: "Walk", match: (n) => /walk|walking/i.test(n), loop: true },
      { label: "Run", match: (n) => /run|running/i.test(n), loop: true },
    ],
    combat: [
      { label: "Punch", match: (n) => /punch/i.test(n) },
      { label: "Kick", match: (n) => /kick/i.test(n) },
      { label: "Dodge", match: (n) => /dodge|evade/i.test(n) },
    ],
    emotes: [
      { label: "Wave", match: (n) => /wave/i.test(n) },
      { label: "Dance", match: (n) => /dance/i.test(n) },
      { label: "Death", match: (n) => /death|die|dying/i.test(n) },
    ],
  };
  (categories[animationCategory] || categories.locomotion).forEach((item) => {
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
      playActor(a, name, 0.18, item.loop === true);
      status.textContent = selected + " · " + item.label + " override";
      box
        .querySelectorAll(".action-button")
        .forEach((x) => x.classList.toggle("active", x === b));
      clipSelect.value = name;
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
function hasGlbSkin(buffer) {
  if (buffer.byteLength < 20) return false;
  const view = new DataView(buffer);
  if (
    view.getUint32(0, true) !== 0x46546c67 ||
    view.getUint32(16, true) !== 0x4e4f534a
  )
    return false;
  const jsonLength = view.getUint32(12, true);
  if (20 + jsonLength > buffer.byteLength) return false;
  try {
    const jsonText = new TextDecoder().decode(
      new Uint8Array(buffer, 20, jsonLength),
    );
    return (JSON.parse(jsonText).skins || []).length > 0;
  } catch {
    return false;
  }
}
function inspectImportedRig(model) {
  let bones = 0;
  let skinnedMeshes = 0;
  model.traverse((node) => {
    if (node.isBone) bones++;
    if (node.isSkinnedMesh) skinnedMeshes++;
  });
  return { bones, skinnedMeshes };
}
function createClipRegistry(animations = []) {
  const clips = new Map();
  for (const [index, clip] of animations.entries()) {
    const base =
      String(clip.name || "Animation " + (index + 1)).trim() ||
      "Animation " + (index + 1);
    let name = base;
    let suffix = 2;
    while (clips.has(name)) name = base + " (" + suffix++ + ")";
    clips.set(name, clip);
  }
  return clips;
}
async function loadCharacterAsset(blob, name, id, persist = false) {
  const loader = new GLTFLoader();
  try {
    const sourceBuffer = await blob.arrayBuffer();
    const hasSkinnedRig = hasGlbSkin(sourceBuffer);
    let retargetTools = null;
    let rigNormalization = {
      applied: false,
      reason: hasSkinnedRig
        ? "Retarget package unavailable"
        : "No skinned rig in GLB",
    };
    if (hasSkinnedRig) {
      try {
        retargetTools = await import("@three-ws/retarget");
      } catch (error) {
        console.warn("Optional animation retargeter unavailable:", error);
      }
    }
    let parseBuffer = sourceBuffer;
    if (retargetTools?.canonicalizeGLBBones) {
      try {
        const normalized = retargetTools.canonicalizeGLBBones(sourceBuffer);
        if (normalized?.buffer) {
          parseBuffer = normalized.buffer;
          rigNormalization = { applied: true };
        } else {
          rigNormalization = {
            applied: false,
            reason: "Canonicalizer returned no normalized buffer",
          };
        }
      } catch (error) {
        rigNormalization = { applied: false, reason: error.message };
        console.warn("Rig normalization skipped:", error);
      }
    }
    const gltf = await loader.parseAsync(parseBuffer, "");
    const model = gltf.scene;
    prepareImportedModel(model);
    const rigStats = inspectImportedRig(model);
    const clips = createClipRegistry(gltf.animations);
    const retargetDiagnostics = [];
    if (!clips.size && rigStats.skinnedMeshes > 0) {
      const canonicalSources = [
        { name: "Idle", file: "idle.json" },
        { name: "Walking", file: "walk.json" },
        { name: "Running", file: "run.json" },
        { name: "Punch", file: "punch.json" },
      ];
      const retargeted = await Promise.all(
        canonicalSources.map(async (source) => {
          try {
            if (!retargetTools) {
              retargetDiagnostics.push({
                name: source.name,
                reason: "Retarget package unavailable",
              });
              return null;
            }
            const response = await fetch(
              "https://three.ws/animations/clips/" + source.file,
            );
            if (!response.ok)
              throw new Error("Animation source unavailable: " + source.file);
            const clip = retargetTools.parseClipJSON(
              await response.json(),
              source.name,
            );
            const result = retargetTools.retargetClipToObject(clip, model);
            if (!result.clip) {
              retargetDiagnostics.push({
                name: source.name,
                coverage: result.coverage,
                matched: result.matched,
                total: result.total,
                dropped: result.dropped,
                reason: "Rig coverage below the retarget threshold",
              });
              console.warn(
                "Retarget coverage too low for",
                source.name,
                result.coverage,
              );
              return null;
            }
            return [source.name, result.clip];
          } catch (error) {
            retargetDiagnostics.push({
              name: source.name,
              reason: error.message,
            });
            console.warn("Animation retarget skipped:", source.name, error);
            return null;
          }
        }),
      );
      for (const entry of retargeted) if (entry) clips.set(entry[0], entry[1]);
    } else if (!clips.size) {
      retargetDiagnostics.push({
        reason:
          "No skinned humanoid mesh found; this asset cannot use humanoid retargeting",
      });
    }
    const actorId = id || "custom-character-" + nextImportedActor++;
    const importedIndex = /^custom-character-(\d+)$/.exec(actorId);
    if (importedIndex)
      nextImportedActor = Math.max(
        nextImportedActor,
        Number(importedIndex[1]) + 1,
      );
    const origin = actors.get(selected)?.model.position || new THREE.Vector3();
    model.position.copy(origin);
    model.visible = !persist;
    model.rotation.y = actors.get(selected)?.model.rotation.y || 0;
    scene.add(model);
    const def = {
      id: actorId,
      label: name.replace(/\.glb$/i, ""),
      spawn: { pos: model.position.toArray(), rotY: model.rotation.y },
      clips: [],
      transform: [
        { time: 0, pos: model.position.toArray() },
        { time: shot.duration, pos: model.position.toArray() },
      ],
    };
    const actor = {
      def,
      model,
      mixer: Object.assign(new THREE.AnimationMixer(model), {
        timeScale: slowMotion ? 0.2 : 1.0,
      }),
      rigInfo: {
        ...rigStats,
        clips: clips.size,
        normalization: rigNormalization,
        retargetDiagnostics,
      },
      clips,
      actions: new Map(),
      active: null,
      activeName: null,
      movementOffset: new THREE.Vector3(),
    };
    actors.set(actorId, actor);
    setupActorRig(actor);
    ensureActorCollision(actor);
    if (physicsEnabled) registerPhysicsActor(actor);
    clampActorToFloor(actor);
    if (persist) {
      try {
        await putAssetRecord({
          id: actorId,
          type: "character",
          name,
          blob,
          animationSetup: actor.animationSetup || null,
          updatedAt: Date.now(),
        });
      } catch (error) {
        showToast(
          "Character loaded, but local persistence failed: " + error.message,
        );
      }
    }
    selected = actorId;
    animationTargetKey = "actor:" + actorId;
    if (persist) {
      if (!directorMode) setDirectorMode(true);
      placementPending = { object: model, kind: "Character", actor };
    }
    refreshActorList();
    drawAnimations();
    renderAttachmentControls();
    status.textContent = "Imported character · " + name;
    if (!clips.size)
      showToast(
        "Character loaded, but no compatible animation could be retargeted.",
      );
    return actors.get(actorId);
  } catch (error) {
    console.error(error);
    showToast("Character import failed: " + error.message);
    throw error;
  }
}
function importCharacter(file) {
  const id = "custom-character-" + nextImportedActor++;
  void loadCharacterAsset(file, file.name, id, true).catch(() => {});
}
async function addImportedProp(
  blob,
  name,
  id,
  persist = false,
  attachment = null,
) {
  const loader = new GLTFLoader();
  try {
    const gltf = await loader.parseAsync(await blob.arrayBuffer(), "");
    const model = gltf.scene;
    prepareImportedModel(model);
    model.position.set(0, 0, 0);
    model.visible = !persist;
    scene.add(model);
    const clips = createClipRegistry(gltf.animations);
    const prop = {
      id: id || "imported-prop-" + Date.now(),
      name,
      model,
      kind: "imported",
      attachment,
      clips,
      mixer: clips.size ? new THREE.AnimationMixer(model) : null,
      actions: new Map(),
      active: null,
      activeName: null,
      physics: { type: "dynamic", mass: 1, friction: 0.7, restitution: 0.05 },
      collisionBox: new THREE.Box3(),
    };
    if (!attachment && !persist) snapObjectToGround(model);
    if (!persist) ensurePropCollision(prop);
    importedProps.push(prop);
    importedPropById.set(prop.id, prop);
    if (persist && !attachment) {
      if (!directorMode) setDirectorMode(true);
      placementPending = { object: model, kind: "Prop", prop };
    }
    if (persist) {
      try {
        await putAssetRecord({
          id: prop.id,
          type: "prop",
          name,
          blob,
          attachment,
          animationSetup: prop.animationSetup || null,
          updatedAt: Date.now(),
        });
      } catch (error) {
        showToast(
          "Prop loaded, but local persistence failed: " + error.message,
        );
      }
    }
    renderWorldProps();
    renderAttachmentControls();
    if (clips.size) animationTargetKey = "prop:" + prop.id;
    drawAnimations();
    status.textContent =
      "Imported prop · " +
      name +
      (clips.size ? " · " + clips.size + " animation clip(s)" : "");
    return prop;
  } catch (error) {
    console.error(error);
    showToast("Prop import failed: " + error.message);
    throw error;
  }
}
function importProp(file) {
  void addImportedProp(
    file,
    file.name,
    "imported-prop-" +
      Date.now() +
      "-" +
      Math.random().toString(36).slice(2, 7),
    true,
  ).catch(() => {});
}
async function restoreAssets(records) {
  for (const record of records) {
    try {
      if (record.type === "native-prop") {
        spawnNativeProp(record.primitive, record);
        continue;
      }
      if (!record.blob) continue;
      if (record.type === "character") {
        const actor = await loadCharacterAsset(
          record.blob,
          record.name,
          record.id,
          false,
        );
        if (record.pose) {
          actor.poseOffsets = record.pose;
          actor.def.pose = record.pose;
        }
        actor.def.poseKeyframes =
          record.poseKeyframes || actor.def.poseKeyframes || [];
        actor.animationSetup = record.animationSetup || null;
        if (record.transform) {
          actor.model.position.fromArray(
            record.transform.position || actor.model.position.toArray(),
          );
          actor.model.rotation.set(
            ...(record.transform.rotation || [0, actor.model.rotation.y, 0]),
          );
          actor.model.scale.fromArray(
            record.transform.scale || actor.model.scale.toArray(),
          );
          if (record.transform.spawn) actor.def.spawn = record.transform.spawn;
          if (record.transform.animationTransform)
            actor.def.transform = record.transform.animationTransform;
          if (record.transform.quaternion)
            actor.model.quaternion.fromArray(record.transform.quaternion);
          actor.poseOffsets =
            record.pose || record.transform.pose || actor.poseOffsets || {};
          actor.def.pose = actor.poseOffsets;
          actor.def.poseKeyframes =
            record.poseKeyframes || record.transform.poseKeyframes || [];
          actor.ikTargets = record.transform.ikTargets || actor.ikTargets || {};
          actor.def.surfaceAlignment =
            record.transform.surfaceAlignment || null;
          restoreActorRestPose(actor);
          applyActorPoseOffsets(actor);
          refreshActorCollision(actor);
        }
      } else if (record.type === "prop") {
        const prop = await addImportedProp(
          record.blob,
          record.name,
          record.id,
          false,
          record.attachment || null,
        );
        prop.physics = record.physics || prop.physics;
        prop.animationSetup = record.animationSetup || null;
        if (record.transform) {
          prop.model.position.fromArray(
            record.transform.position || prop.model.position.toArray(),
          );
          prop.model.rotation.set(...(record.transform.rotation || [0, 0, 0]));
          prop.model.scale.fromArray(
            record.transform.scale || prop.model.scale.toArray(),
          );
          ensurePropCollision(prop, true);
        }
      }
    } catch (error) {
      console.warn("Saved asset could not be restored:", record.name, error);
    }
  }
  for (const prop of importedProps)
    if (prop.attachment) applyPropAttachment(prop, prop.attachment);
}
function renderWorldProps() {
  const list = document.querySelector("#world-props");
  if (!list) return;
  list.replaceChildren();
  if (!importedProps.length) {
    const empty = document.createElement("p");
    empty.className = "asset-empty";
    empty.textContent = "No props yet. Import or spawn a prop.";
    list.append(empty);
    if (shot) {
      syncSmartTrackingControls(shot);
      syncObjectActionCueControls(shot);
    }
    return;
  }
  for (const prop of importedProps) {
    const item = document.createElement("div");
    item.className = "asset-item";
    item.textContent = prop.name + (prop.attachment ? " · attached" : "");
    list.append(item);
  }
  if (shot) {
    syncSmartTrackingControls(shot);
    syncObjectActionCueControls(shot);
  }
}
function renderAttachmentControls() {
  const propSelect = document.querySelector("#attach-prop");
  const actorSelect = document.querySelector("#attach-actor");
  if (!propSelect || !actorSelect) return;
  propSelect.replaceChildren();
  const props = importedProps.filter((p) => p.kind === "imported");
  for (const prop of props) propSelect.add(new Option(prop.name, prop.id));
  if (!props.length) propSelect.add(new Option("No imported props", ""));
  actorSelect.replaceChildren();
  for (const [id, actor] of actors)
    actorSelect.add(new Option(actor.def.label || id, id));
  if (!actors.size) actorSelect.add(new Option("No characters", ""));
  if (selected && actors.has(selected)) actorSelect.value = selected;
  renderBoneOptions();
}
function renderBoneOptions() {
  const boneSelect = document.querySelector("#attach-bone");
  const actorId = document.querySelector("#attach-actor")?.value;
  if (!boneSelect) return;
  boneSelect.replaceChildren();
  const actor = actors.get(actorId);
  const bones = [];
  actor?.model.traverse((node) => {
    if (node.isBone) bones.push(node);
  });
  bones.sort((a, b) => a.name.localeCompare(b.name));
  for (const bone of bones) boneSelect.add(new Option(bone.name, bone.name));
  if (!bones.length) boneSelect.add(new Option("No bones found", ""));
  const preferred =
    bones.find((bone) => /right.?hand/i.test(bone.name)) ||
    bones.find((bone) => /hand/i.test(bone.name));
  if (preferred) boneSelect.value = preferred.name;
}
function findBone(actorId, boneName) {
  const actor = actors.get(actorId);
  let found = null;
  actor?.model.traverse((node) => {
    if (!found && node.isBone && node.name === boneName) found = node;
  });
  return found;
}
async function persistPropAttachment(prop) {
  try {
    const record = (await getAssetRecords()).find(
      (item) => item.id === prop.id,
    );
    if (record)
      await putAssetRecord({
        ...record,
        attachment: prop.attachment,
        updatedAt: Date.now(),
      });
  } catch (error) {
    showToast("Could not save prop attachment: " + error.message);
  }
}
function applyPropAttachment(prop, attachment) {
  const bone = findBone(attachment.actorId, attachment.boneName);
  if (!bone) return false;
  bone.attach(prop.model);
  prop.model.position.set(0, 0, 0);
  prop.model.rotation.set(0, 0, 0);
  prop.attachment = attachment;
  return true;
}
function attachSelectedProp() {
  const prop = importedProps.find(
    (p) => p.id === document.querySelector("#attach-prop").value,
  );
  const actorId = document.querySelector("#attach-actor").value;
  const boneName = document.querySelector("#attach-bone").value;
  if (!prop || !actorId || !boneName)
    return showToast("Select an imported prop, character, and bone first.");
  if (!applyPropAttachment(prop, { actorId, boneName }))
    return showToast("That bone could not be found on the selected character.");
  void persistPropAttachment(prop);
  renderWorldProps();
  status.textContent = prop.name + " attached to " + boneName;
}
function detachSelectedProp() {
  const prop = importedProps.find(
    (p) => p.id === document.querySelector("#attach-prop").value,
  );
  if (!prop) return;
  scene.attach(prop.model);
  prop.attachment = null;
  void persistPropAttachment(prop);
  renderWorldProps();
  status.textContent = "Prop detached";
}
async function removeCharacter(id) {
  const actor = actors.get(id);
  if (!actor) return;
  for (const prop of importedProps) {
    if (prop.attachment?.actorId === id) {
      scene.attach(prop.model);
      prop.attachment = null;
      void persistPropAttachment(prop);
    }
  }
  if (selectedSceneObject === actor.model) setSelectedSceneObject(null);
  actor.mixer.stopAllAction();
  actor.mixer.uncacheRoot(actor.model);
  scene.remove(actor.model);
  disposeObjectResources(actor.model);
  physicsSystem?.removeActorProxy(id);
  actors.delete(id);
  if (id.startsWith("custom-character-"))
    await deleteAssetRecord(id).catch((error) => showToast(error.message));
  else
    await putAssetRecord({
      id: "removed:" + id,
      type: "removed-actor",
      name: id,
      updatedAt: Date.now(),
    }).catch((error) => showToast(error.message));
  actorOverrides.delete(id);
  selected = actors.has("hero1") ? "hero1" : actors.keys().next().value || null;
  refreshActorList();
  drawAnimations();
  renderAttachmentControls();
  if (selected) applyCamera(currentPreset, selected);
  status.textContent = "Character removed";
}
function setGround(type) {
  const styles = {
    grid: { color: 0x182333, roughness: 0.92, grid: true },
    concrete: { color: 0x777d82, roughness: 0.96, grid: false },
    grass: { color: 0x315d39, roughness: 1, grid: false },
  };
  const style = styles[type] || styles.grid;
  floor.material.color.setHex(style.color);
  floor.material.roughness = style.roughness;
  grid.visible = environmentRoot ? false : style.grid;
  floor.visible = !environmentRoot;
  document
    .querySelectorAll("[data-ground]")
    .forEach((b) => b.classList.toggle("active", b.dataset.ground === type));
}
function applyBackgroundImage(file) {
  if (!file.type.startsWith("image/"))
    return showToast("Choose a valid image file.");
  const url = URL.createObjectURL(file);
  new THREE.TextureLoader().load(
    url,
    (texture) => {
      texture.colorSpace = THREE.SRGBColorSpace;
      if (backgroundPlate) backgroundPlate.dispose();
      backgroundPlate = texture;
      scene.background = texture;
      sampleBackgroundFogColor(texture);
      URL.revokeObjectURL(url);
      status.textContent = "Background plate · " + file.name;
    },
    undefined,
    (error) => {
      URL.revokeObjectURL(url);
      showToast("Background image failed to load.");
      console.error(error);
    },
  );
}
function spawnNativeProp(type, restoreRecord = null) {
  if (!directorMode && !restoreRecord) setDirectorMode(true);
  const material = new THREE.MeshStandardMaterial({
    color: type === "barrel" ? 0x9a633e : type === "wall" ? 0x8a929c : 0x8d6a43,
    roughness: 0.82,
  });
  let geometry, name;
  if (type === "barrel") {
    geometry = new THREE.CylinderGeometry(0.55, 0.55, 1.35, 18);
    name = "Barrel";
  } else if (type === "wall") {
    geometry = new THREE.BoxGeometry(5, 3, 0.3);
    name = "Wall";
  } else {
    geometry = new THREE.BoxGeometry(1.2, 1.2, 1.2);
    name = "Crate";
  }
  const model = new THREE.Mesh(geometry, material);
  model.castShadow = true;
  model.receiveShadow = true;
  model.position.set(0, 0, 0);
  model.visible = !!restoreRecord;
  scene.add(model);
  const prop = {
    id:
      restoreRecord?.id || "native-" + Date.now() + "-" + importedProps.length,
    name,
    model,
    kind: "native",
    primitive: type,
    attachment: null,
    physics: restoreRecord?.physics || {
      type: type === "wall" ? "fixed" : "dynamic",
      mass: type === "barrel" ? 4 : 1,
      friction: 0.7,
      restitution: 0.05,
    },
    collisionBox: new THREE.Box3(),
  };
  if (restoreRecord?.transform) {
    model.position.fromArray(restoreRecord.transform.position || [0, 0, 0]);
    model.rotation.set(...(restoreRecord.transform.rotation || [0, 0, 0]));
    model.scale.fromArray(restoreRecord.transform.scale || [1, 1, 1]);
  } else {
    snapObjectToGround(model);
  }
  ensurePropCollision(prop, true);
  importedProps.push(prop);
  importedPropById.set(prop.id, prop);
  if (!restoreRecord) placementPending = { object: model, kind: "Prop", prop };
  renderWorldProps();
  renderAttachmentControls();
  status.textContent = restoreRecord
    ? "Restored " + name
    : "Tap the ground to place " + name;
}
function pingActor(actor) {
  if (locatorPing) {
    scene.remove(locatorPing.group);
    locatorPing.group.traverse((node) => {
      node.geometry?.dispose();
      if (node.material) node.material.dispose();
    });
  }
  const group = new THREE.Group();
  const ringMaterial = new THREE.MeshBasicMaterial({
    color: 0x54f0c7,
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const beamMaterial = new THREE.MeshBasicMaterial({
    color: 0x54f0c7,
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
  });
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.7, 0.055, 8, 48),
    ringMaterial,
  );
  ring.rotation.x = -Math.PI / 2;
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.035, 0.11, 2.4, 12, 1, true),
    beamMaterial,
  );
  beam.position.y = 1.25;
  group.add(ring, beam);
  group.position.copy(actor.model.position);
  group.position.y = 0.04;
  scene.add(group);
  locatorPing = { group, actor, started: performance.now() };
}
function updateLocatorPing(now) {
  if (!locatorPing) return;
  const elapsed = (now - locatorPing.started) / 1000;
  if (
    elapsed >= 1 ||
    actors.get(locatorPing.actor.def.id) !== locatorPing.actor
  ) {
    scene.remove(locatorPing.group);
    locatorPing.group.traverse((node) => {
      node.geometry?.dispose();
      if (node.material) node.material.dispose();
    });
    locatorPing = null;
    return;
  }
  const t = elapsed;
  locatorPing.group.position.x = locatorPing.actor.model.position.x;
  locatorPing.group.position.z = locatorPing.actor.model.position.z;
  locatorPing.group.scale.setScalar(0.85 + Math.sin(t * Math.PI * 4) * 0.18);
  locatorPing.group.children.forEach((node) => {
    node.material.opacity =
      (node === locatorPing.group.children[0] ? 0.95 : 0.32) * (1 - t);
  });
}
function playAnimationTarget(target, name, fade = 0.2, loop = false) {
  const clip = target?.clips?.get(name);
  if (!target?.mixer || !clip) {
    status.textContent = "Animation not found: " + name;
    return false;
  }
  const next = target.actions.get(name) || target.mixer.clipAction(clip);
  target.actions.set(name, next);
  const sameAction = target.active === next;
  next.reset();
  next.enabled = true;
  next.paused = false;
  next.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
  next.clampWhenFinished = !loop;
  // Never fade an action out while fading that exact same action in.
  // Re-triggering the active clip restarts it without a self-cross-fade.
  if (!sameAction) {
    next.fadeIn(Math.max(0, fade));
    target.active?.fadeOut(Math.max(0, fade));
  } else {
    next.stopFading();
  }
  next.play();
  target.active = next;
  target.activeName = name;
  return true;
}
function playActor(a, name, fade = 0.2, loop = false) {
  return playAnimationTarget(a, name, fade, loop);
}
function captureAnimationSetup(target) {
  if (!target?.active || !target.activeName) return null;
  const action = target.active;
  return {
    version: 1,
    clip: target.activeName,
    time: Math.max(0, Number(action.time) || 0),
    paused: !!action.paused,
    loop: action.loop === THREE.LoopRepeat,
    speed: THREE.MathUtils.clamp(Number(action.timeScale) || 1, 0.05, 4),
  };
}
function persistAnimationSetup(target) {
  if (!target) return Promise.resolve(false);
  const setup = captureAnimationSetup(target);
  target.animationSetup = setup;
  const isActor = !!target.def;
  const id = isActor ? target.def.id : target.id;
  const key = "film-sandbox-animation:" + id;
  try {
    if (setup) localStorage.setItem(key, JSON.stringify(setup));
    else localStorage.removeItem(key);
  } catch (error) {
    showToast("Animation setup could not be saved: " + error.message);
  }
  const persistentAsset =
    (isActor && id.startsWith("custom-character-")) || !isActor;
  if (!persistentAsset) return Promise.resolve(true);
  return getAssetRecords()
    .then((records) => {
      const record = records.find((item) => item.id === id);
      if (!record) return false;
      return putAssetRecord({
        ...record,
        animationSetup: setup,
        updatedAt: Date.now(),
      }).then(() => true);
    })
    .catch((error) => {
      showToast("Animation setup could not be saved: " + error.message);
      return false;
    });
}
function applyAnimationSetupState(target, setup) {
  const action = target?.active;
  if (!action || !setup) return false;
  action.time = THREE.MathUtils.clamp(
    Number(setup.time) || 0,
    0,
    Math.max(0, target.clips.get(setup.clip)?.duration || 0),
  );
  action.timeScale = THREE.MathUtils.clamp(Number(setup.speed) || 1, 0.05, 4);
  action.setLoop(
    setup.loop ? THREE.LoopRepeat : THREE.LoopOnce,
    setup.loop ? Infinity : 1,
  );
  action.clampWhenFinished = !setup.loop;
  action.paused = !!setup.paused;
  return true;
}
function restoreAnimationSetup(target, setup) {
  if (!target || !setup || !target.clips?.has(setup.clip)) return false;
  if (!playAnimationTarget(target, setup.clip, 0, !!setup.loop)) return false;
  target.animationSetup = { ...setup, version: 1 };
  target.pendingAnimationSetup = target.animationSetup;
  applyAnimationSetupState(target, target.pendingAnimationSetup);
  return true;
}
function restoreAnimationSetups() {
  const readSaved = (id) => {
    try {
      return JSON.parse(
        localStorage.getItem("film-sandbox-animation:" + id) || "null",
      );
    } catch {
      return null;
    }
  };
  for (const actor of actors.values()) {
    // localStorage is updated synchronously; the IndexedDB write may still be pending
    // when the page reloads, so prefer the latest local transport state when present.
    const setup = readSaved(actor.def.id) || actor.animationSetup;
    if (setup) restoreAnimationSetup(actor, setup);
  }
  for (const prop of importedProps) {
    const setup = readSaved(prop.id) || prop.animationSetup;
    if (setup) restoreAnimationSetup(prop, setup);
  }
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
  const shots = Array.isArray(shot?.cameraShots)
    ? shot.cameraShots.filter(
        (item) =>
          item &&
          Number.isFinite(Number(item.start)) &&
          Number.isFinite(Number(item.end)) &&
          Number(item.end) > Number(item.start),
      ).sort((a, b) => Number(a.start) - Number(b.start))
    : [];
  return resolveCameraShot(
    shots,
    t,
    {
      preset: shot?.camera?.preset || currentPreset || "wide",
      target: shot?.camera?.target || null,
    },
  );
}
function resolveCameraActor(targetId = null) {
  const preferredId =
    targetId || scriptedCamera(playhead)?.target || shot?.camera?.target;
  if (preferredId) return actors.get(preferredId) || null;
  return actors.get(selected) || actors.values().next().value || null;
}
let cameraTargetUnavailable = false;
function resolveCameraTarget(targetRef, targetId) {
  if (!targetRef) {
    const actor = resolveCameraActor(targetId);
    if (!actor?.model) return null;
    return {
      point: actor.model.getWorldPosition(new THREE.Vector3()),
      fallback: false,
    };
  }
  const resolved = resolveCameraTargetRef(targetRef, {
    actorFrame(id) {
      const actor = actors.get(id);
      if (!actor?.model) return null;
      return getSmartTrackingBounds(actor).center.toArray();
    },
    actorAnchor(id, anchor) {
      const actor = actors.get(id);
      if (!actor?.model) return null;
      if (anchor === "body")
        return getSmartTrackingBounds(actor).center.toArray();
      const frame = resolveRigAnchor(
        actor.smartAnchors, anchor, THREE, smartTrackingScratch,
      );
      return frame?.available ? frame.center.toArray() : null;
    },
    propPoint(id) {
      const prop = importedPropById.get(id);
      return prop?.model
        ? prop.model.getWorldPosition(new THREE.Vector3()).toArray()
        : null;
    },
  });
  if (resolved.available)
    return {
      point: new THREE.Vector3(...resolved.point),
      type: resolved.type,
      id: resolved.id,
      anchor: resolved.anchor || null,
      fallback: resolved.fallback,
    };
  // Optional descriptors may fall back to an explicitly authored legacy actor
  // target, but never to editor selection or an implicit first actor.
  if (targetRef.required === false) {
    const explicitActorId = targetId || shot?.camera?.target || null;
    const actor = explicitActorId ? actors.get(explicitActorId) : null;
    if (actor?.model) {
      return {
        point: getSmartTrackingBounds(actor).center.clone(),
        fallback: true,
      };
    }
  }
  return null;
}
function getCameraGoal(preset, targetId, targetRef = null) {
  const p = PRESETS[preset] || PRESETS.wide;
  const resolvedTarget = resolveCameraTarget(targetRef, targetId);
  if (!resolvedTarget) return null;
  const target = resolvedTarget.point;
  return {
    position: target.clone().add(v(p.offset)),
    target: target.clone().add(v(p.look)),
    fov: THREE.MathUtils.clamp(cameraFovOverride ?? lensFov, 24, 85),
    roll: p.roll || 0,
    fallback: resolvedTarget.fallback,
  };
}
function applyCameraPose(pose) {
  camera.position.copy(pose.position);
  camera.lookAt(pose.target);
  camera.fov = pose.fov;
  baseCameraRoll = pose.roll || 0;
  camera.rotation.z = baseCameraRoll;
  camera.updateProjectionMatrix();
  cameraBaseQuaternion.copy(camera.quaternion);
  controls.target.copy(pose.target);
  if (controls.enabled) controls.update();
}
function applyCamera(preset, targetId, targetRef = null) {
  const goal = getCameraGoal(preset, targetId, targetRef);
  if (!goal) {
    cameraTargetUnavailable = true;
    status.textContent = "Camera target unavailable · check the active shot target";
    return false;
  }
  cameraTargetUnavailable = false;
  if (goal.fallback)
    status.textContent = "Camera target unavailable · using authored fallback";
  applyCameraPose(goal);
  currentPreset = preset;
  return true;
}
function updateCamera(t, force = false) {
  const s = scriptedCamera(t);
  const shotKey = [
    s.start ?? "default",
    s.end ?? "default",
    s.preset || "wide",
    s.target || shot?.camera?.target || "",
    s.targetRef ? JSON.stringify(s.targetRef) : "",
    s.environmentMarkerId || "",
    s.transition ? JSON.stringify(s.transition) : "",
  ].join(":");
  if (cameraOverride && t >= cameraOverrideAt) {
    cameraOverride = null;
    cameraOverrideAt = Infinity;
  }

  // A marker shot is an authored, fixed camera pose from an imported SLI stage.
  // It takes precedence over actor tracking while its timeline shot is active.
  if (!cameraOverride && s.environmentMarkerId) {
    const metadata = environmentRoot?.userData?.filmEnvironment;
    const marker = metadata?.cameraMarkers?.find(
      (item) => item.id === s.environmentMarkerId,
    );
    if (!marker || !environmentRoot) {
      cameraTargetUnavailable = true;
      status.textContent = "Environment camera marker unavailable · check the imported stage";
      return;
    }
    environmentRoot.updateWorldMatrix(true, false);
    const position = environmentRoot.localToWorld(
      new THREE.Vector3(marker.position.x, marker.position.y, marker.position.z),
    );
    const rootRotation = environmentRoot.getWorldQuaternion(new THREE.Quaternion());
    const markerRotation = new THREE.Quaternion(
      marker.rotation.x, marker.rotation.y, marker.rotation.z, marker.rotation.w,
    );
    const rotation = rootRotation.multiply(markerRotation);
    const focalLength = THREE.MathUtils.clamp(Number(marker.lensMm) || 35, 8, 400);
    const fov = THREE.MathUtils.clamp(
      THREE.MathUtils.radToDeg(2 * Math.atan(18 / focalLength)), 2, 150,
    );
    const transition = normalizeCameraTransition(s.transition);
    let posePosition = position;
    let poseRotation = rotation;
    let poseFov = fov;
    if (transition.duration > 0 && Number.isFinite(Number(s.start))) {
      const previous = (Array.isArray(shot?.cameraShots) ? shot.cameraShots : [])
        .filter((item) => Number(item.end) <= Number(s.start))
        .sort((left, right) => Number(left.end) - Number(right.end))
        .at(-1);
      const previousMarker = previous?.environmentMarkerId
        ? metadata?.cameraMarkers?.find((item) => item.id === previous.environmentMarkerId)
        : null;
      if (previousMarker) {
        environmentRoot.updateWorldMatrix(true, false);
        const previousPosition = environmentRoot.localToWorld(
          new THREE.Vector3(previousMarker.position.x, previousMarker.position.y, previousMarker.position.z),
        );
        const previousRotation = environmentRoot.getWorldQuaternion(new THREE.Quaternion())
          .multiply(new THREE.Quaternion(
            previousMarker.rotation.x, previousMarker.rotation.y,
            previousMarker.rotation.z, previousMarker.rotation.w,
          ));
        const previousLens = THREE.MathUtils.clamp(Number(previousMarker.lensMm) || 35, 8, 400);
        const previousFov = THREE.MathUtils.clamp(
          THREE.MathUtils.radToDeg(2 * Math.atan(18 / previousLens)), 2, 150,
        );
        // Reuse the shared easing sampler to obtain the eased interpolation amount.
        const eased = sampleCameraTransition(
          { position: [0, 0, 0], target: [0, 0, 0], fov: previousFov, roll: 0 },
          { position: [1, 1, 1], target: [1, 1, 1], fov, roll: 0 },
          Math.max(0, Number(t) - Number(s.start)),
          transition,
        ).position[0];
        posePosition = previousPosition.lerp(position, eased);
        poseRotation = previousRotation.slerp(rotation, eased);
        poseFov = THREE.MathUtils.lerp(previousFov, fov, eased);
      }
    }
    const transitioning = transition.duration > 0 &&
      Number.isFinite(Number(s.start));
    if (force || shotKey !== activeCameraShotKey || transitioning) {
      camera.position.copy(posePosition);
      camera.quaternion.copy(poseRotation);
      camera.fov = poseFov;
      camera.updateProjectionMatrix();
      cameraBaseQuaternion.copy(camera.quaternion);
      const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(poseRotation);
      controls.target.copy(posePosition).add(forward.multiplyScalar(10));
      currentPreset = marker.shotType === "close-up" ? "close" : marker.shotType === "medium" ? "medium" : "wide";
      activeCameraShotKey = shotKey;
    }
    cameraTargetUnavailable = false;
    status.textContent = "Directed camera · " + marker.name;
    return;
  }

  if (!cameraOverride && trackingMode !== "freeOrbit") {
    const targetId = s.target || shot?.camera?.target || null;
    const preset = s.preset || currentPreset || "wide";
    const goal = getCameraGoal(preset, targetId, s.targetRef || null);
    if (!goal) {
      cameraTargetUnavailable = true;
      status.textContent = "Camera target unavailable · check the active shot target";
      return;
    }
    cameraTargetUnavailable = false;
    if (goal.fallback)
      status.textContent = "Camera target unavailable · using authored fallback";
    const transition = normalizeCameraTransition(s.transition);
    let pose = goal;
    if (transition.duration > 0 && Number.isFinite(Number(s.start))) {
      const shots = Array.isArray(shot?.cameraShots) ? shot.cameraShots : [];
      const previous = shots
        .filter((item) => Number(item.end) <= Number(s.start))
        .sort((a, b) => Number(a.end) - Number(b.end))
        .at(-1);
      const previousPreset = previous?.preset || shot?.camera?.preset || "wide";
      const previousTarget = previous?.target || shot?.camera?.target || null;
      const previousGoal = previous
        ? getCameraGoal(previousPreset, previousTarget, previous.targetRef || null)
        : getCameraGoal(previousPreset, previousTarget, null);
      if (previousGoal) {
        const sampled = sampleCameraTransition(
          {
            position: previousGoal.position.toArray(),
            target: previousGoal.target.toArray(),
            fov: previousGoal.fov,
            roll: previousGoal.roll,
          },
          {
            position: goal.position.toArray(),
            target: goal.target.toArray(),
            fov: goal.fov,
            roll: goal.roll,
          },
          Math.max(0, Number(t) - Number(s.start)),
          transition,
        );
        pose = {
          position: new THREE.Vector3(...sampled.position),
          target: new THREE.Vector3(...sampled.target),
          fov: sampled.fov,
          roll: sampled.roll,
        };
      }
    }
    if (force || shotKey !== activeCameraShotKey || (s.transition?.duration > 0)) {
      applyCameraPose(pose);
      currentPreset = preset;
      activeCameraShotKey = shotKey;
    }
  }
}
let cameraOverrideAt = Infinity;
const cameraBaseQuaternion = new THREE.Quaternion();
const cameraShakeEuler = new THREE.Euler();

function normalizeCameraMode(value) {
  const key = String(value || "")
    .toLowerCase()
    .replaceAll(" ", "")
    .replaceAll("-", "")
    .replaceAll("_", "");
  return (
    {
      free: "freeOrbit",
      freeorbit: "freeOrbit",
      chase: "chase",
      chasecam: "chase",
      side: "side",
      sidetracking: "side",
      lookat: "lookAt",
      lockon: "lookAt",
    }[key] || null
  );
}
function setCameraMode(value) {
  const mode = normalizeCameraMode(value);
  if (!mode) {
    showToast("Choose a valid camera tracking mode.");
    return false;
  }
  if (!directorMode || mode !== "freeOrbit") simulationTrackingMode = mode;
  trackingMode = mode;
  const select = document.querySelector("#tracking-mode");
  if (select) select.value = mode;
  const toggle = document.querySelector("#free-look");
  if (mode === "freeOrbit") {
    // Trackless keeps the camera fixed while actors remain free to cross its plane.
    // Manual orbit is opt-in and does not affect actor movement.
    freeLook = false;
    controls.enabled = false;
    if (toggle) {
      toggle.checked = false;
      toggle.disabled = false;
    }
    cameraBaseQuaternion.copy(camera.quaternion);
  } else {
    freeLook = false;
    controls.enabled = false;
    if (toggle) {
      toggle.checked = false;
      toggle.disabled = true;
    }
    cameraBaseQuaternion.copy(camera.quaternion);
  }
  const labels = {
    freeOrbit: "Static / Trackless · camera locked",
    chase: "Chase Cam",
    side: "Side Tracking",
    lookAt: "Look-At",
  };
  if (directorMode) {
    freeLook = true;
    controls.enabled = !transformDragging;
  }
  activeCameraShotKey = null;
  if (mode !== "freeOrbit") updateCamera(playhead, true);
  if (!cameraTargetUnavailable) status.textContent = "Camera · " + labels[mode];
  return true;
}
const smartTrackingBoundsCache = new WeakMap();
const predictiveMotionTracker = createPredictiveMotionTracker();
const smartTrackingScratch = {
  scale: new THREE.Vector3(),
  center: new THREE.Vector3(),
  otherCenter: new THREE.Vector3(),
  offset: new THREE.Vector3(),
  quaternion: new THREE.Quaternion(),
  direction: new THREE.Vector3(),
  desiredPosition: new THREE.Vector3(),
  predictedCenter: new THREE.Vector3(),
  rootInverse: new THREE.Matrix4(),
  rootDelta: new THREE.Matrix4(),
  bounds: new THREE.Box3(),
  sphere: new THREE.Sphere(),
};
function multiSubjectTrackingConfig() {
  const activeShot = scriptedCamera(playhead);
  const value = activeShot?.multiSubjectTracking;
  return value && typeof value === "object" && value.enabled !== false
    ? value
    : null;
}
function smartTrackingConfig() {
  const activeShot = scriptedCamera(playhead);
  const value = activeShot?.smartTracking;
  if (value === true) return {};
  return value && typeof value === "object" && value.enabled !== false
    ? value
    : null;
}
function getSmartTrackingBounds(actor, now = performance.now()) {
  // Update ancestors and the actor root, but do not recursively walk the rig
  // on cache hits. Box3.setFromObject refreshes descendants only when the
  // throttled bounds measurement below is due.
  actor.model.updateWorldMatrix(true, false);
  const scale = actor.model.getWorldScale(smartTrackingScratch.scale);
  const rootScale = Math.max(
    Math.abs(scale.x),
    Math.abs(scale.y),
    Math.abs(scale.z),
    0.001,
  );
  const cached = smartTrackingBoundsCache.get(actor);
  // Carry cached world-space bounds through the root transform. Reuse the
  // cache's matrices and result vector to avoid per-frame Three.js allocations.
  if (cached && now - cached.measuredAt < 200) {
    cached.rootInverse.copy(cached.rootMatrixWorld).invert();
    cached.rootDelta.multiplyMatrices(
      actor.model.matrixWorld,
      cached.rootInverse,
    );
    cached.result.center
      .copy(cached.worldCenter)
      .applyMatrix4(cached.rootDelta);
    cached.result.radius = cached.radius * (rootScale / cached.rootScale);
    return cached.result;
  }

  const bounds = smartTrackingScratch.bounds.setFromObject(actor.model, true);
  const center = cached?.worldCenter || new THREE.Vector3();
  let radius;
  if (bounds.isEmpty()) {
    center
      .copy(actor.model.getWorldPosition(smartTrackingScratch.center))
      .add(new THREE.Vector3(0, 1.15, 0));
    radius = 0.9;
  } else {
    center.copy(bounds.getCenter(smartTrackingScratch.center));
    radius = Math.max(
      0.35,
      bounds.getBoundingSphere(smartTrackingScratch.sphere).radius,
    );
  }

  if (cached) {
    cached.worldCenter.copy(center);
    cached.rootMatrixWorld.copy(actor.model.matrixWorld);
    cached.rootScale = rootScale;
    cached.measuredAt = now;
    cached.radius = radius;
    cached.result.center.copy(center);
    cached.result.radius = radius;
    return cached.result;
  }

  const result = { center: center.clone(), radius };
  smartTrackingBoundsCache.set(actor, {
    worldCenter: center.clone(),
    rootMatrixWorld: actor.model.matrixWorld.clone(),
    rootScale,
    measuredAt: now,
    radius,
    rootInverse: new THREE.Matrix4(),
    rootDelta: new THREE.Matrix4(),
    result,
  });
  return result;
}
function updateSmartTrackingCamera(actor, config, dt) {
  const requestedAnchor = config.anchor || "body";
  const anchorResult =
    requestedAnchor === "body"
      ? null
      : resolveRigAnchor(
          actor.smartAnchors,
          requestedAnchor,
          THREE,
          smartTrackingScratch,
        );
  const usingAnchor = Boolean(anchorResult?.available);
  const boundsFrame = usingAnchor ? anchorResult : getSmartTrackingBounds(actor);
  let center = boundsFrame.center;
  const radius = boundsFrame.radius;
  const predictive = config.predictiveMotion;
  if (predictive && predictive.enabled !== false) {
    const predicted = predictiveMotionTracker.sample(actor, center, performance.now(), {
      horizon: predictive.horizon,
      strength: predictive.strength,
      maxSpeed: predictive.maxSpeed,
      maxAcceleration: predictive.maxAcceleration,
    });
    center = smartTrackingScratch.predictedCenter.set(predicted.x, predicted.y, predicted.z);
  } else {
    predictiveMotionTracker.reset(actor);
  }
  if (requestedAnchor !== "body" && !usingAnchor) {
    const fallbackMessage =
      "Rig anchor unavailable · using full-body framing (" +
      requestedAnchor +
      ")";
    if (status.textContent !== fallbackMessage)
      status.textContent = fallbackMessage;
  }
  const fov = THREE.MathUtils.degToRad(
    THREE.MathUtils.clamp(camera.fov, 24, 85),
  );
  const aspect = Math.max(0.1, camera.aspect || 1);
  const verticalHalfFov = fov * 0.5;
  const horizontalHalfFov = Math.atan(Math.tan(verticalHalfFov) * aspect);
  const limitingHalfFov = Math.max(
    0.08,
    Math.min(verticalHalfFov, horizontalHalfFov),
  );
  const margin = THREE.MathUtils.clamp(Number(config.margin) || 1.2, 1.05, 2.5);
  const minDistance = THREE.MathUtils.clamp(
    Number(config.minDistance) || 2.5,
    1,
    30,
  );
  const maxDistance = THREE.MathUtils.clamp(
    Number(config.maxDistance) || 18,
    minDistance,
    60,
  );
  const fitDistance = (radius * margin) / Math.sin(limitingHalfFov);
  const distance = THREE.MathUtils.clamp(fitDistance, minDistance, maxDistance);
  const direction = smartTrackingScratch.direction
    .copy(camera.position)
    .sub(center);
  if (direction.lengthSq() < 0.0001) {
    const preset = PRESETS[currentPreset] || PRESETS.wide;
    direction.set(...preset.offset);
  }
  direction.normalize();
  const desiredPosition = smartTrackingScratch.desiredPosition
    .copy(center)
    .addScaledVector(direction, distance);
  const smoothing = THREE.MathUtils.clamp(Number(config.smoothing) || 5, 1, 12);
  const alpha = 1 - Math.exp(-Math.max(0, dt) * smoothing);
  camera.position.lerp(desiredPosition, alpha);
  controls.target.lerp(center, alpha);
  camera.lookAt(controls.target);
  cameraBaseQuaternion.copy(camera.quaternion);
}

function updateMultiSubjectTrackingCamera(dt = 1 / 60) {
  const config = multiSubjectTrackingConfig();
  if (!config) return false;
  const frames = [];
  for (const subject of config.subjects || []) {
    const actor = actors.get(subject.actorId);
    if (!actor?.model) continue;
    const bounds = getSmartTrackingBounds(actor);
    const predictive = config.predictiveMotion;
    const predicted = predictive && predictive.enabled !== false
      ? predictiveMotionTracker.sample(actor, bounds.center, performance.now(), {
          horizon: predictive.horizon,
          strength: predictive.strength,
          maxSpeed: predictive.maxSpeed,
          maxAcceleration: predictive.maxAcceleration,
        })
      : null;
    if (!predicted) predictiveMotionTracker.reset(actor);
    frames.push({
      actorId: subject.actorId,
      center: predicted
        ? new THREE.Vector3(predicted.x, predicted.y, predicted.z)
        : bounds.center,
      radius: bounds.radius,
      priority: subject.priority || 0,
      required: subject.required !== false,
    });
  }
  const composition = solveMultiSubjectComposition(frames, config);
  if (!composition) {
    const message =
      "Group tracking · no declared subjects are currently available";
    if (status.textContent !== message) status.textContent = message;
    return true;
  }
  const center = new THREE.Vector3(
    composition.center.x,
    composition.center.y,
    composition.center.z,
  );
  const fov = THREE.MathUtils.degToRad(
    THREE.MathUtils.clamp(cameraFovOverride ?? camera.fov, 24, 85),
  );
  const vertical = fov * 0.5;
  const horizontal = Math.atan(
    Math.tan(vertical) * Math.max(0.1, camera.aspect || 1),
  );
  const limiting = Math.max(0.08, Math.min(vertical, horizontal));
  const margin = THREE.MathUtils.clamp(Number(config.margin) || 1.2, 1.05, 2.5);
  const minDistance = THREE.MathUtils.clamp(
    Number(config.minDistance) || 2.5,
    1,
    30,
  );
  const maxDistance = THREE.MathUtils.clamp(
    Number(config.maxDistance) || 24,
    minDistance,
    60,
  );
  const requestedDistance =
    (Math.max(0.35, composition.radius) * margin) / Math.sin(limiting);
  const distance = THREE.MathUtils.clamp(
    requestedDistance,
    minDistance,
    maxDistance,
  );
  const primaryActor = actors.get(composition.primarySubjectId);
  const direction = smartTrackingScratch.direction
    .copy(camera.position)
    .sub(center);
  if (direction.lengthSq() < 0.0001 && primaryActor?.model) {
    direction.set(0, 0, 1).applyQuaternion(primaryActor.model.quaternion);
  }
  if (direction.lengthSq() < 0.0001) direction.set(0, 0.35, 1);
  direction.normalize();
  const desiredPosition = smartTrackingScratch.desiredPosition
    .copy(center)
    .addScaledVector(direction, distance);
  const smoothing = THREE.MathUtils.clamp(Number(config.smoothing) || 5, 1, 12);
  const alpha = 1 - Math.exp(-Math.max(0, dt) * smoothing);
  camera.position.lerp(desiredPosition, alpha);
  controls.target.lerp(center, alpha);
  camera.lookAt(controls.target);
  cameraBaseQuaternion.copy(camera.quaternion);

  let message =
    "Group tracking · " +
    composition.subjectIds.length +
    " of " +
    config.subjects.length +
    " subjects";
  if (composition.missingRequiredIds.length)
    message += " · required unavailable: " + composition.missingRequiredIds.join(", ");
  if (composition.missingOptionalIds.length)
    message += " · optional unavailable: " + composition.missingOptionalIds.join(", ");
  if (requestedDistance > maxDistance)
    message += " · max distance reached; full group cannot fit";
  if (status.textContent !== message) status.textContent = message;
  return true;
}
function getDialogueActorFrame(actor, anchor = "head") {
  if (!actor?.model) return null;
  if (anchor !== "body") {
    const result = resolveRigAnchor(
      actor.smartAnchors,
      anchor,
      THREE,
      smartTrackingScratch,
    );
    if (result?.available)
      return { center: result.center.clone(), radius: result.radius, anchor };
  }
  const bounds = getSmartTrackingBounds(actor);
  return {
    center: bounds.center.clone(),
    radius: bounds.radius,
    anchor: "body",
  };
}
function makeDialogueCameraGoal(center, radius, direction, config = {}) {
  const fov = THREE.MathUtils.degToRad(
    THREE.MathUtils.clamp(cameraFovOverride ?? camera.fov, 24, 85),
  );
  const aspect = Math.max(0.1, camera.aspect || 1);
  const vertical = fov * 0.5;
  const horizontal = Math.atan(Math.tan(vertical) * aspect);
  const limiting = Math.max(0.08, Math.min(vertical, horizontal));
  const margin = THREE.MathUtils.clamp(Number(config.margin) || 1.2, 1.05, 2.5);
  const minDistance = THREE.MathUtils.clamp(
    Number(config.minDistance) || 2.5,
    1,
    30,
  );
  const maxDistance = THREE.MathUtils.clamp(
    Number(config.maxDistance) || 18,
    minDistance,
    60,
  );
  const distance = THREE.MathUtils.clamp(
    (Math.max(0.35, radius) * margin) / Math.sin(limiting),
    minDistance,
    maxDistance,
  );
  const offset = direction.clone();
  if (offset.lengthSq() < 0.0001) offset.set(0, 0.35, 1);
  offset.normalize();
  return {
    position: center.clone().addScaledVector(offset, distance),
    target: center.clone(),
  };
}
function createDialogueCoverageGoal(cue) {
  const speaker = actors.get(cue.speakerActorId) || null;
  const listener = cue.listenerActorId
    ? actors.get(cue.listenerActorId) || null
    : null;
  const anchor = cue.anchor || "head";
  const singleActor =
    cue.coverage === "reaction" ? listener || speaker : speaker;
  if (cue.coverage === "speaker" || cue.coverage === "reaction") {
    const frame = getDialogueActorFrame(singleActor, anchor);
    if (!frame) return null;
    const forward = new THREE.Vector3(0, 0, 1)
      .applyQuaternion(singleActor.model.quaternion)
      .setY(0)
      .normalize();
    const goal = makeDialogueCameraGoal(frame.center, frame.radius, forward, {
      margin: 1.12,
      minDistance: 2.2,
      maxDistance: 14,
    });
    goal.coverage = cue.coverage;
    goal.fallback =
      (cue.coverage === "reaction" && !listener) ||
      (anchor !== "body" && frame.anchor === "body");
    goal.targetActorId = singleActor.def.id;
    return goal;
  }
  if (cue.coverage === "twoShot") {
    const frames = [speaker, listener]
      .filter(Boolean)
      .map((actor) => getDialogueActorFrame(actor, "body"))
      .filter(Boolean);
    if (!frames.length) return null;
    const center = frames[0].center.clone();
    if (frames.length === 2) center.add(frames[1].center).multiplyScalar(0.5);
    const radius = Math.max(
      ...frames.map((frame) => frame.center.distanceTo(center) + frame.radius),
    );
    const goal = makeDialogueCameraGoal(
      center,
      radius,
      new THREE.Vector3(0, 0.28, 1),
      { margin: 1.22, minDistance: 4, maxDistance: 24 },
    );
    goal.coverage = cue.coverage;
    goal.fallback = frames.length !== 2;
    goal.targetActorId =
      frames.length === 2 ? null : (speaker || listener).def.id;
    return goal;
  }
  if (cue.coverage === "overShoulder") {
    if (!speaker) return null;
    if (!listener) {
      const frame = getDialogueActorFrame(speaker, anchor);
      const goal = makeDialogueCameraGoal(
        frame.center,
        frame.radius,
        new THREE.Vector3(0, 0.25, 1).applyQuaternion(speaker.model.quaternion),
        { margin: 1.15, minDistance: 2.5, maxDistance: 14 },
      );
      goal.coverage = cue.coverage;
      goal.fallback = true;
      goal.targetActorId = speaker.def.id;
      return goal;
    }
    const speakerPosition = speaker.model.getWorldPosition(new THREE.Vector3());
    const listenerFrame = getDialogueActorFrame(listener, anchor);
    const direction = speakerPosition.clone().sub(listenerFrame.center).setY(0);
    if (direction.lengthSq() < 0.0001) direction.set(0, 0, 1);
    direction.normalize();
    const separation = speakerPosition.distanceTo(listenerFrame.center);
    const shoulderDistance = THREE.MathUtils.clamp(separation * 0.22, 2.35, 7);
    const position = speakerPosition
      .clone()
      .addScaledVector(direction, shoulderDistance)
      .add(new THREE.Vector3(0, 1.45, 0));
    const target = listenerFrame.center.clone();
    const goal = {
      position,
      target,
      coverage: cue.coverage,
      fallback: anchor !== "body" && listenerFrame.anchor === "body",
      targetActorId: listener.def.id,
    };
    return goal;
  }
  return null;
}
function getBaseCameraGoal() {
  const activeShot = scriptedCamera(playhead);
  const targetId = activeShot?.target || shot?.camera?.target || null;
  const actor = targetId ? actors.get(targetId) : resolveCameraActor();
  if (!actor) return null;
  const preset = PRESETS[activeShot?.preset || currentPreset] || PRESETS.wide;
  const origin = actor.model.getWorldPosition(new THREE.Vector3());
  return {
    position: origin.clone().add(v(preset.offset)),
    target: origin.clone().add(v(preset.look)),
    coverage: "base",
    fallback: false,
  };
}
function blendDialogueCameraGoals(from, to, progress) {
  if (!from) return to;
  if (!to) return from;
  const amount = THREE.MathUtils.clamp(progress, 0, 1);
  return {
    position: from.position.clone().lerp(to.position, amount),
    target: from.target.clone().lerp(to.target, amount),
    coverage: to.coverage,
    fallback: to.fallback,
    targetActorId: to.targetActorId,
  };
}
function applyDialogueCameraGoal(goal) {
  if (!goal) return false;
  camera.position.copy(goal.position);
  controls.target.copy(goal.target);
  camera.lookAt(controls.target);
  cameraBaseQuaternion.copy(camera.quaternion);
  cameraTargetUnavailable = false;
  return true;
}
function updateDialogueCoverageCamera() {
  const cues = shot?.dialogueCues;
  if (!Array.isArray(cues) || !cues.length) return false;
  const active = resolveDialogueCue(cues, playhead);
  if (active) {
    const explicitMode = (shot.events || [])
      .filter(
        (event) =>
          event.type === "cameraMode" && Number(event.time) <= playhead,
      )
      .sort((a, b) => Number(b.time) - Number(a.time))[0];
    if (explicitMode && Number(explicitMode.time) >= active.start) {
      const base = getBaseCameraGoal();
      if (lastDialogueCoverageCueId && base) applyDialogueCameraGoal(base);
      lastDialogueCoverageCueId = null;
      return false;
    }
    let goal = createDialogueCoverageGoal(active);
    if (!goal) {
      status.textContent =
        "Dialogue coverage target unavailable · check the cue actors";
      const base = getBaseCameraGoal();
      if (lastDialogueCoverageCueId && base) applyDialogueCameraGoal(base);
      lastDialogueCoverageCueId = null;
      return false;
    }
    const activationTime = getDialogueCueActivationTime(cues, active, playhead);
    let from = getBaseCameraGoal();
    const boundaryEpsilon =
      Number.EPSILON * Math.max(1, Math.abs(activationTime)) * 8;
    const previous = resolveDialogueCue(cues, activationTime - boundaryEpsilon);
    if (previous) from = createDialogueCoverageGoal(previous) || from;
    else {
      const recentlyEnded = cues
        .filter(
          (cue) =>
            cue.end <= activationTime &&
            cue.transitionOut > 0 &&
            activationTime - cue.end < cue.transitionOut,
        )
        .sort((a, b) => b.end - a.end || b.priority - a.priority)[0];
      if (recentlyEnded) {
        const priorGoal = createDialogueCoverageGoal(recentlyEnded);
        if (priorGoal && from) {
          const outProgress =
            (activationTime - recentlyEnded.end) / recentlyEnded.transitionOut;
          from = blendDialogueCameraGoals(
            priorGoal,
            from,
            ease(outProgress, "inOut"),
          );
        }
      }
    }
    const inProgress =
      active.transitionIn > 0
        ? THREE.MathUtils.clamp(
            (playhead - activationTime) / active.transitionIn,
            0,
            1,
          )
        : 1;
    goal = blendDialogueCameraGoals(from, goal, ease(inProgress, "inOut"));
    applyDialogueCameraGoal(goal);
    lastDialogueCoverageCueId = active.id;
    status.textContent = goal.fallback
      ? "Dialogue coverage · " + active.coverage + " · fallback subject"
      : "Dialogue coverage · " + active.coverage;
    return true;
  }
  const latestModeEvent = (shot.events || [])
    .filter(
      (event) => event.type === "cameraMode" && Number(event.time) <= playhead,
    )
    .sort((a, b) => Number(b.time) - Number(a.time))[0];
  const lastAppliedCue = cues.find(
    (cue) => cue.id === lastDialogueCoverageCueId,
  );
  if (
    latestModeEvent &&
    lastAppliedCue &&
    Number(latestModeEvent.time) >= lastAppliedCue.start
  ) {
    const base = getBaseCameraGoal();
    lastDialogueCoverageCueId = null;
    if (base) applyDialogueCameraGoal(base);
    return false;
  }
  const recentlyEnded = cues
    .filter(
      (cue) =>
        cue.end <= playhead &&
        cue.transitionOut > 0 &&
        playhead - cue.end < cue.transitionOut,
    )
    .sort((a, b) => b.end - a.end || b.priority - a.priority)[0];
  if (recentlyEnded) {
    const from = createDialogueCoverageGoal(recentlyEnded);
    const to = getBaseCameraGoal();
    if (!from || !to) return false;
    const progress =
      (playhead - recentlyEnded.end) / recentlyEnded.transitionOut;
    applyDialogueCameraGoal(
      blendDialogueCameraGoals(from, to, ease(progress, "inOut")),
    );
    lastDialogueCoverageCueId = recentlyEnded.id;
    status.textContent =
      "Dialogue coverage transition · returning to camera shot";
    return true;
  }
  if (lastDialogueCoverageCueId) {
    const base = getBaseCameraGoal();
    lastDialogueCoverageCueId = null;
    if (base) {
      applyDialogueCameraGoal(base);
      status.textContent = "Dialogue coverage ended · camera shot restored";
      return true;
    }
  }
  return false;
}

function updateObjectActionTrackingCamera(dt = 1 / 60) {
  const activeShot = scriptedCamera(playhead);
  const cue = resolveObjectActionCue(shot?.objectActionCues, playhead);
  const descriptor = activeShot?.objectTarget || null;
  if (!cue && !descriptor) return false;
  const availability = {
    props: importedPropById,
    actors,
  };
  const resolved = resolveObjectTrackingTarget(descriptor, cue, availability);
  if (!resolved) {
    const message = "Object tracking target unavailable · check the prop and fallback IDs";
    if (status.textContent !== message) status.textContent = message;
    return true;
  }
  const prop = resolved.type === "prop"
    ? importedPropById.get(resolved.id)
    : null;
  const actor = resolved.type === "actor" ? actors.get(resolved.id) : null;
  const target = prop || actor;
  if (!target?.model) return true;
  cameraTargetUnavailable = false;
  const config = {
    margin: cue?.margin ?? descriptor?.margin ?? 1.2,
    minDistance: cue?.minDistance ?? descriptor?.minDistance ?? 2.5,
    maxDistance: cue?.maxDistance ?? descriptor?.maxDistance ?? 24,
    smoothing: cue?.smoothing ?? descriptor?.smoothing ?? 5,
    predictiveMotion: activeShot?.smartTracking?.predictiveMotion,
  };
  // Reuse the throttled bounds/framing path for actors and props. Prop records
  // are stable cache keys, including while parented to a character bone.
  updateSmartTrackingCamera(target, config, dt);
  const message = resolved.fallback
    ? "Object action tracking · prop unavailable, following authored actor fallback"
    : cue
      ? "Object action tracking · " + cue.action + " · " + resolved.type
      : "Object tracking · selected prop";
  if (status.textContent !== message) status.textContent = message;
  return true;
}
function updateTargetRefTrackingCamera(targetRef, targetId, config = {}, dt = 1 / 60) {
  const resolved = resolveCameraTarget(targetRef, targetId);
  if (!resolved) return false;

  // Actor and rig-anchor targets reuse the established bounds, prediction and
  // smoothing path. The resolver has already selected the exact anchor.
  if (resolved.type === "actor" || resolved.type === "rigAnchor") {
    const actor = actors.get(resolved.id);
    if (!actor?.model) return false;
    updateSmartTrackingCamera(actor, {
      ...config,
      anchor: resolved.anchor || "body",
    }, dt);
    cameraTargetUnavailable = false;
    if (resolved.fallback)
      status.textContent = "Camera target unavailable · using authored fallback";
    return true;
  }

  // Props reuse the existing world-space bounds cache. Groups and fixed points
  // use the resolved world-space center without inventing an editor selection.
  let center = resolved.point;
  let radius = 1.1;
  if (resolved.type === "prop") {
    const prop = importedPropById.get(resolved.id);
    if (prop?.model) {
      const bounds = getSmartTrackingBounds(prop);
      center = bounds.center;
      radius = bounds.radius;
    }
  } else if (resolved.type === "group" && Array.isArray(resolved.id)) {
    const frames = resolved.id
      .map((id) => actors.get(id))
      .filter((actor) => actor?.model)
      .map((actor) => getSmartTrackingBounds(actor));
    if (frames.length) {
      center = frames[0].center.clone();
      for (let index = 1; index < frames.length; index++)
        center.add(frames[index].center);
      center.multiplyScalar(1 / frames.length);
      radius = Math.max(
        1.1,
        ...frames.map((frame) => frame.center.distanceTo(center) + frame.radius),
      );
    }
  }

  const preset = PRESETS[currentPreset] || PRESETS.wide;
  const direction = smartTrackingScratch.direction
    .copy(camera.position)
    .sub(center);
  if (direction.lengthSq() < 0.0001) direction.set(...preset.offset);
  direction.normalize();
  const fov = THREE.MathUtils.degToRad(
    THREE.MathUtils.clamp(cameraFovOverride ?? camera.fov, 24, 85),
  );
  const limitingHalfFov = Math.max(
    0.08,
    Math.min(fov * 0.5, Math.atan(Math.tan(fov * 0.5) * Math.max(0.1, camera.aspect || 1))),
  );
  const margin = THREE.MathUtils.clamp(Number(config.margin) || 1.2, 1.05, 2.5);
  const minDistance = THREE.MathUtils.clamp(Number(config.minDistance) || 2.5, 1, 30);
  const maxDistance = THREE.MathUtils.clamp(Number(config.maxDistance) || 24, minDistance, 60);
  const distance = THREE.MathUtils.clamp(
    (Math.max(0.35, radius) * margin) / Math.sin(limitingHalfFov),
    minDistance,
    maxDistance,
  );
  const desired = smartTrackingScratch.desiredPosition
    .copy(center)
    .addScaledVector(direction, distance);
  const smoothing = THREE.MathUtils.clamp(Number(config.smoothing) || 5, 1, 12);
  const alpha = 1 - Math.exp(-Math.max(0, dt) * smoothing);
  camera.position.lerp(desired, alpha);
  controls.target.lerp(center, alpha);
  camera.lookAt(controls.target);
  cameraBaseQuaternion.copy(camera.quaternion);
  return true;
}

function updateTrackingCamera(dt = 1 / 60) {
  // Manual director work, orbit input, explicit camera overrides and manual
  // performance takes always outrank authored automatic coverage.
  if (
    cameraOverride ||
    manualRecordingActive ||
    manualPerformancePlayback ||
    freeLook ||
    transformDragging
  )
    return;
  if (trackingMode === "freeOrbit") return;
  const activeShot = scriptedCamera(playhead);
  const objectCue = resolveObjectActionCue(shot?.objectActionCues, playhead);
  const objectDescriptor = activeShot?.objectTarget || null;
  const multiConfig = multiSubjectTrackingConfig();
  const smartConfig = smartTrackingConfig();
  const authorities = rankCameraAuthorities(
    [
      {
        id: "dialogue",
        enabled: Array.isArray(shot?.dialogueCues) && shot.dialogueCues.length > 0,
      },
      {
        id: "objectAction",
        enabled: !!(objectCue || objectDescriptor),
      },
      { id: "multiSubject", enabled: !!multiConfig },
      { id: "targetRef", enabled: !!activeShot?.targetRef },
      { id: "smartTracking", enabled: !!smartConfig },
      { id: "scriptedShot", enabled: true },
    ],
    activeShot?.authorityPriorities,
  );
  for (const authority of authorities) {
    if (authority.id === "dialogue" && updateDialogueCoverageCamera()) return;
    if (authority.id === "objectAction" && updateObjectActionTrackingCamera(dt)) return;
    if (authority.id === "multiSubject" && updateMultiSubjectTrackingCamera(dt)) return;
    if (authority.id === "targetRef") {
      if (updateTargetRefTrackingCamera(
        activeShot.targetRef,
        activeShot.target || shot?.camera?.target || null,
        smartConfig || {},
        dt,
      )) return;
      if (activeShot.targetRef.required !== false) {
        cameraTargetUnavailable = true;
        status.textContent = "Camera target unavailable · check the active shot target";
        return;
      }
      continue;
    }
    if (authority.id === "smartTracking") {
      const smartActor = resolveCameraActor();
      if (smartActor) {
        if (cameraTargetUnavailable) {
          cameraTargetUnavailable = false;
          status.textContent = "Camera target restored · tracking resumed";
        }
        updateSmartTrackingCamera(smartActor, smartConfig, dt);
        return;
      }
    }
  }
  const declaredTarget =
    activeShot?.target || shot?.camera?.target || null;
  const actor = resolveCameraActor();
  if (!actor) {
    if (declaredTarget) {
      cameraTargetUnavailable = true;
      status.textContent =
        "Camera target unavailable · check the active shot target";
    }
    return;
  }
  if (cameraTargetUnavailable) {
    cameraTargetUnavailable = false;
    status.textContent = "Camera target restored · tracking resumed";
  }
  const position = actor.model.getWorldPosition(new THREE.Vector3());
  const actorWorldQuaternion = actor.model.getWorldQuaternion(new THREE.Quaternion());
  const forward = new THREE.Vector3(0, 0, 1)
    .applyQuaternion(actorWorldQuaternion)
    .setY(0)
    .normalize();
  const target = position.clone().add(new THREE.Vector3(0, 1.15, 0));
  if (trackingMode === "chase" || trackingMode === "side") {
    const preset = PRESETS[currentPreset] || PRESETS.wide;
    const presetDistance = Math.max(2, Math.abs(preset.offset[2] || 6));
    const presetHeight = Math.max(0.8, Math.abs(preset.offset[1] || 2.2));
    const desired = new THREE.Vector3();
    if (trackingMode === "chase") {
      desired
        .copy(position)
        .addScaledVector(forward, -presetDistance * 0.5)
        .add(new THREE.Vector3(0, presetHeight * 0.61, 0));
    } else {
      const right = new THREE.Vector3(1, 0, 0)
        .applyQuaternion(actorWorldQuaternion)
        .setY(0)
        .normalize();
      desired
        .copy(position)
        .addScaledVector(right, presetDistance * 0.46)
        .addScaledVector(forward, -presetDistance * 0.0625)
        .add(new THREE.Vector3(0, presetHeight * 0.5, 0));
    }
    camera.position.lerp(desired, 1 - Math.exp(-Math.max(0, dt) * 4.5));
  }
  camera.lookAt(target);
  cameraBaseQuaternion.copy(camera.quaternion);
}
function moveActorByJoystick(actor, x, y, dt) {
  if (!actor) return false;
  const magnitude = Math.min(1, Math.hypot(x, y));
  if (magnitude < 0.12) return false;
  const direction = new THREE.Vector3(x, 0, y).normalize();
  actor.model.rotation.y = Math.atan2(direction.x, direction.z);
  const delta = direction.multiplyScalar(movementSpeed * dt * magnitude);
  if (!tryMoveActor(actor, delta)) return false;
  actor.movementOffset.add(actor.resolvedMovementDelta);
  const walk = [...actor.clips.keys()].find((name) =>
    /walk|walking|run|running/i.test(name),
  );
  if (walk && !/walk|walking|run|running/i.test(actor.activeName || ""))
    playActor(actor, walk, 0.12, true);
  return true;
}
function snapObjectToGround(model) {
  if (!model) return false;
  model.updateWorldMatrix(true, true);
  const bounds = new THREE.Box3().setFromObject(model);
  if (bounds.isEmpty()) return false;
  model.position.y -= bounds.min.y;
  model.updateWorldMatrix(true, true);
  return true;
}
function findRigBone(model, suffix) {
  let match = null;
  model.traverse((node) => {
    if (!node.isBone) return;
    const name = String(node.name || "")
      .replace(/[^a-z0-9]/gi, "")
      .toLowerCase();
    if (name === suffix || name.endsWith(suffix)) match = node;
  });
  return match;
}
function setupActorRig(actor) {
  actor.model.updateWorldMatrix(true, true);
  actor.bones = [];
  actor.restPose = new Map();
  actor.poseOffsets = { ...actor.def.pose };
  actor.model.traverse((node) => {
    if (!node.isBone) return;
    const path = [];
    let current = node;
    while (current && current !== actor.model) {
      path.unshift(
        current.parent ? current.parent.children.indexOf(current) : 0,
      );
      current = current.parent;
    }
    node.userData.poseKey = path.join(".");
    actor.bones.push(node);
    actor.restPose.set(node.userData.poseKey, node.quaternion.clone());
  });
  // Rig hierarchy discovery happens once during actor setup. Runtime tracking
  // updates only the selected anchor bone and its ancestors, never the full rig.
  actor.smartAnchors = discoverRigAnchors(actor.model, actor.bones);
  if (!actor.def.pose && actor.def.id) {
    try {
      const savedPose = JSON.parse(
        localStorage.getItem("film-sandbox-pose:" + actor.def.id) || "{}",
      );
      actor.poseOffsets = savedPose.pose || savedPose;
      actor.def.poseKeyframes =
        savedPose.poseKeyframes || actor.def.poseKeyframes || [];
    } catch {
      actor.poseOffsets = {};
    }
  }
  actor.legIK = [];
  actor.armIK = [];
  actor.ikTargets = { ...actor.def.ikTargets };
  for (const side of ["left", "right"]) {
    const sideCode = side === "left" ? "l" : "r";
    const upper =
      findRigBone(actor.model, side + "upleg") ||
      findRigBone(actor.model, "upperleg" + sideCode);
    const lower =
      findRigBone(actor.model, side + "leg") ||
      findRigBone(actor.model, "lowerleg" + sideCode);
    const foot =
      findRigBone(actor.model, side + "foot") ||
      findRigBone(actor.model, "foot" + sideCode);
    if (!upper || !lower || !foot) continue;
    const hip = upper.getWorldPosition(new THREE.Vector3());
    const knee = lower.getWorldPosition(new THREE.Vector3());
    const ankle = foot.getWorldPosition(new THREE.Vector3());
    const upperLength = hip.distanceTo(knee);
    const lowerLength = knee.distanceTo(ankle);
    if (upperLength < 0.01 || lowerLength < 0.01) continue;
    actor.legIK.push({
      side,
      upper,
      lower,
      foot,
      endBone: foot,
      upperLength,
      lowerLength,
      hip: new THREE.Vector3(),
      knee: new THREE.Vector3(),
      ankle: new THREE.Vector3(),
      targetAnkle: new THREE.Vector3(),
      targetKnee: new THREE.Vector3(),
      direction: new THREE.Vector3(),
      bend: new THREE.Vector3(),
      current: new THREE.Vector3(),
      start: new THREE.Vector3(),
      end: new THREE.Vector3(),
      targetDirection: new THREE.Vector3(),
      worldDelta: new THREE.Quaternion(),
      parentWorld: new THREE.Quaternion(),
      localDelta: new THREE.Quaternion(),
    });
  }
  for (const side of ["left", "right"]) {
    const sideCode = side === "left" ? "l" : "r";
    const upper =
      findRigBone(actor.model, side + "arm") ||
      findRigBone(actor.model, "upperarm" + sideCode);
    const lower =
      findRigBone(actor.model, side + "forearm") ||
      findRigBone(actor.model, side + "lowerarm") ||
      findRigBone(actor.model, "lowerarm" + sideCode);
    const hand =
      findRigBone(actor.model, side + "hand") ||
      findRigBone(actor.model, "palm2" + sideCode) ||
      findRigBone(actor.model, "palm1" + sideCode);
    if (!upper || !lower || !hand) continue;
    const shoulder = upper.getWorldPosition(new THREE.Vector3());
    const elbow = lower.getWorldPosition(new THREE.Vector3());
    const wrist = hand.getWorldPosition(new THREE.Vector3());
    const upperLength = shoulder.distanceTo(elbow);
    const lowerLength = elbow.distanceTo(wrist);
    if (upperLength < 0.01 || lowerLength < 0.01) continue;
    actor.armIK.push({
      side,
      upper,
      lower,
      endBone: hand,
      upperLength,
      lowerLength,
      hip: new THREE.Vector3(),
      knee: new THREE.Vector3(),
      ankle: new THREE.Vector3(),
      targetAnkle: new THREE.Vector3(),
      targetKnee: new THREE.Vector3(),
      direction: new THREE.Vector3(),
      bend: new THREE.Vector3(),
      current: new THREE.Vector3(),
      start: new THREE.Vector3(),
      end: new THREE.Vector3(),
      targetDirection: new THREE.Vector3(),
      worldDelta: new THREE.Quaternion(),
      parentWorld: new THREE.Quaternion(),
      localDelta: new THREE.Quaternion(),
    });
  }
  actor.def.poseKeyframes = Array.isArray(actor.def.poseKeyframes)
    ? actor.def.poseKeyframes
    : [];
  return actor.legIK.length + actor.armIK.length;
}
function actorForPoseEditor() {
  return actors.get(selected) || null;
}
function findActorBone(actor, key) {
  return actor?.bones?.find((bone) => bone.userData.poseKey === key) || null;
}
function restoreActorRestPose(actor) {
  if (!actor?.restPose || !actor.bones) return;
  for (const bone of actor.bones) {
    const rest = actor.restPose.get(bone.userData.poseKey);
    if (rest) bone.quaternion.copy(rest);
  }
}
function applyActorPoseOffsets(actor) {
  if (!actor?.poseOffsets || !actor.bones) return;
  for (const [key, degrees] of Object.entries(actor.poseOffsets)) {
    const bone = findActorBone(actor, key);
    if (!bone || !Array.isArray(degrees)) continue;
    const offset = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(
        THREE.MathUtils.degToRad(Number(degrees[0]) || 0),
        THREE.MathUtils.degToRad(Number(degrees[1]) || 0),
        THREE.MathUtils.degToRad(Number(degrees[2]) || 0),
        bone.rotation.order,
      ),
    );
    bone.quaternion.multiply(offset).normalize();
  }
  actor.model.updateWorldMatrix(true, true);
}
function syncPoseInspector() {
  const actor = actorForPoseEditor();
  const select = document.querySelector("#pose-bone");
  const inputs = [
    "#pose-rotation-x",
    "#pose-rotation-y",
    "#pose-rotation-z",
  ].map((selector) => document.querySelector(selector));
  if (!select) return;
  const previous = select.value;
  select.replaceChildren();
  if (!actor?.bones?.length) {
    select.add(new Option("No skeleton detected", ""));
    select.disabled = true;
    inputs.forEach((input) => {
      input.disabled = true;
      input.value = "0";
    });
    document.querySelector("#pose-reset-joint").disabled = true;
    document.querySelector("#pose-reset-all").disabled = true;
    document.querySelector("#pose-save").disabled = true;
    const status = document.querySelector("#pose-status");
    if (status)
      status.textContent = "Select a rigged character to edit its pose.";
    return;
  }
  const bones = [...actor.bones].sort((a, b) => a.name.localeCompare(b.name));
  for (const bone of bones)
    select.add(new Option(bone.name || "Unnamed bone", bone.userData.poseKey));
  select.disabled = false;
  if (bones.some((bone) => bone.userData.poseKey === previous))
    select.value = previous;
  else select.value = bones[0].userData.poseKey;
  const values = actor.poseOffsets[select.value] || [0, 0, 0];
  inputs.forEach((input, index) => {
    input.disabled = false;
    input.value = Number(values[index] || 0).toFixed(1);
  });
  document.querySelector("#pose-reset-joint").disabled = false;
  document.querySelector("#pose-reset-all").disabled = false;
  document.querySelector("#pose-save").disabled = false;
  const status = document.querySelector("#pose-status");
  if (status)
    status.textContent =
      actor.bones.length +
      " bones detected · " +
      actor.legIK.length +
      " leg IK chains";
}
function updateSelectedBonePose() {
  const actor = actorForPoseEditor();
  const key = document.querySelector("#pose-bone")?.value;
  if (!actor || !key || !findActorBone(actor, key)) return;
  // Keep the active AnimationMixer action running. Authored joint offsets
  // are layered over each animation frame in the render loop.
  actor.poseOffsets[key] = [
    "#pose-rotation-x",
    "#pose-rotation-y",
    "#pose-rotation-z",
  ].map((selector) =>
    THREE.MathUtils.clamp(
      Number(document.querySelector(selector)?.value) || 0,
      -180,
      180,
    ),
  );
  restoreActorRestPose(actor);
  applyActorPoseOffsets(actor);
  refreshActorCollision(actor);
}
async function persistActorPose(actor) {
  if (!actor) return;
  actor.def.pose = clonePose(actor.poseOffsets);
  actor.def.poseKeyframes ||= [];
  try {
    if (actor.def.id.startsWith("custom-character-")) {
      const records = await getAssetRecords();
      const record = records.find((item) => item.id === actor.def.id);
      if (record)
        await putAssetRecord({
          ...record,
          pose: actor.def.pose,
          poseKeyframes: actor.def.poseKeyframes,
          updatedAt: Date.now(),
        });
    } else {
      localStorage.setItem(
        "film-sandbox-pose:" + actor.def.id,
        JSON.stringify({
          pose: actor.def.pose,
          poseKeyframes: actor.def.poseKeyframes,
        }),
      );
    }
    const status = document.querySelector("#pose-status");
    if (status)
      status.textContent =
        "Pose saved for " + (actor.def.label || actor.def.id);
    showToast("Character pose saved.");
  } catch (error) {
    showToast("Pose could not be saved: " + error.message);
  }
}
function resetSelectedBonePose() {
  const actor = actorForPoseEditor();
  const key = document.querySelector("#pose-bone")?.value;
  if (!actor || !key) return;
  delete actor.poseOffsets[key];
  restoreActorRestPose(actor);
  applyActorPoseOffsets(actor);
  syncPoseInspector();
}
function resetActorPose(actor) {
  if (!actor) return;
  actor.poseOffsets = {};
  actor.def.pose = {};
  restoreActorRestPose(actor);
  syncPoseInspector();
  refreshActorCollision(actor);
}
function rotateBoneToward(bone, child, targetDirection, leg) {
  bone.getWorldPosition(leg.start);
  child.getWorldPosition(leg.end);
  leg.current.copy(leg.end).sub(leg.start);
  if (leg.current.lengthSq() < 1e-8 || targetDirection.lengthSq() < 1e-8)
    return;
  leg.worldDelta.setFromUnitVectors(
    leg.current.normalize(),
    leg.targetDirection.copy(targetDirection).normalize(),
  );
  bone.parent.getWorldQuaternion(leg.parentWorld);
  leg.localDelta
    .copy(leg.parentWorld)
    .invert()
    .multiply(leg.worldDelta)
    .multiply(leg.parentWorld);
  bone.quaternion.premultiply(leg.localDelta).normalize();
  bone.updateWorldMatrix(true, true);
}
function applyFootIK(actor, groundY = 0) {
  if (!actor?.legIK?.length) return false;
  for (const leg of actor.legIK) {
    leg.upper.getWorldPosition(leg.hip);
    leg.lower.getWorldPosition(leg.knee);
    leg.foot.getWorldPosition(leg.ankle);
    const lift = leg.ankle.y - groundY;
    // Preserve the swing phase; solve only feet close to their stance plane.
    if (lift > 0.42 || lift < -0.2) continue;
    leg.targetAnkle.copy(leg.ankle);
    leg.targetAnkle.y = groundY + 0.035;
    leg.direction.copy(leg.targetAnkle).sub(leg.hip);
    const distance = THREE.MathUtils.clamp(
      leg.direction.length(),
      Math.abs(leg.upperLength - leg.lowerLength) + 0.001,
      leg.upperLength + leg.lowerLength - 0.001,
    );
    leg.direction.normalize();
    leg.bend.copy(leg.knee).sub(leg.hip);
    leg.bend.addScaledVector(leg.direction, -leg.bend.dot(leg.direction));
    if (leg.bend.lengthSq() < 1e-6) leg.bend.set(0, 0, 1).cross(leg.direction);
    leg.bend.normalize();
    const along =
        (leg.upperLength * leg.upperLength -
          leg.lowerLength * leg.lowerLength +
          distance * distance) /
        (2 * distance),
      height = Math.sqrt(
        Math.max(0, leg.upperLength * leg.upperLength - along * along),
      );
    leg.targetKnee
      .copy(leg.hip)
      .addScaledVector(leg.direction, along)
      .addScaledVector(leg.bend, height);
    leg.targetDirection.copy(leg.targetKnee).sub(leg.hip);
    rotateBoneToward(leg.upper, leg.lower, leg.targetDirection, leg);
    leg.targetDirection.copy(leg.targetAnkle).sub(leg.targetKnee);
    rotateBoneToward(leg.lower, leg.foot, leg.targetDirection, leg);
  }
  actor.model.updateWorldMatrix(true, true);
  return true;
}
function solveTwoBoneIK(chain, target) {
  chain.upper.getWorldPosition(chain.hip);
  chain.lower.getWorldPosition(chain.knee);
  chain.endBone.getWorldPosition(chain.ankle);
  chain.direction.copy(target).sub(chain.hip);
  const distance = THREE.MathUtils.clamp(
    chain.direction.length(),
    Math.abs(chain.upperLength - chain.lowerLength) + 0.001,
    chain.upperLength + chain.lowerLength - 0.001,
  );
  chain.direction.normalize();
  chain.bend.copy(chain.knee).sub(chain.hip);
  chain.bend.addScaledVector(chain.direction, -chain.bend.dot(chain.direction));
  if (chain.bend.lengthSq() < 1e-6)
    chain.bend.set(0, 0, 1).cross(chain.direction);
  chain.bend.normalize();
  const along =
    (chain.upperLength ** 2 - chain.lowerLength ** 2 + distance ** 2) /
    (2 * distance);
  const height = Math.sqrt(Math.max(0, chain.upperLength ** 2 - along ** 2));
  chain.targetKnee
    .copy(chain.hip)
    .addScaledVector(chain.direction, along)
    .addScaledVector(chain.bend, height);
  chain.targetDirection.copy(chain.targetKnee).sub(chain.hip);
  rotateBoneToward(chain.upper, chain.lower, chain.targetDirection, chain);
  chain.targetDirection.copy(target).sub(chain.targetKnee);
  rotateBoneToward(chain.lower, chain.endBone, chain.targetDirection, chain);
}
function ikChainFor(actor, key) {
  const match = /^(left|right)(Hand|Foot)$/.exec(key || "");
  if (!match) return null;
  return match[2] === "Hand"
    ? actor?.armIK?.find((item) => item.side === match[1]) || null
    : actor?.legIK?.find((item) => item.side === match[1]) || null;
}
function applyManualIKTargets(actor) {
  if (!actor?.ikTargets) return false;
  let changed = false;
  for (const [key, position] of Object.entries(actor.ikTargets)) {
    const chain = ikChainFor(actor, key);
    if (!chain || !Array.isArray(position) || position.length !== 3) continue;
    solveTwoBoneIK(chain, new THREE.Vector3(...position));
    changed = true;
  }
  if (changed) {
    actor.model.updateWorldMatrix(true, true);
    refreshActorCollision(actor);
  }
  return changed;
}
function syncIKInspector() {
  const actor = actorForPoseEditor();
  const select = document.querySelector("#ik-target-limb");
  if (!select) return;
  const key = select.value;
  const chain = ikChainFor(actor, key);
  const target = actor?.ikTargets?.[key];
  const enabled = !!(chain && target);
  const toggle = document.querySelector("#ik-enable-target");
  toggle.disabled = !chain;
  toggle.textContent = enabled ? "Disable IK Target" : "Enable IK Target";
  const fields = ["#ik-target-x", "#ik-target-y", "#ik-target-z"];
  const fallback = chain?.endBone
    .getWorldPosition(new THREE.Vector3())
    .toArray() || [0, 0, 0];
  fields.forEach((selector, index) => {
    const input = document.querySelector(selector);
    input.disabled = !chain;
    input.value = Number((target || fallback)[index]).toFixed(3);
  });
  document.querySelector("#ik-target-status").textContent = !chain
    ? "This character does not expose this limb's required bones."
    : enabled
      ? "Target active · edit world-space coordinates or drag the viewport gizmo"
      : "Target inactive · enable to control this limb";
  syncIKGizmo();
}
function updateSelectedIKTarget() {
  const actor = actorForPoseEditor();
  const key = document.querySelector("#ik-target-limb")?.value;
  if (!actor || !ikChainFor(actor, key) || !actor.ikTargets?.[key]) return;
  actor.ikTargets[key] = ["#ik-target-x", "#ik-target-y", "#ik-target-z"].map(
    (selector) => Number(document.querySelector(selector).value) || 0,
  );
  syncIKInspector();
  persistActorTransform(actor);
}
function toggleSelectedIKTarget() {
  const actor = actorForPoseEditor();
  const key = document.querySelector("#ik-target-limb")?.value;
  const chain = ikChainFor(actor, key);
  if (!actor || !chain) return;
  actor.ikTargets ||= {};
  if (actor.ikTargets[key]) delete actor.ikTargets[key];
  else {
    chain.endBone.getWorldPosition(chain.ankle);
    actor.ikTargets[key] = chain.ankle.toArray();
  }
  syncIKInspector();
  applyManualIKTargets(actor);
  persistActorTransform(actor);
}
function clonePose(pose) {
  return Object.fromEntries(
    Object.entries(pose || {}).map(([key, value]) => [key, [...value]]),
  );
}
function addPoseKeyframe(actor = actorForPoseEditor()) {
  if (!actor) return showToast("Select a character first.");
  actor.def.poseKeyframes ||= [];
  const item = {
    time: Number(playhead.toFixed(3)),
    pose: clonePose(actor.poseOffsets),
  };
  const index = actor.def.poseKeyframes.findIndex(
    (key) => Math.abs(key.time - item.time) < 0.025,
  );
  if (index >= 0) actor.def.poseKeyframes[index] = item;
  else actor.def.poseKeyframes.push(item);
  actor.def.poseKeyframes.sort((a, b) => a.time - b.time);
  document.querySelector("#pose-keyframe-status").textContent =
    actor.def.poseKeyframes.length +
    " pose keyframes · current " +
    item.time.toFixed(2) +
    "s";
  void persistActorPose(actor);
  showToast("Pose keyframe added at " + item.time.toFixed(2) + "s.");
}
function clearPoseKeyframes(actor = actorForPoseEditor()) {
  if (!actor) return;
  actor.def.poseKeyframes = [];
  document.querySelector("#pose-keyframe-status").textContent =
    "No pose keyframes";
  void persistActorPose(actor);
}
function applyActorPoseKeyframes(actor, time) {
  const keys = (actor?.def?.poseKeyframes || []).filter(
    (item) =>
      Number.isFinite(item.time) && item.pose && typeof item.pose === "object",
  );
  if (!keys.length) return false;
  keys.sort((a, b) => a.time - b.time);
  let before = null;
  let after = null;
  for (const item of keys) {
    if (item.time <= time) before = item;
    if (item.time >= time) {
      after = item;
      break;
    }
  }
  if (!before) {
    actor.poseOffsets = clonePose(actor.def.pose || {});
    return true;
  }
  if (!after) after = before;
  const base = actor.def.pose || {};
  const union = new Set([
    ...Object.keys(base),
    ...Object.keys(before.pose),
    ...Object.keys(after.pose),
  ]);
  const span = Math.max(1e-6, after.time - before.time);
  const amount =
    before === after
      ? 0
      : THREE.MathUtils.clamp((time - before.time) / span, 0, 1);
  const pose = {};
  for (const key of union) {
    const a = before.pose[key] || base[key] || [0, 0, 0];
    const b = after.pose[key] || base[key] || [0, 0, 0];
    pose[key] = [0, 1, 2].map((axis) =>
      THREE.MathUtils.lerp(Number(a[axis]) || 0, Number(b[axis]) || 0, amount),
    );
  }
  actor.poseOffsets = pose;
  return true;
}
function clampActorToFloor(actor) {
  if (!actor) return false;
  actor.model.updateWorldMatrix(true, true);
  const bounds =
    actor.groundWorldBox || (actor.groundWorldBox = new THREE.Box3());
  bounds.setFromObject(actor.model);
  if (bounds.isEmpty()) return false;
  const height = Math.max(0.1, bounds.max.y - bounds.min.y);
  groundRayOrigin.set(
    actor.model.position.x,
    Math.max(5, actor.model.position.y + height + 2),
    actor.model.position.z,
  );
  groundRaycaster.set(groundRayOrigin, groundRayDown);
  groundRaycaster.far = Math.max(10, groundRayOrigin.y + 2);
  groundRaycaster.far = Math.max(
    groundRaycaster.far,
    environmentRoot ? environmentMaxY + groundRayOrigin.y + 10 : 10,
  );
  const hit = stageGroundHits(groundRaycaster)[0];
  const groundY = hit?.point.y ?? (environmentRoot ? bounds.min.y : 0);
  // Correct floor penetration without cancelling upward root motion from
  // an animation clip (for example, a jump or a translated GLB root node).
  const penetration = groundY - bounds.min.y;
  if (penetration > 1e-5) actor.model.position.y += penetration;
  actor.groundY = groundY;
  actor.model.updateWorldMatrix(true, true);
  applyFootIK(actor, groundY);
  actor.groundWorldBox.setFromObject(actor.model);
  // IK may move the feet below the surface; only correct penetration.
  const residual = actor.groundWorldBox.min.y - groundY;
  if (residual < -1e-5) {
    actor.model.position.y -= residual;
    actor.model.updateWorldMatrix(true, true);
    actor.groundWorldBox.setFromObject(actor.model);
  }
  return actor.groundWorldBox.min.y >= groundY - 0.001;
}
function ensureActorCollision(actor) {
  if (!actor.collisionLocalBox) {
    actor.model.updateWorldMatrix(true, true);
    actor.collisionLocalBox = new THREE.Box3().setFromObject(actor.model);
    actor.collisionLocalBox.translate(actor.model.position.clone().negate());
    actor.collisionWorldBox = actor.collisionLocalBox
      .clone()
      .translate(actor.model.position);
    actor.resolvedMovementDelta = new THREE.Vector3();
    actor.collisionCandidate = new THREE.Vector3();
    actor.collisionAxisX = new THREE.Vector3();
    actor.collisionAxisZ = new THREE.Vector3();
  }
  return actor.collisionWorldBox;
}
function ensurePropCollision(prop, force = false) {
  if (force || !prop.collisionBox || prop.collisionBox.isEmpty()) {
    prop.model.updateWorldMatrix(true, true);
    prop.collisionBox = new THREE.Box3().setFromObject(prop.model);
  }
  return prop.collisionBox;
}
function refreshActorCollision(actor) {
  if (!actor) return null;
  actor.model.updateWorldMatrix(true, true);
  actor.collisionLocalBox = new THREE.Box3().setFromObject(actor.model);
  actor.collisionLocalBox.translate(actor.model.position.clone().negate());
  actor.collisionWorldBox = actor.collisionLocalBox
    .clone()
    .translate(actor.model.position);
  actor.resolvedMovementDelta ||= new THREE.Vector3();
  actor.collisionCandidate ||= new THREE.Vector3();
  actor.collisionAxisX ||= new THREE.Vector3();
  actor.collisionAxisZ ||= new THREE.Vector3();
  return actor.collisionWorldBox;
}
const environmentMoveRaycaster = new THREE.Raycaster();
const environmentMoveOrigin = new THREE.Vector3();
const environmentMoveDirection = new THREE.Vector3();
const environmentMoveNormal = new THREE.Matrix3();
function actorBlockedByEnvironment(actor, position, delta) {
  if (!environmentRoot || !environmentMeshes.length) return false;
  const horizontal = new THREE.Vector3(delta.x, 0, delta.z);
  const distance = horizontal.length();
  if (distance < 1e-6) return false;
  environmentMoveDirection.copy(horizontal).normalize();
  // Broad-phase swept AABB catches thin box-like environment walls even when
  // a ray misses a triangle edge or the imported mesh has no usable face data.
  ensureActorCollision(actor);
  const startBox = actor.collisionLocalBox
    .clone()
    .translate(actor.model.position);
  const endBox = actor.collisionLocalBox.clone().translate(position);
  const sweptBox = startBox.clone().union(endBox);
  const verticalOverlap = (a, b) =>
    a.max.y > b.min.y + 0.02 && a.min.y < b.max.y - 0.02;
  for (const mesh of environmentMeshes) {
    if (!mesh?.visible) continue;
    mesh.updateWorldMatrix(true, false);
    const environmentBox = new THREE.Box3().setFromObject(mesh);
    if (environmentBox.isEmpty() || !verticalOverlap(sweptBox, environmentBox))
      continue;
    if (
      !sweptBox.intersectsBox(environmentBox) ||
      startBox.intersectsBox(environmentBox)
    )
      continue;
    const overlapsZ =
      sweptBox.max.z > environmentBox.min.z + 0.01 &&
      sweptBox.min.z < environmentBox.max.z - 0.01;
    const overlapsX =
      sweptBox.max.x > environmentBox.min.x + 0.01 &&
      sweptBox.min.x < environmentBox.max.x - 0.01;
    const crossesX =
      (delta.x > 0 &&
        startBox.max.x <= environmentBox.min.x + 0.03 &&
        endBox.max.x >= environmentBox.min.x) ||
      (delta.x < 0 &&
        startBox.min.x >= environmentBox.max.x - 0.03 &&
        endBox.min.x <= environmentBox.max.x);
    const crossesZ =
      (delta.z > 0 &&
        startBox.max.z <= environmentBox.min.z + 0.03 &&
        endBox.max.z >= environmentBox.min.z) ||
      (delta.z < 0 &&
        startBox.min.z >= environmentBox.max.z - 0.03 &&
        endBox.min.z <= environmentBox.max.z);
    if ((crossesX && overlapsZ) || (crossesZ && overlapsX)) return true;
  }
  ensureActorCollision(actor);
  const box = actor.collisionLocalBox;
  const centerY = (box.min.y + box.max.y) * 0.5;
  const halfWidth = Math.max(
    0.18,
    Math.min(box.max.x - box.min.x, box.max.z - box.min.z) * 0.28,
  );
  const side = new THREE.Vector3(
    -environmentMoveDirection.z,
    0,
    environmentMoveDirection.x,
  );
  for (const offset of [-halfWidth, 0, halfWidth]) {
    environmentMoveOrigin.set(
      actor.model.position.x + side.x * offset,
      actor.model.position.y + centerY,
      actor.model.position.z + side.z * offset,
    );
    environmentMoveRaycaster.set(
      environmentMoveOrigin,
      environmentMoveDirection,
    );
    environmentMoveRaycaster.near = 0;
    environmentMoveRaycaster.far = distance + halfWidth + 0.08;
    const hits = environmentMoveRaycaster.intersectObjects(
      environmentMeshes,
      true,
    );
    for (const hit of hits) {
      const normal = hit.face?.normal;
      if (!normal) continue;
      environmentMoveNormal.getNormalMatrix(hit.object.matrixWorld);
      const worldNormal = normal
        .clone()
        .applyMatrix3(environmentMoveNormal)
        .normalize();
      // Only block movement into a wall face. A ray grazing along a
      // wall must remain free so the axis-slide resolver can preserve motion.
      if (
        Math.abs(worldNormal.y) < 0.55 &&
        worldNormal.dot(environmentMoveDirection) < -0.2 &&
        hit.distance < distance + halfWidth * 0.5
      )
        return true;
    }
  }
  return false;
}
function actorCollidesAt(actor, position) {
  const nextBox = actor.collisionWorldBox
    .copy(actor.collisionLocalBox)
    .translate(position);
  for (const prop of importedProps) {
    if (prop.attachment || prop === placementPending?.prop) continue;
    if (nextBox.intersectsBox(ensurePropCollision(prop))) return true;
  }
  for (const other of actors.values()) {
    if (other === actor || !other.model.visible) continue;
    ensureActorCollision(other);
    const otherBox = other.collisionWorldBox
      .copy(other.collisionLocalBox)
      .translate(other.model.position);
    if (nextBox.intersectsBox(otherBox)) return true;
  }
  return false;
}
function tryMoveActor(actor, delta) {
  if (!actor || !delta?.isVector3) return false;
  ensureActorCollision(actor);
  const start = actor.model.position.clone();
  const steps = Math.max(1, Math.ceil(delta.length() / 0.25));
  const step = delta.clone().multiplyScalar(1 / steps);
  for (let i = 0; i < steps; i++) {
    const target = actor.collisionCandidate
      .copy(actor.model.position)
      .add(step);
    target.y = Math.max(-actor.collisionLocalBox.min.y, target.y);
    if (
      !actorCollidesAt(actor, target) &&
      !actorBlockedByEnvironment(actor, target, step)
    ) {
      actor.model.position.copy(target);
      continue;
    }
    // Resolve X and Z separately so diagonal movement slides along surfaces.
    if (Math.abs(step.x) > 1e-7) {
      const xOnly = actor.collisionAxisX.copy(actor.model.position);
      xOnly.x += step.x;
      xOnly.y = target.y;
      if (
        !actorCollidesAt(actor, xOnly) &&
        !actorBlockedByEnvironment(
          actor,
          xOnly,
          new THREE.Vector3(step.x, 0, 0),
        )
      )
        actor.model.position.copy(xOnly);
    }
    if (Math.abs(step.z) > 1e-7) {
      const zOnly = actor.collisionAxisZ.copy(actor.model.position);
      zOnly.z += step.z;
      zOnly.y = target.y;
      if (
        !actorCollidesAt(actor, zOnly) &&
        !actorBlockedByEnvironment(
          actor,
          zOnly,
          new THREE.Vector3(0, 0, step.z),
        )
      )
        actor.model.position.copy(zOnly);
    }
  }
  actor.resolvedMovementDelta.copy(actor.model.position).sub(start);
  return actor.resolvedMovementDelta.lengthSq() > 1e-10;
}
function moveActorTo(actor, target) {
  if (!actor || !target?.isVector3) return false;
  return tryMoveActor(actor, target.clone().sub(actor.model.position));
}
const cameraShakeQuaternion = new THREE.Quaternion();
function applyCameraShake(now) {
  const scriptedActive = scriptedShake && now < scriptedShake.ends;
  if (scriptedShake && !scriptedActive) scriptedShake = null;
  if (cameraShake || scriptedActive) {
    const t = now * 0.001;
    const envelope = scriptedActive
      ? Math.min(
          1,
          (now - scriptedShake.started) / 45,
          (scriptedShake.ends - now) / 120,
        )
      : 1;
    const intensity =
      (cameraShake ? 1 : 0) +
      (scriptedActive ? scriptedShake.intensity * envelope : 0);
    const amp = 0.0007 * intensity;
    cameraShakeEuler.set(
      (Math.sin(t * 7.1) + Math.sin(t * 11.7) * 0.45) * amp,
      (Math.sin(t * 5.3) + Math.sin(t * 13.1) * 0.35) * amp * 0.9,
      (Math.sin(t * 8.9) + Math.sin(t * 17.3) * 0.3) * amp * 1.1,
    );
    camera.quaternion
      .copy(cameraBaseQuaternion)
      .multiply(cameraShakeQuaternion.setFromEuler(cameraShakeEuler));
  } else camera.quaternion.copy(cameraBaseQuaternion);
}
function triggerCameraShake(intensity = 1, duration = 0.35) {
  const now = performance.now();
  scriptedShake = {
    intensity: THREE.MathUtils.clamp(Number(intensity) || 1, 0, 20),
    started: now,
    ends: now + THREE.MathUtils.clamp(Number(duration) || 0.35, 0.08, 8) * 1000,
  };
}
function triggerActorAction(event) {
  const id = event.actorId || event.actor || selected,
    actor = actors.get(id);
  if (!actor) return;
  const requested = String(event.action || event.animation || event.name || "");
  const name =
    [...actor.clips.keys()].find(
      (n) => n.toLowerCase() === requested.toLowerCase(),
    ) ||
    [...actor.clips.keys()].find((n) =>
      n.toLowerCase().includes(requested.toLowerCase()),
    );
  if (!name) {
    console.warn("Script action clip not found:", id, requested);
    return;
  }
  const next = actor.def.clips.filter((clip) => Number(clip.start) > playhead + 1e-4).sort((left, right) => Number(left.start) - Number(right.start))[0];
  actorOverrides.set(id, { name, until: next?.start ?? shot.duration });
  playActor(actor, name, event.fadeIn ?? 0.08, !!event.loop);
}
function dispatchSceneEvent(event) {
  if (!event || typeof event.type !== "string") return;
  const type = event.type;
  if (type === "lightFlash") {
    flash.intensity = 7;
    flashUntil = performance.now() + (event.duration || 0.2) * 1000;
  } else if (type === "sfx") playImpactSound();
  else if (type === "cameraShake")
    triggerCameraShake(event.intensity ?? 1, event.duration ?? 0.35);
  else if (type === "cameraMode") setCameraMode(event.value);
  else if (type === "cameraFOV" || type === "cameraFov") {
    cameraFovOverride = THREE.MathUtils.clamp(
      Number(event.value) || lensFov,
      24,
      85,
    );
    camera.fov = cameraFovOverride;
    camera.updateProjectionMatrix();
    const output = document.querySelector("#lens-fov-value"),
      slider = document.querySelector("#lens-fov");
    if (output) output.textContent = cameraFovOverride + "°";
    if (slider) slider.value = String(cameraFovOverride);
  } else if (type === "vfx")
    spawnVFX(
      event.effect || event.name || "sparks",
      event.actorId || event.actor || selected,
    );
  else if (["sparks", "smoke", "dust"].includes(type))
    spawnVFX(type, event.actorId || event.actor || selected);
  else if (["actorAction", "animation", "action"].includes(type))
    triggerActorAction(event);
  else if (
    ["punch", "dodge", "kick", "run", "walk", "idle"].includes(
      type.toLowerCase(),
    )
  )
    triggerActorAction({ ...event, action: event.action || type });
  // speedRamp is evaluated continuously against the scene timeline.
}
function fireEvents(from, to) {
  // Independent event tracks may share the same timestamp.
  for (let i = 0; i < shot.events.length; i++) {
    const event = shot.events[i];
    if (
      (Number(event.time) > from || (from === 0 && Number(event.time) === 0)) &&
      Number(event.time) <= to &&
      !fired.has(i)
    ) {
      fired.add(i);
      dispatchSceneEvent(event);
    }
  }
}
function getSpeedRampScale(time = playhead) {
  const event = (shot?.events || [])
    .filter((item) => item.type === "speedRamp" && Number(item.time) <= time)
    .sort((a, b) => Number(b.time) - Number(a.time))[0];
  if (!event) return 1;
  const start = Number(event.time),
    target = THREE.MathUtils.clamp(Number(event.speed) || 1, 0.05, 2);
  const down = THREE.MathUtils.clamp(Number(event.rampIn ?? 0.2), 0.01, 5);
  const hold = THREE.MathUtils.clamp(Number(event.duration ?? 1), 0, 20);
  const up = THREE.MathUtils.clamp(Number(event.rampOut ?? 0.2), 0.01, 5);
  const downEnd = start + down,
    holdEnd = downEnd + hold,
    end = holdEnd + up;
  if (time < downEnd)
    return THREE.MathUtils.lerp(
      1,
      target,
      ease((time - start) / down, "inOut"),
    );
  if (time < holdEnd) return target;
  if (time < end)
    return THREE.MathUtils.lerp(
      target,
      1,
      ease((time - holdEnd) / up, "inOut"),
    );
  return 1;
}
function updateMixerTimeScales() {
  const scale = (slowMotion ? 0.2 : 1) * getSpeedRampScale();
  for (const actor of actors.values()) actor.mixer.timeScale = scale;
  for (const prop of importedProps)
    if (prop.mixer) prop.mixer.timeScale = scale;
  return scale;
}
const environmentRouteRestoreState = new Map();
const routeForwardAxis = new THREE.Vector3(0, 0, 1);
const routeWorldPosition = new THREE.Vector3();
const routeWorldTangentPoint = new THREE.Vector3();
const routeWorldTangent = new THREE.Vector3();
function applyEnvironmentRouteTracks(time) {
  const events = (shot?.events || []).filter((event) => event.type === "environmentRoute").sort((a,b) => Number(a.time)-Number(b.time));
  const activeByProp = new Map();
  for (const event of events) if (time >= Number(event.time) && time < Number(event.end)) activeByProp.set(event.propId,event);
  for (const prop of importedProps) {
    const event = activeByProp.get(prop.id), previous = environmentRouteRestoreState.get(prop.id);
    if (!event || prop.attachment) {
      if (previous) { prop.model.position.copy(previous.position); prop.model.quaternion.copy(previous.quaternion); prop.model.updateWorldMatrix(true,false); environmentRouteRestoreState.delete(prop.id); }
      continue;
    }
    const eventKey = String(event.time)+":"+event.end+":"+event.routeId;
    if (previous && previous.eventKey !== eventKey) { prop.model.position.copy(previous.position); prop.model.quaternion.copy(previous.quaternion); environmentRouteRestoreState.delete(prop.id); }
    if (!environmentRouteRestoreState.has(prop.id)) environmentRouteRestoreState.set(prop.id,{eventKey,position:prop.model.position.clone(),quaternion:prop.model.quaternion.clone()});
    const metadata=environmentRoot?.userData?.filmEnvironment, route=metadata?.routes?.find((item)=>item.id===event.routeId);
    if (!route || !environmentRoot) { status.textContent="Vehicle route unavailable · check the imported stage and route ID"; continue; }
    const sample=sampleEnvironmentRoute(route,Math.max(0,time-Number(event.time)),Number(event.speed),event.loop);
    if (!sample) { status.textContent="Vehicle route invalid · route needs two distinct points"; continue; }
    environmentRoot.updateWorldMatrix(true,false);
    routeWorldPosition.set(...sample.position); environmentRoot.localToWorld(routeWorldPosition);
    routeWorldTangentPoint.set(sample.position[0]+sample.tangent[0],sample.position[1]+sample.tangent[1],sample.position[2]+sample.tangent[2]);
    environmentRoot.localToWorld(routeWorldTangentPoint); routeWorldTangent.copy(routeWorldTangentPoint).sub(routeWorldPosition).normalize();
    routeForwardAxis.set(0,0,event.forwardAxis === "-z" ? -1 : 1);
    prop.model.position.copy(routeWorldPosition); prop.model.quaternion.setFromUnitVectors(routeForwardAxis,routeWorldTangent); prop.model.updateWorldMatrix(true,false);
    status.textContent=sample.complete ? "Vehicle route complete · "+prop.name : "Vehicle route playback · "+prop.name;
  }
}

function applyTime(t, force = false) {
  for (const [id, a] of actors) {
    const def = a.def;
    const pos = transformAt(def, t);
    if (pos) {
      const target = pos.clone().add(a.movementOffset || new THREE.Vector3());
      // Forced time-zero application is used for load/restart; normal timeline
      // playback and seeking must pass through the collision resolver.
      if (force) a.model.position.copy(target);
      else moveActorTo(a, target);
      clampActorToFloor(a);
    }
    const clip =
      def.clips
        .filter((candidate) => t >= Number(candidate.start) && t < Number(candidate.end))
        .sort((left, right) => Number(right.start) - Number(left.start))[0] ||
      def.clips
        .filter((candidate) => Number(candidate.end) <= t)
        .sort((left, right) => Number(right.end) - Number(left.end))[0];
    applyActorPoseKeyframes(a, t);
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
      if (!actorOverrides.has(id) && a.activeName === clip.anim && a.active) {
        const source = a.clips.get(clip.anim);
        const sourceDuration = Math.max(0, Number(source?.duration) || 0);
        const sourceStart = THREE.MathUtils.clamp(Number(clip.sourceStart) || 0, 0, sourceDuration);
        const speed = THREE.MathUtils.clamp(Number(clip.speed) || 1, 0.05, 4);
        const elapsed = Math.max(0, t - Number(clip.start)) * speed;
        a.active.time = clip.loop && sourceDuration > 0
          ? (sourceStart + elapsed) % sourceDuration
          : Math.min(sourceStart + elapsed, sourceDuration);
        a.active.timeScale = speed;
      }
    }
  }
  if (cameraOverride && t >= cameraOverrideAt) {
    cameraOverride = null;
    cameraOverrideAt = Infinity;
  }
  applyEnvironmentRouteTracks(t);
  // Scripted camera shots are evaluated at the same timeline time as actor
  // transforms. Free Orbit remains intentionally trackless; selecting a
  // tracking mode enables the shot's declared preset and target.
  updateCamera(t, force);
  if (flash.intensity && performance.now() > flashUntil) flash.intensity = 0;
  audioTimeline.sync(shot, t, playing, updateMixerTimeScales(), force);
}
function applyPropAnimationTracks(time) {
  for (const prop of importedProps) {
    const event = (shot?.events || [])
      .filter(
        (item) =>
          item.type === "propAction" &&
          item.propId === prop.id &&
          Number(item.time) <= time,
      )
      .sort((a, b) => Number(a.time) - Number(b.time))
      .at(-1);
    if (!event) {
      if (prop.timelineAnimationEventKey) {
        prop.active?.stop();
        prop.active = null;
        prop.activeName = null;
        prop.timelineAnimationEventKey = null;
      }
      continue;
    }
    const key = String(event.time) + ":" + event.clip;
    if (
      prop.timelineAnimationEventKey !== key ||
      prop.activeName !== event.clip
    ) {
      if (
        !playAnimationTarget(
          prop,
          event.clip,
          event.fadeIn ?? 0.2,
          !!event.loop,
        )
      ) {
        prop.timelineAnimationEventKey = key;
        continue;
      }
      prop.timelineAnimationEventKey = key;
    }
    const clip = prop.clips.get(event.clip);
    if (!clip || !prop.active) continue;
    const speed = THREE.MathUtils.clamp(Number(event.speed) || 1, 0.05, 4);
    const elapsed = Math.max(0, time - Number(event.time)) * speed;
    const duration = Math.max(0, clip.duration || 0);
    const localTime =
      event.loop && duration > 0
        ? elapsed % duration
        : Math.min(elapsed, duration);
    prop.active.time = localTime;
    prop.active.timeScale = speed;
    prop.active.paused =
      !playing || (!event.loop && duration > 0 && elapsed >= duration);
  }
}
function applyAssetAnimationTracks(time) {
  const targets = [
    ...[...actors.values()].map((actor) => ({
      kind: "actor",
      id: actor.def.id,
      target: actor,
    })),
    ...importedProps.map((prop) => ({
      kind: "prop",
      id: prop.id,
      target: prop,
    })),
  ];
  for (const { kind, id, target } of targets) {
    const event = (shot?.events || [])
      .filter(
        (item) =>
          item.type === "assetAnimation" &&
          item.targetType === kind &&
          item.targetId === id &&
          Number(item.time) <= time,
      )
      .sort((a, b) => Number(a.time) - Number(b.time))
      .at(-1);
    if (!event) {
      if (target.timelineAnimationEventKey) {
        target.active?.stop();
        target.active = null;
        target.activeName = null;
        target.timelineAnimationEventKey = null;
        if (kind === "actor") {
          actorOverrides.delete(id);
          const clip =
            target.def.clips
              .filter((item) => time >= Number(item.start) && time < Number(item.end))
              .sort((left, right) => Number(right.start) - Number(left.start))[0] ||
            target.def.clips
              .filter((item) => Number(item.end) <= time)
              .sort((left, right) => Number(right.end) - Number(left.end))[0];
          if (clip) playActor(target, clip.anim, 0, !!clip.loop);
        }
      }
      continue;
    }
    const key = String(event.time) + ":" + event.clip;
    if (
      target.timelineAnimationEventKey !== key ||
      target.activeName !== event.clip
    ) {
      if (
        !playAnimationTarget(
          target,
          event.clip,
          event.fadeIn ?? 0.2,
          !!event.loop,
        )
      ) {
        target.timelineAnimationEventKey = key;
        continue;
      }
      target.timelineAnimationEventKey = key;
      if (kind === "actor")
        actorOverrides.set(id, { name: event.clip, until: Infinity });
    }
    const clip = target.clips.get(event.clip);
    if (!clip || !target.active) continue;
    const speed = THREE.MathUtils.clamp(Number(event.speed) || 1, 0.05, 4);
    const elapsed = Math.max(0, time - Number(event.time)) * speed;
    const duration = Math.max(0, clip.duration || 0);
    const localTime =
      event.loop && duration > 0
        ? elapsed % duration
        : Math.min(elapsed, duration);
    target.active.time = localTime;
    target.active.timeScale = speed;
    target.active.paused =
      !playing || (!event.loop && duration > 0 && elapsed >= duration);
  }
}
function restart() {
  audioTimeline.sync(shot, 0, false, 1, true);
  manualPerformancePlayback = false;
  lastDialogueCoverageCueId = null;
  playhead = 0;
  predictiveMotionTracker.reset();
  playing = false;
  fired.clear();
  actorOverrides.clear();
  cameraOverride = null;
  cameraOverrideAt = Infinity;
  cameraFovOverride = null;
  scriptedShake = null;
  const fovSlider = document.querySelector("#lens-fov");
  const fovOutput = document.querySelector("#lens-fov-value");
  if (fovSlider) fovSlider.value = String(lensFov);
  if (fovOutput) fovOutput.textContent = lensFov + "°";
  for (const a of actors.values()) {
    a.movementOffset?.set(0, 0, 0);
    a.active?.stop();
    a.active = null;
    a.activeName = null;
  }
  applyTime(0, true);
  status.textContent = "Restarted";
}
function setSlowMotion(enabled) {
  slowMotion = enabled;
  updateMixerTimeScales();
}
function play() {
  if (playhead >= shot.duration) playhead = 0;
  manualPerformancePlayback =
    document.querySelector("#rec-mode")?.value === "manual" &&
    Array.isArray(shot?.manualPerformance) &&
    shot.manualPerformance.length > 0;
  playing = true;
  void audio.resume();
  status.textContent = "Playing";
}
function pause() {
  playing = false;
  audioTimeline.sync(shot, playhead, false);
  status.textContent = "Paused";
}
transformControls.addEventListener("dragging-changed", (event) => {
  transformDragging = event.value;
  controls.enabled = directorMode && !event.value;
  const prop = selectedPhysicsProp();
  if (physicsEnabled && prop) {
    if (event.value) physicsSystem?.setEnabled(false);
    else {
      physicsSystem?.updateProp(prop);
      physicsSystem?.setEnabled(true);
    }
  }
});
let transformStart = null;
function selectedSceneObjectIsLocked() {
  return selectedSceneKind === "SLI Object" && Boolean(selectedSceneObject?.userData?.sliObject?.locked);
}
function syncTransformInspector() {
  const object = selectedSceneObject;
  const locked = selectedSceneObjectIsLocked();
  const fields = {
    "transform-x": object?.position.x,
    "transform-y": object?.position.y,
    "transform-z": object?.position.z,
    "rotation-x": object ? THREE.MathUtils.radToDeg(object.rotation.x) : null,
    "rotation-y": object ? THREE.MathUtils.radToDeg(object.rotation.y) : null,
    "rotation-z": object ? THREE.MathUtils.radToDeg(object.rotation.z) : null,
    "scale-x": object?.scale.x,
    "scale-y": object?.scale.y,
    "scale-z": object?.scale.z,
  };
  for (const [id, value] of Object.entries(fields)) {
    const input = document.querySelector("#" + id);
    if (!input) continue;
    input.disabled = value == null || locked;
    if (value != null) input.value = Number(value).toFixed(3);
  }
}
function persistActorTransform(actor) {
  if (!actor) return;
  const object = actor.model;
  const transform = {
    position: object.position.toArray(),
    rotation: [object.rotation.x, object.rotation.y, object.rotation.z],
    quaternion: object.quaternion.toArray(),
    scale: object.scale.toArray(),
    spawn: actor.def.spawn,
    animationTransform: actor.def.transform,
    pose: actor.poseOffsets || {},
    poseKeyframes: actor.def.poseKeyframes || [],
    ikTargets: actor.ikTargets || {},
    animationSetup:
      actor.animationSetup || captureAnimationSetup(actor) || null,
    surfaceAlignment: actor.def.surfaceAlignment || null,
  };
  if (actor.def.id.startsWith("custom-character-")) {
    void getAssetRecords()
      .then((records) => {
        const record = records.find((item) => item.id === actor.def.id);
        if (record)
          return putAssetRecord({
            ...record,
            transform,
            pose: actor.poseOffsets || {},
            updatedAt: Date.now(),
          });
      })
      .catch((error) =>
        showToast("Character transform could not be saved: " + error.message),
      );
  } else {
    localStorage.setItem(
      "film-sandbox-transform:" + actor.def.id,
      JSON.stringify(transform),
    );
  }
}
function persistSelectedTransform() {
  const object = selectedSceneObject;
  if (!object) return;
  object.updateWorldMatrix(true, true);
  if (selectedSceneKind === "Character") {
    const actor = [...actors.values()].find((item) => item.model === object);
    if (actor) {
      const previous = transformStart?.position || object.position.clone();
      const delta = object.position.clone().sub(previous);
      const previousSpawn = actor.def.spawn.pos.slice();
      actor.def.spawn.pos = previousSpawn.map(
        (value, i) => value + delta.getComponent(i),
      );
      actor.def.transform = (actor.def.transform || []).map((key) => ({
        ...key,
        pos: (key.pos || previousSpawn).map(
          (value, i) => value + delta.getComponent(i),
        ),
      }));
      refreshActorCollision(actor);
      persistActorTransform(actor);
      if (actor.def.id.startsWith("custom-character-")) {
        void getAssetRecords()
          .then((records) => {
            const record = records.find((item) => item.id === actor.def.id);
            if (record)
              return putAssetRecord({
                ...record,
                transform: {
                  position: object.position.toArray(),
                  rotation: [
                    object.rotation.x,
                    object.rotation.y,
                    object.rotation.z,
                  ],
                  quaternion: object.quaternion.toArray(),
                  scale: object.scale.toArray(),
                  spawn: actor.def.spawn,
                  animationTransform: actor.def.transform,
                  pose: actor.poseOffsets || {},
                  surfaceAlignment: actor.def.surfaceAlignment || null,
                },
                updatedAt: Date.now(),
              });
          })
          .catch((error) =>
            showToast(
              "Character transform could not be saved: " + error.message,
            ),
          );
      }
    }
  } else if (selectedSceneKind === "Prop") {
    const prop = importedProps.find((item) => item.model === object);
    if (prop) {
      ensurePropCollision(prop, true);
      const transform = {
        position: object.position.toArray(),
        rotation: [object.rotation.x, object.rotation.y, object.rotation.z],
        scale: object.scale.toArray(),
      };
      physicsSystem?.updateProp(prop);
      if (prop.kind === "imported") {
        void getAssetRecords()
          .then((records) => {
            const record = records.find((item) => item.id === prop.id);
            if (record)
              return putAssetRecord({
                ...record,
                transform,
                updatedAt: Date.now(),
              });
          })
          .catch((error) =>
            showToast("Prop transform could not be saved: " + error.message),
          );
      } else if (prop.primitive) {
        void putAssetRecord({
          id: prop.id,
          type: "native-prop",
          name: prop.name,
          primitive: prop.primitive,
          transform,
          physics: prop.physics || null,
          updatedAt: Date.now(),
        }).catch((error) =>
          showToast("Prop transform could not be saved: " + error.message),
        );
      }
    }
  } else if (selectedSceneKind === "SLI Object" && object.userData?.sliObject) {
    const transform = {
      position: object.position.toArray(),
      rotation: [object.rotation.x, object.rotation.y, object.rotation.z],
      quaternion: object.quaternion.toArray(),
      scale: object.scale.toArray(),
    };
    object.userData.sliObject.localTransformOverride = transform;
    object.updateWorldMatrix(true, true);
    window.dispatchEvent(new CustomEvent("sli-project-object-transform", {
      detail: {
        projectId: sliImportedSceneGroup?.userData.sliProject?.id ?? null,
        revision: sliImportedSceneRevision,
        objectId: object.userData.sliObject.id,
        transform,
        source: "film-sandbox-local-import"
      }
    }));
    status.textContent = "SLI object transform updated in Film Sandbox (local import only)";
  }
  transformStart = null;
  syncTransformInspector();
  selectionHelper?.update();
}
function beginTransformEdit() {
  transformStart = { position: selectedSceneObject?.position.clone() || null };
}
transformControls.addEventListener("mouseDown", beginTransformEdit);
transformControls.addEventListener("objectChange", () => {
  selectionHelper?.update();
  if (selectedSceneObject) {
    selectedSceneObject.updateWorldMatrix(true, true);
    if (selectedSceneKind === "Prop") {
      const prop = importedProps.find(
        (item) => item.model === selectedSceneObject,
      );
      if (prop) ensurePropCollision(prop, true);
    } else if (selectedSceneKind === "Character") {
      const actor = [...actors.values()].find(
        (item) => item.model === selectedSceneObject,
      );
      if (actor) refreshActorCollision(actor);
    }
    syncTransformInspector();
  }
});
transformControls.addEventListener("mouseUp", persistSelectedTransform);
ikTransformControls.addEventListener("dragging-changed", (event) => {
  transformDragging = event.value;
  controls.enabled = directorMode && !event.value;
});
ikTransformControls.addEventListener("mouseDown", () => {
  stagePointerStart = null;
});
ikTransformControls.addEventListener("objectChange", () => {
  const actor = actorForPoseEditor();
  const key = document.querySelector("#ik-target-limb")?.value;
  if (!ikGizmoRequested || !directorMode || !actor?.ikTargets?.[key]) return;
  actor.ikTargets[key] = ikTargetProxy.position.toArray();
  applyManualIKTargets(actor);
  ["#ik-target-x", "#ik-target-y", "#ik-target-z"].forEach(
    (selector, index) => {
      const input = document.querySelector(selector);
      if (input)
        input.value = ikTargetProxy.position.getComponent(index).toFixed(3);
    },
  );
});
ikTransformControls.addEventListener("mouseUp", () => {
  const actor = actorForPoseEditor();
  if (!actor) return;
  persistActorTransform(actor);
  syncIKInspector();
});

let stagePointerStart = null;
canvas.addEventListener("pointerdown", (event) => {
  if (event.target === canvas) {
    if (ikTransformControls.axis) {
      stagePointerStart = null;
      return;
    }
    stagePointerStart = {
      x: event.clientX,
      y: event.clientY,
      id: event.pointerId,
    };
  }
});
canvas.addEventListener("pointerup", (event) => {
  if (!stagePointerStart || stagePointerStart.id !== event.pointerId) return;
  const moved = Math.hypot(
    event.clientX - stagePointerStart.x,
    event.clientY - stagePointerStart.y,
  );
  stagePointerStart = null;
  if (moved < 9) raycastStage(event);
});
let embeddedWorkspaceVisible = true;
let embeddedFrameHandle = 0;
let sliProjectContext = null;
let sliImportedSceneGroup = null;
let sliImportedSceneRevision = null;
const filmStudioParentOrigin = (() => {
  if (window.parent === window || !document.referrer) return null;
  try { return new URL(document.referrer).origin; } catch { return null; }
})();

function scheduleEmbeddedFrameLoop() {
  if (embeddedWorkspaceVisible && embeddedFrameHandle === 0) {
    embeddedFrameHandle = requestAnimationFrame(loop);
  }
}

const filmSandboxHostRequests = new Map();
function requestSliProjectAssets(expectedRevision = sliProjectContext?.revision ?? null) {
  if (!filmStudioParentOrigin || window.parent === window) {
    return Promise.reject(new Error("Film Sandbox is not embedded in SLI Studio."));
  }
  if (!(expectedRevision === null || (Number.isInteger(expectedRevision) && expectedRevision >= 0))) {
    return Promise.reject(new Error("A valid expected project revision is required."));
  }
  const requestId = globalThis.crypto?.randomUUID?.();
  if (!requestId) return Promise.reject(new Error("Secure request IDs are unavailable."));
  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      filmSandboxHostRequests.delete(requestId);
      reject(new Error("SLI project asset listing timed out."));
    }, 15000);
    filmSandboxHostRequests.set(requestId, { resolve, reject, timeout });
    window.parent.postMessage({
      channel: "sli-film-studio",
      version: 1,
      type: "FILM_PROJECT_ASSETS_REQUEST",
      requestId,
      expectedRevision
    }, filmStudioParentOrigin);
  });
}
function requestSliProjectScene(expectedRevision = sliProjectContext?.revision ?? null) {
  if (!filmStudioParentOrigin || window.parent === window) {
    return Promise.reject(new Error("Film Sandbox is not embedded in SLI Studio."));
  }
  if (!(expectedRevision === null || (Number.isInteger(expectedRevision) && expectedRevision >= 0))) {
    return Promise.reject(new Error("A valid expected project revision is required."));
  }
  const requestId = globalThis.crypto?.randomUUID?.();
  if (!requestId) return Promise.reject(new Error("Secure request IDs are unavailable."));
  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      filmSandboxHostRequests.delete(requestId);
      reject(new Error("SLI structured project scene transfer timed out."));
    }, 30000);
    filmSandboxHostRequests.set(requestId, { resolve, reject, timeout });
    window.parent.postMessage({
      channel: "sli-film-studio",
      version: 1,
      type: "FILM_PROJECT_SCENE_REQUEST",
      requestId,
      expectedRevision
    }, filmStudioParentOrigin);
  });
}
function requestSliObjectRemoval(objectId = selectedSceneObject?.userData?.sliObject?.id) {
  if (!filmStudioParentOrigin || window.parent === window) return Promise.reject(new Error("Film Sandbox is not embedded in SLI Studio."));
  if (selectedSceneKind !== "SLI Object" || !selectedSceneObject || selectedSceneObjectIsLocked()) return Promise.reject(new Error("Select an unlocked imported SLI object before proposing its removal."));
  if (!sliProjectContext || !sliImportedSceneGroup ||
      sliImportedSceneGroup.userData.sliProject?.id !== sliProjectContext.id ||
      sliImportedSceneRevision !== sliProjectContext.revision) return Promise.reject(new Error("The imported SLI scene is stale. Refresh it before proposing removal."));
  const importedObject = (() => {
    let found = null;
    sliImportedSceneGroup.traverse((node) => { if (node.userData?.sliObject?.id === objectId) found = node; });
    return found;
  })();
  if (!importedObject || importedObject !== selectedSceneObject || importedObject.userData?.sliObject?.locked) {
    return Promise.reject(new Error("The selected object is not editable in the current SLI scene."));
  }
  const requestId = globalThis.crypto?.randomUUID?.();
  if (!requestId) return Promise.reject(new Error("Secure request IDs are unavailable."));
  const proposal = { projectId: sliProjectContext.id, expectedRevision: sliImportedSceneRevision, objectId };
  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      filmSandboxHostRequests.delete(requestId);
      reject(new Error("SLI removal proposal timed out."));
    }, 30000);
    filmSandboxHostRequests.set(requestId, { resolve, reject, timeout });
    window.parent.postMessage({ channel: "sli-film-studio", version: 1, type: "FILM_PROJECT_REMOVE_PROPOSAL", requestId, proposal }, filmStudioParentOrigin);
  });
}
function requestSliObjectCreate(name = "Cube") {
  if (!filmStudioParentOrigin || window.parent === window) {
    return Promise.reject(new Error("Film Sandbox is not embedded in SLI Studio."));
  }
  if (!sliProjectContext || !sliImportedSceneGroup ||
      sliImportedSceneGroup.userData.sliProject?.id !== sliProjectContext.id ||
      sliImportedSceneRevision !== sliProjectContext.revision) {
    return Promise.reject(new Error("The imported SLI scene is stale. Refresh it before creating an object."));
  }
  const requestId = globalThis.crypto?.randomUUID?.();
  if (!requestId) return Promise.reject(new Error("Secure request IDs are unavailable."));
  const proposal = {
    projectId: sliProjectContext.id,
    expectedRevision: sliImportedSceneRevision,
    primitive: "cube",
    name: typeof name === "string" ? name.slice(0, 120) : "Cube"
  };
  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      filmSandboxHostRequests.delete(requestId);
      reject(new Error("SLI object creation proposal timed out."));
    }, 30000);
    filmSandboxHostRequests.set(requestId, { resolve, reject, timeout });
    window.parent.postMessage({
      channel:"sli-film-studio", version:1, type:"FILM_PROJECT_CREATE_PROPOSAL", requestId, proposal
    }, filmStudioParentOrigin);
  });
}
function requestSliObjectDuplicate(objectId = selectedSceneObject?.userData?.sliObject?.id) {
  if (!filmStudioParentOrigin || window.parent === window) return Promise.reject(new Error("Film Sandbox is not embedded in SLI Studio."));
  if (selectedSceneKind !== "SLI Object" || !selectedSceneObject || selectedSceneObjectIsLocked()) {
    return Promise.reject(new Error("Select an unlocked imported SLI object before proposing its duplication."));
  }
  if (!sliProjectContext || !sliImportedSceneGroup ||
      sliImportedSceneGroup.userData.sliProject?.id !== sliProjectContext.id ||
      sliImportedSceneRevision !== sliProjectContext.revision) {
    return Promise.reject(new Error("The imported SLI scene is stale. Refresh it before proposing duplication."));
  }
  const importedObject = (() => {
    let found = null;
    sliImportedSceneGroup.traverse((node) => { if (node.userData?.sliObject?.id === objectId) found = node; });
    return found;
  })();
  if (!importedObject || importedObject !== selectedSceneObject || importedObject.userData?.sliObject?.locked) {
    return Promise.reject(new Error("The selected object is not editable in the current SLI scene."));
  }
  const requestId = globalThis.crypto?.randomUUID?.();
  if (!requestId) return Promise.reject(new Error("Secure request IDs are unavailable."));
  const proposal = { projectId: sliProjectContext.id, expectedRevision: sliImportedSceneRevision, objectId };
  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      filmSandboxHostRequests.delete(requestId);
      reject(new Error("SLI duplication proposal timed out."));
    }, 30000);
    filmSandboxHostRequests.set(requestId, { resolve, reject, timeout });
    window.parent.postMessage({ channel: "sli-film-studio", version: 1, type: "FILM_PROJECT_DUPLICATE_PROPOSAL", requestId, proposal }, filmStudioParentOrigin);
  });
}
function requestSliObjectTransform(objectId = selectedSceneObject?.userData?.sliObject?.id) {
  if (!filmStudioParentOrigin || window.parent === window) {
    return Promise.reject(new Error("Film Sandbox is not embedded in SLI Studio."));
  }
  if (selectedSceneKind !== "SLI Object" || !selectedSceneObject || selectedSceneObjectIsLocked()) {
    return Promise.reject(new Error("Select an unlocked imported SLI object before proposing its transform."));
  }
  if (!sliProjectContext || !sliImportedSceneGroup ||
      sliImportedSceneGroup.userData.sliProject?.id !== sliProjectContext.id ||
      sliImportedSceneRevision !== sliProjectContext.revision) {
    return Promise.reject(new Error("The imported SLI scene is stale. Refresh the project scene before proposing an edit."));
  }
  const importedObject = (() => {
    let found = null;
    sliImportedSceneGroup.traverse((node) => {
      if (node.userData?.sliObject?.id === objectId) found = node;
    });
    return found;
  })();
  if (!importedObject || importedObject !== selectedSceneObject ||
      importedObject.userData?.sliObject?.locked) {
    return Promise.reject(new Error("The selected object is not an editable object in the current SLI scene."));
  }
  const requestId = globalThis.crypto?.randomUUID?.();
  if (!requestId) return Promise.reject(new Error("Secure request IDs are unavailable."));
  const proposal = {
    projectId: sliProjectContext.id,
    expectedRevision: sliImportedSceneRevision,
    objectId,
    transform: {
      position: importedObject.position.toArray(),
      rotation: importedObject.quaternion.toArray(),
      scale: importedObject.scale.toArray()
    }
  };
  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      filmSandboxHostRequests.delete(requestId);
      reject(new Error("SLI transform proposal timed out."));
    }, 30000);
    filmSandboxHostRequests.set(requestId, { resolve, reject, timeout });
    window.parent.postMessage({
      channel: "sli-film-studio",
      version: 1,
      type: "FILM_PROJECT_TRANSFORM_PROPOSAL",
      requestId,
      proposal
    }, filmStudioParentOrigin);
  });
}
function requestSliProjectAsset(assetId, expectedRevision = sliProjectContext?.revision ?? null) {
  if (!filmStudioParentOrigin || window.parent === window) {
    return Promise.reject(new Error("Film Sandbox is not embedded in SLI Studio."));
  }
  if (typeof assetId !== "string" || assetId.length < 1 || assetId.length > 200) {
    return Promise.reject(new Error("A valid project asset ID is required."));
  }
  if (!(expectedRevision === null || (Number.isInteger(expectedRevision) && expectedRevision >= 0))) {
    return Promise.reject(new Error("A valid expected project revision is required."));
  }
  const requestId = globalThis.crypto?.randomUUID?.();
  if (!requestId) return Promise.reject(new Error("Secure request IDs are unavailable."));
  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      filmSandboxHostRequests.delete(requestId);
      reject(new Error("SLI project asset transfer timed out."));
    }, 30000);
    filmSandboxHostRequests.set(requestId, { resolve, reject, timeout });
    window.parent.postMessage({
      channel: "sli-film-studio",
      version: 1,
      type: "FILM_PROJECT_ASSET_REQUEST",
      requestId,
      assetId,
      expectedRevision
    }, filmStudioParentOrigin);
  });
}
window.filmSandboxHostBridge = Object.freeze({
  requestProjectAssets: requestSliProjectAssets,
  requestProjectAsset: requestSliProjectAsset,
  requestProjectScene: requestSliProjectScene,
  proposeObjectTransform: requestSliObjectTransform,
  proposeObjectRemoval: requestSliObjectRemoval,
  proposeObjectDuplicate: requestSliObjectDuplicate,
  proposeObjectCreate: requestSliObjectCreate,
  getImportedProjectScene() {
    return { revision: sliImportedSceneRevision, group: sliImportedSceneGroup };
  }
});

window.addEventListener("sli-project-scene", (event) => {
  const detail = event.detail;
  if (!detail || detail.status !== "ok" || !detail.snapshot) return;
  const snapshot = detail.snapshot;
  try {
    if (sliProjectContext && snapshot.id !== sliProjectContext.id) {
      throw new Error("Received SLI scene does not belong to the active SLI project.");
    }
    if (detail.revision !== snapshot.projectRevision) {
      throw new Error("SLI scene revision does not match its project snapshot.");
    }
    if (sliImportedSceneGroup && snapshot.id === sliImportedSceneGroup.userData.sliProject?.id &&
        sliImportedSceneRevision === snapshot.projectRevision) return;
    const selectedSliObjectId = selectedSceneKind === "SLI Object"
      ? selectedSceneObject?.userData?.sliObject?.id ?? null
      : null;
    const nextGroup = createSliSceneGroup(snapshot);
    scene.add(nextGroup);
    const previousGroup = sliImportedSceneGroup;
    sliImportedSceneGroup = nextGroup;
    sliImportedSceneRevision = snapshot.projectRevision;
    syncSliProposalControl();
    if (previousGroup) {
      scene.remove(previousGroup);
      disposeSliSceneGroup(previousGroup);
    }
    if (selectedSliObjectId) {
      let replacementSelection = null;
      nextGroup.traverse((node) => {
        if (node.userData?.sliObject?.id === selectedSliObjectId) replacementSelection = node;
      });
      setSelectedSceneObject(replacementSelection, replacementSelection ? "SLI Object" : null);
    }
    window.dispatchEvent(new CustomEvent("sli-project-scene-imported", {
      detail: { projectId: snapshot.id, revision: snapshot.projectRevision, group: nextGroup }
    }));
  } catch (error) {
    console.error("SLI project scene import failed:", error);
    window.dispatchEvent(new CustomEvent("sli-project-scene-import-error", {
      detail: { projectId: snapshot.id, revision: snapshot.projectRevision, message: error?.message || "Scene import failed." }
    }));
  }
});

window.addEventListener("message", (event) => {
  if (!filmStudioParentOrigin || event.source !== window.parent || event.origin !== filmStudioParentOrigin) return;
  if (!event.data || typeof event.data !== "object") return;
  const message = event.data;
  if (message.channel !== "sli-film-studio" || message.version !== 1) return;
  if (message.type === "SLI_HOST_READY") {
    window.parent.postMessage({
      channel: "sli-film-studio",
      version: 1,
      type: "FILM_SANDBOX_READY",
    }, filmStudioParentOrigin);
    return;
  }
  if (message.type === "SLI_PROJECT_CONTEXT") {
    const project = message.project;
    if (!project || typeof project !== "object" ||
        typeof project.id !== "string" || project.id.length < 1 || project.id.length > 200 ||
        typeof project.name !== "string" || project.name.length > 200 ||
        !(project.revision === null || (Number.isInteger(project.revision) && project.revision >= 0))) return;
    sliProjectContext = {
      id: project.id,
      name: project.name,
      revision: project.revision
    };
    syncSliProposalControl();
    window.dispatchEvent(new CustomEvent("sli-project-context", { detail: { ...sliProjectContext } }));
    void requestSliProjectScene(sliProjectContext.revision).catch((error) => {
      console.warn("Unable to import the active SLI project scene yet:", error);
      window.dispatchEvent(new CustomEvent("sli-project-scene-import-error", {
        detail: { projectId: sliProjectContext.id, revision: sliProjectContext.revision, message: error?.message || "Scene request failed." }
      }));
    });
    return;
  }
  if (message.type === "SLI_PROJECT_SCENE_RESULT") {
    if (typeof message.requestId !== "string" || message.requestId.length < 1 || message.requestId.length > 128 ||
        !["ok", "revision_conflict", "not_found", "too_large"].includes(message.status) ||
        !(message.revision === null || (Number.isInteger(message.revision) && message.revision >= 0))) return;
    const snapshot = message.snapshot && typeof message.snapshot === "object" ? message.snapshot : null;
    const validSnapshot = snapshot &&
      snapshot.schemaVersion === 3 &&
      typeof snapshot.id === "string" && snapshot.id.length > 0 && snapshot.id.length <= 200 &&
      typeof snapshot.name === "string" && snapshot.name.length <= 200 &&
      Number.isSafeInteger(snapshot.projectRevision) && snapshot.projectRevision >= 0 &&
      snapshot.scene && typeof snapshot.scene === "object" &&
      Number.isSafeInteger(snapshot.scene.revision) && snapshot.scene.revision >= 0 &&
      Array.isArray(snapshot.scene.objects) && Array.isArray(snapshot.meshes) &&
      Array.isArray(snapshot.materials) && Array.isArray(snapshot.assets) &&
      snapshot.assets.every((asset) => asset && typeof asset.id === "string" &&
        ["texture", "image", "binary"].includes(asset.kind) &&
        typeof asset.mimeType === "string" && Number.isSafeInteger(asset.byteLength) && asset.byteLength >= 0 &&
        !Object.prototype.hasOwnProperty.call(asset, "storageKey"));
    const pending = filmSandboxHostRequests.get(message.requestId);
    if (pending) {
      window.clearTimeout(pending.timeout);
      filmSandboxHostRequests.delete(message.requestId);
      if (message.status === "ok" && validSnapshot) {
        pending.resolve({ snapshot, revision: message.revision });
      } else {
        pending.reject(new Error(message.status === "too_large" ? "SLI project scene exceeds the 16 MiB transfer limit." :
          message.status === "revision_conflict" ? "SLI project revision changed; refresh and retry." :
          "Requested SLI project scene is unavailable or invalid."));
      }
    }
    window.dispatchEvent(new CustomEvent("sli-project-scene", {
      detail: { requestId: message.requestId, status: message.status, revision: message.revision, snapshot: validSnapshot ? snapshot : null }
    }));
    return;
  }
  if (message.type === "SLI_PROJECT_TRANSFORM_PROPOSAL_RESULT") {
    if (typeof message.requestId !== "string" || message.requestId.length < 1 || message.requestId.length > 128 ||
        !["previewed", "rejected"].includes(message.status) ||
        !(message.revision === null || (Number.isInteger(message.revision) && message.revision >= 0)) ||
        typeof message.message !== "string" || message.message.length > 1000) return;
    const detail = {
      requestId: message.requestId,
      status: message.status,
      revision: message.revision,
      message: message.message
    };
    const pending = filmSandboxHostRequests.get(message.requestId);
    if (pending) {
      window.clearTimeout(pending.timeout);
      filmSandboxHostRequests.delete(message.requestId);
      if (message.status === "previewed") pending.resolve(detail);
      else pending.reject(new Error(message.message || "SLI rejected the transform proposal."));
    }
    window.dispatchEvent(new CustomEvent("sli-project-transform-proposal-result", { detail }));
    return;
  }
  if (message.type === "SLI_PROJECT_CREATE_PROPOSAL_RESULT") {
    if (typeof message.requestId !== "string" || message.requestId.length < 1 || message.requestId.length > 128 ||
        !["previewed", "rejected"].includes(message.status) ||
        !(message.revision === null || (Number.isInteger(message.revision) && message.revision >= 0)) ||
        typeof message.message !== "string" || message.message.length > 1000) return;
    const detail = {requestId:message.requestId,status:message.status,revision:message.revision,message:message.message};
    const pending = filmSandboxHostRequests.get(message.requestId);
    if (pending) {
      window.clearTimeout(pending.timeout);
      filmSandboxHostRequests.delete(message.requestId);
      if (message.status === "previewed") pending.resolve(detail);
      else pending.reject(new Error(message.message || "SLI rejected the object creation proposal."));
    }
    window.dispatchEvent(new CustomEvent("sli-project-create-proposal-result",{detail}));
    return;
  }
  if (message.type === "SLI_PROJECT_DUPLICATE_PROPOSAL_RESULT") {
    if (typeof message.requestId !== "string" || message.requestId.length < 1 || message.requestId.length > 128 ||
        !["previewed", "rejected"].includes(message.status) ||
        !(message.revision === null || (Number.isInteger(message.revision) && message.revision >= 0)) ||
        typeof message.message !== "string" || message.message.length > 1000) return;
    const detail = { requestId: message.requestId, status: message.status, revision: message.revision, message: message.message };
    const pending = filmSandboxHostRequests.get(message.requestId);
    if (pending) {
      window.clearTimeout(pending.timeout);
      filmSandboxHostRequests.delete(message.requestId);
      if (message.status === "previewed") pending.resolve(detail);
      else pending.reject(new Error(message.message || "SLI rejected the duplicate proposal."));
    }
    window.dispatchEvent(new CustomEvent("sli-project-duplicate-proposal-result", { detail }));
    return;
  }
  if (message.type === "SLI_PROJECT_REMOVE_PROPOSAL_RESULT") {
    if (typeof message.requestId !== "string" || message.requestId.length < 1 || message.requestId.length > 128 ||
        !["previewed", "rejected"].includes(message.status) ||
        !(message.revision === null || (Number.isInteger(message.revision) && message.revision >= 0)) ||
        typeof message.message !== "string" || message.message.length > 1000) return;
    const detail = { requestId: message.requestId, status: message.status, revision: message.revision, message: message.message };
    const pending = filmSandboxHostRequests.get(message.requestId);
    if (pending) {
      window.clearTimeout(pending.timeout);
      filmSandboxHostRequests.delete(message.requestId);
      if (message.status === "previewed") pending.resolve(detail);
      else pending.reject(new Error(message.message || "SLI rejected the removal proposal."));
    }
    window.dispatchEvent(new CustomEvent("sli-project-remove-proposal-result", { detail }));
    return;
  }
  if (message.type === "SLI_PROJECT_ASSET_RESULT") {
    if (typeof message.requestId !== "string" || message.requestId.length > 128 ||
        !["ok", "revision_conflict", "not_found", "too_large"].includes(message.status) ||
        !(message.revision === null || (Number.isInteger(message.revision) && message.revision >= 0))) return;
    const pending = filmSandboxHostRequests.get(message.requestId);
    const asset = message.asset && typeof message.asset === "object" ? message.asset : null;
    const data = message.data instanceof ArrayBuffer ? message.data : null;
    const validAsset = asset && typeof asset.id === "string" &&
      ["texture", "image", "binary"].includes(asset.kind) &&
      typeof asset.mimeType === "string" &&
      Number.isInteger(asset.byteLength) && asset.byteLength >= 0;
    if (pending) {
      window.clearTimeout(pending.timeout);
      filmSandboxHostRequests.delete(message.requestId);
      if (message.status === "ok" && validAsset && data && data.byteLength === asset.byteLength) {
        pending.resolve({ asset: { id: asset.id, kind: asset.kind, mimeType: asset.mimeType, byteLength: asset.byteLength }, data });
      } else {
        pending.reject(new Error(message.status === "too_large" ? "Asset exceeds the 16 MiB transfer limit." :
          message.status === "revision_conflict" ? "SLI project revision changed; refresh and retry." :
          "Requested SLI project asset is unavailable or invalid."));
      }
    }
    window.dispatchEvent(new CustomEvent("sli-project-asset", {
      detail: { requestId: message.requestId, status: message.status, asset: validAsset ? asset : null, data }
    }));
    return;
  }
  if (message.type === "SLI_PROJECT_ASSETS_RESULT") {
    if (typeof message.requestId !== "string" || message.requestId.length > 128 ||
        !["ok", "revision_conflict"].includes(message.status) ||
        !(message.revision === null || (Number.isInteger(message.revision) && message.revision >= 0)) ||
        !Array.isArray(message.assets)) return;
    const assets = message.assets.filter((asset) =>
      asset && typeof asset === "object" &&
      typeof asset.id === "string" && asset.id.length > 0 && asset.id.length <= 200 &&
      ["texture", "image", "binary"].includes(asset.kind) &&
      typeof asset.mimeType === "string" && asset.mimeType.length <= 128 &&
      Number.isInteger(asset.byteLength) && asset.byteLength >= 0
    ).map((asset) => ({
      id: asset.id,
      kind: asset.kind,
      mimeType: asset.mimeType,
      byteLength: asset.byteLength
    }));
    const detail = { requestId: message.requestId, status: message.status, revision: message.revision, assets };
    const pending = filmSandboxHostRequests.get(message.requestId);
    if (pending) {
      window.clearTimeout(pending.timeout);
      filmSandboxHostRequests.delete(message.requestId);
      if (message.status === "ok") pending.resolve(detail);
      else pending.reject(new Error("SLI project revision changed; refresh project context and retry."));
    }
    window.dispatchEvent(new CustomEvent("sli-project-assets", { detail }));
    return;
  }
  if (message.type === "SLI_HOST_VISIBILITY" && typeof message.visible === "boolean") {
    embeddedWorkspaceVisible = message.visible;
    if (embeddedWorkspaceVisible) {
      lastFrame = performance.now();
      scheduleEmbeddedFrameLoop();
    } else {
      if (embeddedFrameHandle) cancelAnimationFrame(embeddedFrameHandle);
      embeddedFrameHandle = 0;
      for (const actor of actors.values()) void persistAnimationSetup(actor);
      for (const prop of importedProps) void persistAnimationSetup(prop);
    }
  }
});

window.addEventListener("pagehide", () => {
  audioTimeline.dispose();
  decodedAudioBuffers.clear();
  for (const actor of actors.values()) void persistAnimationSetup(actor);
  for (const prop of importedProps) void persistAnimationSetup(prop);
});
function loop(now) {
  embeddedFrameHandle = 0;
  if (!embeddedWorkspaceVisible) return;
  embeddedFrameHandle = requestAnimationFrame(loop);
  const elapsed = Math.min((now - lastFrame) / 1000, 0.1);
  lastFrame = now;
  const effectiveAnimationScale = updateMixerTimeScales();
  const animationDelta = elapsed * effectiveAnimationScale;
  const sceneAdvancing = playing || manualRecordingActive;
  const sceneDelta = getSceneTimeDelta(elapsed, sceneAdvancing, effectiveAnimationScale);
  if (physicsEnabled && selectedPhysicsProp() &&
      !document.querySelector("#transform-inspector")?.contains(document.activeElement))
    syncTransformInspector();
  if (playing && sceneDelta > 0) {
    const old = playhead;
    playhead = Math.min(shot.duration, playhead + sceneDelta);
    fireEvents(old, playhead);
    applyTime(playhead);
    if (playhead >= shot.duration) {
      playing = false;
      audioTimeline.sync(shot, playhead, false);
      status.textContent = "Shot complete";
    }
  }
  applyPropAnimationTracks(playhead);
  applyAssetAnimationTracks(playhead);
  for (const a of actors.values()) {
    restoreActorRestPose(a);
    a.mixer.update(sceneAdvancing ? elapsed : 0);
    if (a.pendingAnimationSetup) {
      applyAnimationSetupState(a, a.pendingAnimationSetup);
      a.pendingAnimationSetup = null;
    }
    applyActorPoseOffsets(a);
    const locomotion = /walk|walking|run|running/i.test(a.activeName || "");
    if (
      a === actors.get(selected) &&
      !playing &&
      joystickInput.lengthSq() > 0.015
    ) {
      moveActorByJoystick(a, joystickInput.x, joystickInput.y, animationDelta);
    } else if (autoForward && a === actors.get(selected) && locomotion) {
      const forward = new THREE.Vector3(0, 0, 1)
        .applyQuaternion(a.model.quaternion)
        .normalize();
      const delta = forward.multiplyScalar(movementSpeed * animationDelta);
      if (tryMoveActor(a, delta)) a.movementOffset.add(a.resolvedMovementDelta);
    }
    clampActorToFloor(a);
    applyManualIKTargets(a);
    // Keep skinned collision bounds aligned with the evaluated pose.
    if (a.active?.isRunning?.() || Object.keys(a.ikTargets || {}).length)
      refreshActorCollision(a, true);
  }
  updatePhysicsActorProxies();
  updateSceneInteractions(playhead);
  if (physicsEnabled && sceneDelta > 0) physicsSystem?.step(sceneDelta, 1);
  for (const prop of importedProps) {
    prop.mixer?.update(sceneAdvancing ? elapsed : 0);
    if (prop.pendingAnimationSetup) {
      applyAnimationSetupState(prop, prop.pendingAnimationSetup);
      prop.pendingAnimationSetup = null;
    }
  }
  if (!directorMode) {
    updateRain(elapsed);
    updateVFX(elapsed);
    updateTrackingCamera(elapsed);
  }
  if (selectionHelper) selectionHelper.update();
  if (controls.enabled) {
    controls.update();
    cameraBaseQuaternion.copy(camera.quaternion);
  }
  applyCameraShake(now);
  if (manualRecordingActive) {
    manualElapsed += sceneDelta;
    playhead = manualElapsed;
    const sampleStep = 1 / Math.max(1, shot.fps || 24);
    while (manualElapsed - manualSampleAccumulator >= sampleStep) {
      manualSampleAccumulator += sampleStep;
      manualPerformanceFrames.push(
        captureManualPerformanceFrame(manualSampleAccumulator),
      );
    }
    updateTimeline();
    if (manualElapsed >= 120) stopRecording();
  } else if (playing && manualPerformancePlayback) {
    applyManualPerformanceAt(playhead);
  }
  updateLocatorPing(now);
  const focusActor = actors.get(selected);
  if (focusActor) {
    const focusPoint = focusActor.model.position
      .clone()
      .add(new THREE.Vector3(0, 1.1, 0));
    bokehPass.uniforms.focus.value = Math.max(
      0.1,
      camera.position.distanceTo(focusPoint),
    );
  }
  document.querySelector("#timer").textContent =
    String(Math.floor(playhead / 60)).padStart(2, "0") +
    ":" +
    String(Math.floor(playhead % 60)).padStart(2, "0");
  updateTimeline();
  if (cinematicBlur) composer.render();
  else renderer.render(scene, camera);
  recorder.captureFrame();
}
window.addEventListener("resize", () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
  controls.update();
  cameraBaseQuaternion.copy(camera.quaternion);
});
if (new URLSearchParams(location.search).has("test")) {
  window.__filmSandboxDebug = {
    get sliProjectContext() {
      return sliProjectContext ? { ...sliProjectContext } : null;
    },
    get sliImportedSceneGroup() {
      return sliImportedSceneGroup;
    },
    get sliImportedSceneRevision() {
      return sliImportedSceneRevision;
    },
    get selectedSceneObject() {
      return selectedSceneObject;
    },
    get selectedSceneKind() {
      return selectedSceneKind;
    },
    getSceneObjectFromHit,
    setSelectedSceneObject,
    setDirectorMode,
    persistSelectedTransform,
    transformControls,
    createSliSceneGroup,
    disposeSliSceneGroup,
    THREE,
    scene,
    actors,
    get importedProps() {
      return importedProps;
    },
    camera,
    renderer,
    controls,
    composer,
    bokehPass,
    get cinematicBlur() {
      return cinematicBlur;
    },
    get slowMotion() {
      return slowMotion;
    },
    get cameraShake() {
      return cameraShake;
    },
    get scriptedShake() {
      return scriptedShake;
    },
    get cameraFovOverride() {
      return cameraFovOverride;
    },
    get cameraBaseQuaternion() {
      return cameraBaseQuaternion.clone();
    },
    get effectiveMixerScale() {
      return updateMixerTimeScales();
    },
    get vfxActiveCount() {
      return vfxPool.filter((b) => b.active).length;
    },
    get shot() {
      return shot;
    },
    speedScaleAt(time) {
      return getSpeedRampScale(time);
    },
    fireEvents,
    spawnVFX,
    setCameraMode,
    updateTrackingCamera,
    updateSmartTrackingCamera,
    predictiveMotionTracker,
    updateObjectActionTrackingCamera,
    updateMultiSubjectTrackingCamera,
    getSmartTrackingBounds(actorId) {
      const actor = actors.get(actorId);
      if (!actor) return null;
      const bounds = getSmartTrackingBounds(actor);
      return { center: bounds.center.clone(), radius: bounds.radius };
    },
    inspectRigAnchors(actorId) {
      const actor = actors.get(actorId);
      if (!actor?.smartAnchors) return null;
      return Object.fromEntries(
        Object.entries(actor.smartAnchors.report).map(([key, value]) => [
          key,
          { ...value },
        ]),
      );
    },
    getSmartTrackingAnchor(actorId, anchor) {
      const actor = actors.get(actorId);
      if (!actor?.smartAnchors) return null;
      const result = resolveRigAnchor(
        actor.smartAnchors,
        anchor,
        THREE,
        smartTrackingScratch,
      );
      return result.available
        ? { center: result.center.clone(), radius: result.radius }
        : { available: false, reason: result.reason };
    },
    setManualRecordingActive(value) {
      manualRecordingActive = Boolean(value);
    },
    setCameraOverrideActive(value) {
      cameraOverride = value ? { testOverride: true } : null;
    },
    applyTime,
    applyEnvironmentRouteTracks,
    scriptedCamera,
    resolveCameraActor,
    validateSceneDraft,
    resolveDialogueCue,
    getDialogueCueActivationTime,
    resolveActiveDialogueCue(time = playhead) {
      return resolveDialogueCue(shot?.dialogueCues || [], time);
    },
    getDialogueCoverageGoal(cue) {
      const goal = createDialogueCoverageGoal(cue);
      return goal
        ? {
            ...goal,
            position: goal.position.toArray(),
            target: goal.target.toArray(),
          }
        : null;
    },
    updateDialogueCoverageCamera,
    getCameraSnapshot() {
      return {
        position: camera.position.toArray(),
        target: controls.target.toArray(),
        quaternion: camera.quaternion.toArray(),
      };
    },
    discoverRigAnchorsForTest(model) {
      const bones = [];
      model.traverse((node) => {
        if (node.isBone) bones.push(node);
      });
      return discoverRigAnchors(model, bones);
    },
    resolveRigAnchorForTest(anchors, kind) {
      const result = resolveRigAnchor(
        anchors,
        kind,
        THREE,
        smartTrackingScratch,
      );
      return result.available
        ? { ...result, center: result.center.clone() }
        : result;
    },
    cameraPresets: PRESETS,
    setSelectedActor(id) {
      if (actors.has(id)) selected = id;
    },
    setPlayhead(time) {
      playhead = Math.max(0, Number(time) || 0);
      predictiveMotionTracker.reset();
    },
    get selectedActorId() {
      return selected;
    },
    tryMoveActor(actorId, delta) {
      return tryMoveActor(actors.get(actorId), new THREE.Vector3(...delta));
    },
    moveActorTo(actorId, position) {
      return moveActorTo(actors.get(actorId), new THREE.Vector3(...position));
    },
    clampActorToFloor(actorId) {
      return clampActorToFloor(actors.get(actorId));
    },
    applyFootIK(actorId) {
      const actor = actors.get(actorId);
      return applyFootIK(actor, actor?.groundY ?? 0);
    },
    get environmentRoot() {
      return environmentRoot;
    },
    get environmentMeshes() {
      return environmentMeshes;
    },
    get skyboxTexture() {
      return skyboxTexture;
    },
    get floorTexture() {
      return floorTexture;
    },
    get floor() {
      return floor;
    },
    get grid() {
      return grid;
    },
    stageGroundHits,
    applyEnvironmentScale,
    importEnvironment,
    importSkybox,
    importFloorTexture,
    importBackgroundPlane,
    snapObjectToSurface,
    alignCharacterToSurface,
    syncPoseInspector,
    syncIKInspector,
    updateSelectedBonePose,
    applyActorPoseOffsets,
    applyManualIKTargets,
    addPoseKeyframe,
    applyActorPoseKeyframes,
    beginTransformEdit,
    persistSelectedTransform,
    refreshActorCollision,
    actorBlockedByEnvironment,
    raycastStage,
    spawnNativeProp,
    snapObjectToGround,
    setSelectedSceneObject,
    deleteSelectedSceneObject,
    setDirectorMode,
    get placementPending() {
      return placementPending;
    },
    get physicsSystem() {
      return physicsSystem;
    },
    get physicsEnabled() {
      return physicsEnabled;
    },
    setPhysicsEnabled,
    get directorMode() {
      return directorMode;
    },
    get selectedSceneObject() {
      return selectedSceneObject;
    },
    get transformControls() {
      return transformControls;
    },
    get ikTransformControls() {
      return ikTransformControls;
    },
    get ikTargetProxy() {
      return ikTargetProxy;
    },
    syncIKGizmo,
    ensurePropCollision,
    get importedProps() {
      return importedProps;
    },
    applyTime,
    moveActorByJoystick(actorId, x, y, dt) {
      return moveActorByJoystick(actors.get(actorId), x, y, dt);
    },
    get trackingMode() {
      return trackingMode;
    },
    applyCameraShake,
  };
}
load()
  .then(() => {
    lastFrame = performance.now();
    scheduleEmbeddedFrameLoop();
  })
  .catch((e) => {
    loading.textContent = "Studio load failed: " + e.message;
    console.error(e);
  });
