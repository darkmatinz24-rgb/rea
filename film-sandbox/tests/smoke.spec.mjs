import { test, expect } from "@playwright/test";
import {
  collectTimelineTracks, moveTimelineItem, trimTimelineItem,
  splitTimelineItem, duplicateTimelineItem, deleteTimelineItem,
  moveTimelineItems, deleteTimelineItems, rippleMoveTimelineItem, slipTimelineItem, createTimelineHistory,
} from "../src/timeline-editor.js";
import { validateAudioClip, buildWaveformPeaks, createAudioTimelineController } from "../src/audio-timeline.js";
import {
  validateDialogueCues,
  resolveDialogueCue,
  getDialogueCueActivationTime,
} from "../src/dialogue-cues.js";
import {
  validateMultiSubjectTracking,
  solveMultiSubjectComposition,
} from "../src/multi-subject-composition.js";
import {
  validateObjectActionCues,
  resolveObjectActionCue,
  resolveObjectTrackingTarget,
  validateObjectTargetDescriptor,
} from "../src/object-action-tracking.js";
import {
  createPredictiveMotionTracker,
  validatePredictiveMotionConfig,
} from "../src/predictive-motion-tracking.js";
import { validateCameraShots, resolveCameraShot } from "../src/camera-shot-contract.js";
import { validateCameraTargetRef, resolveCameraTargetRef } from "../src/camera-target-resolver.js";
import { normalizeCameraTransition, sampleCameraTransition } from "../src/camera-transition.js";
import {
  normalizeCameraAuthorityPriorities,
  rankCameraAuthorities,
  selectCameraAuthority,
} from "../src/camera-priority.js";


test("multi-subject composition balances the full group envelope and distinguishes optional actors", () => {
  const config = validateMultiSubjectTracking(
    {
      enabled: true,
      subjects: [
        { actorId: "hero", required: true, priority: 100 },
        { actorId: "ally", required: true, priority: 90 },
        { actorId: "extra", required: false, priority: 40 },
      ],
      spacing: 0.5,
      minDistance: 3,
      maxDistance: 30,
      smoothing: 6,
    },
    ["hero", "ally", "extra"],
  );
  expect(config.subjects[2].required).toBe(false);
  const composition = solveMultiSubjectComposition(
    [
      { actorId: "hero", center: { x: -2, y: 0, z: 0 }, radius: 1, priority: 100 },
      { actorId: "ally", center: { x: 2, y: 0, z: 0 }, radius: 1, priority: 90 },
    ],
    config,
  );
  expect(composition.center.x).toBe(0);
  expect(composition.radius).toBeCloseTo(3.5, 5);
  expect(composition.missingRequiredIds).toEqual([]);
  expect(composition.missingOptionalIds).toEqual(["extra"]);
});

test("multi-subject composition uses the complete outer envelope for uneven groups", () => {
  const composition = solveMultiSubjectComposition(
    [
      { actorId: "a", center: { x: 0, y: 0, z: 0 }, radius: 1, priority: 100 },
      { actorId: "b", center: { x: 2, y: 0, z: 0 }, radius: 1, priority: 90 },
      { actorId: "c", center: { x: 10, y: 0, z: 0 }, radius: 1, priority: 80 },
    ],
    { spacing: 0 },
  );
  expect(composition.center.x).toBe(5);
  expect(composition.radius).toBeCloseTo(6, 5);
  for (const subject of [
    { x: 0, radius: 1 },
    { x: 2, radius: 1 },
    { x: 10, radius: 1 },
  ]) {
    expect(Math.abs(subject.x - composition.center.x) + subject.radius)
      .toBeLessThanOrEqual(composition.radius);
  }
});

test("object action cues validate explicit prop/actor IDs and deterministic intervals", () => {
  const cues = validateObjectActionCues([
    { id: "throw-1", action: "throw", start: 2, end: 4, actorId: "hero1", propId: "ball", priority: 2 },
    { id: "handoff-1", action: "handoff", start: 1, end: 3, actorId: "hero1", toActorId: "enemy1", propId: "ball" },
  ], { duration: 8, actorIds: ["hero1", "enemy1"] });
  expect(cues.map((cue) => cue.id)).toEqual(["handoff-1", "throw-1"]);
  expect(() => validateObjectActionCues([
    { id: "bad", action: "pickup", start: 0, end: 2, actorId: "missing", propId: "ball" },
  ], { duration: 8, actorIds: ["hero1"] })).toThrow(/unknown actor ID/);
  expect(() => validateObjectActionCues([
    { id: "bad", action: "handoff", start: 0, end: 2, actorId: "hero1", toActorId: "hero1", propId: "ball" },
  ], { duration: 8, actorIds: ["hero1"] })).toThrow(/different valid toActorId/);
});

test("object action cue validation rejects coercible values and invalid framing limits", () => {
  const base = {
    id: "pickup-1", action: "pickup", start: 0, end: 2,
    actorId: "hero1", propId: "ball",
  };
  const options = { duration: 8, actorIds: ["hero1"] };
  for (const malformed of [
    { ...base, start: "0" },
    { ...base, end: null },
    { ...base, priority: "4" },
    { ...base, margin: "1.2" },
    { ...base, minDistance: 4, maxDistance: 3 },
    { ...base, toActorId: "hero1" },
  ]) {
    expect(() => validateObjectActionCues([malformed], options)).toThrow();
  }
  expect(validateObjectActionCues([base], options)[0]).toMatchObject({
    margin: 1.2, minDistance: 2.5, maxDistance: 24, smoothing: 5,
  });
});

test("object target descriptor preserves bounded framing configuration", () => {
  expect(validateObjectTargetDescriptor({
    id: "ball", fallbackActorId: "hero1",
    margin: 1.4, minDistance: 3, maxDistance: 20, smoothing: 8,
  }, ["hero1"])).toEqual({
    id: "ball", fallbackActorId: "hero1",
    margin: 1.4, minDistance: 3, maxDistance: 20, smoothing: 8,
  });
  expect(() => validateObjectTargetDescriptor({
    id: "ball", minDistance: 12, maxDistance: 8,
  }, ["hero1"])).toThrow(/at least minDistance/);
  expect(() => validateObjectTargetDescriptor({
    id: "ball", fallbackActorId: "missing",
  }, ["hero1"])).toThrow(/unknown fallback actor/);
});

test("object action cue resolution is seek-safe and priority-stable", () => {
  const cues = validateObjectActionCues([
    { id: "low", action: "pickup", start: 1, end: 4, actorId: "hero1", propId: "ball", priority: 1 },
    { id: "high", action: "handoff", start: 2, end: 3, actorId: "hero1", toActorId: "enemy1", propId: "ball", priority: 5 },
  ], { duration: 8, actorIds: ["hero1", "enemy1"] });
  expect(resolveObjectActionCue(cues, 1).id).toBe("low");
  expect(resolveObjectActionCue(cues, 2.5).id).toBe("high");
  expect(resolveObjectActionCue(cues, 3).id).toBe("low");
  expect(resolveObjectActionCue(cues, 4)).toBeNull();
});

test("object target resolver follows props and uses only explicit actor fallbacks", () => {
  const availability = { props: new Set(["ball"]), actors: new Set(["hero1", "enemy1"]) };
  expect(resolveObjectTrackingTarget({ id: "ball", fallbackActorId: "hero1" }, null, availability))
    .toEqual({ type: "prop", id: "ball", fallback: false });
  expect(resolveObjectTrackingTarget({ id: "missing", fallbackActorId: "hero1" }, null, availability))
    .toEqual({ type: "actor", id: "hero1", fallback: true });
  expect(resolveObjectTrackingTarget({ id: "missing" }, null, availability)).toBeNull();
  expect(resolveObjectTrackingTarget(null, {
    action: "handoff", propId: "missing", actorId: "hero1", toActorId: "enemy1",
  }, availability)).toEqual({ type: "actor", id: "enemy1", fallback: true });
});


test("predictive motion validates bounded per-shot settings", () => {
  expect(validatePredictiveMotionConfig(true)).toEqual({
    enabled: true, horizon: 0.3, strength: 0.65,
    maxSpeed: 12, maxAcceleration: 32,
  });
  expect(validatePredictiveMotionConfig({ horizon: 0.5, strength: 0.8 }))
    .toMatchObject({ enabled: true, horizon: 0.5, strength: 0.8 });
  expect(() => validatePredictiveMotionConfig({ horizon: 1 }))
    .toThrow(/between 0.05 and 0.75/);
  expect(() => validatePredictiveMotionConfig({ strength: 1.2 }))
    .toThrow(/between 0 and 1/);
});

test("predictive motion rejects coercible values and validates speed/acceleration limits", () => {
  for (const config of [
    { horizon: "0.3" },
    { strength: null },
    { maxSpeed: "12" },
    { maxAcceleration: 0 },
    { maxSpeed: 31 },
    { maxAcceleration: 101 },
  ]) {
    expect(() => validatePredictiveMotionConfig(config)).toThrow();
  }
  expect(validatePredictiveMotionConfig({
    horizon: 0.4, strength: 0.8, maxSpeed: 18, maxAcceleration: 45,
  })).toMatchObject({
    enabled: true, horizon: 0.4, strength: 0.8,
    maxSpeed: 18, maxAcceleration: 45,
  });
});

test("predictive motion rejects malformed world samples instead of coercing them", () => {
  const tracker = createPredictiveMotionTracker();
  const target = {};
  expect(() => tracker.sample(target, { x: "0", y: 0, z: 0 }, 1000)).toThrow(/finite numeric/);
  expect(() => tracker.sample(target, { x: 0, y: 0, z: 0 }, "1000")).toThrow(/finite numeric/);
  expect(() => tracker.sample(target, { x: 0, y: 0, z: 0 }, 1000, { horizon: "0.3" })).toThrow();
});

test("predictive motion leads stable movement but clamps speed and horizon", () => {
  const tracker = createPredictiveMotionTracker();
  const target = {};
  tracker.sample(target, { x: 0, y: 0, z: 0 }, 1000, { horizon: 0.75, strength: 1 });
  tracker.sample(target, { x: 0.1, y: 0, z: 0 }, 1100, { horizon: 0.75, strength: 1 });
  const predicted = tracker.sample(target, { x: 0.2, y: 0, z: 0 }, 1200, { horizon: 0.75, strength: 1 });
  expect(predicted.predicted).toBe(true);
  expect(predicted.x).toBeGreaterThan(0.2);
  expect(predicted.x).toBeLessThan(1.5);
  expect(predicted.speed).toBeLessThanOrEqual(12.001);
  const restrained = tracker.sample(target, { x: 0.3, y: 0, z: 0 }, 1300, { horizon: 0.05, strength: 0 });
  expect(restrained.x).toBeCloseTo(0.3, 6);
  expect(restrained.predicted).toBe(false);
});

test("predictive motion suppresses lead on abrupt direction reversals", () => {
  const tracker = createPredictiveMotionTracker();
  const target = {};
  tracker.sample(target, { x: 0, y: 0, z: 0 }, 1000, { horizon: 0.5, strength: 1 });
  tracker.sample(target, { x: 0.2, y: 0, z: 0 }, 1100, { horizon: 0.5, strength: 1 });
  tracker.sample(target, { x: 0.4, y: 0, z: 0 }, 1200, { horizon: 0.5, strength: 1 });
  const reversal = tracker.sample(target, { x: 0.3, y: 0, z: 0 }, 1300, { horizon: 0.5, strength: 1 });
  expect(reversal.predicted).toBe(false);
  expect(reversal.x).toBeCloseTo(0.3, 6);
});

test("predictive motion resets on teleports, stale samples and explicit seeks", () => {
  const tracker = createPredictiveMotionTracker();
  const target = {};
  tracker.sample(target, { x: 0, y: 0, z: 0 }, 1000, { horizon: 0.5, strength: 1 });
  const teleport = tracker.sample(target, { x: 9, y: 0, z: 0 }, 1100, { horizon: 0.5, strength: 1 });
  expect(teleport.reset).toBe(true);
  expect(teleport.predicted).toBe(false);
  const stale = tracker.sample(target, { x: 9.1, y: 0, z: 0 }, 1800, { horizon: 0.5, strength: 1 });
  expect(stale.reset).toBe(true);
  tracker.sample(target, { x: 9.2, y: 0, z: 0 }, 1900, { horizon: 0.5, strength: 1 });
  tracker.reset(target);
  const afterSeek = tracker.sample(target, { x: 9.3, y: 0, z: 0 }, 2000, { horizon: 0.5, strength: 1 });
  expect(afterSeek.predicted).toBe(false);
  expect(afterSeek.confidence).toBe(0);
});

test("multi-subject tracking validates explicit actor IDs and bounded composition settings", () => {
  const valid = validateMultiSubjectTracking(
    {
      subjects: [
        { actorId: "hero1", priority: 10 },
        { actorId: "enemy1", required: false, priority: 2 },
      ],
      spacing: 0.5,
      margin: 1.3,
      maxDistance: 28,
    },
    ["hero1", "enemy1"],
  );
  expect(valid.subjects).toHaveLength(2);
  expect(valid.subjects[0].required).toBe(true);
  expect(() =>
    validateMultiSubjectTracking(
      { subjects: [{ actorId: "hero1" }, { actorId: "missing" }] },
      ["hero1", "enemy1"],
    ),
  ).toThrow(/unknown actor ID/);
  expect(() =>
    validateMultiSubjectTracking(
      { subjects: [{ actorId: "hero1" }, { actorId: "hero1" }] },
      ["hero1"],
    ),
  ).toThrow(/duplicate actor/);
  expect(() =>
    validateMultiSubjectTracking(
      {
        subjects: [{ actorId: "hero1" }, { actorId: "enemy1" }],
        minDistance: 10,
        maxDistance: 4,
      },
      ["hero1", "enemy1"],
    ),
  ).toThrow(/maxDistance/);
});

test("multi-subject composition is deterministic, bounded and reports missing required actors", () => {
  const config = {
    spacing: 0.5,
    subjects: [
      { actorId: "hero1", required: true },
      { actorId: "enemy1", required: true },
      { actorId: "friend1", required: false },
    ],
  };
  const subjects = [
    { actorId: "hero1", center: { x: -2, y: 1, z: 0 }, radius: 1, priority: 3 },
    { actorId: "enemy1", center: { x: 2, y: 1, z: 0 }, radius: 1, priority: 1 },
  ];
  const result = solveMultiSubjectComposition(subjects, config);
  expect(result.center.x).toBe(0);
  expect(result.radius).toBeCloseTo(3.5);
  expect(result.primarySubjectId).toBe("hero1");
  expect(result.missingRequiredIds).toEqual([]);
  expect(solveMultiSubjectComposition([...subjects].reverse(), config)).toEqual(
    result,
  );
  const missing = solveMultiSubjectComposition([subjects[0]], config);
  expect(missing.subjectIds).toEqual(["hero1"]);
  expect(missing.missingRequiredIds).toEqual(["enemy1"]);
  expect(solveMultiSubjectComposition([], config)).toBeNull();
});

test("multi-subject tracking authoring writes validated actor groups into the selected shot", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:4173/?test=1", {
    waitUntil: "domcontentloaded",
  });
  await expect(page.locator("#loading")).toBeHidden({ timeout: 45000 });
  await page.locator('[data-tab="scenes"]').click();
  const actorIds = await page.evaluate(() =>
    [...window.__filmSandboxDebug.actors.keys()].slice(0, 2),
  );
  expect(actorIds).toHaveLength(2);
  await page.locator("#multi-subject-actors").fill(actorIds.join(", "));
  await page.locator("#multi-subject-apply").click();
  await expect(page.locator("#multi-subject-status")).toContainText(
    "Group tracking added",
  );
  const config = await page.locator("#scene-json").evaluate((node) => {
    const draft = JSON.parse(node.value);
    return draft.cameraShots[0].multiSubjectTracking;
  });
  expect(config.subjects.map((item) => item.actorId)).toEqual(actorIds);
  expect(config.subjects[0].priority).toBeGreaterThan(
    config.subjects[1].priority,
  );
  expect(config.maxDistance).toBe(24);
});

test("multi-subject camera frames declared actors, degrades to remaining actors and reports max-distance limits", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:4173/?test=1", {
    waitUntil: "domcontentloaded",
  });
  await expect(page.locator("#loading")).toBeHidden({ timeout: 45000 });

  const result = await page.evaluate(() => {
    const debug = window.__filmSandboxDebug;
    const [heroId, enemyId] = [...debug.actors.keys()].slice(0, 2);
    const hero = debug.actors.get(heroId);
    const enemy = debug.actors.get(enemyId);
    hero.mixer.stopAllAction();
    enemy.mixer.stopAllAction();
    debug.shot.cameraShots = [
      {
        start: 0,
        end: 10,
        preset: "wide",
        multiSubjectTracking: {
          enabled: true,
          subjects: [
            { actorId: heroId, required: true, priority: 10 },
            { actorId: enemyId, required: true, priority: 1 },
          ],
          margin: 1.2,
          spacing: 0.35,
          minDistance: 2.5,
          maxDistance: 30,
          smoothing: 12,
        },
      },
    ];
    debug.setCameraMode("lookAt");
    debug.setCameraOverrideActive(false);
    debug.controls.enabled = false;
    debug.applyTime(1, true);
    // Set the playhead first because it evaluates authored actor transforms.
    // Then place deterministic test subjects and refresh their world matrices.
    debug.setPlayhead(1);
    hero.model.position.set(-3, 0, 0);
    enemy.model.position.set(3, 0, 0);
    hero.model.updateWorldMatrix(true, true);
    enemy.model.updateWorldMatrix(true, true);
    debug.updateMultiSubjectTrackingCamera(1);
    const bothBounds = [
      debug.getSmartTrackingBounds(heroId),
      debug.getSmartTrackingBounds(enemyId),
    ];
    const expected = bothBounds[0].center
      .clone()
      .add(bothBounds[1].center)
      .multiplyScalar(0.5);
    const bothError = debug.controls.target.distanceTo(expected);
    const beforeManual = debug.camera.position.clone();
    debug.setManualRecordingActive(true);
    debug.updateTrackingCamera(1);
    const manualRecDelta = debug.camera.position.distanceTo(beforeManual);
    debug.setManualRecordingActive(false);
    debug.actors.delete(enemyId);
    debug.updateMultiSubjectTrackingCamera(1);
    const remainingError = debug.controls.target.distanceTo(
      debug.getSmartTrackingBounds(heroId).center,
    );
    const missingMessage = document.querySelector("#status").textContent;
    debug.actors.set(enemyId, enemy);
    enemy.model.position.x = 120;
    enemy.model.updateWorldMatrix(true, true);
    debug.shot.cameraShots[0].multiSubjectTracking.maxDistance = 2.5;
    debug.updateMultiSubjectTrackingCamera(1);
    return {
      bothError,
      manualRecDelta,
      remainingError,
      missingMessage,
      enemyId,
      constrainedMessage: document.querySelector("#status").textContent,
      narrowAspectSupported: (() => {
        debug.camera.aspect = 0.42;
        debug.updateTrackingCamera(1);
        return (
          Number.isFinite(debug.camera.position.x) &&
          Number.isFinite(debug.camera.position.z)
        );
      })(),
    };
  });

  expect(result.bothError).toBeLessThan(0.15);
  expect(result.manualRecDelta).toBeLessThan(0.001);
  expect(result.remainingError).toBeLessThan(0.15);
  expect(result.missingMessage).toContain("required unavailable: " + result.enemyId);
  expect(result.constrainedMessage).toContain("max distance reached");
  expect(result.narrowAspectSupported).toBe(true);
});

test("dialogue cues validate explicit actors and resolve deterministically", () => {
  const cues = validateDialogueCues(
    [
      {
        id: "speaker-a",
        start: 0,
        end: 4,
        speakerActorId: "hero1",
        coverage: "speaker",
      },
      {
        id: "reaction-b",
        start: 2,
        end: 5,
        speakerActorId: "hero1",
        listenerActorId: "enemy1",
        coverage: "reaction",
        priority: 2,
      },
      {
        id: "reaction-c",
        start: 2,
        end: 5,
        speakerActorId: "enemy1",
        listenerActorId: "hero1",
        coverage: "reaction",
        priority: 2,
      },
    ],
    { duration: 10, actorIds: ["hero1", "enemy1"] },
  );

  expect(resolveDialogueCue(cues, 1)?.id).toBe("speaker-a");
  // Same priority and start time use stable cue ID as the final tie-break.
  expect(resolveDialogueCue(cues, 2)?.id).toBe("reaction-b");
  // Cue intervals are start-inclusive and end-exclusive.
  expect(resolveDialogueCue(cues, 4)?.id).toBe("reaction-b");
  expect(resolveDialogueCue(cues, 5)).toBeNull();
  expect(resolveDialogueCue(cues, 8)).toBeNull();
  expect(resolveDialogueCue(cues, 2)).toEqual(
    resolveDialogueCue([...cues].reverse(), 2),
  );
});

