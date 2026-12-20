# Film Sandbox — Dependency-Ordered Implementation Plan

**Status:** Proposed plan; no feature implementation authorized by this document.  
**Source baseline inspected:** `main` at `1ddbc2c8eb3c9588242422b2ccefbf35f293c553` (2026-12-20).  
**Product boundary:** Film Sandbox remains a filmmaking/scene-direction studio. 3D Builder remains a separate geometry and asset-production studio. Shared SLI/UGL/ALE contracts may connect them; their domain engines and interfaces must not be duplicated or collapsed into one application.

## 1. Planning rules

1. Extend the current Three.js scene, Rapier prop-physics system, ALE-like scene-time evaluation, timeline editor, camera authority, recording and IndexedDB storage. Do not create parallel engines.
2. Preserve existing scene JSON and take compatibility. New data is additive, versioned, validated and migratable.
3. Keep scene actions deterministic at arbitrary timeline time. Do not make authored events depend on accumulated frame deltas or current editor selection.
4. Separate authored intent, runtime simulation state, captured performance data and rendered video. They are related but not interchangeable.
5. SLI is a coordinator over registered domain tools. It must not directly mutate Three.js objects, execute model-generated JavaScript, or replace UGL, ALE, Rapier, camera, VFX or audio systems.
6. Deliver substantial integrated batches with one coherent contract, tests and documentation update per batch. Continue on the existing main development line; do not create roadmap branches.
7. Report source integration, tests authored, tests executed, browser/CI acceptance, Android acceptance and deployment separately.

## 2. Current code baseline — findings that drive the order

### 2.1 Physics and interaction

- `src/physics-engine.js` creates one Rapier world with a fixed 1/60-second step and at most five substeps per rendered update.
- Imported props can receive dynamic or fixed rigid bodies, cuboid colliders, mass, friction, restitution, sleep handling, drop/reset and visual synchronization.
- Imported environment meshes can be converted to fixed trimesh colliders, with a coarse floor/bounds fallback.
- The physics inspector explicitly describes the system as prop physics. Attached props and background planes are excluded.
- Characters currently use a separate locomotion collision/floor-clamping path in `main.js`; character meshes are not registered as equivalent Rapier bodies in the inspected integration.
- Object-action cues already validate stable actor/prop IDs and pickup, handoff, drop, throw and impact labels. Their current resolver is used by camera tracking to frame the action target; it does not itself perform a physical pickup, handoff, release or throw.

**Conclusion:** retain Rapier as the prop simulation. The missing layer is a deterministic interaction/constraint contract that connects actor rig anchors and actor collision proxies to prop bodies, with clear ownership transfer and release semantics.

### 2.2 Recording and Direction Takes

- `src/recorder.js` captures a downscaled canvas stream (up to 960 pixels wide, 24 fps) and the existing Web Audio destination into WebM, then stores the blob through the existing local take storage.
- Manual performance capture in `main.js` samples actor transforms, bone rotations, prop transforms and camera pose/FOV/target.
- Those samples are stored as `scene.manualPerformance`, interpolated for playback, and represented by a single manual-performance timeline range.
- The existing manual-performance timeline descriptor can move/delete the captured sample set as a whole; it is not yet a semantic multi-track Direction Take editor.
- Video Takes and manual performance samples are separate representations. A saved WebM does not contain editable semantic scene events.

**Conclusion:** preserve both existing formats. Introduce a versioned semantic Direction Take that can reference captured transform/bone/camera tracks and authored interaction events, while retaining a rendered video as a linked deliverable rather than treating it as the editable source.

### 2.3 Camera

- The existing single Three.js camera and OrbitControls/TransformControls are retained.
- PR #45 has integrated deterministic shot validation, target descriptors/fallbacks, absolute-time transition sampling and centralized automatic authority ranking.
- Dialogue, object/action, multi-subject, target-reference and smart tracking feed the existing camera update path; manual controls and manual performance retain precedence.
- Authored camera movement paths/keyframes, dolly/truck/pedestal/crane/orbit/spline tracks and editor-only composition/focus overlays remain outstanding.

**Conclusion:** camera expansion should build on the integrated shot contract and authority manager. The detailed camera delivery stages remain in [CAMERA-FOUNDATION-AUDIT-ROADMAP.md](./CAMERA-FOUNDATION-AUDIT-ROADMAP.md).

### 2.4 Timeline, audio and scene persistence

