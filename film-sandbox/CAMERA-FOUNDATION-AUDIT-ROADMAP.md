# Film Sandbox — Unified Virtual Camera Operator Audit and Roadmap

**Original audit baseline:** `main` at `1bfec3e9ee80621821e78c180f3423b6b9d29cd0` (2026-12-19). **Current post-consolidation baseline:** `e3d706e570a1f02bc71d4f02a674e8a6d383546c` (2026-12-20).  
**Purpose:** document the current camera architecture and the remaining work without creating a parallel camera engine. This is an implementation roadmap, not a claim that the proposed work is already complete.

## 1. Audit summary

The project already has a substantial camera foundation. The next step is not to rebuild camera tracking. It is to unify and extend the existing camera authority so authored shots, manual operation, tracking, dialogue coverage, object actions, performance recording and timeline playback cooperate predictably.

### Existing capabilities found on `main`

| Capability | Current implementation | Status |
|---|---|---|
| Camera foundation | One Three.js perspective camera, one OrbitControls instance, TransformControls integration, post-processing composer. | Implemented |
| Shot timeline | `cameraShots[]` with start/end, preset and actor target; evaluated by `scriptedCamera()` and `updateCamera()`. | Implemented, limited shot semantics |
| Camera presets | Wide, Medium, Close, Low and Dutch presets through the existing preset table and `applyCamera()`. | Implemented |
| Manual / trackless mode | Free Orbit is intentionally trackless; optional manual orbit is available. Director Mode and manual recording have higher priority than automatic tracking. | Implemented |
| Follow modes | Chase, Side and Look-At modes, with smoothed actor following. | Implemented, basic movement model |
| Smart framing | Full-body and rig-anchor framing, cached bounds, FOV/viewport-aware fit, smoothing and distance limits. | Implemented; later tracking hardening is in PRs #41–#43 |
| Dialogue coverage | Authored speaker/listener/reaction, two-shot and over-the-shoulder coverage with deterministic cue resolution and blended cue transitions. | Implemented |
| Multi-subject coverage | Actor group framing and explicit primary-subject/required-subject concepts. | Phase 4 hardening is in PR #41 |
| Prop/action coverage | Prop target descriptors and pickup/handoff/drop/throw/impact camera cues using existing cached bounds. | Phase 5 hardening is in PR #42 |
| Predictive framing | Bounded short-horizon target lead with reset/fallback safeguards. | Phase 6 hardening is in PR #43 |
| Manual camera capture | Manual performance samples include camera position, quaternion, FOV and controls target; playback interpolates the recorded camera. | Implemented foundation |
| Timeline | Camera shot ranges and camera events are visible in the existing shared scene timeline. | Implemented foundation |

### Concrete gaps and risks found

1. **Shot transition behavior is inconsistent.** A change in the active shot key calls `applyCamera()`, which places the camera directly at the preset pose. Dialogue coverage has its own blending path, while tracking uses separate smoothing. There is no single transition contract covering preset cuts, actor/prop target changes, tracking-mode changes and authored camera movement.
2. **Camera motion is not yet a first-class authored track.** The inspected shot schema exposes start/end, preset, target and tracking configuration. The camera does not yet expose a complete authorable movement path with position/orientation keyframes, dolly, truck, pedestal, crane, orbit, arc, handheld and spline motion.
3. **Shot validation is incomplete as a camera contract.** The current validator checks shot object shape, numeric start/end ordering and target type. The inspected validation path does not establish a complete policy for sorted shots, overlapping shots, gaps, scene-duration bounds, target existence and transition overlap.
4. **Target coordinate handling is not fully centralized.** The base preset path uses an actor model's local `position`, while dialogue goal construction uses `getWorldPosition()`. A shared target resolver should own world-space position, orientation, anchor and fallback semantics.
5. **Target types are spread across multiple mechanisms.** Actor targets, rig anchors, actor groups, prop descriptors and dialogue cue actors exist, but there is not yet one explicit target descriptor covering actor, bone/face/eye anchor, prop, group, point and scene marker with consistent validation and fallback.
6. **Composition guidance is limited.** Adaptive framing exists, but there is no complete director overlay set for rule-of-thirds, safe areas, headroom, lead room, horizon, centre crosshair, focus distance and shot-boundary preview.
7. **Focus and depth-of-field are not integrated into shot authoring.** The Bokeh pass exists, but the inspected camera-shot authoring model does not define a complete focus target / focus distance / rack-focus track contract.
8. **Camera modes are implemented as separate behavior branches.** The existing authority and priority rules should be made explicit before adding more modes, so new movement does not fight OrbitControls, tracking, dialogue cues or manual performance playback.