test("overlapping dialogue cue transitions begin at the actual winner handoff", () => {
  const cues = validateDialogueCues(
    [
      {
        id: "wide-speaker",
        start: 0,
        end: 5,
        speakerActorId: "hero1",
        coverage: "speaker",
      },
      {
        id: "priority-reaction",
        start: 1,
        end: 2,
        speakerActorId: "hero1",
        listenerActorId: "enemy1",
        coverage: "reaction",
        priority: 10,
      },
    ],
    { duration: 6, actorIds: ["hero1", "enemy1"] },
  );
  const reaction = resolveDialogueCue(cues, 1.5);
  const resumedSpeaker = resolveDialogueCue(cues, 2.5);
  expect(getDialogueCueActivationTime(cues, reaction, 1.5)).toBe(1);
  expect(getDialogueCueActivationTime(cues, resumedSpeaker, 2.5)).toBe(2);
});

test("dialogue cues validate optional rig framing anchors", () => {
  const cue = {
    id: "anchored-speaker",
    start: 0,
    end: 2,
    speakerActorId: "hero1",
    coverage: "speaker",
    anchor: "eyes",
  };
  const validated = validateDialogueCues([cue], {
    duration: 5,
    actorIds: ["hero1"],
  });
  expect(validated[0].anchor).toBe("eyes");
  expect(() =>
    validateDialogueCues([{ ...cue, anchor: "voice" }], {
      duration: 5,
      actorIds: ["hero1"],
    }),
  ).toThrow(/framing anchor/);
});

test("dialogue cue validation rejects ambiguous or unsafe actor references", () => {
  const valid = {
    id: "speaker",
    start: 0,
    end: 2,
    speakerActorId: "hero1",
    coverage: "speaker",
  };
  const options = { duration: 10, actorIds: ["hero1", "enemy1"] };

  expect(() =>
    validateDialogueCues([{ ...valid, speakerActorId: "selected" }], options),
  ).toThrow(/missing speaker actor/);
  expect(() =>
    validateDialogueCues(
      [
        valid,
        {
          ...valid,
          id: "reaction",
          coverage: "reaction",
          listenerActorId: "missing",
        },
      ],
      options,
    ),
  ).toThrow(/requires a valid listener actor/);
  expect(() => validateDialogueCues([valid, valid], options)).toThrow(
    /duplicated/,
  );
  expect(() => validateDialogueCues([{ ...valid, end: 11 }], options)).toThrow(
    /within the scene duration/,
  );
  expect(() =>
    validateDialogueCues([{ ...valid, transitionIn: 4 }], options),
  ).toThrow(/transition durations/);
  expect(() =>
    validateDialogueCues([{ ...valid, priority: 101 }], options),
  ).toThrow(/priority/);

  // Reject coercible non-numbers instead of silently turning null/empty text
  // into timestamp zero or numeric strings into valid cue values.
  for (const malformed of [
    { ...valid, start: null },
    { ...valid, end: "" },
    { ...valid, priority: "2" },
    { ...valid, transitionIn: "0.2" },
    { ...valid, listenerActorId: 42 },
  ]) {
    expect(() => validateDialogueCues([malformed], options)).toThrow();
  }

  expect(() =>
    validateDialogueCues([{ ...valid, listenerActorId: "" }], options),
  ).toThrow(/listener actor ID must be non-empty/);

  // Default fades scale down for short cues; explicit fades remain validated.
  const shortCue = validateDialogueCues([{ ...valid, end: 0.3 }], options)[0];
  expect(shortCue.transitionIn).toBeCloseTo(0.15, 5);
  expect(shortCue.transitionOut).toBeCloseTo(0.15, 5);
  expect(
    validateDialogueCues(
      [{ ...valid, end: 0.3, transitionIn: 0.1, transitionOut: 0.2 }],
      options,
    ),
  ).toHaveLength(1);

  // A cue cannot spend more time transitioning in/out than it exists.
  expect(() =>
    validateDialogueCues(
      [{ ...valid, transitionIn: 1.25, transitionOut: 1 }],
      options,
    ),
  ).toThrow(/cannot exceed the cue interval/);
});

function minimalGlb() {
  const positions = Buffer.alloc(68);
  [0, 0, 0, 1, 0, 0, 0, 1, 0].forEach((value, index) =>
    positions.writeFloatLE(value, index * 4),
  );
  [0, 1].forEach((value, index) =>
    positions.writeFloatLE(value, 36 + index * 4),
  );
  [0, 0, 0, 0, 1, 0].forEach((value, index) =>
    positions.writeFloatLE(value, 44 + index * 4),
  );
  const document = {
    asset: { version: "2.0" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: "PersistentTestMesh", mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    animations: [
      {
        name: "Manual Move",
        samplers: [{ input: 1, output: 2, interpolation: "LINEAR" }],
        channels: [{ sampler: 0, target: { node: 0, path: "translation" } }],
      },
    ],
    buffers: [{ byteLength: positions.length }],
    bufferViews: [
      { buffer: 0, byteOffset: 0, byteLength: 36 },
      { buffer: 0, byteOffset: 36, byteLength: 8 },
      { buffer: 0, byteOffset: 44, byteLength: 24 },
    ],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: 3,
        type: "VEC3",
        min: [0, 0, 0],
        max: [1, 1, 0],
      },
      {
        bufferView: 1,
        componentType: 5126,
        count: 2,
        type: "SCALAR",
        min: [0],
        max: [1],
      },
      {
        bufferView: 2,
        componentType: 5126,
        count: 2,
        type: "VEC3",
        min: [0, 0, 0],
        max: [0, 1, 0],
      },
    ],
  };
  const json = Buffer.from(JSON.stringify(document));
  const jsonPadding = (4 - (json.length % 4)) % 4;
  const paddedJson = Buffer.concat([json, Buffer.alloc(jsonPadding, 0x20)]);
  const totalLength = 12 + 8 + paddedJson.length + 8 + positions.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(totalLength, 8);
  const jsonHeader = Buffer.alloc(8);
  jsonHeader.writeUInt32LE(paddedJson.length, 0);
  jsonHeader.writeUInt32LE(0x4e4f534a, 4);
  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(positions.length, 0);
  binHeader.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([header, jsonHeader, paddedJson, binHeader, positions]);
}

function groundEnvironmentGlb() {
  const vertices = new Float32Array([
    -20, 2, -20, -20, 2, 20, 20, 2, 20, 20, 2, -20,
  ]);
  const indices = new Uint16Array([0, 1, 2, 0, 2, 3]);
  const binary = Buffer.concat([
    Buffer.from(vertices.buffer),
    Buffer.from(indices.buffer),
  ]);
  const document = {
    asset: { version: "2.0" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: "EnvironmentStreet", mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    buffers: [{ byteLength: binary.length }],
    bufferViews: [
      {
        buffer: 0,
        byteOffset: 0,
        byteLength: vertices.byteLength,
        target: 34962,
      },
      {
        buffer: 0,
        byteOffset: vertices.byteLength,
        byteLength: indices.byteLength,
        target: 34963,
      },
    ],
    accessors: [
      {
        bufferView: 0,
        componentType: 5126,
        count: 4,
        type: "VEC3",
        min: [-20, 2, -20],
        max: [20, 2, 20],
      },
      {
        bufferView: 1,
        componentType: 5123,
        count: 6,
        type: "SCALAR",
        min: [0],
        max: [3],
      },
    ],
  };
  const json = Buffer.from(JSON.stringify(document));
  const jsonPadding = (4 - (json.length % 4)) % 4;
  const paddedJson = Buffer.concat([json, Buffer.alloc(jsonPadding, 0x20)]);
  const totalLength = 12 + 8 + paddedJson.length + 8 + binary.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(totalLength, 8);
  const jsonHeader = Buffer.alloc(8);
  jsonHeader.writeUInt32LE(paddedJson.length, 0);
  jsonHeader.writeUInt32LE(0x4e4f534a, 4);
  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(binary.length, 0);
  binHeader.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([header, jsonHeader, paddedJson, binHeader, binary]);
}
const onePixelPng = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);

test.use({
  launchOptions: {
    channel: "chromium",
    args: [
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--enable-webgl",
      "--ignore-gpu-blocklist",
    ],
  },
});