- PR #46 has added stable timeline IDs, multi-selection/group editing, visibility/locking, snapping, bounded ripple editing, animation source-slip and imported audio clips with waveforms, gain, fades, loop and speed.
- Audio media blobs and current asset/take records are device-local. Imported audio is currently bounded for mobile reliability.
- Scene drafts/library and several transform records still use localStorage, while asset/audio/take blobs use IndexedDB.
- The timeline already has a scene-time/playhead model. It should remain the single authored time authority; ALE should formalize and share it rather than introduce a second clock.

**Conclusion:** add new Direction Take and interaction tracks to the existing timeline identity and scene-time model. Plan storage migration/quotas/recovery as part of the take work, not as an unrelated replacement.

### 2.5 Staging and effects

- The current stage has one hemisphere light and one directional key light, three lighting presets (day/golden/night), exponential fog, rain particles, ground/grid, background image plates and existing post-processing.
- The VFX implementation has bounded pooled particle bursts (sparks/smoke/dust), flashes, camera shake, slow-motion events and impact sounds.
- Existing EffectComposer/Bokeh is not a complete professional compositing graph; existing particles are not a general simulation system.

**Conclusion:** professional staging and finishing are later expansion work. Reuse current lighting, renderer and effect infrastructure; do not describe it as a finished virtual-production or compositing suite.

## 3. Dependency graph

```text
Baseline / compatibility / test evidence
                 |
                 v
Shared scene identity + deterministic event/time contracts
           /                 \
          v                   v
Actor–prop interaction     Direction Take / recording lifecycle
          |                   |
          +---------+---------+
                    |
                    v
          Camera path authoring
                    |
                    v
        Professional staging / VFX
                    |
                    v
       SLI capability adapters + AI Director
                    |
                    v
       3D Builder asset handoff / production
                    |
                    v
       Consolidated Android + release acceptance
```

Camera-path authoring can be developed alongside Direction Take after the baseline and shared scene-time contracts are stable. The order above is the recommended integration sequence, not a requirement to block independent UI-only work.

## 4. Implementation batches

### Batch 0 — Baseline, compatibility and acceptance harness

**Purpose:** establish trustworthy evidence before changing shared runtime behavior.

- Capture the exact main SHA and current CI/browser-smoke state.
- Run existing unit and browser tests; identify pre-existing failures rather than attributing them to new work.
- Add focused fixtures for representative scenes: actors with different rigs, animated props, attached props, imported environments, dialogue cues, tracking, audio and manual performance.
- Define deterministic scene-time test helpers for seek, restart, pause, replay and arbitrary-time sampling.
- Inventory scene JSON versions, IndexedDB stores, localStorage keys, take formats and export/download paths.
- Add a feature-status ledger so authored, executed and accepted evidence is explicit.

**Acceptance:** existing scenes load unchanged; baseline failures are recorded; fixtures cover the systems that upcoming batches touch. No product behavior changes in this batch.

### Batch 1 — Deterministic actor–prop interaction and contact physics

**Purpose:** turn existing object-action cue vocabulary into real, editable scene interactions.

**Build on:** Rapier prop bodies, existing actor movement/collision and IK/rig anchors, object-action cue IDs, imported-prop registry, timeline events and the shared scene clock.

**Scope:**
1. Define a versioned interaction event schema: stable event ID, actor/receiver/prop IDs, action, start/end, actor rig anchor, prop attachment frame, release transform/velocity, priority, fallback, state and interruption policy.
2. Add actor collision proxies (begin with bounded capsule/primitive proxies derived from current character bounds); do not use expensive per-skinned-vertex colliders.
3. Add an interaction constraint/attachment adapter that can temporarily drive a prop from a named actor rig anchor while held, then transfer ownership back to Rapier on release.
4. Implement pickup, handoff, drop and throw as explicit state transitions. Handoff must transfer ownership between two declared actors; throw must release with a bounded velocity/impulse; impact should be generated from actual collision/contact evidence rather than a camera-only cue.
5. Define contact filtering, collision layers, mass/impulse limits, collider refresh rules and actor/prop collision exclusions to prevent self-collision.
6. Make the interaction state reconstructible on timeline seek/restart. Store authored intent separately from transient physics state; reset/replay the simulation from deterministic checkpoints or bounded event snapshots.
7. Connect camera object/action tracking to the same event IDs and target references without making the camera responsible for executing interactions.
8. Add diagnostics for missing actors/props/anchors, blocked pickup, unavailable handoff receiver, invalid mass/velocity, and interrupted actions.

