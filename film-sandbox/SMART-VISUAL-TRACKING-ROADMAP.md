# Smart Visual Tracking — Architecture and Phase Roadmap

**Status (2026-12-10):** Phase 1 is merged via PR #34 (`581118a2a5041e58f6ab45350d032397f74af1e0`). Phase 2 facial and rig-anchor tracking is merged via PR #35 (`a2ccb83ca9d952c8b2f26eb1f9109eab8a1309f0`). Phase 3 cue schema and deterministic resolver are merged via PR #37 (`106ec07943e811419fef54bd67930c682a47ce1d`). The consolidated Phase 3 completion implementation is active on `work/film-sandbox-phase-3-complete-20261210`; it combines camera coverage, timeline-derived transitions/override handling, authoring controls, and integrated regression tests in one delivery.

## Product objective

Smart Visual Tracking is an opt-in, shot-level camera assistance system for Film Sandbox. It helps a director frame the intended subject or subjects while preserving deliberate shot design and manual control.

The system must behave as one coordinated camera director, not as several independent features competing to write camera transforms. Tracking modules produce a desired target, framing region, and optional motion intent. A shared composition and camera-transition layer decides how those requests affect the camera.

## Non-negotiable product rules

1. **Opt-in and backward compatible.** Existing scenes without Smart Visual Tracking retain their current camera behavior. Each capability is enabled explicitly for a camera shot or authored cue.
2. **Director remains in control.** Manual camera input and an active manual performance take have priority over automatic tracking. Automatic tracking must not seize control during Director Mode or manual REC.
3. **REC records the scene, not the editor.** Camera assistance must not change the capture boundary: the recorded video contains the rendered 3D scene, not UI panels, controls, menus, or overlays.
4. **No hidden AI or private-data access.** The tracking foundation operates on local scene objects, transforms, geometry, rig metadata, and explicitly authored events. It must not read private chats, send scene data to an AI service, or upload user assets for analysis.
5. **Deterministic authored behaviour.** Scripted shots and cues must be reproducible during timeline playback, seeking, and recording. Any future runtime inference must have a deterministic fallback and must not silently rewrite authored scene data.
6. **Mobile-first performance.** Bound expensive measurements, avoid per-frame hierarchy scans, reuse temporary math objects where practical, and degrade gracefully on constrained devices.
7. **Graceful failure.** Missing rigs, hidden targets, deleted props, incomplete metadata, or unsupported assets must not crash the scene or leave the camera in an invalid state.
8. **One camera-transform authority.** Tracking modules must not independently fight over camera position, orientation, FOV, or orbit target.

## Shared architecture

The following are proposed responsibilities. They should be introduced incrementally when a phase needs them; this roadmap does not authorize a premature framework rewrite.

### 1. Target resolver

Resolves a stable target descriptor from the active camera shot and its authored cues. A descriptor should identify target kind (actor, rig anchor, group, or scene object), stable scene identifier, optional sub-target, and fallback policy.

Resolution order must be explicit and documented. Editor selection must not silently replace a shot's declared target.

### 2. Bounds and anchor provider

Provides world-space framing data:

- Actor or object bounds.
- Optional semantic anchors such as head, face, eyes, hand, or held prop.
- Group bounds for multiple subjects.
- Validity, freshness, and fallback metadata.

Use cached measurements and invalidate them when relevant geometry, pose, hierarchy, or scale changes. Do not assume all GLBs use the same bone names or rig layout.

### 3. Composition solver

Converts target data into a desired composition:

- Camera distance and framing margin.
- Headroom, look room, and lead room.
- Subject spacing and screen-space placement.
- Safe framing limits for the current viewport and lens.

The solver should return a camera goal, not mutate the camera directly.

### 4. Motion estimator

Maintains bounded transform history for opted-in targets. Supplies velocity and, when justified, a short-horizon predicted position. Prediction must be clamped and disabled when samples are stale, discontinuous, or unreliable.

### 5. Camera transition manager

Blends between camera goals and shot changes. It must handle target switches, temporary target loss, seeks, pause/resume, and manual override release without snapping or oscillation.

### 6. Priority and override manager