test("workflow studio controls, atmosphere, free look and WebM recording", async ({
  page,
}) => {
  test.setTimeout(180000);
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  await page.addInitScript(() => {
    const NativeRecorder = window.MediaRecorder;
    window.__recordedTrackKinds = [];
    window.MediaRecorder = new Proxy(NativeRecorder, {
      construct(target, args) {
        window.__recordedTrackKinds = args[0]
          .getTracks()
          .map((track) => track.kind);
        return Reflect.construct(target, args);
      },
    });
  });

  await page.goto("http://127.0.0.1:4173/?test=1", {
    waitUntil: "domcontentloaded",
  });
  await expect(page.locator("#loading")).toBeHidden({ timeout: 45000 });
  await expect(page.locator("[data-tab]")).toHaveCount(6);
  await expect(page.locator("#free-look")).not.toBeChecked();
  expect(
    await page.evaluate(() => window.__filmSandboxDebug.controls.enabled),
  ).toBe(false);
  await expect(page.locator("#move-joystick")).toBeVisible();

  await page.locator('[data-tab="scenes"]').click();
  await expect(page.locator("#panel-scenes")).toBeVisible();
  await expect(page.locator("#move-joystick")).toBeHidden();
  await page.locator("#scene-new").click();
  await expect(page.locator("#scene-json")).toHaveValue(/"events": \[\]/);
  await page.locator("#scene-event-type").selectOption("speedRamp");
  await page.locator("#scene-event-time").fill("1");
  await page.locator("#scene-add-event").click();
  await expect(page.locator("#scene-event-list")).toContainText(
    "1.0s · speedRamp",
  );
  await page.locator("#scene-apply").click();
  const dialogueValidation = await page.evaluate(() => {
    const d = window.__filmSandboxDebug;
    const scene = structuredClone(d.shot);
    scene.dialogueCues = [
      {
        id: "opening-speaker",
        start: 0,
        end: 2,
        speakerActorId: scene.actors[0].id,
        coverage: "speaker",
      },
      {
        id: "listener-reaction",
        start: 1,
        end: 3,
        speakerActorId: scene.actors[0].id,
        listenerActorId: scene.actors[1].id,
        coverage: "reaction",
        priority: 1,
      },
    ];
    const validated = d.validateSceneDraft(scene);
    const invalid = structuredClone(scene);
    invalid.dialogueCues[0].speakerActorId = "not-a-scene-actor";
    let invalidTargetRejected = false;
    try {
      d.validateSceneDraft(invalid);
    } catch {
      invalidTargetRejected = true;
    }
    return {
      count: validated.dialogueCues.length,
      atStart: d.resolveDialogueCue(validated.dialogueCues, 0)?.id,
      overlap: d.resolveDialogueCue(validated.dialogueCues, 1)?.id,
      invalidTargetRejected,
    };
  });
  expect(dialogueValidation).toEqual({
    count: 2,
    atStart: "opening-speaker",
    overlap: "listener-reaction",
    invalidTargetRejected: true,
  });
  await page.locator("#dialogue-cue-id").fill("ui-speaker-cue");
  await page.locator("#dialogue-cue-start").fill("0");
  await page.locator("#dialogue-cue-end").fill("2");
  await page.locator("#dialogue-cue-speaker").selectOption({ index: 0 });
  await page.locator("#dialogue-cue-coverage").selectOption("speaker");
  await page.locator("#dialogue-cue-add").click();
  await expect(page.locator("#dialogue-cue-select")).toHaveValue(
    "ui-speaker-cue",
  );
  await page.locator("#dialogue-cue-coverage").selectOption("reaction");
  await page.locator("#dialogue-cue-listener").selectOption({ index: 2 });
  await page.locator("#dialogue-cue-anchor").selectOption("eyes");
  await page.locator("#dialogue-cue-update").click();
  const authoredCue = await page.evaluate(
    () =>
      JSON.parse(document.querySelector("#scene-json").value).dialogueCues[0],
  );
  expect(authoredCue).toMatchObject({
    id: "ui-speaker-cue",
    coverage: "reaction",
    anchor: "eyes",
    listenerActorId: expect.any(String),
  });
  await page.locator("#scene-apply").click();
  const coverageResult = await page.evaluate(() => {
    const d = window.__filmSandboxDebug;
    const cue = d.shot.dialogueCues[0];
    d.setCameraMode("chase");
    d.setPlayhead(0.5);
    const goal = d.getDialogueCoverageGoal(cue);
    const [speakerId, listenerId] = d.shot.actors.map((actor) => actor.id);
    const coverageGoals = [
      {
        id: "speaker",
        start: 0,
        end: 2,
        speakerActorId: speakerId,
        coverage: "speaker",
      },
      {
        id: "reaction",
        start: 0,
        end: 2,
        speakerActorId: speakerId,
        listenerActorId: listenerId,
        coverage: "reaction",
      },
      {
        id: "two-shot",
        start: 0,
        end: 2,
        speakerActorId: speakerId,
        listenerActorId: listenerId,
        coverage: "twoShot",
      },
      {
        id: "ots",
        start: 0,
        end: 2,
        speakerActorId: speakerId,
        listenerActorId: listenerId,
        coverage: "overShoulder",
      },
    ].map((item) => d.getDialogueCoverageGoal(item));
    // Force a distinct starting pose so this assertion does not depend on
    // which actor the scene's default camera shot happens to target.
    d.camera.position.set(80, 25, -40);
    d.controls.target.set(0, 1, 0);
    d.camera.lookAt(d.controls.target);
    const beforeOverride = d.getCameraSnapshot();
    d.setCameraOverrideActive(true);
    d.updateTrackingCamera();
    const duringOverride = d.getCameraSnapshot();
    d.setCameraOverrideActive(false);
    d.updateTrackingCamera();
    const afterCue = d.getCameraSnapshot();
    d.setPlayhead(1.5);
    d.updateTrackingCamera();
    d.setPlayhead(0.5);
    d.updateTrackingCamera();
    const afterSeekBack = d.getCameraSnapshot();
    const overlapCues = [
      {
        id: "base",
        start: 0,
        end: 5,
        speakerActorId: cue.speakerActorId,
        coverage: "speaker",
        priority: 0,
      },
      {
        id: "override",
        start: 1,
        end: 2,
        speakerActorId: cue.speakerActorId,
        listenerActorId: cue.listenerActorId,
        coverage: "reaction",
        priority: 10,
      },
    ];
    const resumed = d.resolveDialogueCue(overlapCues, 2.5);
    const activationTime = d.getDialogueCueActivationTime(
      overlapCues,
      resumed,
      2.5,
    );
    d.setManualRecordingActive(true);
    d.setPlayhead(0.75);
    d.updateTrackingCamera();
    const duringManualRecording = d.getCameraSnapshot();
    d.setManualRecordingActive(false);
    return {
      goalTarget: goal?.targetActorId,
      coverageTypes: coverageGoals.map((item) => item?.coverage),
      allCoverageGoalsFinite: coverageGoals.every(
        (item) =>
          item && [...item.position, ...item.target].every(Number.isFinite),
      ),
      overrideHeld: beforeOverride.position.every(
        (value, index) =>
          Math.abs(value - duringOverride.position[index]) < 1e-5,
      ),
      coverageApplied: goal.position.every(
        (value, index) => Math.abs(value - afterCue.position[index]) < 1e-4,
      ),
      seekStable: afterCue.position.every(
        (value, index) =>
          Math.abs(value - afterSeekBack.position[index]) < 1e-5,
      ),
      overlapActivationTime: activationTime,
      manualRecordingHeld: afterSeekBack.position.every(
        (value, index) =>
          Math.abs(value - duringManualRecording.position[index]) < 1e-5,
      ),
    };
  });
  expect(coverageResult.goalTarget).toBeTruthy();
  expect(coverageResult.coverageTypes).toEqual([
    "speaker",
    "reaction",
    "twoShot",
    "overShoulder",
  ]);
  expect(coverageResult.allCoverageGoalsFinite).toBe(true);
  expect(coverageResult.overrideHeld).toBe(true);
  expect(coverageResult.coverageApplied).toBe(true);
  expect(coverageResult.seekStable).toBe(true);
  expect(coverageResult.overlapActivationTime).toBe(2);
  expect(coverageResult.manualRecordingHeld).toBe(true);

  expect(
    await page.evaluate(() => window.__filmSandboxDebug.shot.events[0]),
  ).toMatchObject({
    time: 1,
    type: "speedRamp",
    speed: 0.25,
    duration: 2,
    rampIn: 0.2,
    rampOut: 0.2,
  });
  await page.locator("#scene-event-type").selectOption("cameraMode");
  await expect(page.locator("#scene-camera-mode-field")).toBeVisible();
  await page.locator("#scene-camera-mode").selectOption("chase");
  await page.locator("#scene-event-time").fill("3");
  await page.locator("#scene-add-event").click();
  await expect(page.locator("#scene-event-list")).toContainText(
    "3.0s · cameraMode",
  );
  await page.locator("#scene-apply").click();
  expect(
    await page.evaluate(() => window.__filmSandboxDebug.shot.events[1]),
  ).toMatchObject({ time: 3, type: "cameraMode", value: "chase" });
  await page.locator("#scene-event-time").fill("0");
  await page.locator("#scene-camera-mode").selectOption("side");
  await page.locator("#scene-add-event").click();
  await page.locator("#scene-apply").click();
  expect(
    await page.evaluate(() => window.__filmSandboxDebug.shot.events[0]),
  ).toMatchObject({ time: 0, type: "cameraMode", value: "side" });
  await page.evaluate(() => window.__filmSandboxDebug.fireEvents(0, 0));
  expect(
    await page.evaluate(() => window.__filmSandboxDebug.trackingMode),
  ).toBe("side");
  await page.locator("#scene-save").click();
  await expect(page.locator("#scene-library option")).toHaveCount(1);
  await page.locator("#scene-load").click();
  await expect(page.locator("#scene-json")).toHaveValue(/"speed": 0\.25/);
  await page.locator("#scene-apply").click();

  await page.locator("#drawer-close").click();
  await expect(page.locator("#move-joystick")).toBeVisible();
  await page.locator('[data-tab="stage"]').click();
  await expect(page.locator("#panel-stage")).toBeVisible();
  await expect(page.locator("#move-joystick")).toBeHidden();
  await page.locator('[data-weather="rain"]').click();
  await expect(page.locator('[data-weather="rain"]')).toHaveClass(/active/);
  await page.locator('[data-lighting="golden"]').click();
  await page.locator("#fog-density").fill("55");
  await expect(page.locator("#fog-value")).toHaveText("55%");

  await page.locator('[data-tab="actors"]').click();
  await expect(page.locator("#actor-list .actor-choice")).toHaveCount(2);
  await expect(page.locator("#actor-list .actor-remove")).toHaveCount(2);
  await expect(page.locator("#animation-category")).toHaveValue("locomotion");
  await expect(page.locator("#animation-actions button")).toHaveCount(3);
  await page.locator("#animation-category").selectOption("combat");
  await expect(page.locator("#animation-actions button").first()).toHaveText(
    "Punch",
  );
  await page.locator("#animation-category").selectOption("emotes");
  await expect(page.locator("#animation-actions button").first()).toHaveText(
    "Wave",
  );
  await page.locator("#animation-category").selectOption("locomotion");
  await expect(
    page.getByRole("button", { name: /Import Custom Character/ }),
  ).toBeVisible();
  await expect(page.locator("#auto-forward")).not.toBeChecked();
  await page.locator("label.switch-row:has(#auto-forward)").click();
  await expect(page.locator("#auto-forward")).toBeChecked();
  await page.locator("#movement-speed").evaluate((el) => {
    el.value = "3.4";
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await expect(page.locator("#movement-speed-value")).toHaveText("3.4 u/s");
  await page.locator("label.switch-row:has(#auto-forward)").click();
  await page.locator("#import-character").click();
  await expect(page.locator("#character-file")).toHaveAttribute(
    "accept",
    ".glb",
  );
  await page.route("https://three.ws/animations/clips/**", (route) =>
    route.fulfill({
      status: 404,
      body: "Animation fixture disabled in smoke test",
    }),
  );
  await page.locator("#character-file").setInputFiles({
    name: "persistent-character.glb",
    mimeType: "model/gltf-binary",
    buffer: minimalGlb(),
  });
  await expect(page.locator("#actor-list .actor-choice")).toHaveCount(3, {
    timeout: 15000,
  });
  await expect(page.locator("#animation-target")).toHaveValue(
    "actor:custom-character-1",
  );
  await expect(page.locator("#animation-clip")).toHaveValue("Manual Move");
  await page.locator("#animation-play").click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          window.__filmSandboxDebug.actors.get("custom-character-1").activeName,
      ),
    )
    .toBe("Manual Move");
  // Wait for the render loop to advance the mixer and apply the GLB track.
  // CI runners can be heavily loaded, so a fixed 250 ms sleep is not reliable.
  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            window.__filmSandboxDebug.actors.get("custom-character-1").active
              .time,
        ),
      { timeout: 10000 },
    )
    .toBeGreaterThan(0.05);
  // Read world-space position because glTF node transforms may be nested.
  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            window.__filmSandboxDebug.actors
              .get("custom-character-1")
              .model.getObjectByName("PersistentTestMesh")
              .getWorldPosition(new window.__filmSandboxDebug.THREE.Vector3())
              .y,
        ),
      { timeout: 10000 },
    )
    .toBeGreaterThan(0.05);
  await page.locator("#animation-pause").click();
  expect(
    await page.evaluate(
      () =>
        window.__filmSandboxDebug.actors.get("custom-character-1").active
          .paused,
    ),
  ).toBe(true);
  await page.locator("#animation-pause").click();
  expect(
    await page.evaluate(
      () =>
        window.__filmSandboxDebug.actors.get("custom-character-1").active
          .paused,
    ),
  ).toBe(false);
  await page.locator("#animation-restart").click();
  await page.locator('[data-tab="stage"]').click();
  await expect(page.locator("[data-ground]")).toHaveCount(3);
  await page.locator('[data-ground="concrete"]').click();
  await expect(page.locator('[data-ground="concrete"]')).toHaveClass(/active/);
  await page.locator("#import-background").click();
  await expect(page.locator("#background-file")).toHaveAttribute(
    "accept",
    "image/*",
  );

  await page.locator('[data-tab="world"]').click();
  await expect(page.getByRole("button", { name: /Import Prop/ })).toBeVisible();
  await expect(page.locator("#spawn-crate")).toBeVisible();
  await expect(page.locator("#spawn-barrel")).toBeVisible();
  await expect(page.locator("#spawn-wall")).toBeVisible();
  await page.locator("#spawn-crate").click();
  await expect(page.locator("#world-props .asset-item")).toHaveCount(1);
  // Commit the spawned crate before using it as a collision obstacle. A
  // pending placement preview is intentionally excluded from actor collision.
  await page.evaluate(() => {
    const d = window.__filmSandboxDebug;
    d.camera.position.set(0, 12, 10);
    d.camera.lookAt(0, 0, 0);
    d.camera.updateMatrixWorld(true);
    const rect = d.renderer.domElement.getBoundingClientRect();
    d.raycastStage({
      target: d.renderer.domElement,
      button: 0,
      clientX: rect.left + rect.width / 2,
      clientY: rect.top + rect.height / 2,
    });
  });
  await expect
    .poll(() =>
      page.evaluate(() => !window.__filmSandboxDebug.placementPending),
    )
    .toBe(true);
  const floorClamp = await page.evaluate(() => {
    const d = window.__filmSandboxDebug;
    const actor = d.actors.get("hero1");
    actor.model.position.y = -10;
    const clamped = d.clampActorToFloor("hero1");
    return {
      clamped,
      bottomY: actor.groundWorldBox.min.y,
      legIKSupported: actor.legIK.length > 0,
    };
  });
  expect(floorClamp.clamped).toBe(true);
  expect(floorClamp.bottomY).toBeCloseTo(0, 2);

  const groundedProp = await page.evaluate(() => {
    const d = window.__filmSandboxDebug;
    const crate = d.importedProps[0];
    crate.model.position.y += 4;
    d.snapObjectToGround(crate.model);
    crate.collisionBox = null;
    return d.ensurePropCollision(crate).min.y;
  });
  expect(groundedProp).toBeCloseTo(0, 3);

  const wallSlide = await page.evaluate(() => {
    const d = window.__filmSandboxDebug;
    const actor = d.actors.get("custom-character-1");
    const crate = d.importedProps[0];
    actor.model.position.x = 1000;
    actor.model.updateWorldMatrix(true, true);
    d.tryMoveActor("custom-character-1", [0, 0, 0]);
    const before = actor.model.position.clone();
    const actorLeadingZ = before.z + actor.collisionLocalBox.min.z;
    crate.model.scale.set(5, 3, 0.3);
    crate.model.position.set(before.x, 0, 0);
    d.snapObjectToGround(crate.model);
    crate.collisionBox = null;
    d.ensurePropCollision(crate);
    // Keep the obstacle vertically intersecting the actor's current animated
    // bounds. Root-motion clips may lift an actor above the ground plane.
    const actorBottomY = before.y + actor.collisionLocalBox.min.y;
    crate.model.position.y += actorBottomY - crate.collisionBox.min.y - 0.1;
    crate.collisionBox = null;
    d.ensurePropCollision(crate);
    const wallNearEdge = crate.collisionBox.max.z;
    crate.model.position.z += actorLeadingZ - 0.3 - wallNearEdge;
    crate.collisionBox = null;
    d.ensurePropCollision(crate);
    const moved = d.tryMoveActor("custom-character-1", [1, 0, -1]);
    return {
      moved,
      dx: actor.model.position.x - before.x,
      dz: actor.model.position.z - before.z,
      before: before.toArray(),
      after: actor.model.position.toArray(),
      actorLocal: {
        min: actor.collisionLocalBox.min.toArray(),
        max: actor.collisionLocalBox.max.toArray(),
      },
      wall: {
        min: crate.collisionBox.min.toArray(),
        max: crate.collisionBox.max.toArray(),
      },
      actors: [...d.actors.entries()].map(([id, item]) => ({
        id,
        position: item.model.position.toArray(),
      })),
    };
  });
  expect(wallSlide.moved, JSON.stringify(wallSlide)).toBe(true);
  expect(wallSlide.dx).toBeGreaterThan(0.9);
  expect(wallSlide.dz).toBeLessThan(0);
  expect(wallSlide.dz).toBeGreaterThan(-0.9);

  const scriptedBlocked = await page.evaluate(() => {
    const d = window.__filmSandboxDebug;
    const actor = d.actors.get("custom-character-1");
    const before = actor.model.position.clone();
    const moved = d.moveActorTo("custom-character-1", [
      before.x,
      before.y,
      before.z - 2,
    ]);
    return {
      moved,
      before: before.toArray(),
      after: actor.model.position.toArray(),
    };
  });
  expect(scriptedBlocked.after[2]).toBeGreaterThan(
    scriptedBlocked.before[2] - 2,
  );

  await expect(page.locator("#attach-prop")).toBeVisible();
  await page.locator("#import-prop").click();
  await expect(page.locator("#prop-file")).toHaveAttribute("accept", ".glb");
  await page.locator("#prop-file").setInputFiles({
    name: "persistent-prop.glb",
    mimeType: "model/gltf-binary",
    buffer: minimalGlb(),
  });
  await expect(page.locator("#world-props .asset-item")).toHaveCount(2, {
    timeout: 15000,
  });
  await page.locator('[data-tab="actors"]').click();
  await expect(page.locator("#animation-target")).toHaveValue(/prop:/);
  await expect(page.locator("#animation-clip")).toHaveValue("Manual Move");
  await page.locator("#animation-play").click();
  await page.waitForTimeout(250);
  expect(
    await page.evaluate(() => {
      const prop = window.__filmSandboxDebug.importedProps.find((item) =>
        item.name.includes("persistent-prop"),
      );
      return (
        prop.activeName === "Manual Move" &&
        prop.model
          .getObjectByName("PersistentTestMesh")
          .getWorldPosition(new window.__filmSandboxDebug.THREE.Vector3()).y >
          0.05
      );
    }),
  ).toBe(true);

  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.locator("#loading")).toBeHidden({ timeout: 45000 });
  await expect(page.locator("#actor-list .actor-choice")).toHaveCount(3, {
    timeout: 15000,
  });
  // Both the committed native crate and imported GLB prop survive reload.
  await expect(page.locator("#world-props .asset-item")).toHaveCount(2, {
    timeout: 15000,
  });
  await page.locator('[data-tab="actors"]').click();
  await page
    .locator("#actor-list .actor-row")
    .filter({ hasText: "persistent-character" })
    .locator(".actor-remove")
    .click();
  await expect(page.locator("#actor-list .actor-choice")).toHaveCount(2);
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.locator("#loading")).toBeHidden({ timeout: 45000 });
  await expect(page.locator("#actor-list .actor-choice")).toHaveCount(2, {
    timeout: 15000,
  });

  await page.locator('[data-tab="camera"]').click();
  await expect(page.locator("[data-camera]")).toHaveCount(5);
  await expect(page.locator("#tracking-mode")).toHaveValue("freeOrbit");
  await expect(page.locator("#tracking-mode option")).toHaveCount(4);
  await expect(page.locator("#scene-camera-mode option")).toHaveCount(4);
  await expect(page.locator("#scene-camera-mode")).toHaveValue("freeOrbit");
  await page.locator("#tracking-mode").selectOption("chase");
  expect(
    await page.evaluate(() => window.__filmSandboxDebug.trackingMode),
  ).toBe("chase");
  const chasePosition = await page.evaluate(() => {
    const d = window.__filmSandboxDebug;
    const before = d.camera.position.clone();
    d.updateTrackingCamera(0.5);
    return {
      changed: d.camera.position.distanceTo(before) > 0.01,
      controlsEnabled: d.controls.enabled,
    };
  });
  expect(chasePosition.changed).toBe(true);
  expect(chasePosition.controlsEnabled).toBe(false);
  await page.locator("#tracking-mode").selectOption("side");
  expect(
    await page.evaluate(() => window.__filmSandboxDebug.trackingMode),
  ).toBe("side");
  await page.locator("#tracking-mode").selectOption("lookAt");
  const lockOnPosition = await page.evaluate(() => {
    const d = window.__filmSandboxDebug;
    const before = d.camera.position.clone();
    d.actors.get("hero1").model.position.x += 1;
    d.updateTrackingCamera(0.016);
    return d.camera.position.distanceTo(before);
  });
  expect(lockOnPosition).toBeLessThan(0.0001);
  await page.locator("#tracking-mode").selectOption("freeOrbit");
  const tracklessPosition = await page.evaluate(() => {
    const d = window.__filmSandboxDebug;
    const before = d.camera.position.clone();
    d.actors.get("hero1").model.position.x += 4;
    d.updateTrackingCamera(0.5);
    return {
      displacement: d.camera.position.distanceTo(before),
      controlsEnabled: d.controls.enabled,
    };
  });
  expect(tracklessPosition.displacement).toBeLessThan(0.0001);
  expect(tracklessPosition.controlsEnabled).toBe(false);
  await expect(page.locator("#tracking-mode")).toContainText("Trackless");
  await expect(page.locator("#free-look")).not.toBeChecked();
  const depthTravel = await page.evaluate(() => {
    const d = window.__filmSandboxDebug;
    const actor = d.actors.get("hero1");
    const cameraStart = d.camera.position.clone();
    let safeX = cameraStart.x + 10000;
    for (const [id, other] of d.actors) {
      if (id === "hero1") continue;
      other.model.position.x = safeX;
      other.model.updateWorldMatrix(true, true);
      safeX += 10000;
    }
    for (const prop of d.importedProps) {
      prop.model.position.x = safeX;
      prop.model.updateWorldMatrix(true, true);
      prop.collisionBox = null;
      d.ensurePropCollision(prop);
      safeX += 10000;
    }
    actor.model.position.set(cameraStart.x, actor.model.position.y, 0);
    actor.model.updateWorldMatrix(true, true);
    const towardCamera = d.moveActorTo("hero1", [
      cameraStart.x,
      actor.model.position.y,
      d.camera.position.z + 4,
    ]);
    const crossedCamera = actor.model.position.z > d.camera.position.z;
    const awayIntoDistance = d.moveActorTo("hero1", [
      cameraStart.x,
      actor.model.position.y,
      d.camera.position.z - 90,
    ]);
    d.updateTrackingCamera(0.5);
    return {
      towardCamera,
      crossedCamera,
      awayIntoDistance,
      distance: actor.model.position.distanceTo(d.camera.position),
      cameraStart: cameraStart.toArray(),
      cameraDisplacement: d.camera.position.distanceTo(cameraStart),
      fogDensity: d.scene.fog.density,
    };
  });
  expect(depthTravel.towardCamera, JSON.stringify(depthTravel)).toBe(true);
  expect(depthTravel.crossedCamera).toBe(true);
  expect(depthTravel.awayIntoDistance).toBe(true);
  expect(depthTravel.distance).toBeGreaterThan(80);
  expect(depthTravel.cameraDisplacement).toBeLessThan(0.0001);
  expect(depthTravel.fogDensity).toBeGreaterThanOrEqual(0.006);
  await page.locator("#tracking-mode").selectOption("freeOrbit");
  await page.locator("label.switch-row:has(#free-look)").click();
  await expect(page.locator("#free-look")).toBeChecked();
  expect(
    await page.evaluate(() => window.__filmSandboxDebug.controls.enabled),
  ).toBe(true);
  await page.locator("label.switch-row:has(#free-look)").click();
  await expect(page.locator("#free-look")).not.toBeChecked();
  await expect(page.locator("#lens-fov")).toHaveAttribute("min", "24");
  await expect(page.locator("#lens-fov")).toHaveAttribute("max", "85");
  await page.locator("#lens-fov").evaluate((el) => {
    el.value = "85";
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await expect(page.locator("#lens-fov-value")).toHaveText("85°");
  await page.locator("label.switch-row:has(#cinematic-blur)").click();
  await expect(page.locator("#cinematic-blur")).toBeChecked();
  const cameraState = await page.evaluate(() => ({
    far: window.__filmSandboxDebug.camera.far,
    maxDistance: window.__filmSandboxDebug.controls.maxDistance,
    minPolarAngle: window.__filmSandboxDebug.controls.minPolarAngle,
    maxPolarAngle: window.__filmSandboxDebug.controls.maxPolarAngle,
    fogType: window.__filmSandboxDebug.scene.fog?.constructor.name,
    fogDensity: window.__filmSandboxDebug.scene.fog?.density,
    fov: window.__filmSandboxDebug.camera.fov,
    blur: window.__filmSandboxDebug.cinematicBlur,
  }));
  expect(cameraState).toEqual({
    far: 10000,
    maxDistance: Infinity,
    minPolarAngle: 0.01,
    maxPolarAngle: Math.PI / 2 - 0.05,
    fogType: "FogExp2",
    fogDensity: 0.006,
    fov: 85,
    blur: true,
  });
  const highAltitudeFog = await page.evaluate(() => {
    const { camera, scene } = window.__filmSandboxDebug;
    const distance = 1000;
    return {
      fogType: scene.fog.constructor.name,
      visibility: Math.exp(-(scene.fog.density ** 2) * distance ** 2),
      withinFarPlane: distance < camera.far,
    };
  });
  expect(highAltitudeFog.fogType).toBe("FogExp2");
  expect(highAltitudeFog.visibility).toBeLessThan(0.001);
  expect(highAltitudeFog.withinFarPlane).toBe(true);
  await page.locator("label.switch-row:has(#cinematic-blur)").click();
  await expect(page.locator("#cinematic-blur")).not.toBeChecked();
  await page.locator("label.switch-row:has(#free-look)").click();
  await expect(page.locator("#free-look")).toBeChecked();
  await page.locator("label.switch-row:has(#free-look)").click();
  await expect(page.locator("#free-look")).not.toBeChecked();

  await page.locator('[data-tab="director"]').click();
  await page.locator("label.switch-row:has(#camera-shake)").click();
  await expect(page.locator("#camera-shake")).toBeChecked();
  expect(await page.evaluate(() => window.__filmSandboxDebug.cameraShake)).toBe(
    true,
  );
  await page.locator("label.switch-row:has(#camera-shake)").click();
  await expect(page.locator("#camera-shake")).not.toBeChecked();
  await page.locator("label.switch-row:has(#slow-mo)").click();
  await expect(page.locator("#slow-mo")).toBeChecked();
  expect(await page.evaluate(() => window.__filmSandboxDebug.slowMotion)).toBe(
    true,
  );
  expect(
    await page.evaluate(
      () => [...window.__filmSandboxDebug.actors.values()][0].mixer.timeScale,
    ),
  ).toBe(0.2);
  await page.locator("label.switch-row:has(#slow-mo)").click();
  await expect(page.locator("#slow-mo")).not.toBeChecked();
  expect(await page.evaluate(() => window.__filmSandboxDebug.slowMotion)).toBe(
    false,
  );
  expect(
    await page.evaluate(
      () => [...window.__filmSandboxDebug.actors.values()][0].mixer.timeScale,
    ),
  ).toBe(1);
  await expect(page.locator("[data-vfx]")).toHaveCount(3);
  await page.locator('[data-vfx="sparks"]').click();
  await page.evaluate(() => {
    const d = window.__filmSandboxDebug;
    d.spawnVFX("sparks");
    d.spawnVFX("smoke");
    d.spawnVFX("dust");
  });
  expect(
    await page.evaluate(() => window.__filmSandboxDebug.vfxActiveCount),
  ).toBe(3);

  const scripted = await page.evaluate(() => {
    const d = window.__filmSandboxDebug;
    d.actors
      .get("enemy1")
      .clips.set("Dodge", d.actors.get("enemy1").clips.get("Punch"));
    d.shot.events = [
      { time: 2.5, type: "punch", actor: "hero1" },
      { time: 2.5, type: "dodge", actor: "enemy1" },
      { time: 2.5, type: "cameraShake", intensity: 10, duration: 0.45 },
      { time: 2.5, type: "vfx", effect: "sparks", actor: "hero1" },
      {
        time: 2.5,
        type: "speedRamp",
        speed: 0.2,
        duration: 1,
        rampIn: 0.2,
        rampOut: 0.2,
      },
      { time: 3, type: "cameraFOV", value: 24 },
    ];
    d.fireEvents(2.49, 2.5);
    return {
      hero: d.actors.get("hero1").activeName,
      enemy: d.actors.get("enemy1").activeName,
      shake: d.scriptedShake?.intensity,
      vfx: d.vfxActiveCount,
    };
  });
  expect(scripted.hero).toMatch(/Punch/i);
  expect(scripted.enemy).toMatch(/Dodge/i);
  expect(scripted.shake).toBe(10);
  expect(scripted.vfx).toBe(3);
  expect(
    await page.evaluate(() => {
      const d = window.__filmSandboxDebug;
      d.applyCameraShake(performance.now() + 80);
      return d.camera.quaternion.angleTo(d.cameraBaseQuaternion);
    }),
  ).toBeGreaterThan(0.0001);
  const scales = await page.evaluate(() => {
    const d = window.__filmSandboxDebug;
    return [2.5, 2.6, 2.7, 3, 3.8, 3.9].map((time) => d.speedScaleAt(time));
  });
  expect(scales[0]).toBe(1);
  expect(scales[1]).toBeLessThan(1);
  expect(scales[2]).toBeCloseTo(0.2, 2);
  expect(scales[3]).toBeCloseTo(0.2, 2);
  expect(scales[4]).toBeGreaterThan(0.2);
  expect(scales[5]).toBe(1);
  await page.evaluate(() => window.__filmSandboxDebug.fireEvents(2.5, 3));
  expect(
    await page.evaluate(() => window.__filmSandboxDebug.cameraFovOverride),
  ).toBe(24);
  expect(await page.evaluate(() => window.__filmSandboxDebug.camera.fov)).toBe(
    24,
  );

  await page.locator("#timeline").evaluate((el) => {
    el.value = "2.5";
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await expect(page.locator("#timeline-time")).toContainText("2.5s");

  await page.locator("#play").click();
  await expect(page.locator("#status")).toHaveText("Playing");
  await page.locator("#pause").click();
  await expect(page.locator("#status")).toHaveText("Paused");

  await page.locator("#rec").click();
  await expect(page.locator("#rec")).toHaveText(/STOP/, { timeout: 15000 });
  await expect(page.locator("#recording-dot")).toBeVisible();
  await expect(page.locator("#rec-mode")).toBeVisible();
  await expect(page.locator("#rec-mode")).toBeEnabled();
  await expect(page.locator("#rec-mode")).toHaveValue("manual");
  await page.locator('.bottom-nav button[data-tab="actors"]').click();
  await expect(page.locator("#panel-actors")).toBeVisible();

  await expect(page.locator(".bottom-nav")).toBeVisible();
  await expect(page.locator("#workflow-drawer")).not.toHaveCSS(
    "pointer-events",
    "none",
  );
  await expect
    .poll(async () => page.evaluate(() => window.__recordedTrackKinds), {
      timeout: 5000,
    })
    .toEqual(expect.arrayContaining(["video", "audio"]));

  await page.waitForTimeout(3500);
  await page.locator("#recording-dot").click();
  await expect(page.locator("#status")).toHaveText("Take saved locally", {
    timeout: 15000,
  });
  await expect(page.locator(".bottom-nav")).toBeVisible();
  await expect(page.locator("#take-list .take")).toHaveCount(1);
  expect(
    await page.evaluate(
      () => window.__filmSandboxDebug.shot.manualPerformance?.length || 0,
    ),
  ).toBeGreaterThan(1);

  const take = await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open("film-sandbox-takes", 2);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return new Promise((resolve, reject) => {
      const req = db.transaction("takes").objectStore("takes").getAll();
      req.onsuccess = () => {
        const item = req.result[0];
        resolve(
          item && {
            type: item.blob.type,
            size: item.blob.size,
            duration: item.duration,
          },
        );
      };
      req.onerror = () => reject(req.error);
    });
  });

  expect(take).toBeTruthy();
  expect(take.type).toContain("video/webm");
  expect(take.size).toBeGreaterThan(10000);
  expect(take.duration).toBeGreaterThan(0);

  const assetPersistence = await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("film-sandbox-assets", 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const blob = new Blob(["phase-four-glb-payload"], {
      type: "model/gltf-binary",
    });
    const saved = await new Promise((resolve, reject) => {
      const transaction = db.transaction("assets", "readwrite");
      const store = transaction.objectStore("assets");
      store.put({
        id: "smoke-test-prop",
        type: "prop",
        name: "smoke-test.glb",
        blob,
        updatedAt: Date.now(),
      });
      const request = store.get("smoke-test-prop");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise((resolve, reject) => {
      const transaction = db.transaction("assets", "readwrite");
      transaction.objectStore("assets").delete("smoke-test-prop");
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error);
    });
    db.close();
    return (
      saved && {
        name: saved.name,
        type: saved.type,
        blobType: saved.blob.type,
        blobSize: saved.blob.size,
      }
    );
  });
  expect(assetPersistence).toEqual({
    name: "smoke-test.glb",
    type: "prop",
    blobType: "model/gltf-binary",
    blobSize: 22,
  });
  expect(pageErrors).toEqual([]);
});