**Out of scope for this batch:** full ragdoll bodies, actor-to-actor combat, cloth, fluids, destruction and general-purpose AI behavior.

**Acceptance:**
- A character can pick up a supported prop, hold it at a rig anchor, hand it to another actor, drop it and throw it.
- Contact and release behavior is stable across repeated play, seek, restart and supported frame rates.
- Physics remains bounded on mobile; missing anchors/props fail safely.
- Camera cues follow the actual interaction event but never mutate actor/prop physics.
- Existing prop-only simulation remains compatible.

### Batch 2 — Semantic Direction Take and robust recording lifecycle

**Purpose:** make directed performances editable and recoverable rather than only producing a video plus a monolithic sample array.

**Build on:** TakeRecorder, manualPerformance capture/playback, stable timeline IDs, existing actor/prop/camera serializers, audio destination and IndexedDB stores.

**Scope:**
1. Define a versioned Direction Take document with take ID, scene ID/revision, fps/timebase, duration, actor/prop identity map, camera track, transform tracks, bone/pose tracks, interaction/event tracks, audio references and provenance.
2. Preserve legacy `manualPerformance` data through a one-way/additive migration adapter; old scenes and existing takes must still load.
3. Split the take into independently selectable/editable tracks and ranges. Support trim, split, duplicate, move, delete, mute/solo where meaningful, and source-slip for captured media.
4. Separate recording session states (idle, preparing, countdown, recording, finalizing, saved, failed, cancelled, recoverable) and make start/stop/cancel idempotent.
5. Ensure all media tracks are finalized before reporting a take saved; handle recorder errors, empty blobs, interrupted page lifecycle, storage quota and missing audio assets.
6. Persist take metadata and recoverable chunks/checkpoints incrementally in IndexedDB where browser APIs allow; clean up incomplete sessions safely.
7. Link the WebM render to its semantic Direction Take and scene revision. Keep rendered video as a preview/delivery artifact, not the only editable source.
8. Add deterministic replay and export from a saved take; support relinking missing actors/props with explicit user resolution rather than silent substitution.

**Acceptance:**
- A user can record a performance, reload the app, recover a recoverable session where supported, and edit actor, prop, camera and event tracks independently.
- Saved takes survive scene switching and browser restart; missing media is clearly diagnosed.
- Legacy manual performances remain playable.
- Video and semantic take durations/timebases remain synchronized.
- Storage quota failures never report false success or silently discard the only editable take.

### Batch 3 — Authored camera movement and composition tools

**Purpose:** extend the integrated camera contract into a proper camera animation workflow.

**Build on:** single camera authority, shot contract, target resolver, deterministic transition sampler, existing timeline and ALE scene-time model.

**Scope:**
- Add camera position/orientation/look-target/FOV/focus keyframe tracks.
- Add deterministic movement primitives: dolly, truck, pedestal, crane, orbit/arc and controlled handheld.
- Add target-relative and world-space spline paths with editable control points, easing and bounded speed/acceleration.
- Define how a movement path composes with tracking/framing constraints so only the winning camera authority writes the camera.
- Add cut/blend/transition interruption rules for manual takeover, target loss, shot edits and higher-priority dialogue/object-action cues.
- Add editor-only rule-of-thirds, safe-area, horizon, headroom/lead-room, focus-distance and upcoming-shot overlays.
- Keep overlays out of REC by default and do not create renderable scene objects for editor guides.

**Acceptance:**
- Paths scrub and replay identically at arbitrary scene time.
- Manual camera, manual performance and authority priorities remain intact.
- Target loss and interruption recover without snapping.
- Editor overlays do not appear in recordings by default.
- Existing legacy camera shots load without migration loss.

### Batch 4 — Professional staging and reusable lighting

**Purpose:** evolve the current three-preset stage into a controllable virtual production stage.

**Build on:** existing HemisphereLight/DirectionalLight, day/golden/night presets, fog, rain, ground, background plates, imported environments, renderer shadows and local asset storage.

**Scope:**
- Introduce a versioned light rig model with key/fill/rim/practical/area/spot lights, intensity, color/temperature, falloff, target, shadow settings and enable state.
- Add reusable light groups/rig presets and light linking to actors/props where supported by Three.js.
- Add HDRI/environment and sky controls with mobile-aware resolution/quality profiles.
- Expand weather/atmosphere incrementally (dust, snow, wind and volumetric-like approximations only where affordable).
- Add modular stage elements, walkable zones, stage boundaries and reusable set-dressing collections using existing geometry/import paths.
- Add scene-level staging presets and deterministic save/load of all light/environment state.