Recommended priority:

1. Active manual director operation / manual performance recording.
2. Explicit authored camera override or transition.
3. Enabled Smart Visual Tracking module for the active shot.
4. Existing camera tracking behaviour.
5. Existing free-orbit/manual camera behaviour.

The exact relationship between authored camera events and per-shot Smart Visual Tracking must be tested and documented before each implementation.

### 7. Diagnostics and authoring UI

Expose only controls relevant to the selected shot/module. Show unavailable rig anchors or invalid targets as actionable diagnostics. Keep advanced configuration out of the normal workflow unless needed; do not require users to hand-edit JSON for common operations.

---

## Phase 1 — Adaptive single-subject framing

**Status:** Implemented and merged into `main` via PR #34. The merged Phase 1 implementation includes cached/throttled bounds measurement, target-priority handling, manual override/REC priority, viewport/FOV adaptation, and regression coverage.

### Goal

Keep one declared actor framed using its visible bounds, camera FOV, viewport aspect ratio, and configurable margins.

### Scope

- Opt-in configuration per camera shot.
- Use the shot's declared actor target; do not infer or switch subjects.
- Estimate actor world bounds with a mobile-conscious refresh policy.
- Fit the actor within the current camera frustum.
- Configurable framing margin, minimum/maximum distance, and follow smoothing.
- Respect manual camera preset overrides and manual performance recording.
- Keep Director Mode manual.
- Provide editor controls for selecting a shot, enabling/disabling tracking, and adjusting the supported parameters.

### Acceptance criteria

- Existing scenes without the option behave as before.
- The declared target wins over editor selection.
- Framing adapts to viewport aspect ratio and camera FOV.
- The subject remains framed after root movement and supported scale changes.
- Target movement is smooth without visible camera snapping.
- Manual camera operation and REC remain authoritative.
- Missing or empty geometry uses a safe fallback.
- The browser regression suite covers normal movement, target priority, viewport changes, manual override, and editor control interaction.
- All relevant CI, browser, and formatting checks pass.

### Validation status

- Phase 1 implementation is merged through PR #34; see the merge record at the end of this document.
- The old Phase 1 review checklist below is historical and is not a current list of outstanding PR #34 blockers.

## Phase 2 — Facial and rig-anchor tracking

**Status:** Implemented and merged into `main` via PR #35 at `a2ccb83ca9d952c8b2f26eb1f9109eab8a1309f0`. The merged implementation includes one-time semantic anchor discovery, editor diagnostics, selectable body/head/face/eyes framing, selected-anchor sampling, scale-aware framing, and full-body fallback for unavailable anchors.

### Goal

Track meaningful character anchors for close-ups rather than framing only the full actor bounds.

### Capabilities

- Discover candidate head, neck, eye, jaw, and facial anchors from available rig metadata.
- Provide a rig-inspection result with confidence/availability rather than assuming a universal naming convention.
- Let the director choose an anchor such as head, face center, or eyes for a camera shot.
- Use full-body bounds as a fallback when the requested anchor is unavailable.
- Maintain appropriate headroom and close-up margins.
- Smooth anchor movement and handle animation changes without jitter.
- Support rigs with no facial bones and non-humanoid rigs through explicit fallback behaviour.

### Out of scope

- Facial recognition of real people.
- Inferring emotion or identity.
- Generating facial animation or modifying character performance.
- Requiring AI or cloud processing.

### Acceptance criteria

- Works with supported rig fixtures and reports unsupported/missing anchors clearly.
- Anchor discovery runs once at rig initialization; runtime sampling touches only the selected anchor and its ancestor chain.
- Head/face/eye anchor remains stable during common animation and head movement.
- Fallback to Phase 1 actor framing is seamless when an anchor is unavailable.
- No per-frame full-rig scan on mobile.
- Manual camera and REC priority rules remain intact.

## Phase 3 — Speaker and reaction tracking