test("Phase 7 director placement, transform modes and universal prop deletion", async ({
  page,
}) => {
  test.setTimeout(90000);
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto("http://127.0.0.1:4173/?test=1", {
    waitUntil: "domcontentloaded",
  });
  await expect(page.locator("#loading")).toBeHidden({ timeout: 45000 });
  expect(
    await page.evaluate(() => window.__filmSandboxDebug.directorMode),
  ).toBe(false);
  expect(
    await page.evaluate(() => window.__filmSandboxDebug.controls.enabled),
  ).toBe(false);

  await page.locator('[data-tab="director"]').click();
  await page.locator("#director-mode-toggle").click();
  expect(
    await page.evaluate(() => window.__filmSandboxDebug.directorMode),
  ).toBe(true);
  expect(
    await page.evaluate(() => window.__filmSandboxDebug.controls.enabled),
  ).toBe(true);

  await page.locator('[data-transform-mode="rotate"]').click();
  expect(
    await page.evaluate(() =>
      window.__filmSandboxDebug.transformControls.getMode(),
    ),
  ).toBe("rotate");
  await page.locator('[data-transform-mode="scale"]').click();
  expect(
    await page.evaluate(() =>
      window.__filmSandboxDebug.transformControls.getMode(),
    ),
  ).toBe("scale");
  await page.locator('[data-transform-mode="translate"]').click();

  await page.locator('[data-tab="world"]').click();
  await page.locator("#spawn-crate").click();
  expect(
    await page.evaluate(() => !!window.__filmSandboxDebug.placementPending),
  ).toBe(true);
  await page.locator("#stage").click({ position: { x: 400, y: 280 } });
  await expect
    .poll(() =>
      page.evaluate(() => !!window.__filmSandboxDebug.placementPending),
    )
    .toBe(false);
  expect(
    await page.evaluate(() => window.__filmSandboxDebug.importedProps.length),
  ).toBe(1);
  expect(
    await page.evaluate(
      () => window.__filmSandboxDebug.selectedSceneObject.visible,
    ),
  ).toBe(true);
  await expect(page.locator("#delete-selected")).toBeEnabled();
  await page.locator("#delete-selected").click();
  await expect
    .poll(() =>
      page.evaluate(() => window.__filmSandboxDebug.importedProps.length),
    )
    .toBe(0);
  expect(pageErrors).toEqual([]);
});

test("Phase 8 imports environments, raycasts grounding, skyboxes, floor maps and matte planes", async ({
  page,
}) => {
  test.setTimeout(90000);
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto("http://127.0.0.1:4173/?test=1", {
    waitUntil: "domcontentloaded",
  });
  await expect(page.locator("#loading")).toBeHidden({ timeout: 45000 });
  await page.locator('[data-tab="stage"]').click();
  await expect(page.locator("#import-environment")).toBeVisible();
  await expect(page.locator("#import-skybox")).toBeVisible();
  await expect(page.locator("#import-floor-texture")).toBeVisible();

  await page.locator("#floor-texture-file").setInputFiles({
    name: "asphalt.png",
    mimeType: "image/png",
    buffer: onePixelPng,
  });
  await expect
    .poll(() => page.evaluate(() => !!window.__filmSandboxDebug.floorTexture))
    .toBe(true);
  await page.locator("#floor-tiling").evaluate((el) => {
    el.value = "6";
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await expect
    .poll(() =>
      page.evaluate(() => window.__filmSandboxDebug.floorTexture.repeat.x),
    )
    .toBe(6);
  await page.locator("#floor-surface").evaluate((el) => {
    el.value = "80";
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const surface = await page.evaluate(() => ({
    roughness: window.__filmSandboxDebug.floor.material.roughness,
    metalness: window.__filmSandboxDebug.floor.material.metalness,
  }));
  expect(surface.roughness).toBeCloseTo(0.2, 3);
  expect(surface.metalness).toBeCloseTo(0.52, 3);

  await page.locator("#skybox-file").setInputFiles({
    name: "studio-panorama.png",
    mimeType: "image/png",
    buffer: onePixelPng,
  });
  await expect
    .poll(() =>
      page.evaluate(() => {
        const d = window.__filmSandboxDebug;
        return !!d.skyboxTexture && d.scene.background === d.scene.environment;
      }),
    )
    .toBe(true);

  await page.locator("#environment-file").setInputFiles({
    name: "city-street.glb",
    mimeType: "model/gltf-binary",
    buffer: groundEnvironmentGlb(),
  });
  await expect
    .poll(() =>
      page.evaluate(() => window.__filmSandboxDebug.environmentMeshes.length),
    )
    .toBe(1);
  const environmentState = await page.evaluate(() => {
    const d = window.__filmSandboxDebug;
    return {
      floorVisible: d.floor.visible,
      gridVisible: d.grid.visible,
      skyboxKept: d.scene.environment === d.skyboxTexture,
    };
  });
  expect(environmentState).toEqual({
    floorVisible: false,
    gridVisible: false,
    skyboxKept: true,
  });

  const grounding = await page.evaluate(() => {
    const d = window.__filmSandboxDebug;
    d.floor.position.y = -10;
    const actor = d.actors.get("hero1");
    actor.model.position.set(0, -5, 0);
    d.clampActorToFloor("hero1");
    return { groundY: actor.groundY, bottomY: actor.groundWorldBox.min.y };
  });
  expect(grounding.groundY).toBeCloseTo(0, 2);
  expect(grounding.bottomY).toBeCloseTo(0, 2);

  await page.locator("#environment-scale").evaluate((el) => {
    el.value = "2";
    el.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await expect
    .poll(() =>
      page.evaluate(() => window.__filmSandboxDebug.environmentRoot.scale.x),
    )
    .toBe(2);

  const environmentWall = await page.evaluate(() => {
    const d = window.__filmSandboxDebug;
    const THREE = d.THREE;
    const actor = d.actors.get("hero1");
    for (const [id, other] of d.actors) {
      if (id === "hero1") continue;
      other.model.position.x = 1000;
      other.model.updateWorldMatrix(true, true);
    }
    actor.model.position.set(0, actor.model.position.y, 0);
    d.refreshActorCollision(actor);
    const startBox = d.refreshActorCollision(actor).clone();
    const wall = new THREE.Mesh(
      new THREE.BoxGeometry(0.2, 3, 8),
      new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }),
    );
    d.environmentRoot.add(wall);
    d.environmentRoot.updateWorldMatrix(true, true);
    const wallMinX = startBox.max.x + 0.35;
    const wallWorldCenter = new THREE.Vector3(
      wallMinX + 0.2,
      (startBox.min.y + startBox.max.y) * 0.5,
      actor.model.position.z,
    );
    wall.position.copy(d.environmentRoot.worldToLocal(wallWorldCenter));
    d.environmentRoot.updateWorldMatrix(true, true);
    d.environmentMeshes.push(wall);
    const delta = new THREE.Vector3(
      wallMinX + 2 - actor.model.position.x,
      0,
      0,
    );
    const blocked = d.actorBlockedByEnvironment(
      actor,
      actor.model.position.clone().add(delta),
      delta,
    );
    d.tryMoveActor("hero1", delta.toArray());
    return {
      blocked,
      stoppedAt: actor.model.position.x,
      wallMinX,
      actorStartMaxX: startBox.max.x,
    };
  });
  expect(environmentWall.blocked, JSON.stringify(environmentWall)).toBe(true);
  expect(
    environmentWall.stoppedAt,
    JSON.stringify(environmentWall),
  ).toBeLessThan(environmentWall.wallMinX);

  const placement = await page.evaluate(() => {
    const d = window.__filmSandboxDebug;
    d.camera.position.set(0, 12, 10);
    d.camera.lookAt(0, 0, 0);
    d.camera.updateMatrixWorld(true);
    d.setDirectorMode(true);
    d.spawnNativeProp("crate");
    const rect = d.renderer.domElement.getBoundingClientRect();
    d.raycastStage({
      target: d.renderer.domElement,
      button: 0,
      clientX: rect.left + rect.width / 2,
      clientY: rect.top + rect.height / 2,
    });
    const prop = d.importedProps[0];
    return {
      pending: d.placementPending,
      visible: prop.model.visible,
      bottomY: prop.collisionBox.min.y,
    };
  });
  expect(placement.pending).toBeNull();
  expect(placement.visible).toBe(true);
  expect(placement.bottomY).toBeCloseTo(0, 1);

  await page.locator('[data-tab="world"]').click();
  await expect(page.locator("#import-background-plane")).toBeVisible();
  await page.locator("#background-plane-file").setInputFiles({
    name: "city-backdrop.png",
    mimeType: "image/png",
    buffer: onePixelPng,
  });
  await expect
    .poll(() =>
      page.evaluate(() =>
        window.__filmSandboxDebug.importedProps.some(
          (p) => p.model.userData.isBackgroundPlane,
        ),
      ),
    )
    .toBe(true);
  const matte = await page.evaluate(() => {
    const d = window.__filmSandboxDebug;
    const prop = d.importedProps.find(
      (p) => p.model.userData.isBackgroundPlane,
    );
    return {
      basic: prop.model.material.isMeshBasicMaterial,
      z: prop.model.position.z,
      selected: d.selectedSceneObject === prop.model,
    };
  });
  expect(matte).toEqual({ basic: true, z: -100, selected: true });
  await page.evaluate(() =>
    window.__filmSandboxDebug.deleteSelectedSceneObject(),
  );
  await expect
    .poll(() =>
      page.evaluate(() =>
        window.__filmSandboxDebug.importedProps.some(
          (p) => p.model.userData.isBackgroundPlane,
        ),
      ),
    )
    .toBe(false);
  expect(pageErrors).toEqual([]);
});

test("Phase 9 precise placement, transform persistence and actor timeline integrity", async ({
  page,
}) => {
  test.setTimeout(120000);
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto("http://127.0.0.1:4173/?test=1", {
    waitUntil: "domcontentloaded",
  });
  await expect(page.locator("#loading")).toBeHidden({ timeout: 45000 });
  await page.locator('[data-tab="director"]').click();
  await page.locator("#director-mode-toggle").click();
  await page.locator('[data-tab="world"]').click();
  await expect(page.locator("#transform-inspector")).toBeVisible();
  await expect(page.locator("#transform-x")).toBeDisabled();
  await page.locator("#spawn-crate").click();
  await page.locator("#stage").click({ position: { x: 400, y: 280 } });
  await expect
    .poll(() =>
      page.evaluate(() => !window.__filmSandboxDebug.placementPending),
    )
    .toBe(true);

  const placed = await page.evaluate(() => {
    const d = window.__filmSandboxDebug;
    const prop = d.importedProps.at(-1);
    const center = prop.collisionBox.getCenter(
      new (d.scene.constructor === Object
        ? Object
        : d.camera.position.constructor)(),
    );
    return {
      visible: prop.model.visible,
      boundsCenterX: center.x,
      objectX: prop.model.position.x,
      primitive: prop.primitive,
    };
  });
  expect(placed.visible).toBe(true);
  expect(placed.primitive).toBe("crate");
  expect(placed.boundsCenterX).toBeCloseTo(placed.objectX, 3);

  const transformSave = await page.evaluate(() => {
    const d = window.__filmSandboxDebug;
    const prop = d.importedProps.at(-1);
    d.setSelectedSceneObject(prop.model, "Prop");
    d.beginTransformEdit();
    prop.model.position.x += 3;
    d.persistSelectedTransform();
    return {
      x: prop.model.position.x,
      boundsX: prop.collisionBox.getCenter(prop.model.position.clone()).x,
    };
  });
  expect(transformSave.x).toBeCloseTo(transformSave.boundsX, 3);
  await expect
    .poll(async () =>
      page.evaluate(async () => {
        const db = await new Promise((resolve, reject) => {
          const request = indexedDB.open("film-sandbox-assets", 1);
          request.onsuccess = () => resolve(request.result);
          request.onerror = () => reject(request.error);
        });
        return new Promise((resolve, reject) => {
          const request = db
            .transaction("assets")
            .objectStore("assets")
            .getAll();
          request.onsuccess = () => {
            const item = request.result.find(
              (record) => record.type === "native-prop",
            );
            db.close();
            resolve(item?.transform?.position?.[0]);
          };
          request.onerror = () => reject(request.error);
        });
      }),
    )
    .toBeCloseTo(transformSave.x, 3);

  const actorDelta = await page.evaluate(() => {
    const d = window.__filmSandboxDebug;
    const actor = d.actors.get("hero1");
    const beforeSpawn = actor.def.spawn.pos[0];
    const beforeKeys = actor.def.transform.map(
      (key) => key.pos?.[0] ?? beforeSpawn,
    );
    d.setSelectedSceneObject(actor.model, "Character");
    d.beginTransformEdit();
    actor.model.position.x += 2;
    d.persistSelectedTransform();
    const expectedSpawn = beforeSpawn + 2;
    const keysMatch = actor.def.transform.every(
      (key, index) =>
        Math.abs(
          (key.pos?.[0] ?? actor.def.spawn.pos[0]) - (beforeKeys[index] + 2),
        ) < 1e-5,
    );
    const expectedAtZero =
      actor.def.transform.find((key) => key.time === 0)?.pos?.[0] ??
      actor.def.spawn.pos[0];
    d.applyTime(0, true);
    return {
      beforeSpawn,
      expectedSpawn,
      spawn: actor.def.spawn.pos[0],
      keysMatch,
      expectedAtZero,
      applied: actor.model.position.x,
    };
  });
  expect(actorDelta.spawn).toBeCloseTo(actorDelta.expectedSpawn, 4);
  expect(actorDelta.keysMatch).toBe(true);
  expect(actorDelta.applied).toBeCloseTo(actorDelta.expectedAtZero, 3);
  expect(pageErrors).toEqual([]);

  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(page.locator("#loading")).toBeHidden({ timeout: 45000 });
  await expect
    .poll(() =>
      page.evaluate(() => window.__filmSandboxDebug.importedProps.length),
    )
    .toBe(1);
  const restored = await page.evaluate(() => {
    const prop = window.__filmSandboxDebug.importedProps[0];
    return {
      x: prop.model.position.x,
      visible: prop.model.visible,
      primitive: prop.primitive,
    };
  });
  expect(restored.x).toBeCloseTo(transformSave.x, 3);
  expect(restored.visible).toBe(true);
  expect(restored.primitive).toBe("crate");
});

test("Phase 10A rigid-body physics drops and settles props", async ({
  page,
}) => {
  test.setTimeout(120000);
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto("http://127.0.0.1:4173/?test=1", {
    waitUntil: "domcontentloaded",
  });
  await expect(page.locator("#loading")).toBeHidden({ timeout: 45000 });
  await page.locator('[data-tab="director"]').click();
  await page.locator("#director-mode-toggle").click();
  await page.locator('[data-tab="world"]').click();
  await page.locator("#spawn-crate").click();
  await page.locator("#stage").click({ position: { x: 400, y: 280 } });
  await expect
    .poll(() =>
      page.evaluate(() => !window.__filmSandboxDebug.placementPending),
    )
    .toBe(true);
  const before = await page.evaluate(() => {
    const d = window.__filmSandboxDebug;
    const prop = d.importedProps.at(-1);
    prop.model.position.y += 4;
    prop.model.updateWorldMatrix(true, true);
    return prop.model.position.y;
  });
  await page.locator("#physics-enabled").check({ force: true });
  try {
    await expect
      .poll(
        () =>
          page.evaluate(
            () =>
              window.__filmSandboxDebug.physicsSystem?.getState()?.bodyCount ||
              0,
          ),
        { timeout: 15000 },
      )
      .toBe(1);
  } catch (error) {
    const physicsStatus = await page.locator("#physics-status").textContent();
    throw new Error(
      `${error.message}\nPhysics status: ${physicsStatus}\nBrowser errors: ${pageErrors.join("; ") || "none"}`,
    );
  }
  await expect
    .poll(
      () =>
        page.evaluate(
          () => window.__filmSandboxDebug.importedProps.at(-1).model.position.y,
        ),
      { timeout: 15000 },
    )
    .toBeLessThan(before - 1);
  await expect(page.locator("#physics-drop-selected")).toBeEnabled();
  const groundedY = await page.evaluate(
    () => window.__filmSandboxDebug.importedProps.at(-1).model.position.y,
  );
  await page.locator("#physics-drop-selected").click();
  await expect
    .poll(
      () =>
        page.evaluate(
          () => window.__filmSandboxDebug.importedProps.at(-1).model.position.y,
        ),
      { timeout: 10000 },
    )
    .toBeGreaterThan(groundedY + 1);

  await page.locator("#physics-gravity").fill("0");
  await page.locator("#physics-gravity").dispatchEvent("change");
  await expect
    .poll(() =>
      page.evaluate(
        () => window.__filmSandboxDebug.physicsSystem.getState().gravity,
      ),
    )
    .toBe(0);
  await page.locator("#physics-gravity").fill("9.81");
  await page.locator("#physics-gravity").dispatchEvent("change");
  await page.waitForTimeout(2500);
  const settled = await page.evaluate(() => {
    const d = window.__filmSandboxDebug;
    return {
      y: d.importedProps.at(-1).model.position.y,
      bodyCount: d.physicsSystem.getState().bodyCount,
      gravity: d.physicsSystem.getState().gravity,
    };
  });
  expect(settled.bodyCount).toBe(1);
  expect(settled.gravity).toBeCloseTo(9.81, 1);
  expect(settled.y).toBeLessThan(before - 2);

  // Slow motion must scale the Rapier clock as well as the character mixers.
  await page.locator('[data-tab="director"]').click();
  await page.locator("#slow-mo").check({ force: true });
  await expect
    .poll(() =>
      page.evaluate(
        () => window.__filmSandboxDebug.physicsSystem.getState().timeScale,
      ),
    )
    .toBeCloseTo(0.2, 2);
  await page.locator("#slow-mo").uncheck({ force: true });
  await expect
    .poll(() =>
      page.evaluate(
        () => window.__filmSandboxDebug.physicsSystem.getState().timeScale,
      ),
    )
    .toBeCloseTo(1, 2);
  expect(pageErrors).toEqual([]);
});

test("Viewport taps select characters and synchronize the actor inspector", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:4173/?test=1", {
    waitUntil: "domcontentloaded",
  });
  await expect(page.locator("#loading")).toBeHidden({ timeout: 45000 });
  await page.locator('[data-tab="director"]').click();
  await page.locator("#director-mode-toggle").click();

  const point = await page.evaluate(() => {
    const d = window.__filmSandboxDebug;
    const actor = d.actors.get("hero1");
    actor.model.updateWorldMatrix(true, true);
    let targetMesh = null;
    actor.model.traverse((node) => {
      if (!targetMesh && node.isMesh && node.visible) targetMesh = node;
    });
    if (!targetMesh) throw new Error("The test actor has no visible mesh.");
    const bounds = new d.THREE.Box3().setFromObject(targetMesh);
    const center = bounds.getCenter(new d.THREE.Vector3());
    d.camera.position.set(center.x, center.y + 2, center.z + 7);
    d.camera.lookAt(center);
    d.camera.updateMatrixWorld(true);
    d.controls.enabled = false;
    d.setDirectorMode(true);
    const raycaster = new d.THREE.Raycaster();
    raycaster.setFromCamera(new d.THREE.Vector2(0, 0), d.camera);
    const hit = raycaster.intersectObject(actor.model, true)[0];
    if (!hit) throw new Error("The viewport ray did not hit the test actor.");
    const projected = hit.point.clone().project(d.camera);
    const rect = d.renderer.domElement.getBoundingClientRect();
    return {
      x: rect.left + ((projected.x + 1) * rect.width) / 2,
      y: rect.top + ((1 - projected.y) * rect.height) / 2,
      visible:
        projected.x >= -1 &&
        projected.x <= 1 &&
        projected.y >= -1 &&
        projected.y <= 1 &&
        projected.z >= -1 &&
        projected.z <= 1,
      boundsEmpty: bounds.isEmpty(),
      hitMesh: hit.object.name,
    };
  });
  expect(point.visible).toBe(true);
  expect(point.boundsEmpty).toBe(false);
  await page.mouse.click(point.x, point.y);

  await expect
    .poll(() =>
      page.evaluate(() => {
        const d = window.__filmSandboxDebug;
        const actor = d.actors.get("hero1");
        return {
          selectedActor: d.selectedSceneObject === actor.model,
          transformAttached: d.transformControls.object === actor.model,
          transformVisible: d.transformControls.visible,
        };
      }),
    )
    .toMatchObject({
      selectedActor: true,
      transformAttached: true,
      transformVisible: true,
    });

  const selected = await page.evaluate(() => ({
    actorTarget: document.querySelector("#animation-target").value,
    activeActorCount: document.querySelectorAll(
      "#actor-list .actor-choice.active",
    ).length,
    selectedLabel: document.querySelector("#selected-object-label").textContent,
  }));
  expect(selected.actorTarget).toBe("actor:hero1");
  expect(selected.activeActorCount).toBe(1);
  expect(selected.selectedLabel).toContain("Character selected");
});

test("Character Pose & Surface Placement exposes rig controls and aligns character roots to surface normals", async ({
  page,
}) => {
  test.setTimeout(90000);
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto("http://127.0.0.1:4173/?test=1", {
    waitUntil: "domcontentloaded",
  });
  await expect(page.locator("#loading")).toBeHidden({ timeout: 45000 });
  await page.locator('[data-tab="actors"]').click();
  await expect(page.locator("#character-pose-controls")).toBeVisible();
  const rig = await page.evaluate(() => {
    const d = window.__filmSandboxDebug;
    const actor = d.actors.get("hero1");
    return { bones: actor.bones.length, legChains: actor.legIK.length };
  });
  expect(rig.bones).toBeGreaterThan(0);
  await page.locator("#pose-bone").selectOption({ index: 0 });
  await page.locator("#pose-rotation-x").fill("18");
  await page.locator("#pose-rotation-x").dispatchEvent("change");
  const posed = await page.evaluate(() => {
    const actor = window.__filmSandboxDebug.actors.get("hero1");
    return Object.keys(actor.poseOffsets).length;
  });
  expect(posed).toBe(1);
  await page.locator("#pose-reset-all").click();
  expect(
    await page.evaluate(
      () =>
        Object.keys(window.__filmSandboxDebug.actors.get("hero1").poseOffsets)
          .length,
    ),
  ).toBe(0);

  const aligned = await page.evaluate(() => {
    const d = window.__filmSandboxDebug;
    const actor = d.actors.get("hero1");
    const point = new d.THREE.Vector3(2, 3, -1);
    const normal = new d.THREE.Vector3(0.35, 0.92, 0.18).normalize();
    const ok = d.alignCharacterToSurface(actor, point, normal);
    const up = new d.THREE.Vector3(0, 1, 0)
      .applyQuaternion(actor.model.quaternion)
      .normalize();
    const bounds = new d.THREE.Box3().setFromObject(actor.model);
    const center = bounds.getCenter(new d.THREE.Vector3());
    const half = bounds.getSize(new d.THREE.Vector3()).multiplyScalar(0.5);
    const support =
      half.x * Math.abs(normal.x) +
      half.y * Math.abs(normal.y) +
      half.z * Math.abs(normal.z);
    const planeGap = center.dot(normal) - support - point.dot(normal);
    return {
      ok,
      alignment: up.dot(normal),
      planeGap,
      saved: !!actor.def.surfaceAlignment,
    };
  });
  expect(aligned.ok).toBe(true);
  expect(aligned.alignment).toBeGreaterThan(0.999);
  expect(Math.abs(aligned.planeGap)).toBeLessThan(0.02);
  expect(aligned.saved).toBe(true);
  expect(pageErrors).toEqual([]);
});

test("Character IK targets solve limb chains and pose keyframes interpolate", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:4173/?test=1", {
    waitUntil: "domcontentloaded",
  });
  await page.waitForFunction(
    () => window.__filmSandboxDebug?.actors?.size >= 2,
  );
  await page.locator('[data-tab="actors"]').click();
  const result = await page.evaluate(() => {
    const d = window.__filmSandboxDebug;
    const actor = d.actors.get("hero1");
    const arm = actor.armIK?.[0];
    const leg = actor.legIK?.[0];
    const poseBone = actor.bones.find((bone) => bone.userData.poseKey);
    if (!arm || !leg || !poseBone) {
      const normalizedNames = actor.bones.map((bone) =>
        String(bone.name || "")
          .replace(/[^a-z0-9]/gi, "")
          .toLowerCase(),
      );
      const candidate = (suffix) =>
        actor.bones.find((bone) =>
          String(bone.name || "")
            .replace(/[^a-z0-9]/gi, "")
            .toLowerCase()
            .endsWith(suffix),
        );
      const upper = candidate("leftarm");
      const lower = candidate("leftforearm") || candidate("leftlowerarm");
      const hand = candidate("lefthand");
      const distance = (a, b) =>
        a && b
          ? a
              .getWorldPosition(new d.THREE.Vector3())
              .distanceTo(b.getWorldPosition(new d.THREE.Vector3()))
          : null;
      return {
        arm: !!arm,
        leg: !!leg,
        poseBone: !!poseBone,
        boneNames: normalizedNames,
        armCandidates: {
          upper: upper?.name || null,
          lower: lower?.name || null,
          hand: hand?.name || null,
          upperLength: distance(upper, lower),
          lowerLength: distance(lower, hand),
        },
      };
    }
    arm.endBone.getWorldPosition(arm.ankle);
    const handBefore = arm.ankle.clone();
    const targetKey = arm.side + "Hand";
    actor.ikTargets[targetKey] = handBefore
      .clone()
      .add(new d.THREE.Vector3(0.08, 0.06, 0.04))
      .toArray();
    d.applyManualIKTargets(actor);
    arm.endBone.getWorldPosition(arm.ankle);
    const handMoved = arm.ankle.distanceTo(handBefore);
    const poseKey = poseBone.userData.poseKey;
    actor.def.poseKeyframes = [
      { time: 0, pose: { [poseKey]: [0, 0, 0] } },
      { time: 2, pose: { [poseKey]: [20, 0, 0] } },
    ];
    d.applyActorPoseKeyframes(actor, 1);
    const value = actor.poseOffsets[poseKey][0];
    return { arm: !!arm, leg: !!leg, value, handMoved };
  });
  expect(result.arm, JSON.stringify(result)).toBe(true);
  expect(result.leg, JSON.stringify(result)).toBe(true);
  expect(result.value).toBeCloseTo(10, 3);
  expect(result.handMoved).toBeGreaterThan(0.001);
});