These findings are based on the inspected `main` source and README. They are not claims that every possible runtime path has been exhaustively tested; verification is intentionally deferred.

## 2. Architecture rule — extend one camera authority

Do not add another camera, tracking loop, camera controller, timeline player or shot engine.

Keep the existing Three.js camera and the existing scene-time evaluation path. Refactor toward one camera authority that accepts a resolved camera goal and applies it after priority arbitration.

The shared camera goal should be able to describe:

- World-space camera position and orientation (or position plus look target).
- FOV and optional focus / depth-of-field settings.
- Target descriptor and resolved target identity.
- Composition settings and optional framing bounds.
- Movement mode / path sample.
- Transition settings and stable shot identity.
- Source / priority (manual, manual performance, authored shot, dialogue cue, object action, smart tracking, basic tracking).

The authority should resolve the winning source once per frame. Lower-priority systems may provide goals but must not independently overwrite the camera after a higher-priority source has won.

### Required priority contract

1. Active manual transform / OrbitControls input and active manual camera direction.
2. Manual performance playback.
3. Explicit temporary camera override.
4. Authored camera movement / active camera shot.
5. Active dialogue coverage cue.
6. Active object/action target cue.
7. Multi-subject or single-subject smart tracking.
8. Basic Chase / Side / Look-At following.
9. Static Free Orbit pose.

The exact ordering between authored shots and dialogue/object cues should be retained from current product behavior or changed deliberately with regression coverage. This list is a proposed explicit contract, not permission to silently change current priority.

## 3. Delivery roadmap

These are coherent implementation stages. Related work should be grouped where contracts and touched files align; do not split work into artificial micro-phases.

### Stage A — Camera contract and shot integrity

**Goal:** make the existing camera behavior deterministic and safe before adding more movement types.

- Define one normalized shot descriptor and one target descriptor while preserving existing scene JSON compatibility.
- Validate shot start/end, scene duration, ordering, overlaps and gaps with explicit documented rules.
- Validate actor and prop references against the scene's available identities, with clear optional / required semantics.
- Resolve actor, rig-anchor, prop, group and point targets in world space through one resolver.
- Preserve the current manual / recording / playback priority.
- Ensure seek, restart, pause and replay reconstruct the same camera state.
- Add diagnostics for missing targets, invalid target types, unsupported anchors and transition conflicts.

**Acceptance:** legacy scenes still load; invalid shot data is rejected with actionable messages; gaps/overlaps resolve by a documented deterministic policy; targets resolve in world space; seeking and replay reproduce the same camera goal; manual controls and REC remain authoritative.

### Stage B — Authored camera movement and path system

**Goal:** let a director create purposeful camera movement rather than only switch presets or follow a subject.

- Add camera position / look-target / orientation keyframes to a shot's movement track.
- Add reusable motion primitives: dolly in/out, truck left/right, pedestal up/down, crane, orbit/arc and controlled handheld.
- Add spline paths with editable control points and easing.
- Support target-relative paths and world-space paths.
- Allow a shot to combine a movement path with a target / framing constraint without two systems fighting over camera position.
- Provide deterministic evaluation at arbitrary scene time; do not rely only on accumulated per-frame movement.
- Add bounded smoothing and motion limits suitable for touch devices.

**Acceptance:** a camera path can be authored, scrubbed, replayed and edited deterministically; all movement modes respect the shared camera authority; tracking and path constraints compose predictably; no camera snapping or unbounded drift occurs on seek or restart.

### Stage C — Composition, focus and director overlays

**Goal:** make framing decisions visible and controllable in the editor.

- Add toggleable rule-of-thirds, centre crosshair, safe-area, horizon and framing guides.
- Add configurable headroom, lead room and subject placement controls.
- Add focus target / focus distance and rack-focus animation where supported by the existing Bokeh pass.
- Preview active and upcoming shot framing and target bounds.
- Keep overlays editor-only and exclude them from recorded scene output by default.
- Provide a clear distinction between camera composition guides and renderable scene objects.

**Acceptance:** overlays track the viewport and camera correctly, do not affect scene state, and do not appear in REC output unless a separate explicit renderable overlay is requested; focus controls are deterministic and degrade safely when depth-of-field is unavailable.

### Stage D — Unified shot transitions and camera continuity

**Goal:** replace inconsistent transition behavior with one transition model.