**Status:** Cue schema, strict validation, and the pure deterministic resolver are merged into `main` via PR #37. The consolidated Phase 3 completion work is active on [the implementation branch](https://github.com/darkmatinz24-rgb/rea/tree/work/film-sandbox-phase-3-complete-20261210), combining the coverage adapter, camera transitions/override arbitration, authoring UI, and end-to-end regression coverage. The cue data model remains independent of the Phase 2 anchor API; the camera adapter consumes anchors opportunistically and falls back to actor bounds.

**Baseline and dependencies:** Current `main` includes merged Phase 1 and Phase 2. Dialogue cues use explicit actor IDs and do not require rig-anchor data; Phase 2 remains an optional later camera-coverage enhancement.

### Goal

Coordinate dialogue coverage through explicit speaker and listener/reaction cues authored in the scene timeline.

### Existing baseline audit

The Phase 1 `main` baseline already has time-stamped scene events, one-shot event dispatch, actor animation actions, camera-shot intervals, and camera presets. It did **not** have semantic speaker identity, listener/reaction cues, a dialogue coverage resolver, or a deterministic cue-transition contract. Existing actor-action and camera-target helpers can fall back to the editor-selected actor; Phase 3 must not use that fallback for authored speaker/listener identity. One-shot event dispatch is not a source of truth for active cues during arbitrary timeline seeking.

### Implemented slice 1 — cue schema and pure resolver

- Added `film-sandbox/src/dialogue-cues.js` with optional authored `dialogueCues[]` validation and pure timeline resolution.
- Each cue has a stable unique ID, start/end, explicit `speakerActorId`, coverage type (`speaker`, `reaction`, `twoShot`, `overShoulder`), optional listener, bounded priority, and transition durations.
- Speaker and listener IDs must refer to actors declared in the scene. Reaction/two-shot/over-shoulder cues require a valid listener. Editor selection is never used as a fallback.
- Cues are start-inclusive/end-exclusive. Gaps resolve to `null`. Overlaps resolve by priority descending, then latest start descending, then locale-independent code-point cue-ID order. Timestamp, priority, and transition fields require actual numbers; listener IDs must be non-empty strings; default fades scale down for short cues, while explicit transition-in plus transition-out cannot exceed the cue interval.
- `validateSceneDraft()` validates the optional track; scenes without `dialogueCues[]` remain backward-compatible.
- The resolver remains pure and does not write camera transforms. The active Phase 3 completion branch consumes its result through the existing tracking-camera update path and adds local cue-authoring controls; this adapter does not alter the cue resolver's deterministic contract. Transition-in starts when a cue actually becomes the winning cue, including when a higher-priority overlapping cue ends, rather than blindly using the cue's original start timestamp.

### Consolidated Phase 3 completion implementation — merged

These tightly coupled items are being implemented and validated together in one branch/PR rather than split into separate user review cycles:

1. **Coverage intent adapter:** map speaker close-up, listener reaction, two-shot, and over-the-shoulder cues to declarative camera goals. Use the Phase 2 semantic anchor when available; otherwise fall back to explicit actor bounds. Never substitute editor selection for authored speaker/listener IDs.
2. **Transition and override integration:** derive transition progress from the authored timeline and cue transition durations; preserve a single camera-transform authority. Manual preset overrides, free-look input, Director Mode, manual REC, and manual performance playback take precedence. Explicit camera-mode events remain an authored override.
3. **Authoring UI:** add/edit/remove cues in the Scenes panel with stable cue ID, start/end, speaker/listener, coverage, framing anchor, priority, and transition-in/out controls. JSON import/export remains backward compatible.
4. **Regression and device validation:** exercise UI authoring, cue target resolution, deterministic seeking, transitions, missing-target fallback, camera override priority, manual REC, and scene-only capture. Run CI, browser smoke, formatter, and relevant mobile viewport checks.

### Acceptance criteria

- Scripted dialogue alternates speaker and reaction coverage using explicit actor IDs.
- Two-shot/over-shoulder coverage uses explicitly authored subjects.
- The same timeline timestamp resolves identically after cold start, seek, restart, pause/resume, and replay.
- Overlapping/gapped cues and missing/deleted actors have deterministic, visible fallback behavior.
- Transitions are continuous and use one camera-transform authority.
- Manual camera operation, Director Mode, manual performance recording/playback, and REC capture boundaries remain unchanged.
- Existing scenes without dialogue cues retain prior behavior.
- No microphone, speech recognition, chat access, AI inference, cloud processing, or scene-data upload.
- Mobile performance remains bounded; no per-frame full-scene hierarchy scans.