test("Viewport IK gizmo drags an enabled hand target in world space", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:4173/?test=1", {
    waitUntil: "domcontentloaded",
  });
  await page.waitForFunction(
    () => window.__filmSandboxDebug?.actors?.size >= 2,
  );
  await page.locator('[data-tab="actors"]').click();
  await page.locator("#ik-target-limb").selectOption("leftHand");
  await page.locator("#ik-enable-target").click();
  await expect(page.locator("#ik-viewport-toggle")).toBeEnabled();
  await page.locator("#ik-viewport-toggle").click();

  const result = await page.evaluate(() => {
    const d = window.__filmSandboxDebug;
    const actor = d.actors.get("hero1");
    const control = d.ikTransformControls;
    const proxy = d.ikTargetProxy;
    const before = [...actor.ikTargets.leftHand];
    proxy.position.x += 0.25;
    control.dispatchEvent({ type: "objectChange" });
    const after = actor.ikTargets.leftHand;
    return {
      visible: control.visible,
      enabled: control.enabled,
      attached: control.object === proxy,
      deltaX: after[0] - before[0],
      targetMatchesProxy: Math.abs(after[0] - proxy.position.x) < 1e-6,
      directorMode: d.directorMode,
    };
  });

  expect(result.visible).toBe(true);
  expect(result.enabled).toBe(true);
  expect(result.attached).toBe(true);
  expect(result.directorMode).toBe(true);
  expect(result.deltaX).toBeCloseTo(0.25, 5);
  expect(result.targetMatchesProxy).toBe(true);
  await expect(page.locator("#ik-viewport-toggle")).toHaveText(
    "Hide Viewport Gizmo",
  );
});

test("Imported animation clip, playback position, loop and pause state persist across reload", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:4173/?test=1", {
    waitUntil: "domcontentloaded",
  });
  await page.waitForFunction(
    () => window.__filmSandboxDebug?.actors?.size >= 2,
  );
  await page.route("https://three.ws/animations/clips/**", (route) =>
    route.fulfill({ status: 404, body: "Retarget fixture disabled" }),
  );
  await page.locator('[data-tab="actors"]').click();
  await page.locator("#character-file").setInputFiles({
    name: "animation-persistence.glb",
    mimeType: "model/gltf-binary",
    buffer: minimalGlb(),
  });
  await expect(page.locator("#animation-target")).toHaveValue(
    "actor:custom-character-1",
    { timeout: 15000 },
  );
  await page.locator("#animation-clip").selectOption("Manual Move");
  await page.locator("#animation-loop").uncheck();
  await page.locator("#animation-play").click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          window.__filmSandboxDebug.actors.get("custom-character-1").active
            .time,
      ),
    )
    .toBeGreaterThan(0.05);
  await page.locator("#animation-pause").click();
  const saved = await page.evaluate(() => {
    const actor = window.__filmSandboxDebug.actors.get("custom-character-1");
    return {
      activeName: actor.activeName,
      time: actor.active.time,
      paused: actor.active.paused,
      loop: actor.active.loop === window.__filmSandboxDebug.THREE.LoopRepeat,
      stored: JSON.parse(
        localStorage.getItem("film-sandbox-animation:custom-character-1"),
      ),
    };
  });
  expect(saved.activeName).toBe("Manual Move");
  expect(saved.paused).toBe(true);
  expect(saved.loop).toBe(false);
  expect(saved.stored.clip).toBe("Manual Move");
  expect(saved.stored.paused).toBe(true);
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => {
    const actor = window.__filmSandboxDebug?.actors?.get("custom-character-1");
    return actor?.activeName === "Manual Move" && actor.active?.paused === true;
  });
  const restored = await page.evaluate(() => {
    const actor = window.__filmSandboxDebug.actors.get("custom-character-1");
    return {
      time: actor.active.time,
      paused: actor.active.paused,
      loop: actor.active.loop === window.__filmSandboxDebug.THREE.LoopRepeat,
    };
  });
  expect(restored.paused).toBe(true);
  expect(restored.loop).toBe(false);
  expect(restored.time).toBeCloseTo(saved.time, 2);
});

test("unified animation timeline authors and seeks character and prop clips", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:4173/?test=1", {
    waitUntil: "domcontentloaded",
  });
  await page.waitForFunction(
    () => window.__filmSandboxDebug?.actors?.size >= 2,
  );
  await page.locator('[data-tab="actors"]').click();
  await page.locator("#character-file").setInputFiles({
    name: "timeline-character.glb",
    mimeType: "model/gltf-binary",
    buffer: minimalGlb(),
  });
  await expect(page.locator("#actor-list .actor-choice")).toHaveCount(3, {
    timeout: 15000,
  });
  await page.locator('[data-tab="world"]').click();
  await page.locator("#import-prop").click();
  await page.locator("#prop-file").setInputFiles({
    name: "timeline-prop.glb",
    mimeType: "model/gltf-binary",
    buffer: minimalGlb(),
  });
  await expect(page.locator("#world-props .asset-item")).toHaveCount(1, {
    timeout: 15000,
  });

  await page.locator('[data-tab="scenes"]').click();
  await page.locator("#scene-new").click();
  await page.locator("#scene-event-type").selectOption("assetAnimation");
  await expect(page.locator("#scene-asset-animation-fields")).toBeVisible();
  await page
    .locator("#scene-asset-target")
    .selectOption("actor:custom-character-1");
  await page.locator("#scene-asset-clip").selectOption("Manual Move");
  await page.locator("#scene-event-time").fill("1");
  await page.locator("#scene-add-event").click();
  // A second event for the same clip on the same target exercises the
  // same-action transition path rather than a normal clip-to-clip cross-fade.
  await page.locator("#scene-event-time").fill("1.1");
  await page.locator("#scene-add-event").click();

  const propId = await page.evaluate(
    () => window.__filmSandboxDebug.importedProps[0].id,
  );
  await page.locator("#scene-asset-target").selectOption("prop:" + propId);
  await page.locator("#scene-asset-clip").selectOption("Manual Move");
  await page.locator("#scene-event-time").fill("2");
  await page.locator("#scene-add-event").click();
  await page.locator("#scene-apply").click();

  // Persist the unified timeline with its imported targets and verify that
  // both the scene events and the target assets survive a full page reload.
  await page.locator("#scene-save").click();
  const saveState = await page.evaluate(() => ({
    toast: document.querySelector("#toast")?.textContent || "",
    toastHidden: document.querySelector("#toast")?.hidden ?? true,
    status: document.querySelector("#scene-status")?.textContent || "",
    savedScenes: localStorage.getItem("film-sandbox-scenes-v1"),
    optionCount: document.querySelectorAll("#scene-library option").length,
  }));
  expect(
    saveState.savedScenes,
    "Scene save diagnostic: " + JSON.stringify(saveState),
  ).not.toBeNull();
  expect(saveState.optionCount).toBe(1);
  expect(await page.locator("#scene-library").inputValue()).toBe(
    JSON.parse(saveState.savedScenes)[0].id,
  );
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => {
    const debug = window.__filmSandboxDebug;
    return (
      debug?.actors?.has("custom-character-1") &&
      debug?.importedProps?.length === 1
    );
  });
  await page.locator('[data-tab="scenes"]').click();
  await expect(page.locator("#scene-library option")).toHaveCount(1, {
    timeout: 10000,
  });
  await expect(page.locator("#scene-library")).toHaveValue(
    JSON.parse(
      await page.evaluate(() => localStorage.getItem("film-sandbox-scenes-v1")),
    )[0].id,
  );
  await page.locator("#scene-load").click();
  await page.locator("#scene-apply").click();

  const events = await page.evaluate(
    () => window.__filmSandboxDebug.shot.events,
  );
  expect(events).toHaveLength(3);
  expect(events[0]).toMatchObject({
    time: 1,
    type: "assetAnimation",
    targetType: "actor",
    targetId: "custom-character-1",
    clip: "Manual Move",
  });
  expect(events[1]).toMatchObject({
    time: 1.1,
    type: "assetAnimation",
    targetType: "actor",
    targetId: "custom-character-1",
    clip: "Manual Move",
  });
  expect(events[2]).toMatchObject({
    time: 2,
    type: "assetAnimation",
    targetType: "prop",
    targetId: propId,
    clip: "Manual Move",
  });

  await page.locator("#timeline").evaluate((input) => {
    input.value = "1.5";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await expect
    .poll(() =>
      page.evaluate(() => {
        const actor =
          window.__filmSandboxDebug.actors.get("custom-character-1");
        return (
          actor.activeName === "Manual Move" &&
          actor.active.time > 0.35 &&
          actor.active._weightInterpolant === null
        );
      }),
    )
    .toBe(true);
  await page.locator("#timeline").evaluate((input) => {
    input.value = "2.5";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await expect
    .poll(() =>
      page.evaluate(() => {
        const prop = window.__filmSandboxDebug.importedProps[0];
        return prop.activeName === "Manual Move" && prop.active.time;
      }),
    )
    .toBeGreaterThan(0.35);
});

test("scripted camera shots execute their declared targets instead of editor selection", async ({
  page,
}) => {
  test.setTimeout(90000);
  await page.goto("http://127.0.0.1:4173/?test=1", {
    waitUntil: "domcontentloaded",
  });
  await expect(page.locator("#loading")).toBeHidden({ timeout: 45000 });

  const result = await page.evaluate(() => {
    const debug = window.__filmSandboxDebug;
    const hero = debug.actors.get("hero1");
    const enemy = debug.actors.get("enemy1");
    debug.shot.cameraShots = [
      { start: 0, end: 3, preset: "wide", target: "hero1" },
      { start: 3, end: 7, preset: "close", target: "enemy1" },
      { start: 7, end: 10, preset: "medium", target: "hero1" },
    ];
    debug.setSelectedActor("hero1");
    debug.setCameraMode("lookAt");
    // Isolate the tracking controller from Director Mode orbit controls.
    debug.controls.enabled = false;
    debug.applyTime(1, true);
    const wideExpected = hero.model.position
      .clone()
      .add(new debug.THREE.Vector3(...debug.cameraPresets.wide.offset));
    const wideActual = debug.camera.position.clone();

    // Cross the shot boundary without changing editor selection. The camera
    // must resolve enemy1 from the active shot, not selected === hero1.
    debug.applyTime(4, false);
    const closeExpected = enemy.model.position
      .clone()
      .add(new debug.THREE.Vector3(...debug.cameraPresets.close.offset));
    const closeActual = debug.camera.position.clone();
    const closeLookExpected = enemy.model.position
      .clone()
      .add(new debug.THREE.Vector3(...debug.cameraPresets.close.look));
    debug.setPlayhead(4);
    debug.updateTrackingCamera(1 / 60);
    const trackingLookExpected = enemy.model.position
      .clone()
      .add(new debug.THREE.Vector3(0, 1.15, 0))
      .sub(debug.camera.position)
      .normalize();
    const trackingLookActual = debug.camera.getWorldDirection(
      new debug.THREE.Vector3(),
    );
    return {
      selected: debug.selectedActorId,
      wideError: wideActual.distanceTo(wideExpected),
      closeError: closeActual.distanceTo(closeExpected),
      targetError: debug.controls.target.distanceTo(closeLookExpected),
      trackingError: trackingLookActual.distanceTo(trackingLookExpected),
      activeShotTarget: debug.scriptedCamera(4).target,
    };
  });

  expect(result.selected).toBe("hero1");
  expect(result.activeShotTarget).toBe("enemy1");
  expect(result.wideError).toBeLessThan(0.001);
  expect(result.closeError).toBeLessThan(0.001);
  expect(result.targetError).toBeLessThan(0.001);
  expect(result.trackingError).toBeLessThan(0.001);
});

test("smart visual tracking adaptively frames and follows its declared subject", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:4173/?test=1", {
    waitUntil: "domcontentloaded",
  });
  await expect(page.locator("#loading")).toBeHidden({ timeout: 45000 });

  const initial = await page.evaluate(() => {
    const debug = window.__filmSandboxDebug;
    const actor = debug.actors.get("hero1");
    // Freeze the test subject so the 5 Hz bounds refresh is not affected by
    // an independently advancing animation pose.
    actor.mixer.stopAllAction();
    actor.model.updateWorldMatrix(true, true);
    debug.shot.cameraShots = [
      {
        start: 0,
        end: 10,
        preset: "wide",
        target: "hero1",
        smartTracking: {
          margin: 1.25,
          minDistance: 2,
          maxDistance: 20,
          smoothing: 12,
        },
      },
    ];
    debug.setSelectedActor("hero1");
    debug.setCameraMode("lookAt");
    debug.applyTime(1, true);
    debug.setPlayhead(1);
    debug.updateTrackingCamera(1);

    const bounds = new debug.THREE.Box3().setFromObject(actor.model, true);
    const center = bounds.getCenter(new debug.THREE.Vector3());
    const sphere = bounds.getBoundingSphere(new debug.THREE.Sphere());
    const distance = debug.camera.position.distanceTo(center);
    const targetError = debug.controls.target.distanceTo(center);

    actor.model.position.x += 3;
    actor.model.updateWorldMatrix(true, true);
    return {
      radius: sphere.radius,
      distance,
      targetError,
      centerX: center.x,
      selected: debug.selectedActorId,
    };
  });

  // Bounds refresh at 5 Hz. Poll the actual tracking update until the next
  // cache refresh has occurred; a fixed sleep can land just before its deadline.
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const debug = window.__filmSandboxDebug;
          const actor = debug.actors.get("hero1");
          debug.updateTrackingCamera(1);
          const bounds = new debug.THREE.Box3().setFromObject(
            actor.model,
            true,
          );
          const center = bounds.getCenter(new debug.THREE.Vector3());
          return debug
            .getSmartTrackingBounds("hero1")
            .center.distanceTo(center);
        }),
      { timeout: 1500, intervals: [50, 100, 150] },
    )
    .toBeLessThan(0.05);

  const moved = await page.evaluate(() => {
    const debug = window.__filmSandboxDebug;
    const actor = debug.actors.get("hero1");
    debug.updateTrackingCamera(1);
    const bounds = new debug.THREE.Box3().setFromObject(actor.model, true);
    const center = bounds.getCenter(new debug.THREE.Vector3());
    const trackingBounds = debug.getSmartTrackingBounds("hero1");
    return {
      targetError: debug.controls.target.distanceTo(center),
      trackingCenterError: debug.controls.target.distanceTo(
        trackingBounds.center,
      ),
      trackingBoundsError: trackingBounds.center.distanceTo(center),
      distance: debug.camera.position.distanceTo(center),
      centerX: center.x,
      trackingCenterX: trackingBounds.center.x,
      selected: debug.selectedActorId,
    };
  });

  expect(initial.selected).toBe("hero1");
  expect(initial.radius).toBeGreaterThan(0.1);
  expect(initial.distance).toBeGreaterThan(initial.radius);
  expect(initial.distance).toBeLessThan(20.5);
  expect(initial.targetError).toBeLessThan(0.05);
  expect(moved.selected).toBe("hero1");
  expect(moved.centerX - initial.centerX).toBeGreaterThan(2.5);
  expect(moved.trackingBoundsError).toBeLessThan(0.05);
  expect(moved.trackingCenterError).toBeLessThan(0.05);
  expect(moved.distance).toBeGreaterThan(initial.radius);
  expect(moved.distance).toBeLessThan(20.5);
});