**Acceptance:**
- A stage can be saved, reloaded and reproduced with stable lighting and environment settings.
- Light count, shadow maps, particle count and environment texture budgets are bounded by device profile.
- Existing simple presets continue to work as presets within the new rig model.

### Batch 5 — VFX, compositing and finishing expansion

**Purpose:** expand beyond basic particles and a Bokeh post-process pass without confusing rendering, simulation and compositing.

**Build on:** existing VFX pool, flashes, camera shake, slow-motion events, audio cues, EffectComposer and renderer profiles.

**Scope:**
- Formalize reusable effect definitions, seeded randomness and deterministic event triggers.
- Add collision/material-aware sparks, dust/debris and impact effects through Batch 1 contact events.
- Add quality-tiered smoke/fire/weather effects with strict particle and GPU budgets.
- Add a modest compositing stack (e.g. color grade, bloom, vignette, chromatic controls) with explicit pass ordering and graceful fallback.
- Keep simulation systems (cloth/fluid/destruction) as separately scoped future work after mobile profiling; do not label post-processing as simulation.
- Add render profiles and recording-quality controls tied to device capabilities.

**Acceptance:**
- Effects replay deterministically where their event source is deterministic.
- Effect pools and GPU allocations remain bounded.
- Recording output matches preview settings, excluding editor-only UI.
- Low-tier devices can disable expensive effects without breaking scene playback.

### Batch 6 — SLI adapters, typed node graph and AI Director co-pilot

**Purpose:** let AI operate the studio through safe registered capabilities after the underlying operations have stable contracts.

**Build on:** existing domain APIs from Batches 1–5, shared SLI architecture, UGL/ALE ownership boundaries and the separate 3D Builder SLI-like tool system.

**Scope:**
1. Agree a versioned cross-app SLI capability/tool schema; keep Film Sandbox and 3D Builder adapters separate.
2. Register read-only capabilities first: scene inventory, actor/prop IDs, rig anchors, animation clips, timeline ranges, camera shots, physics state and asset metadata.
3. Add typed node graph definitions, type checking, dependency validation, cycle detection, permission checks, scene-revision checks and device budgets.
4. Compile a graph into a deterministic execution plan; model output is restricted to registered tool calls with closed argument schemas, never arbitrary JavaScript or direct object mutation.
5. Add dry-run/preview with affected entities, timeline ranges, estimated cost and reversible change summary.
6. Add explicit Apply/Cancel, cancellation checkpoints, undo/redo integration, diagnostics and execution history.
7. Add reversible action capabilities in small groups (stage edits, camera path edits, interaction authoring, timeline edits, VFX/audio cues); require confirmation for destructive or high-cost actions.
8. Implement AI Director as a co-pilot: inspect → propose → validate → preview → user approval → execute → verify → create editable Direction events.
9. Allow AI to connect existing typed nodes and micro-tools; do not build a second animation/geometry/physics/camera engine inside SLI.

**Acceptance:**
- Read-only plans cannot mutate the scene.
- Invalid or stale plans are rejected before execution.
- Every mutation is attributable, previewable and undoable where the domain permits.
- User approval is required before applying changes.
- Model-supplied code is never evaluated.
- The AI can be disabled without affecting manual studio workflows.

### Batch 7 — Asset handoff and production delivery

**Purpose:** connect Film Sandbox to 3D Builder without merging the applications.

**Build on:** existing GLB import/export boundaries and the 3D Builder export targets.

**Scope:**
- Define a versioned GLB handoff manifest for static props first (units, axis, transforms, materials, textures, metadata and provenance).
- Add validation and round-trip fixtures for static assets.
- Extend later to skinned characters, skeleton mapping, animation clips, morph targets and material compatibility.
- Keep unsupported features explicit; do not silently flatten rigs or animation.
- Package scenes, referenced media, Direction Takes, audio and asset manifests with missing-dependency reports.

**Acceptance:**
- Static prop round-trip preserves expected geometry, transforms and materials.
- Character/rig/animation handoff has explicit compatibility reports and regression fixtures before being called supported.
- A project package can be reopened with dependency resolution and clear missing-file diagnostics.