### Out of scope

- Audio-driven speaker detection, microphone access, or speech recognition.
- Emotion/identity inference, private chat access, AI/cloud processing.
- Automatic dialogue generation or facial performance generation.

### Phase 2 isolation gate

Phase 3 cue validation and resolution do not call or depend on Phase 2 rig-anchor APIs. The reconciliation branch starts from current `main`, which includes the separately merged Phase 2 implementation, but the dialogue-cue module remains independent. Any future use of rig anchors for camera coverage must be an explicit adapter with separate regression coverage.

## Phase 4 — Multi-subject tracking

**Status:** Foundation and advanced authoring/runtime improvements are implemented on the dedicated Phase 4 completion branch based on current `main`. Consolidated browser, device, and CI verification is intentionally deferred until the later `main` verification pass; no test/build result is claimed.

**Baseline audit:** Current `main` already contained the Phase 4 composition module, cached actor-bounds integration, group-camera runtime, basic authoring controls, predictive-motion integration, missing-required-subject handling, max-distance constraints, and manual-camera/REC priority. This delivery extends that baseline rather than importing or merging PR #39. PR #39 is not used as an implementation source.

**Dependencies:** Phase 1 is merged and stable. The existing throttled `getSmartTrackingBounds()` path is reused as the shared world-space bounds provider; `multi-subject-composition.js` remains a pure, Three.js-independent composition solver. Phase 2 anchors are not required for group framing because the group uses explicit full-body actor bounds.

**Authored schema:** Add `multiSubjectTracking` to a camera-shot entry. It contains 2–8 explicit `subjects[]` entries (`actorId`, `required`, `priority`) and bounded `spacing`, `margin`, `minDistance`, `maxDistance`, and `smoothing` values. Required and optional subjects can be authored separately in the Scenes panel. Required subjects must be present for a fully satisfied composition; optional subjects join whenever available but their absence does not produce a required-target warning. Priority is explicit and deterministic, with required subjects assigned higher priorities by the editor.

**Runtime and composition behavior:** Available subject bounds are combined into a deterministic enclosing sphere. The group centre is derived from the midpoint of the complete outer bounds envelope rather than the arithmetic mean of actor centres, preventing unevenly spaced groups from pulling the framing centre toward a dense cluster. The solver returns the envelope, group radius, available subject IDs, primary priority subject, and separate missing-required/missing-optional lists. The camera fits the group against the active FOV and viewport aspect ratio, smooths camera distance and target movement, and respects both minimum and maximum camera-distance limits. At the maximum distance it biases framing modestly toward the highest-priority available actor and reports that the full group cannot fit; it does not zoom out without limit. If no declared actor is available, the current camera pose is held and a diagnostic is shown. Manual camera/Director Mode/REC priorities remain ahead of automatic group tracking.

**Authoring UI:** The Scenes panel provides separate comma-separated required and optional actor ID fields, group spacing, framing margin, minimum/maximum camera distance, and follow smoothing. Earlier IDs within each field receive higher priority, with required subjects ranked above optional subjects. Switching camera shots restores that shot's existing group configuration in the editor. The live range readouts reflect control changes. Scene JSON remains the portable source of truth; local editor changes do not upload scene data.

**Deferred verification:** New regression cases cover uneven group envelopes and optional-subject availability, and the existing browser scenario now expects the more specific required-subject diagnostic. These tests have been authored but not run, per the current implementation instruction.

### Goal

Frame two or more declared subjects as a coherent composition.

### Capabilities

- Select multiple actors explicitly for a shot.
- Compute a combined framing region from valid subject bounds.
- Keep all required subjects inside a safe frame while they move.
- Support two-shots, group shots, and authored priority subjects.
- Configure spacing, framing margin, and maximum camera distance.
- Handle subjects entering/leaving the shot or becoming temporarily unavailable.
- Offer a documented fallback when the group cannot fit within configured distance limits.