test("smart visual tracking preserves target and manual priorities without per-frame rig traversal", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:4173/?test=1", {
    waitUntil: "domcontentloaded",
  });
  await expect(page.locator("#loading")).toBeHidden({ timeout: 45000 });

  const result = await page.evaluate(() => {
    const debug = window.__filmSandboxDebug;
    const hero = debug.actors.get("hero1");
    const enemy = debug.actors.get("enemy1");
    hero.mixer.stopAllAction();
    enemy.mixer.stopAllAction();
    debug.shot.cameraShots = [
      {
        start: 0,
        end: 10,
        preset: "wide",
        target: "enemy1",
        smartTracking: {
          margin: 1.2,
          minDistance: 2,
          maxDistance: 20,
          smoothing: 12,
        },
      },
    ];
    debug.setSelectedActor("hero1");
    debug.setCameraMode("lookAt");
    debug.controls.enabled = false;
    debug.applyTime(1, true);
    debug.setPlayhead(1);

    // Warm the cache, then observe the updateWorldMatrix flags on a cache hit.
    debug.getSmartTrackingBounds("enemy1");
    let recursiveUpdate = null;
    const originalUpdate = enemy.model.updateWorldMatrix;
    enemy.model.updateWorldMatrix = function (updateParents, updateChildren) {
      recursiveUpdate = updateChildren;
      return originalUpdate.call(this, updateParents, updateChildren);
    };
    debug.getSmartTrackingBounds("enemy1");
    enemy.model.updateWorldMatrix = originalUpdate;

    const beforeOverride = debug.camera.position.clone();
    debug.setCameraOverrideActive(true);
    debug.updateTrackingCamera(1);
    const overrideDelta = debug.camera.position.distanceTo(beforeOverride);
    debug.setCameraOverrideActive(false);

    const beforeRecording = debug.camera.position.clone();
    debug.setManualRecordingActive(true);
    debug.updateTrackingCamera(1);
    const recordingDelta = debug.camera.position.distanceTo(beforeRecording);
    debug.setManualRecordingActive(false);

    debug.updateTrackingCamera(1);
    const bounds = debug.getSmartTrackingBounds("enemy1");
    return {
      selected: debug.selectedActorId,
      declaredTarget: debug.scriptedCamera(1).target,
      recursiveUpdate,
      overrideDelta,
      recordingDelta,
      trackingTargetError: debug.controls.target.distanceTo(bounds.center),
    };
  });

  expect(result.selected).toBe("hero1");
  expect(result.declaredTarget).toBe("enemy1");
  expect(result.recursiveUpdate).toBe(false);
  expect(result.overrideDelta).toBeLessThan(0.0001);
  expect(result.recordingDelta).toBeLessThan(0.0001);
  expect(result.trackingTargetError).toBeLessThan(0.1);
});

test("smart visual tracking adapts framing to viewport aspect ratio and camera FOV", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:4173/?test=1", {
    waitUntil: "domcontentloaded",
  });
  await expect(page.locator("#loading")).toBeHidden({ timeout: 45000 });

  const distances = await page.evaluate(() => {
    const debug = window.__filmSandboxDebug;
    const actor = debug.actors.get("hero1");
    actor.mixer.stopAllAction();
    debug.shot.cameraShots = [
      {
        start: 0,
        end: 10,
        preset: "wide",
        target: "hero1",
        smartTracking: {
          margin: 1.25,
          minDistance: 1,
          maxDistance: 30,
          smoothing: 12,
        },
      },
    ];
    debug.setCameraMode("lookAt");
    debug.controls.enabled = false;
    debug.applyTime(1, true);
    debug.setPlayhead(1);

    const measure = (aspect, fov) => {
      debug.camera.aspect = aspect;
      debug.camera.fov = fov;
      debug.camera.updateProjectionMatrix();
      for (let i = 0; i < 8; i++) debug.updateTrackingCamera(1);
      const bounds = debug.getSmartTrackingBounds("hero1");
      return debug.camera.position.distanceTo(bounds.center);
    };
    return {
      wide: measure(1.8, 43),
      narrow: measure(0.45, 43),
      narrowFov: measure(1.8, 28),
    };
  });

  expect(distances.narrow).toBeGreaterThan(distances.wide * 1.15);
  expect(distances.narrowFov).toBeGreaterThan(distances.wide * 1.1);
});

test("smart visual tracking carries cached bounds through scale changes and falls back for empty geometry", async ({
  page,
}) => {
  test.setTimeout(90000);
  await page.goto("http://127.0.0.1:4173/?test=1", {
    waitUntil: "domcontentloaded",
  });
  await expect(page.locator("#loading")).toBeHidden({ timeout: 45000 });

  const scaled = await page.evaluate(() => {
    const debug = window.__filmSandboxDebug;
    const actor = debug.actors.get("hero1");
    actor.mixer.stopAllAction();
    const initial = debug.getSmartTrackingBounds("hero1");
    actor.model.scale.setScalar(1.5);
    actor.model.updateMatrix();
    const afterScale = debug.getSmartTrackingBounds("hero1");
    const originalParent = actor.model.parent;
    const parent = new debug.THREE.Group();
    parent.position.set(3, 0, 0);
    originalParent.add(parent);
    originalParent.remove(actor.model);
    parent.add(actor.model);
    parent.updateMatrix();
    const afterParent = debug.getSmartTrackingBounds("hero1");
    const parentCenterError = afterParent.center.distanceTo(
      afterScale.center.clone().add(new debug.THREE.Vector3(3, 0, 0)),
    );
    const savedChildren = [...actor.model.children];
    for (const child of savedChildren) actor.model.remove(child);
    return {
      initialRadius: initial.radius,
      scaledRadius: afterScale.radius,
      parentCenterError,
      savedChildCount: savedChildren.length,
    };
  });

  expect(scaled.savedChildCount).toBeGreaterThan(0);
  expect(scaled.scaledRadius).toBeCloseTo(scaled.initialRadius * 1.5, 2);
  expect(scaled.parentCenterError).toBeLessThan(0.001);
  await page.waitForTimeout(225);

  const fallback = await page.evaluate(() => {
    const debug = window.__filmSandboxDebug;
    const actor = debug.actors.get("hero1");
    const bounds = debug.getSmartTrackingBounds("hero1");
    const rootPosition = actor.model.getWorldPosition(
      new debug.THREE.Vector3(),
    );
    return {
      radius: bounds.radius,
      centerError: bounds.center.distanceTo(
        rootPosition.add(new debug.THREE.Vector3(0, 1.15, 0)),
      ),
    };
  });

  expect(fallback.radius).toBeCloseTo(0.9, 5);
  expect(fallback.centerError).toBeLessThan(0.001);
});

test("smart visual tracking controls update the selected camera-shot draft", async ({
  page,
}) => {
  test.setTimeout(90000);
  await page.goto("http://127.0.0.1:4173/?test=1", {
    waitUntil: "domcontentloaded",
  });
  await expect(page.locator("#loading")).toBeHidden({ timeout: 45000 });
  await page.locator('[data-tab="scenes"]').click();

  const shotSelect = page.locator("#smart-tracking-shot");
  const enabled = page.locator("#smart-tracking-enabled");
  await expect(shotSelect).toBeVisible();
  await expect(shotSelect.locator("option")).toHaveCount(3);
  await page.locator('label[for="smart-tracking-enabled"]').click();
  await expect(enabled).toBeChecked();

  const margin = page.locator("#smart-tracking-margin");
  await margin.evaluate((element) => {
    element.value = "1.6";
    element.dispatchEvent(new Event("input", { bubbles: true }));
  });
  let config = await page.locator("#scene-json").evaluate((element) => {
    const scene = JSON.parse(element.value);
    return scene.cameraShots[0].smartTracking;
  });
  expect(config.margin).toBe(1.6);
  expect(config.minDistance).toBe(2.5);
  expect(config.maxDistance).toBe(18);

  await page.locator('label[for="smart-tracking-enabled"]').click();
  await expect(enabled).not.toBeChecked();
  config = await page.locator("#scene-json").evaluate((element) => {
    const scene = JSON.parse(element.value);
    return scene.cameraShots[0].smartTracking;
  });
  expect(config).toBeUndefined();
});

test("scene validation rejects malformed camera-shot and smart-tracking data", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:4173/?test=1", {
    waitUntil: "domcontentloaded",
  });
  await expect(page.locator("#loading")).toBeHidden({ timeout: 45000 });

  const result = await page.evaluate(() => {
    const debug = window.__filmSandboxDebug;
    const base = structuredClone(debug.shot);
    const check = (cameraShots) => {
      try {
        debug.validateSceneDraft({ ...structuredClone(base), cameraShots });
        return null;
      } catch (error) {
        return error.message;
      }
    };
    return {
      nullShot: check([null]),
      invalidRange: check([{ start: 4, end: 2, target: "hero1" }]),
      invalidTrackingType: check([
        {
          start: 0,
          end: 10,
          target: "hero1",
          smartTracking: "enabled",
        },
      ]),
      invalidMargin: check([
        {
          start: 0,
          end: 10,
          target: "hero1",
          smartTracking: { margin: 99 },
        },
      ]),
      invalidDistanceOrder: check([
        {
          start: 0,
          end: 10,
          target: "hero1",
          smartTracking: { minDistance: 12, maxDistance: 4 },
        },
      ]),
      validHighMinDistance: check([
        {
          start: 0,
          end: 10,
          target: "hero1",
          smartTracking: { minDistance: 20 },
        },
      ]),
    };
  });

  expect(result.nullShot).toContain("must be an object");
  expect(result.invalidRange).toContain("valid start and end");
  expect(result.invalidTrackingType).toContain(
    "boolean or configuration object",
  );
  expect(result.invalidMargin).toContain("margin must be between");
  expect(result.invalidDistanceOrder).toContain("maxDistance must be at least");
  expect(result.validHighMinDistance).toBeNull();
});

test("missing declared camera target does not silently switch to another actor", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:4173/?test=1", {
    waitUntil: "domcontentloaded",
  });
  await expect(page.locator("#loading")).toBeHidden({ timeout: 45000 });

  const result = await page.evaluate(() => {
    const debug = window.__filmSandboxDebug;
    debug.shot.cameraShots = [
      {
        start: 0,
        end: 10,
        preset: "wide",
        target: "actor-that-does-not-exist",
        smartTracking: { margin: 1.2 },
      },
    ];
    debug.setSelectedActor("hero1");
    const before = debug.camera.position.clone();
    debug.setCameraMode("lookAt");
    debug.setPlayhead(1);
    debug.updateTrackingCamera(1);
    return {
      resolved: debug.resolveCameraActor(),
      cameraDelta: debug.camera.position.distanceTo(before),
      status: document.querySelector("#status").textContent,
      selected: debug.selectedActorId,
    };
  });

  expect(result.resolved).toBeNull();
  expect(result.cameraDelta).toBeLessThan(0.0001);
  expect(result.status).toContain("Camera target unavailable");
  expect(result.selected).toBe("hero1");
});

test("camera tracking reports a declared target disappearing and returning", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:4173/?test=1", {
    waitUntil: "domcontentloaded",
  });
  await expect(page.locator("#loading")).toBeHidden({ timeout: 45000 });

  const result = await page.evaluate(() => {
    const debug = window.__filmSandboxDebug;
    const enemy = debug.actors.get("enemy1");
    debug.shot.cameraShots = [
      {
        start: 0,
        end: 10,
        preset: "wide",
        target: "enemy1",
        smartTracking: { margin: 1.2 },
      },
    ];
    debug.setSelectedActor("hero1");
    debug.setCameraMode("lookAt");
    debug.controls.enabled = false;
    debug.applyTime(1, true);
    debug.setPlayhead(1);

    const previousPosition = debug.camera.position.clone();
    const previousTarget = debug.controls.target.clone();
    debug.actors.delete("enemy1");
    debug.updateTrackingCamera(1);
    const missing = {
      cameraDelta: debug.camera.position.distanceTo(previousPosition),
      targetDelta: debug.controls.target.distanceTo(previousTarget),
      status: document.querySelector("#status").textContent,
    };

    debug.actors.set("enemy1", enemy);
    debug.updateTrackingCamera(1);
    return {
      missing,
      restoredStatus: document.querySelector("#status").textContent,
      selected: debug.selectedActorId,
    };
  });

  expect(result.missing.cameraDelta).toBeLessThan(0.0001);
  expect(result.missing.targetDelta).toBeLessThan(0.0001);
  expect(result.missing.status).toContain("Camera target unavailable");
  expect(result.restoredStatus).toContain("Camera target restored");
  expect(result.selected).toBe("hero1");
});

test("smart tracking yields to manual camera presets and manual REC", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:4173/?test=1", {
    waitUntil: "domcontentloaded",
  });
  await expect(page.locator("#loading")).toBeHidden({ timeout: 45000 });

  const debug = await page.evaluate(() => {
    const debug = window.__filmSandboxDebug;
    debug.shot.cameraShots = [
      {
        start: 0,
        end: 1,
        preset: "wide",
        target: "enemy1",
        smartTracking: { margin: 1.2 },
      },
      {
        start: 1,
        end: 10,
        preset: "medium",
        target: "enemy1",
        smartTracking: { margin: 1.2 },
      },
    ];
    debug.setSelectedActor("hero1");
    debug.setCameraMode("lookAt");
    debug.controls.enabled = false;
    debug.setPlayhead(0.5);
    debug.applyTime(0.5, true);
    debug.updateTrackingCamera(1);
    return {
      cameraBeforePreset: debug.camera.position.toArray(),
      selected: debug.selectedActorId,
    };
  });
  expect(debug.selected).toBe("hero1");

  await page.locator('.bottom-nav button[data-tab="camera"]').click();
  await expect(page.locator("#panel-camera")).toBeVisible();
  await page.locator('[data-camera="close"]').click();

  const presetPosition = await page.evaluate(() =>
    window.__filmSandboxDebug.camera.position.toArray(),
  );
  await page.evaluate(() => {
    window.__filmSandboxDebug.updateTrackingCamera(1);
  });
  const afterTracking = await page.evaluate(() =>
    window.__filmSandboxDebug.camera.position.toArray(),
  );
  expect(
    Math.hypot(
      ...presetPosition.map((value, index) => value - afterTracking[index]),
    ),
  ).toBeLessThan(0.0001);

  await page.evaluate(() => {
    const debug = window.__filmSandboxDebug;
    debug.setPlayhead(1);
    debug.applyTime(1, true);
    debug.updateTrackingCamera(1);
  });
  const afterShotBoundary = await page.evaluate(() =>
    window.__filmSandboxDebug.camera.position.toArray(),
  );
  expect(
    Math.hypot(
      ...presetPosition.map((value, index) => value - afterShotBoundary[index]),
    ),
  ).toBeGreaterThan(0.05);

  await page.locator('.bottom-nav button[data-tab="director"]').click();
  await expect(page.locator("#rec-mode")).toHaveValue("manual");
  await page.locator("#rec").click();
  await expect(page.locator("#rec")).toHaveText(/STOP/, {
    timeout: 15000,
  });
  const beforeManualRecUpdate = await page.evaluate(() =>
    window.__filmSandboxDebug.camera.position.toArray(),
  );
  await page.evaluate(() => {
    window.__filmSandboxDebug.updateTrackingCamera(1);
  });
  const duringManualRec = await page.evaluate(() =>
    window.__filmSandboxDebug.camera.position.toArray(),
  );
  expect(
    Math.hypot(
      ...beforeManualRecUpdate.map(
        (value, index) => value - duringManualRec[index],
      ),
    ),
  ).toBeLessThan(0.0001);
});