### Cross-cutting gate — Android and production readiness

Run throughout every batch, with a consolidated gate after Batch 7:
- Portrait and landscape on representative Android devices.
- Frame time, memory, GPU texture budget, draw calls, audio latency, IndexedDB quota and recovery behavior.
- Touch ergonomics for timeline, gizmos, node graph and dense studio panels.
- Reduced-motion/quality profiles and graceful feature degradation.
- Browser smoke, unit tests, deterministic replay tests and real-device acceptance.
- Record exact device/browser, commit SHA, test command, result and known limitations.

## 5. Recommended delivery grouping

Do not split these into many small PRs. Use coherent integrated deliveries:
- **Delivery A:** Batch 0 + shared event/time/identity contracts, then Batch 1 actor–prop interactions.
- **Delivery B:** Batch 2 Direction Take and recording lifecycle, including timeline integration and storage recovery.
- **Delivery C:** Batch 3 camera path authoring and composition controls.
- **Delivery D:** Batch 4 staging/lighting and Batch 5 VFX/finishing, with device quality tiers.
- **Delivery E:** Batch 6 SLI/typed graph/AI Director, after domain capabilities are stable.
- **Delivery F:** Batch 7 asset handoff and consolidated Android/production acceptance.

A delivery may contain several coordinated implementation commits, but it should land as one reviewed, documented feature increment on the existing development line. Do not create a branch per roadmap batch.

## 6. First recommended implementation target

Start with **Delivery A**, but do not jump straight into physical interactions. Its first design/implementation checkpoint is the shared event contract and baseline evidence. Confirm actor rig-anchor availability, actor collision-proxy bounds, prop-body ownership, simulation reset/seek behavior and scene serialization before connecting pickup/handoff/throw actions to Rapier.

The current object-action camera cues should remain intact and become consumers of the shared interaction event identity. Do not replace them with a second cue system.

## 7. Explicit non-goals

- No second Three.js scene, camera, timeline clock, animation system, physics engine, compositor or audio engine.
- No general-purpose ragdoll, fluid, cloth or destruction engine in the first interaction delivery.
- No AI execution of arbitrary JavaScript, source code, dynamic imports or unrestricted scene mutations.
- No autonomous AI Director that bypasses preview and user approval.
- No hidden camera/microphone capture or cloud upload of scene/voice data by default.
- No merge/deploy or implementation implied by this planning document.
- No merging PR #39 or PR #9; both remain explicitly discarded.

## 8. Definition of done

A feature is not "complete" merely because code exists or a PR merges. Track separately:
- source integrated on main,
- tests authored,
- tests executed,
- browser/CI verified,
- Android portrait/landscape accepted,
- persistence/recovery verified,
- performance budget met,
- deployed and smoke-tested.

The feature status in the README must reflect the strongest evidence actually obtained, not the intended scope.


## Delivery A implementation log — 2026-12-20