### Acceptance criteria

- All required visible subjects remain inside the frame in supported layouts.
- Camera distance changes smoothly as subjects separate or converge.
- One missing subject does not invalidate the remaining group.
- The solver does not zoom out without limit; it respects shot constraints and reports when composition constraints cannot all be satisfied.
- Tests cover two-person and multi-person layouts, moving subjects, missing targets, and narrow mobile viewports.

## Phase 5 — Object and action tracking

**Status:** Existing Phase 5 foundation audited and hardened on the stacked Phase 5 implementation branch. The code and regression cases are authored; consolidated verification remains deferred as requested. This is not a claim that Phase 5 has passed runtime validation.

**Baseline audit:** The prerequisite branch already contained stable prop IDs, per-shot prop targets, the shared cached bounds/framing path, pickup/handoff/drop/throw/impact cue data, deterministic cue resolution, fallback handling, editor controls, and browser coverage. Rebuilding those systems would duplicate working architecture. The audit identified two concrete contract gaps: per-shot object-target framing fields were accepted by the UI/runtime but stripped during scene validation, and cue validation silently coerced strings/null into numeric values while leaving cue framing ranges unchecked.

**Completion work on this branch:**
- Reuses `src/object-action-tracking.js`; no second prop tracker or camera engine was introduced.
- Adds a shared bounded-number contract for action cue framing: margin 1.05–2.5, minimum distance 1–30, maximum distance 2–60, and smoothing 0.5–20. Maximum distance must not be below minimum distance.
- Requires numeric finite cue start/end and priority values rather than coercing strings or null. Cues remain start-inclusive/end-exclusive and resolve by priority descending, latest start descending, then stable code-point cue ID.
- Validates handoff receiver identity and rejects receiver fields on non-handoff actions. Explicit fallback actor IDs must refer to declared actors.
- Adds `validateObjectTargetDescriptor()` and preserves the shot's bounded framing settings through scene validation. This fixes the prior silent loss of descriptor margin/distance/smoothing settings.
- Keeps the existing shared cached world-bounds path for props and actors, including attached and physics-driven props. No per-frame full-scene scan is added.
- Adds regression cases for malformed/coercible cue values, invalid ranges, target fallback identity, and preservation of per-shot framing settings.
- Updates README guidance with the actual schema limits and fallback rules.

**Runtime boundary:** Cues express camera intent only. Existing animation, attachment, and physics systems remain responsible for the actual pickup, handoff, drop, throw, and impact motion. There is no pixel-level computer vision, unscripted action recognition, or automatic physical simulation.

### Goal

Track explicitly selected props and scene objects, including objects involved in authored actions.

### Capabilities

- Select a prop or scene object as a camera target.
- Track an object independently or in relation to its actor.
- Support authored pickup, handoff, drop, throw, and impact cues.
- Preserve bounded framing controls on both per-shot object targets and action cues.
- Resolve missing props only to an explicitly authored fallback actor; a handoff may use its declared receiver as the action fallback.
- Handle attached props and physics-driven prop transforms through the shared cached bounds provider.
- Resolve overlapping cues deterministically during playback, seeking, restart, and replay.

### Out of scope

- General-purpose computer vision over arbitrary rendered pixels.
- Automatically understanding every unscripted action.
- Unbounded physics prediction or expensive scene-wide object searches.
- Generating prop motion or changing existing animation/attachment/physics behaviour.

### Acceptance criteria

- The camera follows selected props through supported scripted and physics-driven movement.
- Handoffs and attachment changes preserve stable prop identity where possible.
- Deleted or invalid objects trigger only the configured actor fallback.
- Cue resolution is stable at boundaries and during arbitrary timeline seeks.
- Object-target framing settings survive validation/import and remain within documented bounds.
- Object tracking reuses the shared bounds/camera authority and does not scan every scene object every frame.
- Manual camera operation, Director Mode, manual REC, and manual performance playback retain priority.
- Regression coverage is authored for cue schema, deterministic resolution, target fallback, framing validation, and browser camera framing; execution is deferred to the consolidated verification pass.

## Phase 6 — Predictive motion tracking