- Support explicit cut, blend, ease-in/out and authored transition durations.
- Blend position, orientation, look target, FOV and focus settings with stable interpolation.
- Define interruption behavior when the target disappears, a higher-priority cue starts, manual input begins or a shot is edited during playback.
- Make dialogue, object/action, group and single-subject tracking feed the same transition authority.
- Preserve intentional hard cuts when selected by the director.
- Make timeline seeking reconstruct transition state from scene time rather than prior event history.

**Acceptance:** all camera goal sources transition consistently; explicit cuts remain exact; seeks into the middle of a transition produce the same pose as uninterrupted playback; target loss and manual takeover recover without snapping.

### Stage E — Integration, regression and mobile readiness

**Goal:** validate the complete camera system as one integrated feature.

- Add unit tests for shot normalization, target resolution, priority arbitration, path evaluation and transition math.
- Add browser tests for manual orbit, shot changes, target loss/recovery, camera path playback, dialogue/object/group tracking and REC exclusion of editor overlays.
- Cover portrait and landscape viewports and representative Android performance.
- Measure per-frame allocations and bound target / spline / overlay work.
- Update the main README and this roadmap with actual merged status only after verification.

**Acceptance:** the camera system remains responsive on representative mobile devices; no duplicate camera engine exists; no regression to existing scenes, manual direction, Smart Visual Tracking, timeline seek or manual REC.

## 4. Explicit non-goals

- Do not introduce pixel-level scene understanding or cloud AI to identify subjects.
- Do not use microphone or private conversation data to infer who is speaking.
- Do not replace manual directing with automatic shot selection.
- Do not create a second camera object or independent playback clock.
- Do not let camera tracking modify actor animation, physics or scene transforms.
- Do not show editor-only guides, gizmos or controls in the recorded scene.
- Do not merge or deploy a camera phase without the user's explicit authorization.

## 5. Dependency and sequencing notes

- Historical note from the original 2026-12-19 audit: PR #41 (Phase 4), #42 (Phase 5) and #43 (Phase 6) were then open and stacked. They have since been merged serially into `main`; see the post-consolidation status in Section 8.
- That reconciliation has since occurred: PR #45 was integrated on top of the merged tracking and timeline/audio work. Do not repeat the old branch-stacking plan.
- Stage B movement paths should build on the shared target and camera-goal contract, not precede it.
- Stage C overlays can be developed independently only if they remain presentation-only and do not modify camera ownership.
- Stage D depends on the normalized camera goal and deterministic path evaluation.
- Stage E is the later consolidated verification pass; tests and device checks are not run as part of the current implementation-only instruction.

## 6. Source areas inspected

- `film-sandbox/src/main.js`: camera creation, OrbitControls / TransformControls, shot validation, `scriptedCamera()`, `applyCamera()`, `updateCamera()`, camera-mode switching, dialogue coverage, object/action tracking, Smart Visual Tracking and manual performance camera sampling / playback.
- `film-sandbox/src/timeline-editor.js`: camera shot lanes and existing timeline editing operations.
- `film-sandbox/scenes/shot-01.json`: current example of timed camera shots and camera events.
- `film-sandbox/README.md`: documented camera modes, presets, Smart Visual Tracking, recording and current scene workflow.

This audit is a source-level design baseline. Browser tests, CI, device checks and deployments have not been run.

## 7. Implementation progress

### Stage A — initial contract slice

**PR #45** ([deterministic camera shot contract](https://github.com/darkmatinz24-rgb/rea/pull/45)) implements the first part of Stage A:

- Camera shots are normalized into timeline order.
- Invalid, overlapping and out-of-duration shot ranges are rejected.
- Declared actor targets and the scene's default camera target are checked against scene actor IDs.
- Camera shots are validated at initial scene load and edited-scene validation.
- Timeline gaps hold the most recently started shot; times before the first shot use the first authored shot.
- Preset placement and basic Chase / Side following use world-space actor transforms.
- Focused tests have been added but have not been executed.

**Still outstanding in Stage A:** a unified descriptor/resolver for actor, rig anchor, prop, group and point targets; explicit required/optional target fallback semantics; a shared camera-goal/priority contract; transition interruption and recovery behavior; and broader seek/restart regression coverage. Do not mark Stage A complete until those items are implemented and the later consolidated verification pass is authorized and completed.


### Stage A follow-up implementation — PR #45 expanded

The same Stage A implementation branch now adds a unified, additive `targetRef` contract while retaining legacy `cameraShot.target` and `objectTarget` fields:

- Actor-body and rig-anchor targets (head, face, eyes).
- Imported-prop targets resolved against the live imported-prop registry.
- Explicit multi-actor group targets.
- Fixed world-space point targets.
- Authored recursive fallback descriptors; runtime resolution does not use editor selection.
- Existing actor bounds, rig-anchor and imported-prop systems remain the runtime providers; no second camera or tracking engine was introduced.

Target descriptors are validated as part of shot validation. Dynamic prop existence is intentionally checked at runtime because imported assets may not exist at scene-validation time. The implementation and tests are committed to PR #45; tests remain unexecuted under the implementation-only instruction.

Still outstanding in Stage A: a fully explicit required/optional missing-target policy in the runtime UI, one shared camera-goal/priority arbitration contract across scripted shots and automatic tracking modes, and deterministic transition interruption/recovery semantics. The target descriptor is additive and is not yet a migration of dialogue, multi-subject or object-action cue schemas.


The target contract now distinguishes required and optional descriptors. Required targets do not silently switch subjects when unavailable. Optional targets may fall back to the explicitly authored legacy actor target; neither path consults editor selection. Nested explicit fallback descriptors remain available when a different target is intended. This establishes target-missing semantics for the initial shot contract, but it does not yet define priority arbitration between all automatic camera systems or camera transition interruption behavior.


### Stage A follow-up — deterministic transitions and camera authority (PR #45)

The implementation branch now adds a timeline-derived transition sampler and central authority ranking:

- Per-shot `transition.duration` (0–30 seconds) and easing (`linear`, `smooth`, `easeIn`, `easeOut`). Omitted transition data keeps immediate changes.
- Transition interpolation samples camera position, look target, FOV and roll from absolute timeline elapsed time. Seeking does not accumulate frame-delta drift.
- Transition origin is reconstructed from the preceding authored shot goal, so an interrupted transition can be re-entered deterministically after a seek/restart instead of inheriting an arbitrary previous rendered frame.
- Automatic authority order is dialogue coverage → object/action tracking → multi-subject tracking → smart tracking → scripted/base shot.
- Manual camera override, manual recording/playback, orbit input and transform dragging remain above automatic tracking.
- Authority handlers can yield when their target is unavailable, allowing the next eligible authority to take over.

The new transition sampler and priority ranking have corresponding tests added in PR #45. They have not been run. This is a first authority consolidation: dialogue/object/group/smart tracking still retain their existing domain-specific goal calculations. The next stage should unify those goals into a shared camera-goal structure and make their priorities configurable at the shot level without weakening the manual override boundary.


## 8. Post-consolidation status — 2026-12-20

This section supersedes earlier branch-disposition and implementation-status notes above where they conflict.

### Integrated into current main

- PR #41 multi-subject tracking hardening.
- PR #42 object/action tracking hardening.
- PR #43 predictive motion tracking hardening.
- PR #44 camera foundation audit/roadmap.
- PR #46 advanced timeline and local audio-media editing.
- PR #45 deterministic camera-shot, target-reference, transition and authority contracts; reconciled on top of #46 before merge.
- PR #40 documentation and shared SLI/UGL/ALE architecture plan.

Current main: `e3d706e570a1f02bc71d4f02a674e8a6d383546c`. The repository has zero open pull requests. PR #39 and #9 were explicitly discarded. PR #33 and #36 are superseded; PR #28 is temporary CI scaffolding and is not a product feature.

### Current Stage A interpretation

The implementation contract is now integrated: normalized shot ranges, gap-hold behavior, actor/rig-anchor/prop/group/world-point target descriptors, required/optional and explicit fallback semantics, deterministic absolute-time transitions, centralized automatic authority ranking, and preserved manual overrides.

Stage A should therefore be described as **implementation integrated; acceptance pending**, not as an unimplemented camera foundation. This does not mean the complete camera roadmap is finished. Authored camera paths/keyframes, dolly/truck/pedestal/crane/orbit/arc/spline movement, composition and focus overlays, richer shot authoring, transition/target-loss regression acceptance and physical-device profiling remain outstanding.

### Verification boundary

The merge and source integration are confirmed. Do not infer that the new tests were executed merely because test cases are present. The previous final-main check reported deployment success while browser smoke was still in progress and the release-proposal update failed; that is not an all-green verification result. Physical Android acceptance has not been claimed.

The older sections above describing PRs #41–#43 or #45 as open, stacked or awaiting merge describe their pre-consolidation state only.