**Initial integrated runtime slice committed to `main`:** [`38ec24b3`](https://github.com/darkmatinz24-rgb/rea/commit/38ec24b3cdd6701f91a460f27b985717c24d584c).

Implemented in this slice:
- Versioned `interactionEvents` schema and deterministic per-prop ownership-state resolver.
- Scene-load validation for explicit actor/prop IDs, action types, handoff receivers, hand anchors and bounded throw velocity.
- Left/right hand-bone discovery on the existing rig-anchor system.
- Rapier dynamic-to-kinematic attachment and kinematic-to-dynamic release APIs.
- Runtime evaluation that drives imported dynamic props from declared actor hand anchors and supports pickup, ownership handoff, drop and throw.
- Seeking back before an already released event resets the prop body to its authored initial pose; re-entering a release event restarts from that initial pose.
- Dependency-free contract tests and a dedicated CI step.

**Still outstanding before Delivery A is complete:** actor collision proxies, contact/reach validation, handoff proximity checks, collision-layer/self-collision policy, impact events derived from actual Rapier contact evidence, deterministic physics checkpoints/re-simulation for arbitrary seek, and mobile performance acceptance. Missing hand anchors and fixed/unregistered props fail closed. Existing `objectActionCues` remain camera-only cues and have not been repurposed.

**Evidence status at commit:** implementation source is on `main`; contract tests are authored and wired into CI but not yet executed to completion; browser smoke and deployment workflows are pending. No Android device acceptance is claimed.


### Delivery A follow-up — contact validation implementation log

A follow-up implementation adds Rapier capsule sensor proxies per actor, collision-event-backed actor/prop overlap tracking, actor proxy lifecycle management, and an impact-event drain for prop collisions. Pickup and handoff now require both Rapier actor/prop overlap and a hand anchor within 0.85 m of the prop body's center. A blocked handoff preserves the previous holder while the receiving actor is out of contact/reach. The implementation uses existing actor bounds and the existing Rapier world; no separate collision engine was introduced.

The current proxy is intentionally coarse. Surface-distance reach, proxy calibration for unusual proportions, impact event presentation, deterministic physics checkpoint replay and mobile acceptance remain open.


### Delivery A implementation correction — contact reach and event retention

The interaction acquisition check now measures distance from the hand anchor to the nearest point on the prop's current axis-aligned collider bounds, rather than distance to the prop body's center. Once a pickup or handoff succeeds, the contact gate is not re-applied on every held frame; this prevents an already-held prop from becoming blocked merely because the actor's broad capsule sensor no longer overlaps it. A blocked handoff continues to retain the original holder.

Impact records are timestamped against accumulated fixed simulation time and remain in the bounded physics event queue until a consumer drains them. The render loop no longer discards those records before a VFX/audio consumer can inspect them.


### Delivery A — physics checkpoint foundation

The physics runtime now exposes a versioned checkpoint contract for the existing Rapier world. A checkpoint captures fixed-step simulation time and accumulator, gravity, and a stable ID-sorted state for every registered prop: translation, rotation, linear/angular velocity, attached/kinematic ownership mode and sleeping state. Restore validates the complete prop set and all numeric fields before mutating the world, then restores bodies, clears stale contact/impact queues and synchronizes rendered prop transforms.

A bounded in-memory ring retains the latest 24 explicitly captured checkpoints. The API can restore the nearest retained checkpoint at or before a requested time and advance the world in bounded fixed-step batches (maximum 3,600 steps per call). This is a reusable physics primitive, not yet a completed timeline seek implementation: the caller must reapply authored interaction/animation events in chronological order while replaying, and no cross-browser/device bitwise determinism is claimed. Checkpoints are session-memory only and are cleared when physics is enabled/disabled or reset; persistence and automatic checkpoint cadence remain outstanding.


### Delivery A — fixed-step timeline physics reconstruction

The existing timeline editor's seek callback now routes enabled physics scenes through a reconstruction pass. It resets the existing Rapier prop bodies to their authored initial states, clears interaction runtime ownership, evaluates the existing actor/prop animation and rig anchors at fixed 1/60-second scene-time increments, updates existing actor sensor proxies and interaction ownership, then advances the same Rapier world one fixed step at a time. The final scene state is evaluated at the nearest completed physics step before the normal timeline/audio presentation update.

The replay range is bounded to 36,000 steps (10 minutes) and fractional time below the next 1/60-second boundary is intentionally not simulated. Contract tests cover time-to-step conversion and bounds. This first integrated reconstruction deliberately replays from the beginning rather than using retained checkpoints: the current checkpoint schema stores rigid-body state but not the complete actor animation, sensor-contact and interaction-runtime state required for a correct mid-scene continuation. Nearest-checkpoint acceleration remains a follow-up once those coupled states can be captured atomically. Rapier/browser/device bitwise determinism is not claimed.



### Delivery A — authoritative timeline and physics clock

Timeline playback now advances in canonical scene seconds using one shared delta derived from render elapsed time and the effective animation scale (slow motion multiplied by the active speed-ramp scale). Physics receives that exact scene delta and only advances while the timeline is playing. Pausing therefore stops rigid-body simulation instead of allowing physics to drift while the playhead is stationary. Actor and prop animation mixers also receive zero update delta while paused.

The Rapier fixed-step accumulator remains authoritative for 1/60-second integration. Its bounded per-render substep budget is raised to 13 so the maximum supported render delta (0.1 seconds) at the maximum 2x speed-ramp scale, plus any fractional remainder carried from the prior frame, can be consumed without dropping scene time. Timeline playhead advancement is no longer quantized to a separate FPS accumulator; shot FPS remains the authored frame/recording rate, not a second simulation clock. Contract tests cover pause, normal playback, slow motion, speed ramps and invalid inputs.

This establishes the clock prerequisite for coupled checkpoint restore. It does not claim checkpoint acceleration or cross-browser/device bitwise determinism; Android device acceptance remains outstanding.