**Status:** Existing Phase 6 foundation audited and hardened on the stacked Phase 6 implementation branch. Regression cases and documentation are authored; execution remains deferred to the consolidated verification pass. This is not a claim that Phase 6 has passed runtime validation.

**Baseline audit:** The prerequisite branch already contained the predictive tracker, per-shot controls, single-subject/prop and multi-subject integration, timeline/restart resets, bounded velocity/acceleration behaviour, and unit/browser regression coverage. No replacement tracker was needed. The audit found that configuration and world-sample values were passed through JavaScript numeric coercion, allowing malformed strings/null values to be accepted, and that the tracker's supported speed/acceleration limits were not configurable through the validated scene contract or propagated from shot settings.

**Completion work on this branch:**
- Retains the existing per-target `WeakMap` history and shared camera integration; no second motion tracker or camera engine is introduced.
- Makes predictive configuration strict: horizon, strength, maximum speed and maximum acceleration must be finite numeric values within documented bounds. Numeric strings and null values are rejected rather than coerced.
- Adds optional advanced JSON settings: `maxSpeed` 0.5–30 m/s (default 12) and `maxAcceleration` 1–100 m/s² (default 32).
- Requires finite numeric world-space position components and timestamps at the sample boundary.
- Propagates validated speed and acceleration limits into both single-target (including prop/action targets) and multi-subject prediction.
- Retains conservative reset/suppression for non-monotonic timestamps, stale samples, teleports, abrupt reversals, and low-confidence movement.
- Adds regression cases for strict config/sample validation and custom speed/acceleration limits, while preserving the existing lead, reversal, stale-sample, teleport, reset, and browser camera coverage.
- Updates README usage and the advanced JSON example.

### Goal

Anticipate stable target motion with restrained camera lead while preserving the shared tracking and camera-authority system.

### Capabilities

- Estimate target velocity from finite timestamped world transforms.
- Use a configurable short prediction horizon and lead strength.
- Bound speed and acceleration to prevent excessive lead.
- Support single actors, explicit prop/action targets, and multi-subject group composition.
- Suppress or reset prediction on abrupt reversals, teleports, stale samples, non-monotonic timestamps, and timeline discontinuities.
- Preserve ordinary measured-position framing whenever prediction is disabled or confidence is low.

### Out of scope

- Long-horizon trajectory forecasting or AI-based movement recognition.
- Predicting collisions or changing physics/animation.
- Automatically selecting shots or overriding manual camera direction.
- Cloud inference or pixel-level visual analysis.

### Acceptance criteria

- Camera lead is visible but restrained for predictable movement.
- Sudden direction changes do not cause runaway camera motion.
- Invalid numeric configuration and transform samples are rejected.
- Speed and acceleration limits are applied consistently to single, prop/action, and group targets.
- Timeline seeks, restarts, stale samples, and teleports reset or suppress stale history.
- Prediction can be disabled per shot without changing the base tracking result.
- Manual camera operation, Director Mode, manual REC, and manual performance playback retain priority.
- Regression coverage is authored for schema bounds, sample validation, lead, reversal, stale samples, resets, and camera integration; execution is deferred to the consolidated verification pass.
- Performance and stability are measured on representative mobile hardware during the later verification pass.

---

## Cross-phase test matrix

Every phase must add tests for its own behaviour and retain these regression guarantees:

| Area                   | Required guarantee                                                                                |
| ---------------------- | ------------------------------------------------------------------------------------------------- |
| Backward compatibility | Scenes without Smart Visual Tracking retain prior behaviour.                                      |
| Target authority       | Declared shot targets are not silently replaced by editor selection.                              |
| Manual control         | Manual camera input and Director Mode remain usable and authoritative.                            |
| REC                    | Director controls remain visible/usable to the operator but are excluded from the recorded scene. |
| Timeline               | Playback, pause, seek, and replay produce stable authored results.                                |
| Mobile performance     | Expensive geometry/rig work is bounded and no avoidable per-frame scans are introduced.           |
| Missing data           | Missing actors, anchors, props, or events produce safe fallbacks and diagnostics.                 |
| Responsive framing     | Portrait/narrow and landscape/wide viewports are covered.                                         |
| Camera continuity      | Shot changes and target loss do not create camera fights, snapping, or oscillation.               |

