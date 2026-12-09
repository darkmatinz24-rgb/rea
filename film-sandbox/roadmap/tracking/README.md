# Smart Visual Tracking — Phase 1: Adaptive Single-Subject Framing

**Status:** In progress — latest regression and CI validation pending. Implementation exists in draft PR #34; not approved for merge.  
**Implementation branch:** `work/film-sandbox-smart-visual-tracking-20261209`  
**PR:** [#34 — opt-in smart visual tracking](https://github.com/darkmatinz24-rgb/rea/pull/34)  
**Current implementation head:** `d67c435160ef0e6f7f35bf3b3ef60ba1345d3d05`  
**Dependency:** PR #33, scripted camera-shot execution, is the base of this stacked PR and remains unmerged.

## Goal and agreed scope

Keep one explicitly declared actor framed using its world bounds, the active camera FOV, viewport aspect ratio and configurable composition margins. Tracking is opt-in per camera shot. It must not infer or silently switch subjects.

- Per-shot `smartTracking` configuration.
- Cached actor bounds with a bounded refresh rate (target: 5 Hz).
- Frustum-aware distance fit using FOV and viewport aspect ratio.
- Configurable margin, minimum/maximum distance and smoothing.
- Manual camera operation, Director Mode and manual performance REC retain priority.
- Existing scenes without the option retain their prior behaviour.
- Editor controls configure the selected shot.
- Local Three.js only; no AI service, private chat access or scene upload.

## Audit findings — 9 December 2026

### Implemented in PR #34

- Per-shot opt-in configuration and an editor panel for shot selection, enable/disable, margin, distance limits and smoothing.
- Declared target is resolved through the scripted camera shot path rather than editor selection when the target exists.
- Bounds-based adaptive framing uses camera FOV and viewport aspect ratio.
- Bounds are measured on a 200 ms interval; cache hits update the actor root/ancestors without recursively refreshing descendants.
- The tracking hot path now reuses per-actor matrix/vector results and shared Three.js scratch objects instead of cloning vectors/matrices on every frame. The debug/test accessor returns independent snapshots so callers cannot accidentally retain a mutable internal cache result.
- If a declared target is removed during a shot, tracking now holds the last camera pose and reports the unavailable target; when the target returns, tracking resumes with a recovery status.
- The render loop skips automatic tracking in Director Mode. Manual camera override and active manual performance recording are also guarded.
- Regression coverage was added for declared-target selection, manual override/REC guards, viewport/FOV changes, actor scale, parent transforms, empty geometry fallback and editor configuration.

### Verification evidence observed

- PR #34 is open and draft; head is `825d9e1aa2bb3190ae7c9ec487647ccbb8ff8a6a`.
- PR #34 is stacked on PR #33 and targets `work/film-sandbox-camera-execution-20261209`; do not treat it as an independently mergeable change.
- On the original audited head `825d9e1`, browser smoke, required CI, portable tests and all 12 test shards passed.
- After validation and target-fallback hardening, browser smoke passed **22/22** on head `8695aa36fc8df2b3c406893da5d3b1a633b25f5e` (run [48305989664](https://github.com/darkmatinz24-rgb/rea/actions/runs/48305989664)). This run includes the target validation and scratch-object reuse changes.
- A further test was added for a declared target disappearing and returning. Validation also found and fixed a default-distance edge case: when a custom minimum distance exceeded the default maximum, the runtime correctly clamped the maximum upward but import validation incorrectly rejected the shot. The validator now uses the same effective default. The latest 23-test browser run and final CI/format checks are pending.
- No PR review submissions or inline review threads were returned at the time of this audit.
- No physical Android/mobile-device performance run has been evidenced. CI success is not mobile-device validation.

### Follow-up risks / gaps to resolve before calling Phase 1 complete

1. **Malformed shot validation:** `validateSceneDraft` checks that `cameraShots` is a non-empty array but does not validate each shot object or its `smartTracking` values. The new editor sync routine dereferences each shot's `start` and `end`. Add schema validation and tests for null/non-object shots, invalid time ranges, and malformed tracking values so imported JSON cannot break the editor.
2. **Missing declared target:** the inherited `resolveCameraActor` path falls back to the first actor when a declared target ID is missing. That can silently re-target a different character. Define and test a safe, visible fallback/diagnostic; do not silently follow an arbitrary actor. This is in the stacked camera-execution dependency and may need a coordinated PR #33 fix.
3. **Cache allocation profile:** cache hits still allocate temporary vectors/matrices and clone/invert/multiply matrices on the render path. Review whether reusable scratch objects can reduce allocation churn without compromising transform correctness. Confirm on representative mobile hardware.
4. **Manual override integration:** current regression coverage exercises override/REC guards through debug hooks. Add an end-to-end UI interaction test for a manual camera preset override and verify tracking resumes only at the intended boundary/release.
5. **Target/geometry lifecycle:** add coverage for target removal/replacement, hierarchy/geometry changes and animated/skinned bounds while the pose changes. Confirm the 5 Hz measurement cadence remains visually acceptable.
6. **Mobile acceptance:** profile sustained tracking on a representative Android browser in portrait and landscape; record frame-time/memory evidence. This cannot be inferred from desktop CI.
7. **Final regression:** rerun browser smoke, all required CI/test shards and formatting checks on the final updated PR head.

## Acceptance criteria

- Existing scenes with no `smartTracking` property behave unchanged.
- A declared shot target remains authoritative even when another actor is selected.
- Missing target IDs never cause an unexplained switch to an arbitrary actor.
- Framing respects FOV, portrait/landscape aspect ratio, margin and configured distance limits.
- Framing follows root translation, rotation and supported scale changes; animated/skinned bounds remain sufficiently current.
- Smoothing avoids visible snapping, oscillation and camera flips.
- Director Mode, manual camera input/presets and manual performance REC remain authoritative.
- Invalid imported shot data is rejected with a useful message rather than crashing editor controls.
- No avoidable per-frame full-rig/descendant traversal or excessive allocation churn on mobile.
- Browser, CI, formatter and mobile profiling evidence is recorded.

## Current classification

| Area | Classification |
|---|---|
| Per-shot editor configuration | Implemented; validation hardening required |
| Bounds-based adaptive framing | Implemented; animation/lifecycle coverage required |
| Target authority | Missing IDs no longer silently fall back; runtime disappearance/recovery handling added; latest regression pending |
| Manual priority | Implemented in runtime guards; end-to-end UI coverage required |
| Mobile performance | 5 Hz bounds cache plus reusable scratch objects; Android device profiling outstanding |
| CI/browser checks | 22/22 browser tests passed on head `8695aa3`; latest 23-test run and CI pending |
| Phase completion | **Not complete** |

## Work sequence

1. Complete browser/CI validation of the target disappearance/recovery test and the latest formatted source.
2. Add/verify end-to-end manual camera preset override coverage, not only debug-flag coverage.
3. Test animated/skinned bounds refresh and target visibility/hierarchy changes.
4. Profile sustained tracking on Android in portrait and landscape; CI is not a substitute for device profiling.
5. Update this README and the master roadmap with final evidence. Only then classify Phase 1 as ready for review or complete.

No merge, deployment or APK build is authorized by this plan.

## Implementation update — 9 December 2026

Two targeted hardening changes have now been committed to the PR #34 implementation branch:

- `e7b6730cb9069be15339a092afdae8054f46a5b0` — validate each camera-shot record and the supported `smartTracking` configuration shape/ranges; prevent an unresolved declared target from silently falling through to another actor or the world origin; preserve the current camera pose until the target resolves.
- `dfe83870e7db90502acf8cb3ca7b9ff274dc80c8` — add regression tests for malformed shot/tracking configuration and missing declared targets.

**Latest PR head:** `dfe83870e7db90502acf8cb3ca7b9ff274dc80c8`.

**Verification currently running on this head:** Film Sandbox browser smoke and CI. The preceding head `825d9e1` had passing browser smoke, required CI, portable tests and all 12 test shards; those results do not replace validation of the new head.

**Current status:** In progress. Do not mark complete until the new workflow runs pass, the remaining cache-allocation/animated-bounds review is completed, and Android portrait/landscape profiling evidence is recorded.


## Implementation update — continued PR #34 work

Additional commits after the initial audit:

- `0f90460da380383d2d0477f8c710ffc55ed9e7db` — preserve the missing-target warning when the camera mode selector changes.
- `2357ad93fe005de51c8a4e999fe0bae0c826db90` — regression assertion for the visible missing-target diagnostic.
- `8695aa36fc8df2b3c406893da5d3b1a633b25f5e` — reuse cached matrices/vectors and shared scratch objects on the tracking hot path; preserve independent snapshots in the debug accessor.
- `8da4bd142f01471b7df86be9e3b20b495b2e802f` and `3e8c72a78bf98a10dbc32322fcdbcdb48aa96f20` — formatter corrections.
- `494c05418a2918573da39f03f371057e53893103` — report a declared target becoming unavailable during a shot and report recovery when it returns.
- `3a9c890859fa4f5ae110458bf32278da534550eb` — regression test for target disappearance/recovery.
- `b7fa9e25bd3c634ac21ac192633e2f7a5b7c6822` — remove the temporary formatter helper workflow after use.

The 22-test browser suite passed on `8695aa3`. The new target lifecycle test and final CI/format checks must pass on the latest head before this phase can advance. No physical Android profiling has been performed.


- `494c05418a2918573da39f03f371057e53893103` — target loss/recovery status handling.
- `3a9c890859fa4f5ae110458bf32278da534550eb` — target disappearance/recovery regression.
- `774fa0ea8221dbb7bd5c0741a262bf69b020dd45` — align omitted max-distance validation with runtime clamping when minDistance is greater than the default.
- `f2bc4e48347daee0b8cc7fc836b454cc95ec8143` — regression for a valid custom minDistance above the default maxDistance.

Latest head `f2bc4e48347daee0b8cc7fc836b454cc95ec8143` is awaiting browser smoke and CI/format validation.

- `d67c435160ef0e6f7f35bf3b3ef60ba1345d3d05` — add end-to-end browser coverage for the real camera preset buttons and manual REC control. The test verifies that a manual preset overrides smart tracking until the next shot boundary, then manual performance recording suppresses automatic tracking. Latest browser/CI runs are pending.
