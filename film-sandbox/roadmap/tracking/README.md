# Smart Visual Tracking — Phase 1: Adaptive Single-Subject Framing

**Status:** Auditing / follow-up required. Implementation exists in draft PR #34; not approved for merge.  
**Implementation branch:** `work/film-sandbox-smart-visual-tracking-20261209`  
**PR:** [#34 — opt-in smart visual tracking](https://github.com/darkmatinz24-rgb/rea/pull/34)  
**Current audited head:** `825d9e1aa2bb3190ae7c9ec487647ccbb8ff8a6a`  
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
- The render loop skips automatic tracking in Director Mode. Manual camera override and active manual performance recording are also guarded.
- Regression coverage was added for declared-target selection, manual override/REC guards, viewport/FOV changes, actor scale, parent transforms, empty geometry fallback and editor configuration.

### Verification evidence observed

- PR #34 is open and draft; head is `825d9e1aa2bb3190ae7c9ec487647ccbb8ff8a6a`.
- PR #34 is stacked on PR #33 and targets `work/film-sandbox-camera-execution-20261209`; do not treat it as an independently mergeable change.
- Browser smoke workflow completed successfully: [run 48291512551](https://github.com/darkmatinz24-rgb/rea/actions/runs/48291512551).
- Required CI and portable tests passed. The 12/12 test shards completed successfully in workflow run [48291513087](https://github.com/darkmatinz24-rgb/rea/actions/runs/48291513087).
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
| Target authority | Partially implemented; missing-target fallback risk inherited from PR #33 |
| Manual priority | Implemented in runtime guards; end-to-end UI coverage required |
| Mobile performance | Partially addressed by 5 Hz cache; device profiling outstanding |
| CI/browser checks | Passed on audited head |
| Phase completion | **Not complete** |

## Work sequence

1. Resolve the shot-schema validation and missing-target fallback behaviour, coordinating with PR #33 where necessary.
2. Add the missing regression tests without duplicating existing tests.
3. Review/reduce cache-path allocations and test animated/skinned bounds and target lifecycle.
4. Run end-to-end browser tests and profile on Android in portrait and landscape.
5. Update this README and the master roadmap with final evidence. Only then classify Phase 1 as ready for review or complete.

No merge, deployment or APK build is authorized by this plan.

## Implementation update — 9 December 2026

Two targeted hardening changes have now been committed to the PR #34 implementation branch:

- `e7b6730cb9069be15339a092afdae8054f46a5b0` — validate each camera-shot record and the supported `smartTracking` configuration shape/ranges; prevent an unresolved declared target from silently falling through to another actor or the world origin; preserve the current camera pose until the target resolves.
- `dfe83870e7db90502acf8cb3ca7b9ff274dc80c8` — add regression tests for malformed shot/tracking configuration and missing declared targets.

**Latest PR head:** `dfe83870e7db90502acf8cb3ca7b9ff274dc80c8`.

**Verification currently running on this head:** Film Sandbox browser smoke and CI. The preceding head `825d9e1` had passing browser smoke, required CI, portable tests and all 12 test shards; those results do not replace validation of the new head.

**Current status:** In progress. Do not mark complete until the new workflow runs pass, the remaining cache-allocation/animated-bounds review is completed, and Android portrait/landscape profiling evidence is recorded.