## Delivery sequence and branch policy

1. Finish Phase 1 defects and obtain passing browser, CI, and formatter checks.
2. Review and stabilize the shared target/composition/override interfaces before Phase 2 implementation.
3. Implement one phase at a time against the same shared camera authority.
4. Design later phases in parallel only when the design does not modify active implementation files or contracts.
5. Keep each implementation isolated in its own branch/PR and base it on the actual prerequisite commit, not automatically on the latest open PR. Phase 3's declared prerequisite is the Phase 1 merge, so it must remain independently buildable without Phase 2.
6. When PRs touch shared files, reconcile imports, tests, README, and roadmap content explicitly; file overlap alone is not proof of a semantic conflict.
7. Validate each PR on its final head and revalidate any reconciled result. No merge or deployment is implied by this roadmap.

## Explicit non-goals for this roadmap

This roadmap does not authorize Smart Director, automatic shot selection, general-purpose scene understanding, motion capture, lip-sync, facial performance generation, camera obstacle avoidance, or automatic editing. Those may be evaluated separately after the tracking foundation is stable.

## Phase 1 merge record — 2026-12-09

**PR:** [#34](https://github.com/darkmatinz24-rgb/rea/pull/34)  
**Merge commit:** `581118a2a5041e58f6ab45350d032397f74af1e0`

Phase 1 adaptive single-subject framing is merged into `main`. It provides per-shot opt-in tracking, declared-target resolution, cached/throttled actor bounds, viewport/FOV-aware framing, configurable margins and distance limits, smooth following, and manual camera/manual REC priority. PR #33's camera execution foundation was included in the Phase 1 merge.

The merge record supersedes older branch notes that described PR #34 as open or awaiting validation. Subsequent phases remain separate PRs and are not merged by this documentation update.

**Current implementation branch:** `work/film-sandbox-smart-visual-tracking-20261209`  
**PR:** [#34](https://github.com/darkmatinz24-rgb/rea/pull/34)  
**Latest formatted implementation head before this log update:** `bd7a1e5d19ac9177567dbff81583e6461b6c8dda`

### Implemented

- Per-shot smart tracking configuration and imported camera-shot validation.
- Declared-target resolution and safeguards against silently selecting another actor.
- Visible target-unavailable and target-restored diagnostics.
- Adaptive framing based on actor bounds, camera FOV and viewport aspect ratio.
- A throttled bounds cache with reusable matrices, vectors and scratch geometry to reduce per-frame allocations.
- Manual camera preset and manual performance REC priority over automatic tracking.
- Regression coverage for target disappearance/recovery, distance validation, manual camera priority and manual REC priority.

### Validation evidence

- Browser smoke on head `e57ed8bb291d5e478d75fe0b317dd0f3c8a07571`: **24/24 passed** (run [48308648985](https://github.com/darkmatinz24-rgb/rea/actions/runs/48308648985)). This includes the actual UI test for manual camera presets and manual REC.
- The preceding browser run had one adaptive-bounds assertion failure (23/24 passed); the subsequent complete rerun passed 24/24 without a code change. Treat this as a potential timing-sensitive test until another run confirms stability.
- The adaptive-bounds regression now polls for the 5 Hz cache refresh instead of using a fixed sleep.
- The Phase 8 formatter workflow completed successfully and committed formatting as `bd7a1e5d19ac9177567dbff81583e6461b6c8dda` (run [48308648899](https://github.com/darkmatinz24-rgb/rea/actions/runs/48308648899)).
- The CI and browser workflows triggered by the formatter bot's commit were marked `action_required`; a new PR-head run is required to validate the formatted head.

### Remaining acceptance work

1. Confirm a second consecutive browser pass on the formatted head, especially the 5 Hz cached-bounds movement assertion.
2. Confirm CI/static checks on the formatted head.
3. Complete Android portrait/landscape performance profiling; this has not been performed in CI.
4. Only then mark Phase 1 ready for review. Do not merge or deploy as part of this phase without explicit authorization.
