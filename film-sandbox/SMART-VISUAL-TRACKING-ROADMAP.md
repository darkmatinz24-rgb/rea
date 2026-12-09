# Smart Visual Tracking — Architecture and Phase Roadmap

**Status (2026-12-09):** Phase 1 is merged into `main` via PR #34 (merge commit `581118a2a5041e58f6ab45350d032397f74af1e0`). Phase 2 is implemented in open draft PR #35; its implementation head passed CI (including all 12 test shards) and browser smoke, and the current documentation update requires fresh docs-only validation. Phase 3's deterministic dialogue-cue foundation is implemented in open draft PR #36, based directly on Phase 1 and independent of PR #35; its implementation head also passed CI (including all 12 test shards) and browser smoke, and the current documentation update requires fresh docs-only validation. Camera coverage integration and authoring UI remain unimplemented. Both PRs remain open, draft, and unmerged.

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

**Status:** Implemented in open draft PR #35 on the merged Phase 1 baseline. Implementation head `a33c234be90b37981984ea8a5f0911299df7e225` passed CI run [48379977255](https://github.com/darkmatinz24-rgb/rea/actions/runs/48379977255), including package build, static checks, source tests, Windows native controls, and all 12 test shards; browser smoke run [48379976997](https://github.com/darkmatinz24-rgb/rea/actions/runs/48379976997) passed. Jobs excluded by change classification were skipped, not failed. The current documentation-only status update requires fresh validation.

**Implementation in PR #35:** one-time semantic anchor discovery from the actor bone list during rig setup; confidence/availability diagnostics in the editor for head, neck, face center, eyes, and jaw; shot-level selection of full body, head, face center, or eyes; ancestor-only world-matrix refresh for selected anchors; graceful full-body fallback when an anchor is missing. Head framing offsets the head-bone pivot toward the skull centre; head/face/eye framing radii follow world scale; eye discovery includes `L_Eye` / `R_Eye` aliases. No facial recognition, emotion inference, AI service, or cloud processing.

**Dependency:** Phase 1 framing foundation and shared target/anchor contract.

### Implementation and review notes — 2026-12-09

- Rig anchors are discovered once during actor setup; runtime tracking resolves only the selected anchor and its ancestor chain.
- Head framing offsets the head-bone pivot toward the skull centre; head/face/eye framing radii account for world scale; common eye aliases include `L_Eye` and `R_Eye`.
- Missing anchors fall back to full-body framing rather than failing the shot.
- Review observations to verify before merge: refresh diagnostics when a shot target finishes loading after the editor is open, and ensure the unavailable-anchor status message clears when the user returns to full-body framing.
- Earlier implementation-head CI and browser smoke checks passed. The latest documentation-only head has the formatting and browser-test failures recorded above; these are separate from the two non-blocking UI polish observations.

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

**Status:** The deterministic dialogue-cue foundation is implemented in open draft [PR #36](https://github.com/darkmatinz24-rgb/rea/pull/36), based directly on the Phase 1 merge and independent of PR #35. Implementation head `46fffdf7bcb00bb959111048343ed4a82e77422e` passed CI run [48379555186](https://github.com/darkmatinz24-rgb/rea/actions/runs/48379555186), including package build, static checks, source tests, Windows native controls, and all 12 test shards; browser smoke run [48379555187](https://github.com/darkmatinz24-rgb/rea/actions/runs/48379555187) passed. Jobs excluded by change classification were skipped, not failed. Camera coverage integration and authoring UI remain unimplemented. The current documentation-only status update requires fresh validation.

**Dependencies:** Shared target resolver, Phase 1 composition, and an explicit dialogue/event source. Phase 2 anchors are optional, not a prerequisite.

### Goal

Coordinate dialogue coverage through authored speaker and reaction cues.

### Capabilities

- Allow scripts or scene timelines to identify the active speaker by actor ID.
- Support authored listener/reaction cues with explicit target actor and timing.
- Provide shot intents such as speaker close-up, listener reaction, two-shot, and over-the-shoulder.
- Blend between cues with configurable transition duration.
- Allow director-authored overrides and deterministic fallback when an event is missing or invalid.
- Preserve timing during timeline seeking, pause/resume, and recording.

### Event-source policy

The first implementation should consume explicit scene/timeline events. It must not require microphone access, speech recognition, chat access, or AI inference. Any later audio-driven speaker detection would be a separate opt-in feature with its own privacy, latency, and consent review.

### Acceptance criteria

- A scripted dialogue sequence can alternate speaker and reaction shots reproducibly.
- Missing speaker IDs do not crash or unexpectedly select the editor's actor.
- Cue transitions do not fight with the shared camera controller.
- Scrubbing and replay reproduce the same authored shot sequence.
- Manual operation and REC remain authoritative.

## Phase 4 — Multi-subject tracking

**Dependencies:** Shared bounds provider and composition solver; Phase 1 must be stable. Phase 2 anchors are recommended but not mandatory.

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

**Dependencies:** Generalized target descriptors, shared bounds provider, cue/event contract, and transition manager.

### Goal

Track explicitly selected props and scene objects, including objects involved in authored actions.

### Capabilities

- Select a prop or scene object as a camera target.
- Track an object independently or in relation to its actor.
- Support authored action cues such as pickup, handoff, drop, throw, or impact.
- Allow a cue to switch from actor to prop and back using explicit scene IDs.
- Handle attached props, detached props, physics-driven motion, object deletion, and temporary occlusion.
- Provide safe fallback to the owning actor or a configured alternate target.

### Out of scope

- General-purpose computer vision over arbitrary rendered pixels.
- Automatically understanding every unscripted action.
- Unbounded physics prediction or expensive scene-wide object searches.

### Acceptance criteria

- The camera follows selected props through supported scripted and physics-driven movement.
- Handoffs and attachment changes preserve target identity where possible.
- Deleted or invalid objects trigger the configured fallback.
- Target changes blend cleanly and remain deterministic during replay.
- Object tracking does not require scanning every scene object every frame.

## Phase 6 — Predictive motion tracking

**Dependencies:** Stable shared target identity, bounded motion history, and reliable camera transitions. Phases 1 and 2 are foundational; Phases 3–5 provide additional event/target inputs.

### Goal

Anticipate short-term movement to preserve cinematic lead room and reduce reactive camera lag.

### Capabilities

- Estimate target velocity from timestamped world transforms.
- Use a configurable, short prediction horizon.
- Bias framing toward movement direction using lead room.
- Support authored anticipation cues for known turns, jumps, or direction changes.
- Clamp prediction under acceleration, abrupt turns, stale samples, teleports, and discontinuous timeline seeks.
- Expose prediction strength and lead-room controls per shot.
- Fall back to non-predictive tracking whenever confidence is low.

### Acceptance criteria

- Camera lead is visible but restrained for predictable movement.
- Sudden direction changes do not cause runaway camera motion.
- Timeline seeks and actor teleports reset stale history.
- Prediction can be disabled per shot without changing the base tracking result.
- Performance and stability are measured on representative mobile hardware.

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