test("rig-anchor discovery is one-time, semantic, and reports missing candidates", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:4173/?test=1", {
    waitUntil: "domcontentloaded",
  });
  await expect(page.locator("#loading")).toBeHidden({ timeout: 45000 });

  const result = await page.evaluate(() => {
    const debug = window.__filmSandboxDebug;
    const THREE = debug.THREE;
    const rig = new THREE.Group();
    const hips = new THREE.Bone();
    hips.name = "Hips";
    const spine = new THREE.Bone();
    spine.name = "Spine";
    const head = new THREE.Bone();
    head.name = "mixamorig:Head";
    head.position.y = 1.5;
    const leftEye = new THREE.Bone();
    leftEye.name = "LeftEye";
    leftEye.position.x = -0.1;
    const rightEye = new THREE.Bone();
    rightEye.name = "Eye_Right";
    rightEye.position.x = 0.1;
    const jaw = new THREE.Bone();
    jaw.name = "Jaw";
    rig.add(hips);
    hips.add(spine);
    spine.add(head);
    head.add(leftEye, rightEye, jaw);
    rig.updateWorldMatrix(true, true);
    const discovered = debug.discoverRigAnchorsForTest(rig);
    const eyes = debug.resolveRigAnchorForTest(discovered, "eyes");
    const face = debug.resolveRigAnchorForTest(discovered, "face");
    const headAnchor = debug.resolveRigAnchorForTest(discovered, "head");
    const headPosition = head.getWorldPosition(new THREE.Vector3());
    const headCenter = headAnchor.center.toArray();
    const originalEyeRadius = eyes.radius;
    rig.scale.setScalar(2);
    rig.updateWorldMatrix(true, true);
    const scaledEyes = debug.resolveRigAnchorForTest(discovered, "eyes");
    head.position.y += 0.25;
    rig.updateWorldMatrix(true, true);
    const movedEyes = debug.resolveRigAnchorForTest(discovered, "eyes");
    const report = discovered.report;
    const empty = debug.discoverRigAnchorsForTest(new THREE.Group());
    const aliases = debug.discoverRigAnchorsForTest(
      (() => {
        const aliasRig = new THREE.Group();
        const left = new THREE.Bone();
        left.name = "L_Eye";
        const right = new THREE.Bone();
        right.name = "R_Eye";
        aliasRig.add(left, right);
        return aliasRig;
      })(),
    );
    return {
      head: report.head.available,
      eyes: report.eyes.available,
      jaw: report.jaw.available,
      faceAvailable: face.available,
      eyeRadius: originalEyeRadius,
      scaledEyeRadius: scaledEyes.radius,
      eyeCenter: eyes.center.toArray(),
      headPosition: headPosition.toArray(),
      headCenter,
      movedEyeCenter: movedEyes.center.toArray(),
      missingEyes: empty.report.eyes.available,
      aliasesDetected: aliases.report.eyes.available,
    };
  });

  expect(result.head).toBe(true);
  expect(result.eyes).toBe(true);
  expect(result.jaw).toBe(true);
  expect(result.faceAvailable).toBe(true);
  expect(result.eyeRadius).toBeGreaterThan(0);
  expect(result.scaledEyeRadius).toBeCloseTo(result.eyeRadius * 2, 5);
  expect(result.headCenter[1]).toBeGreaterThan(result.headPosition[1]);
  expect(result.eyeCenter).toEqual(result.headPosition);
  expect(result.movedEyeCenter[1]).toBeCloseTo(
    result.eyeCenter[1] * 2 + 0.5,
    5,
  );
  expect(result.missingEyes).toBe(false);
  expect(result.aliasesDetected).toBe(true);
});

test("smart tracking supports selectable head and eye anchors with full-body fallback", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:4173/?test=1", {
    waitUntil: "domcontentloaded",
  });
  await expect(page.locator("#loading")).toBeHidden({ timeout: 45000 });
  await page.locator('[data-tab="scenes"]').click();

  const enabled = page.locator("#smart-tracking-enabled");
  if (!(await enabled.isChecked()))
    await page.locator('label[for="smart-tracking-enabled"]').click();
  await expect(enabled).toBeChecked();
  const anchor = page.locator("#smart-tracking-anchor");
  await expect(anchor).toBeVisible();
  await expect(anchor.locator("option")).toHaveCount(4);
  const diagnostics = page.locator("#smart-tracking-rig-diagnostics");
  await expect(diagnostics).toBeVisible();
  await expect(diagnostics).not.toBeEmpty();
  await anchor.selectOption("head");
  await expect(anchor).toHaveValue("head");
  await expect
    .poll(() =>
      page.locator("#scene-json").evaluate((element) => {
        const scene = JSON.parse(element.value);
        return scene.cameraShots[0].smartTracking.anchor;
      }),
    )
    .toBe("head");

  const result = await page.evaluate(() => {
    const debug = window.__filmSandboxDebug;
    const actor = debug.actors.get("hero1");
    const report = debug.inspectRigAnchors("hero1");
    const anchor = debug.getSmartTrackingAnchor("hero1", "head");
    const missing = debug.getSmartTrackingAnchor("hero1", "eyes");
    debug.shot.cameraShots = [
      {
        start: 0,
        end: 10,
        preset: "wide",
        target: "hero1",
        smartTracking: {
          anchor: "head",
          margin: 1.2,
          minDistance: 1,
          maxDistance: 30,
          smoothing: 12,
        },
      },
    ];
    debug.setPlayhead(1);
    debug.setCameraMode("lookAt");
    debug.controls.enabled = false;
    debug.updateTrackingCamera(1);
    return {
      report,
      anchorAvailable: Boolean(anchor?.center),
      anchorCenter: anchor?.center?.toArray?.() || null,
      cameraTarget: debug.controls.target.toArray(),
      cameraTargetError: debug.controls.target.distanceTo(anchor.center),
      eyesAnchorAvailable: Boolean(missing?.center),
      eyesReportedAvailable: Boolean(report.eyes.available),
    };
  });
  expect(result.report.head).toBeTruthy();
  expect(result.report.head.available).toBe(true);
  expect(result.anchorAvailable).toBe(true);
  expect(result.anchorCenter).toHaveLength(3);
  expect(result.anchorCenter.every(Number.isFinite)).toBe(true);
  expect(result.cameraTarget).toHaveLength(3);
  expect(result.cameraTarget.every(Number.isFinite)).toBe(true);
  expect(result.cameraTargetError).toBeLessThan(0.1);
  if (result.eyesReportedAvailable)
    expect(result.eyesAnchorAvailable).toBe(true);
});

test("unavailable requested rig anchor falls back to Phase 1 full-body framing", async ({
  page,
}) => {
  await page.goto("http://127.0.0.1:4173/?test=1", {
    waitUntil: "domcontentloaded",
  });
  await expect(page.locator("#loading")).toBeHidden({ timeout: 45000 });

  const result = await page.evaluate(() => {
    const debug = window.__filmSandboxDebug;
    const actor = debug.actors.get("hero1");
    actor.mixer.stopAllAction();
    actor.smartAnchors = debug.discoverRigAnchorsForTest(
      new debug.THREE.Group(),
    );
    debug.shot.cameraShots = [
      {
        start: 0,
        end: 10,
        preset: "wide",
        target: "hero1",
        smartTracking: {
          anchor: "eyes",
          margin: 1.2,
          minDistance: 1,
          maxDistance: 30,
          smoothing: 12,
        },
      },
    ];
    debug.setSelectedActor("hero1");
    debug.setCameraMode("lookAt");
    debug.controls.enabled = false;
    debug.setPlayhead(1);
    debug.applyTime(1, true);
    debug.updateTrackingCamera(1);
    const bounds = debug.getSmartTrackingBounds("hero1");
    return {
      targetError: debug.controls.target.distanceTo(bounds.center),
      status: document.querySelector("#status").textContent,
    };
  });

  expect(result.targetError).toBeLessThan(0.1);
  expect(result.status).toContain("Rig anchor unavailable");
});

test("object action cue editor writes validated pickup and handoff cues into the scene draft", async ({ page }) => {
  await page.goto("http://127.0.0.1:4173/?test=1", { waitUntil: "domcontentloaded" });
  await expect(page.locator("#loading")).toBeHidden({ timeout: 45000 });
  await page.locator('[data-tab="world"]').click();
  await page.locator("#spawn-crate").click();
  await page.locator('[data-tab="scenes"]').click();
  await expect(page.locator("#object-action-cue-editor")).toBeVisible();
  await page.locator("#object-action-action").selectOption("handoff");
  await page.locator("#object-action-actor").selectOption("hero1");
  await page.locator("#object-action-receiver").selectOption("enemy1");
  await page.locator("#object-action-prop").selectOption({ index: 0 });
  const propId = await page.locator("#object-action-prop").inputValue();
  await page.locator("#object-action-start").fill("1.5");
  await page.locator("#object-action-end").fill("3");
  await page.locator("#object-action-add").click();
  const cue = await page.locator("#scene-json").evaluate((element) => {
    const scene = JSON.parse(element.value);
    return scene.objectActionCues?.[0];
  });
  expect(cue).toMatchObject({
    action: "handoff",
    start: 1.5,
    end: 3,
    actorId: "hero1",
    toActorId: "enemy1",
    propId,
  });
});

test("predictive camera tracking leads a moving actor and resets after timeline seeks", async ({ page }) => {
  await page.goto("http://127.0.0.1:4173/?test=1", { waitUntil: "domcontentloaded" });
  await expect(page.locator("#loading")).toBeHidden({ timeout: 45000 });
  const result = await page.evaluate(async () => {
    const d = window.__filmSandboxDebug;
    const actor = d.actors.get("hero1");
    const original = actor.model.position.clone();
    d.setCameraOverrideActive(false);
    d.setManualRecordingActive(false);
    d.predictiveMotionTracker.reset();
    const config = {
      margin: 1.2, minDistance: 2.5, maxDistance: 24, smoothing: 12,
      predictiveMotion: { enabled: true, horizon: 0.5, strength: 1 },
    };
    d.updateSmartTrackingCamera(actor, config, 1);
    const before = d.getSmartTrackingBounds("hero1").center.clone();
    // Isolate camera prediction from actor collision resolution: this test
    // controls the target transform directly and verifies the camera response.
    actor.model.position.set(original.x + 0.3, original.y, original.z);
    actor.model.updateWorldMatrix(true, false);
    await new Promise((resolve) => setTimeout(resolve, 110));
    d.updateSmartTrackingCamera(actor, config, 1);
    const actual = d.getSmartTrackingBounds("hero1").center.clone();
    const predictedLead = d.controls.target.x - actual.x;
    d.setPlayhead(0);
    d.predictiveMotionTracker.reset(actor);
    d.updateSmartTrackingCamera(actor, config, 1);
    const resetTarget = d.controls.target.x;
    actor.model.position.copy(original);
    actor.model.updateWorldMatrix(true, false);
    d.predictiveMotionTracker.reset();
    d.updateSmartTrackingCamera(actor, config, 1);
    actor.model.position.set(original.x + 0.2, original.y, original.z);
    actor.model.updateWorldMatrix(true, false);
    await new Promise((resolve) => setTimeout(resolve, 110));
    d.updateSmartTrackingCamera(actor, config, 1);
    const afterSeekLead = d.controls.target.x - d.getSmartTrackingBounds("hero1").center.x;
    actor.model.position.copy(original);
    actor.model.updateWorldMatrix(true, false);
    return { before: before.x, predictedLead, resetTarget, afterSeekLead };
  });
  expect(result.predictedLead).toBeGreaterThan(0.05);
  expect(result.predictedLead).toBeLessThan(1.5);
  expect(Math.abs(result.afterSeekLead)).toBeLessThan(1.5);
});

test("object camera tracking follows an explicit prop and falls back only to its authored actor", async ({ page }) => {
  await page.goto("http://127.0.0.1:4173/?test=1", { waitUntil: "domcontentloaded" });
  await expect(page.locator("#loading")).toBeHidden({ timeout: 45000 });
  await page.locator('[data-tab="world"]').click();
  await page.locator("#spawn-crate").click();
  const result = await page.evaluate(() => {
    const d = window.__filmSandboxDebug;
    const prop = d.importedProps.at(-1);
    d.setCameraOverrideActive(false);
    d.setManualRecordingActive(false);
    d.setCameraMode("lookAt");
    d.shot.cameraShots = [{
      start: 0, end: 10, preset: "wide", target: "hero1",
      objectTarget: { id: prop.id, fallbackActorId: "hero1", margin: 1.2 },
    }];
    d.setPlayhead(1);
    d.updateObjectActionTrackingCamera(1);
    const propCenter = prop.model.getWorldPosition(new d.THREE.Vector3());
    const propError = d.controls.target.distanceTo(propCenter);
    d.shot.cameraShots[0].objectTarget.id = "deleted-prop";
    d.updateObjectActionTrackingCamera(1);
    const actorBounds = d.getSmartTrackingBounds("hero1");
    return {
      propError,
      fallbackError: d.controls.target.distanceTo(actorBounds.center),
      status: document.querySelector("#status").textContent,
    };
  });
  expect(result.propError).toBeLessThan(1.5);
  expect(result.fallbackError).toBeLessThan(0.1);
  expect(result.status).toContain("authored actor fallback");
});

test("multi-track timeline discovers camera, actor, pose, event and dialogue lanes", () => {
  const scene = {
    duration: 12,
    cameraShots: [{ start: 0, end: 5, preset: "wide" }],
    actors: [{ id: "hero", clips: [{ start: 1, end: 4, anim: "Walk" }], poseKeyframes: [{ time: 2, name: "Reach" }] }],
    events: [{ time: 3, type: "vfx" }, { time: 4, type: "assetAnimation", clip: "Run" }],
    dialogueCues: [{ start: 5, end: 8, coverage: "speaker" }],
  };
  const tracks = collectTimelineTracks(scene);
  expect(tracks.map((track) => track.id)).toEqual(["camera", "actor:hero", "pose:hero", "animation", "effects", "dialogue"]);
  expect(tracks.flatMap((track) => track.items)).toHaveLength(6);
});
test("timeline operations move, trim, split, duplicate and delete source data", () => {
  const scene = { duration: 10, cameraShots: [{ start: 1, end: 5, preset: "wide" }], actors: [{ id: "hero", clips: [{ start: 2, end: 6, anim: "Walk" }] }], events: [{ time: 3, type: "vfx" }], dialogueCues: [] };
  const camera = collectTimelineTracks(scene)[0].items[0];
  expect(moveTimelineItem(scene, camera, 1)).toBe(true);
  expect(scene.cameraShots[0]).toMatchObject({ start: 2, end: 6 });
  expect(trimTimelineItem(scene, camera, "start", 2.5)).toBe(true);
  expect(splitTimelineItem(scene, camera, 4)).toBe(true);
  expect(scene.cameraShots.map((x) => [x.start, x.end])).toEqual([[2.5, 4], [4, 6]]);
  const second = collectTimelineTracks(scene)[0].items[1];
  expect(duplicateTimelineItem(scene, second, 1)).toBe(true);
  expect(scene.cameraShots).toHaveLength(3);
  expect(deleteTimelineItem(scene, { ...second, index: 1 })).toBe(true);
  expect(scene.cameraShots).toHaveLength(2);
});
test("timeline history restores and redoes snapshots", () => {
  const history = createTimelineHistory();
  const before = { events: [{ time: 1 }] }, after = { events: [{ time: 2 }] };
  history.push(before);
  expect(history.undo(after).events[0].time).toBe(1);
  expect(history.redo(before).events[0].time).toBe(2);
});


test("timeline item identity survives insertion and index changes", () => {
  const scene = {
    duration: 10,
    cameraShots: [
      { start: 1, end: 3, preset: "wide" },
      { start: 4, end: 6, preset: "close" },
    ],
    actors: [],
    events: [],
    dialogueCues: [],
  };
  const original = collectTimelineTracks(scene)[0].items[1];
  const stableId = original.timelineId;
  scene.cameraShots.unshift({ start: 0, end: 0.5, preset: "inserted" });
  const refreshed = collectTimelineTracks(scene)[0].items.find((item) => item.timelineId === stableId);
  expect(refreshed).toBeTruthy();
  expect(refreshed.index).toBe(2);
  expect(moveTimelineItem(scene, original, 1)).toBe(true);
  expect(scene.cameraShots[2]).toMatchObject({ start: 5, end: 7 });
});

test("timeline group move applies one shared clamped offset", () => {
  const scene = {
    duration: 10,
    cameraShots: [],
    actors: [],
    events: [
      { time: 1, type: "vfx" },
      { time: 5, type: "vfx" },
    ],
    dialogueCues: [],
  };
  const items = collectTimelineTracks(scene).flatMap((track) => track.items);
  expect(moveTimelineItems(scene, items, 8)).toBe(true);
  expect(scene.events.map((item) => item.time)).toEqual([6, 10]);
});

test("timeline group delete resolves stable IDs after earlier removals", () => {
  const scene = {
    duration: 10,
    cameraShots: [],
    actors: [],
    events: [
      { time: 1, type: "vfx" },
      { time: 2, type: "vfx" },
      { time: 3, type: "vfx" },
    ],
    dialogueCues: [],
  };
  const items = collectTimelineTracks(scene)[0].items;
  expect(deleteTimelineItems(scene, [items[0], items[2]])).toBe(true);
  expect(scene.events).toHaveLength(1);
  expect(scene.events[0].time).toBe(2);
});

test("split and duplicate create distinct persistent timeline identities", () => {
  const scene = {
    duration: 10,
    cameraShots: [{ start: 1, end: 5, preset: "wide" }],
    actors: [],
    events: [],
    dialogueCues: [],
  };
  const original = collectTimelineTracks(scene)[0].items[0];
  const originalId = original.timelineId;
  expect(splitTimelineItem(scene, original, 3)).toBe(true);
  const splitIds = scene.cameraShots.map((item) => item.timelineId);
  expect(new Set(splitIds).size).toBe(2);
  const second = collectTimelineTracks(scene)[0].items[1];
  expect(duplicateTimelineItem(scene, second, 1)).toBe(true);
  expect(new Set(scene.cameraShots.map((item) => item.timelineId)).size).toBe(3);
  expect(scene.cameraShots[0].timelineId).toBe(originalId);
});


test("timeline ripple move shifts only downstream ranges in the same lane and preserves gaps", () => {
  const scene = { duration: 12, cameraShots: [
    { start: 0, end: 2, preset: "wide" },
    { start: 3, end: 5, preset: "medium" },
    { start: 6, end: 8, preset: "close" },
  ], actors: [{ id: "other", clips: [{ start: 3, end: 5, anim: "Walk" }] }], events: [], dialogueCues: [] };
  const selected = collectTimelineTracks(scene)[0].items[1];
  expect(rippleMoveTimelineItem(scene, selected, 2)).toBe(true);
  expect(scene.cameraShots.map((item) => [item.start, item.end])).toEqual([[0, 2], [5, 7], [8, 10]]);
  expect(scene.actors[0].clips[0]).toMatchObject({ start: 3, end: 5 });
});

test("timeline ripple move clamps downstream ranges to scene duration without changing clip lengths", () => {
  const scene = { duration: 10, cameraShots: [
    { start: 1, end: 3 }, { start: 4, end: 7 }, { start: 8, end: 10 },
  ], actors: [], events: [], dialogueCues: [] };
  const selected = collectTimelineTracks(scene)[0].items[1];
  expect(rippleMoveTimelineItem(scene, selected, 5)).toBe(false);
  expect(scene.cameraShots.map((item) => [item.start, item.end])).toEqual([[1, 3], [4, 7], [8, 10]]);
  expect(rippleMoveTimelineItem(scene, selected, -2)).toBe(true);
  expect(scene.cameraShots.map((item) => [item.start, item.end])).toEqual([[1, 3], [3, 6], [7, 9]]);
});


test("timeline slip edits actor animation source in-point without moving its timeline range", () => {
  const scene = { duration: 10, cameraShots: [{ start: 0, end: 10 }], actors: [{ id: "hero1", clips: [{ anim: "Run", start: 2, end: 5 }] }], events: [], dialogueCues: [] };
  const clip = collectTimelineTracks(scene).find((track) => track.id === "actor:hero1").items[0];
  expect(slipTimelineItem(scene, clip, 1.25)).toBe(true);
  expect(scene.actors[0].clips[0]).toMatchObject({ start: 2, end: 5, sourceStart: 1.25 });
  expect(slipTimelineItem(scene, clip, -5)).toBe(true);
  expect(scene.actors[0].clips[0].sourceStart).toBe(0);
});

