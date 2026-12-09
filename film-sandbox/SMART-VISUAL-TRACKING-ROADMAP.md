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

**Status:** Merged into `main` through [PR #34](https://github.com/darkmatinz24-rgb/rea/pull/34) at merge commit `581118a2a5041e58f6ab45350d032397f74af1e0`. The camera execution foundation previously tracked in PR #33 was included in that merge.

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

- Browser smoke and retarget regression tests passed on the checked PR head.
- CI passed, including source tests, static checks, package build, and all 12 test shards that ran.
- Phase 8 formatter and PR-title checks passed.
- GitHub reports PR #34 as mergeable. It remains draft and unmerged; this is a mergeability status, not a record of a formal review approval.
- No additional review cycle is planned absent a new failing check, a concrete defect, or a changed requirement.

## Phase 2 — Facial and rig-anchor tracking

**Status:** Implemented in open draft PR #35 on the merged Phase 1 baseline. Previously checked documentation head `4a3d7026b860b6ee3604fb646ac8c5a0ab40bb13` passed source tests and package build, but CI run [48376779969](https://github.com/darkmatinz24-rgb/rea/actions/runs/48376779969) failed the roadmap formatting check. Browser smoke run [48376779932](https://github.com/darkmatinz24-rgb/rea/actions/runs/48376779932) failed at the imported-prop animation assertion in `film-sandbox/tests/smoke.spec.mjs:514`; the same assertion exists on `main`. The current branch head includes further documentation corrections and awaits fresh validation.

**Dependency:** Phase 1 framing foundation and shared target/anchor contract.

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

- Works with at least the supported rig fixtures and reports unsupported/missing anchors clearly.
- Head/face/eye anchor remains stable during common animation and head movement.
- Fallback to Phase 1 actor framing is seamless when an anchor is unavailable.
- No per-frame full-rig scan on mobile.
- Manual camera and REC priority rules remain intact.

## Phase 3 — Speaker and reaction tracking

**Status:** The deterministic dialogue-cue foundation is implemented in open draft [PR #36](https://github.com/darkmatinz24-rgb/rea/pull/36), based directly on the Phase 1 merge and independent of PR #35. Implementation head `46fffdf7bcb00bb959111048343ed4a82e77422e` passed CI run [48379555186](https://github.com/darkmatinz24-rgb/rea/actions/runs/48379555186), including package build, static checks, source tests, Windows native controls, and all 12 test shards; browser smoke run [48379555187](https://github.com/darkmatinz24-rgb/rea/actions/runs/48379555187) passed. Jobs excluded by change classification were skipped, not failed. Camera coverage integration and authoring UI remain unimplemented. The current documentation-only status update requires fresh validation.

**Baseline and dependencies:** Built directly on the Phase 1 merge commit `581118a2a5041e58f6ab45350d032397f74af1e0`. No PR #35 code is included. Phase 2 semantic anchors are optional future enhancements only after PR #35 is independently validated and reviewed. Phase 3 must work without Phase 2.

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
- Resolver is exposed for tests but does not write camera transforms. Camera coverage adapter and authoring UI are not implemented yet.

### Remaining implementation slices

1. **Coverage intent adapter:** translate the resolved cue to a declarative camera goal using Phase 1 target/framing only; no direct camera writes.
2. **Transition and override integration:** blend cue changes through one camera authority; manual director and manual REC take precedence.
3. **Authoring UI:** add/edit speaker, listener, coverage, timing, and transition settings without requiring hand-edited JSON for normal use.
4. **Regression and device validation:** browser tests plus mobile performance and recording-boundary checks.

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

Phase 3 implementation is based only on the Phase 1 merge commit. No PR #35 source files or commits are imported. Rig-anchor integration remains blocked until PR #35 independently passes validation and review. If Phase 2 fails review or requires rework, Phase 3 continues without it. Any future Phase 2 integration must be an explicit, separately reviewed adapter; Phase 3 must remain functional without it. See [SPEAKER-REACTION-TRACKING-DESIGN.md](SPEAKER-REACTION-TRACKING-DESIGN.md) for the full source audit and design.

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

This replaces stale notes that described PR #34 as open, draft, or awaiting validation. PR #35 and PR #36 remain independent, open draft PRs; no merge or deployment is implied.

**Implementation branch:** `work/film-sandbox-smart-visual-tracking-20261209`  
**Checked PR head:** `49d33871be0769e2f0950d3ce512a85401806e03`  
**PR:** [#34](https://github.com/darkmatinz24-rgb/rea/pull/34)  
**PR state:** Open, draft, unmerged; GitHub reports mergeable.

### Implemented

- Per-shot Smart Visual Tracking configuration and imported camera-shot validation.
- Declared-target resolution and safeguards against silently selecting another actor.
- Visible target-unavailable and target-restored diagnostics.
- Adaptive framing based on actor bounds, camera FOV, and viewport aspect ratio.
- Throttled bounds cache with reusable matrices, vectors, and scratch geometry.
- Manual camera preset and manual performance REC priority over automatic tracking.
- Regression coverage for target disappearance/recovery, distance validation, manual camera priority, and manual REC priority.

### Verified checks on the checked PR head

- Browser smoke and retarget regression tests: **passed**.
- CI: **passed**, including source tests, static checks, package build, and all 12 test shards that ran.
- Phase 8 formatter: **passed**.
- PR title check: **passed**.
- Unrelated CI jobs skipped by change classification are not failures.
- GitHub mergeability: **true**.

### Decision and handoff

Automated validation is green and the PR is mergeable. It is intentionally still draft/unmerged; no merge or deployment has been performed. Do not repeat the same Phase 1 review without new evidence of a defect, a failing check, or a changed requirement. Phase 2 work is tracked in [PR #35](https://github.com/darkmatinz24-rgb/rea/pull/35) and is stacked on this PR.