test("timeline slip refuses non-animation ranges and unchanged source offsets", () => {
  const scene = { duration: 8, cameraShots: [{ start: 0, end: 8 }], actors: [{ id: "hero1", clips: [{ anim: "Idle", start: 0, end: 8 }] }], events: [], dialogueCues: [] };
  const tracks = collectTimelineTracks(scene);
  const camera = tracks.find((track) => track.id === "camera").items[0];
  const actor = tracks.find((track) => track.id === "actor:hero1").items[0];
  expect(slipTimelineItem(scene, camera, 1)).toBe(false);
  expect(slipTimelineItem(scene, actor, 0)).toBe(false);
});


test("timeline ripple clamps against the furthest-ending earlier range", () => {
  const scene = { duration: 12, cameraShots: [
    { start: 0, end: 6 }, { start: 3, end: 5 }, { start: 7, end: 9 },
  ], actors: [], events: [], dialogueCues: [] };
  const selected = collectTimelineTracks(scene)[0].items[2];
  expect(rippleMoveTimelineItem(scene, selected, -3)).toBe(true);
  expect(scene.cameraShots[2]).toMatchObject({ start: 6, end: 8 });
});

test("audio media clips appear as stable timeline ranges and support source slip", () => {
  const scene = {
    duration: 12,
    cameraShots: [{ start: 0, end: 12 }],
    actors: [],
    events: [],
    dialogueCues: [],
    audioClips: [{
      timelineId: "music-a",
      assetId: "asset-a",
      label: "Music bed",
      start: 2,
      end: 8,
      sourceStart: 1,
      sourceEnd: 20,
      speed: 1.5,
      gain: 0.8,
      fadeIn: 0.5,
      fadeOut: 1,
      waveform: [0.1, 0.4, 0.8],
    }],
  };
  const track = collectTimelineTracks(scene).find((item) => item.id === "audio");
  expect(track.items[0]).toMatchObject({ collection: "audioClips", start: 2, end: 8, waveform: [0.1, 0.4, 0.8] });
  expect(slipTimelineItem(scene, track.items[0], 2)).toBe(true);
  expect(scene.audioClips[0]).toMatchObject({ start: 2, end: 8, sourceStart: 3, sourceEnd: 22 });
  expect(trimTimelineItem(scene, track.items[0], "start", 4)).toBe(true);
  expect(scene.audioClips[0]).toMatchObject({ start: 4, end: 8, sourceStart: 6, sourceEnd: 22 });
  expect(trimTimelineItem(scene, track.items[0], "end", 6)).toBe(true);
  expect(scene.audioClips[0].sourceEnd).toBe(9);
});

test("splitting audio clips advances the second clip source in-point", () => {
  const scene = {
    duration: 10,
    cameraShots: [{ start: 0, end: 10 }],
    actors: [],
    events: [],
    dialogueCues: [],
    audioClips: [{ timelineId: "audio-split", assetId: "asset", start: 1, end: 7, sourceStart: 2, speed: 2 }],
  };
  const clip = collectTimelineTracks(scene).find((item) => item.id === "audio").items[0];
  expect(splitTimelineItem(scene, clip, 4)).toBe(true);
  expect(scene.audioClips[0]).toMatchObject({ start: 1, end: 4, sourceStart: 2 });
  expect(scene.audioClips[1]).toMatchObject({ start: 4, end: 7, sourceStart: 8 });
});

test("audio clip validation clamps mix controls and rejects invalid source ranges", () => {
  const clip = validateAudioClip({
    assetId: "asset", start: 1, end: 5, sourceStart: 2,
    sourceEnd: 8, speed: 9, gain: -1, fadeIn: 20, fadeOut: 1,
  }, 10);
  expect(clip).toMatchObject({ speed: 4, gain: 0, fadeIn: 4, fadeOut: 1 });
  expect(validateAudioClip({ assetId: "asset", start: 1, end: 2, loop: true }, 10).loop).toBe(true);
  expect(() => validateAudioClip({ assetId: "asset", start: 3, end: 2, sourceStart: 0 }, 10)).toThrow(/bounds/);
  expect(() => validateAudioClip({ assetId: "asset", start: 1, end: 3, sourceStart: 4, sourceEnd: 2 }, 10)).toThrow(/out-point/);
  expect(() => validateAudioClip({ start: 1, end: 3 }, 10)).toThrow(/asset ID/);
});

test("audio waveform peaks are compact and preserve channel peaks", () => {
  const channels = [new Float32Array([0, 0.25, -0.5, 0]), new Float32Array([0, -0.75, 0.1, 0])];
  const buffer = {
    numberOfChannels: 2,
    length: 4,
    getChannelData(index) { return channels[index]; },
  };
  expect(buildWaveformPeaks(buffer, 2)).toEqual([0.75, 0.5]);
});

test("audio playback follows scene time, speed scale, and seek reconciliation", () => {
  const sources = [];
  const context = {
    currentTime: 0,
    destination: { kind: "monitor" },
    createBufferSource() {
      const source = {
        playbackRate: { value: 1 },
        connect() {},
        start(...args) { this.startArgs = args; },
        stop() { this.stopCalls = (this.stopCalls || 0) + 1; },
        disconnect() {},
      };
      sources.push(source);
      return source;
    },
    createGain() {
      return {
        gain: {
          setValueAtTime() {},
          linearRampToValueAtTime() {},
        },
        connect() {},
        disconnect() {},
      };
    },
  };
  const controller = createAudioTimelineController(context, { kind: "recording" });
  controller.setBuffer("asset", { duration: 10 });
  const scene = {
    duration: 8,
    audioClips: [{
      timelineId: "clip", assetId: "asset", start: 0, end: 5,
      sourceStart: 2, sourceEnd: 8, speed: 1.5, gain: 1,
      fadeIn: 0, fadeOut: 0, loop: false,
    }],
  };
  controller.sync(scene, 1, true, 0.5);
  expect(sources).toHaveLength(1);
  expect(sources[0].startArgs[1]).toBe(3.5);
  expect(sources[0].playbackRate.value).toBe(0.75);
  context.currentTime = 0.1;
  controller.sync(scene, 1.1, true, 0.25);
  expect(sources).toHaveLength(1);
  expect(sources[0].playbackRate.value).toBe(0.375);
  context.currentTime = 0.2;
  controller.sync(scene, 2, true, 0.5, true);
  expect(sources).toHaveLength(2);
  // One stop schedules the authored clip end; seeking replaces that stop
  // with an immediate stop on the same Web Audio source.
  expect(sources[0].stopCalls).toBe(2);
  expect(sources[1].startArgs[1]).toBe(5);
  controller.sync(scene, 2, false);
  // The source already has a scheduled clip-end stop; pause adds an immediate stop.
  expect(sources[1].stopCalls).toBe(2);
  controller.dispose();
});


test("camera shot contract sorts ranges, preserves legacy fields and holds the prior shot through gaps", () => {
  const shots = validateCameraShots(
    [
      { start: 4, end: 6, preset: "close", target: "hero1" },
      { start: 0, end: 2, preset: "wide", target: "hero1" },
    ],
    { duration: 8, actorIds: ["hero1", "enemy1"] },
  );
  expect(shots.map((item) => item.preset)).toEqual(["wide", "close"]);
  expect(resolveCameraShot(shots, -1).preset).toBe("wide");
  expect(resolveCameraShot(shots, 1).preset).toBe("wide");
  expect(resolveCameraShot(shots, 3).preset).toBe("wide");
  expect(resolveCameraShot(shots, 5).preset).toBe("close");
  expect(resolveCameraShot(shots, 7).preset).toBe("close");
});

test("camera shot contract rejects invalid ranges, overlaps and unknown targets", () => {
  const options = { duration: 10, actorIds: ["hero1", "enemy1"] };
  expect(() => validateCameraShots([], options)).toThrow(/at least one camera shot/);
  expect(() => validateCameraShots(
    [{ start: "", end: 2, target: "hero1" }], options,
  )).toThrow(/numeric start and end/);
  expect(() => validateCameraShots(
    [{ start: 0, end: 11, target: "hero1" }], options,
  )).toThrow(/scene duration/);
  expect(() => validateCameraShots(
    [
      { start: 0, end: 4, target: "hero1" },
      { start: 3, end: 5, target: "enemy1" },
    ], options,
  )).toThrow(/overlap/);
  expect(() => validateCameraShots(
    [{ start: 0, end: 4, target: "missing" }], options,
  )).toThrow(/unknown actor ID/);
  expect(() => validateCameraShots(
    [{ start: 0, end: 4, target: "" }], options,
  )).toThrow(/non-empty actor ID/);
});


test("camera target references validate actor, rig anchor, group and point descriptors", () => {
  const options = { actorIds: ["hero1", "enemy1"] };
  expect(validateCameraTargetRef({ type: "actor", id: "hero1" }, options))
    .toEqual({ type: "actor", required: true, id: "hero1", anchor: "body" });
  expect(validateCameraTargetRef({ type: "rigAnchor", id: "hero1", anchor: "eyes" }, options).anchor)
    .toBe("eyes");
  expect(validateCameraTargetRef({ type: "group", actorIds: ["hero1", "enemy1"] }, options).actorIds)
    .toEqual(["hero1", "enemy1"]);
  expect(validateCameraTargetRef({ type: "point", position: [1, 2, 3] }, options).position)
    .toEqual([1, 2, 3]);
  expect(() => validateCameraTargetRef({ type: "actor", id: "missing" }, options))
    .toThrow(/unknown actor ID/);
  expect(() => validateCameraTargetRef({ type: "group", actorIds: ["hero1", "hero1"] }, options))
    .toThrow(/duplicate actor IDs/);
  expect(() => validateCameraTargetRef({ type: "point", position: [1, NaN, 3] }, options))
    .toThrow(/finite world-space coordinates/);
});

test("camera target resolver uses declared fallbacks and does not consult selection", () => {
  const descriptor = validateCameraTargetRef({
    type: "prop",
    id: "missing-prop",
    fallback: { type: "actor", id: "hero1" },
  }, { actorIds: ["hero1"] });
  const resolved = resolveCameraTargetRef(descriptor, {
    actorFrame: () => [1, 2, 3],
    actorAnchor: () => [1, 2, 3],
    propPoint: () => null,
  });
  expect(resolved).toMatchObject({
    available: true, type: "actor", id: "hero1", point: [1, 2, 3], fallback: true,
  });

  const rigFallback = resolveCameraTargetRef(
    validateCameraTargetRef({
      type: "prop",
      id: "missing-prop",
      fallback: { type: "rigAnchor", id: "hero1", anchor: "eyes" },
    }, { actorIds: ["hero1"] }),
    {
      actorFrame: () => [1, 2, 3],
      actorAnchor: (_id, anchor) => anchor === "eyes" ? [4, 5, 6] : null,
      propPoint: () => null,
    },
  );
  expect(rigFallback).toMatchObject({
    available: true,
    type: "rigAnchor",
    id: "hero1",
    anchor: "eyes",
    point: [4, 5, 6],
    fallback: true,
  });
  const point = resolveCameraTargetRef(
    validateCameraTargetRef({ type: "point", position: [4, 5, 6] }),
    { actorFrame: () => null, actorAnchor: () => null, propPoint: () => null },
  );
  expect(point).toMatchObject({ available: true, type: "point", point: [4, 5, 6] });
});


test("camera shot contract validates optional unified targetRef descriptors", () => {
  const shots = validateCameraShots(
    [{
      start: 0, end: 4, preset: "close",
      targetRef: { type: "rigAnchor", id: "hero1", anchor: "eyes" },
    }],
    { duration: 4, actorIds: ["hero1"] },
  );
  expect(shots[0].targetRef).toMatchObject({
    type: "rigAnchor", id: "hero1", anchor: "eyes", required: true,
  });
  expect(() => validateCameraShots(
    [{
      start: 0, end: 4,
      targetRef: { type: "actor", id: "unknown" },
    }],
    { duration: 4, actorIds: ["hero1"] },
  )).toThrow(/unknown actor ID/);
});


test("optional camera target descriptors remain distinguishable from required targets", () => {
  const optional = validateCameraTargetRef({
    type: "prop", id: "optional-prop", required: false,
  });
  const required = validateCameraTargetRef({
    type: "prop", id: "required-prop",
  });
  const adapters = {
    actorFrame: () => null,
    actorAnchor: () => null,
    propPoint: () => null,
  };
  expect(resolveCameraTargetRef(optional, adapters)).toMatchObject({
    available: false, required: false,
  });
  expect(resolveCameraTargetRef(required, adapters)).toMatchObject({
    available: false, required: true,
  });
});


test("camera transitions normalize timing and easing", () => {
  expect(normalizeCameraTransition()).toEqual({ duration: 0, easing: "linear" });
  expect(normalizeCameraTransition({ duration: 2 })).toEqual({
    duration: 2, easing: "smooth",
  });
  expect(() => normalizeCameraTransition({ duration: -1 })).toThrow(/between 0 and 30/);
  expect(() => normalizeCameraTransition({ duration: 2, easing: "bounce" })).toThrow(/easing/);
});

test("camera transition sampling is deterministic for arbitrary timeline seeks", () => {
  const from = { position: [0, 2, 10], target: [0, 1, 0], fov: 50, roll: 0 };
  const to = { position: [10, 4, 5], target: [2, 2, 0], fov: 30, roll: 0.2 };
  const config = { duration: 2, easing: "linear" };
  const midpoint = sampleCameraTransition(from, to, 1, config);
  expect(midpoint).toEqual({
    position: [5, 3, 7.5], target: [1, 1.5, 0], fov: 40, roll: 0.1,
    progress: 0.5, complete: false,
  });
  expect(sampleCameraTransition(from, to, 1, config)).toEqual(midpoint);
  expect(sampleCameraTransition(from, to, 9, config)).toMatchObject({
    position: to.position, target: to.target, fov: to.fov, roll: to.roll,
    progress: 1, complete: true,
  });
});


test("camera shot contract preserves validated transition descriptors", () => {
  const [shot] = validateCameraShots(
    [{
      start: 2, end: 6, transition: { duration: 1.5, easing: "easeOut" },
    }],
    { duration: 8, actorIds: ["hero1"] },
  );
  expect(shot.transition).toEqual({ duration: 1.5, easing: "easeOut" });
  expect(() => validateCameraShots(
    [{ start: 2, end: 6, transition: { duration: 40 } }],
    { duration: 8, actorIds: ["hero1"] },
  )).toThrow(/between 0 and 30/);
});


test("camera authority arbitration uses explicit priority and stable tie order", () => {
  const ranked = rankCameraAuthorities([
    { id: "scriptedShot", enabled: true },
    { id: "smartTracking", enabled: true },
    { id: "dialogue", enabled: true },
    { id: "objectAction", enabled: false },
    { id: "multiSubject", enabled: true },
  ]);
  expect(ranked.map((item) => item.id)).toEqual([
    "dialogue", "multiSubject", "smartTracking", "scriptedShot",
  ]);
  expect(selectCameraAuthority([
    { id: "scriptedShot", enabled: true },
    { id: "manualCustom", enabled: true, priority: 900 },
  ])).toMatchObject({ id: "manualCustom", priority: 900 });
  expect(rankCameraAuthorities([
    { id: "first", enabled: true, priority: 10 },
    { id: "second", enabled: true, priority: 10 },
  ]).map((item) => item.id)).toEqual(["first", "second"]);
});


test("camera shot contract validates and merges shot-level authority priority overrides", () => {
  const [shot] = validateCameraShots(
    [{
      start: 0,
      end: 6,
      authorityPriorities: { targetRef: 650, dialogue: 450 },
    }],
    { duration: 6, actorIds: ["hero1"] },
  );
  expect(shot.authorityPriorities).toMatchObject({
    dialogue: 450,
    objectAction: 400,
    multiSubject: 300,
    targetRef: 650,
    smartTracking: 200,
    scriptedShot: 100,
  });
  const ranked = rankCameraAuthorities([
    { id: "dialogue", enabled: true },
    { id: "targetRef", enabled: true },
    { id: "objectAction", enabled: true },
  ], shot.authorityPriorities);
  expect(ranked.map((item) => item.id)).toEqual([
    "targetRef", "dialogue", "objectAction",
  ]);
});

test("camera authority priority overrides reject unknown or out-of-range values", () => {
  expect(normalizeCameraAuthorityPriorities()).toMatchObject({
    dialogue: 500, objectAction: 400, multiSubject: 300,
    targetRef: 250, smartTracking: 200, scriptedShot: 100,
  });
  expect(() => normalizeCameraAuthorityPriorities({ unknown: 10 })).toThrow(/Unknown camera authority/);
  expect(() => normalizeCameraAuthorityPriorities({ dialogue: 1001 })).toThrow(/between -1000 and 1000/);
  expect(() => validateCameraShots(
    [{ start: 0, end: 4, authorityPriorities: { dialogue: NaN } }],
    { duration: 4, actorIds: ["hero1"] },
  )).toThrow(/between -1000 and 1000/);
});

test("SLI scene imports into an isolated group and supports Film Sandbox selection and local transforms", async ({ page }) => {
  await page.goto("http://127.0.0.1:4173/?test=1", { waitUntil: "domcontentloaded" });
  await expect(page.locator("#loading")).toBeHidden({ timeout: 45000 });
  const result = await page.evaluate(() => {
    const debug = window.__filmSandboxDebug;
    const snapshot = {
      schemaVersion: 3,
      id: "sli-test-project",
      name: "SLI Import Test",
      projectRevision: 4,
      scene: {
        revision: 2,
        activeCameraId: null,
        objects: [{
          id: "sli-object-1",
          name: "Imported Triangle",
          kind: "mesh",
          parentId: null,
          meshId: "sli-mesh-1",
          materialIds: ["sli-material-1"],
          transform: { position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1] },
          visible: true,
          locked: false
        }]
      },
      meshes: [{
        id: "sli-mesh-1",
        revision: 0,
        positions: new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
        vertexIds: ["vertex-a", "vertex-b", "vertex-c"],
        faces: [{ id: "face-a", outerLoop: [0, 1, 2], holes: [], materialId: "sli-material-1" }],
        attributes: []
      }],
      materials: [{
        id: "sli-material-1",
        name: "Imported Blue",
        baseColor: [0.2, 0.4, 0.8, 1],
        metallic: 0.1,
        roughness: 0.7
      }],
      assets: []
    };
    const existingActors = debug.actors.size;
    const existingProps = debug.importedProps.length;
    window.dispatchEvent(new CustomEvent("sli-project-scene", {
      detail: { status: "ok", revision: 4, snapshot }
    }));
    const group = debug.sliImportedSceneGroup;
    const objectNode = group?.children[0];
    const mesh = objectNode?.children.find((child) => child.isMesh);
    const hit = mesh ? debug.getSceneObjectFromHit(mesh) : null;
    debug.setDirectorMode(true);
    debug.setSelectedSceneObject(objectNode, "SLI Object");
    objectNode.position.x = 2.5;
    debug.persistSelectedTransform();
    const localTransform = objectNode.userData.sliObject.localTransformOverride;
    return {
      imported: Boolean(group && mesh),
      geometryVertices: mesh?.geometry.getAttribute("position")?.count ?? 0,
      stableVertexIds: mesh?.geometry.userData.sliVertexIds ?? [],
      hitKind: hit?.kind ?? null,
      hitId: hit?.id ?? null,
      selectedKind: debug.selectedSceneKind,
      selectedId: debug.selectedSceneObject?.userData?.sliObject?.id ?? null,
      localPositionX: localTransform?.position?.[0] ?? null,
      existingActorsPreserved: debug.actors.size === existingActors,
      existingPropsPreserved: debug.importedProps.length === existingProps,
      sourceRevision: debug.sliImportedSceneRevision
    };
  });
  expect(result.imported).toBe(true);
  expect(result.geometryVertices).toBe(3);
  expect(result.stableVertexIds).toEqual(["vertex-a", "vertex-b", "vertex-c"]);
  expect(result.hitKind).toBe("SLI Object");
  expect(result.hitId).toBe("sli-object-1");
  expect(result.selectedKind).toBe("SLI Object");
  expect(result.selectedId).toBe("sli-object-1");
  expect(result.localPositionX).toBe(2.5);
  expect(result.existingActorsPreserved).toBe(true);
  expect(result.existingPropsPreserved).toBe(true);
  expect(result.sourceRevision).toBe(4);
});
