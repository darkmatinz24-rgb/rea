# Film Sandbox — Master Roadmap

**Repository:** darkmatinz24-rgb/rea · **Application:** film-sandbox/ · **Consolidated:** 9 December 2026

## Governance
Treat every external proposal as a proposal, not an implementation instruction. Audit source and deployed sandbox first; classify each item implemented, partially implemented, missing, superseded, or risky/inefficient. Preserve existing scene compatibility. Manual directing has priority. REC video is stage-canvas-only while operator controls remain visible/usable. No private chat access, hidden AI, or scene/asset upload is implied. These planning branches authorize no merge, deployment, or APK build.

## Verified baseline and PR status
- Production baseline for camera work: `f1fa7ded1567faf877596c56504e959f066b95e3` (`baseline/film-sandbox-production-20261209`).
- PR #32 is merged at this baseline: Manual Performance mode records time-sampled actor transforms, rig-bone rotations, prop transforms and camera position/orientation/FOV. Directing UI stays usable; video captures the Three.js stage canvas only. JSON/timeline playback remains separate.
- PR #33 is open, draft and unmerged: scripted camera-shot execution against declared targets, timeline evaluation/seeking, trackless Free Orbit and shot-transition preset application.
- PR #34 is open, draft and unmerged, stacked on PR #33. Latest audited head: `dfe83870e7db90502acf8cb3ca7b9ff274dc80c8` (two hardening commits after `825d9e1`). The preceding head passed browser smoke, required CI, portable tests and all 12 test shards. New browser smoke and CI runs are in progress for the latest head. Phase 1 remains **In progress**: malformed camera-shot validation, missing-target fallback inherited from PR #33, cache allocation review, end-to-end manual override coverage and Android device profiling remain outstanding. See the [SVT Phase 1 audit README](https://github.com/darkmatinz24-rgb/rea/blob/docs/film-sandbox-tracking-phase-1-adaptive-framing/film-sandbox/roadmap/tracking/README.md).
- The current Smart Visual Tracking specification is on PR #34 at `film-sandbox/SMART-VISUAL-TRACKING-ROADMAP.md`.

## Full roadmap
| Phase | Workstream | Evidence/status |
|---|---|---|
| 1 | Initial Three.js sandbox foundation | PR #1 merged historically; audit regressions. |
| 2 | Mobile Workflow Studio | Existing Stage/World/Actors/Camera/Physics/Director workflows; audit current behavior. |
| 3 | Historical scope reconstruction | Exact scope not recovered. Do not invent. |
| 4 | World building | Existing phase branch and documented capabilities; verify merged source. |
| 5 | Cinematography | Existing phase branch; audit camera modes/presets/lens/shake. |
| 6 | Chaos / multitrack | Existing phase branch; recover exact track contract before extending. |
| 7 | Director placement | Existing phase branch; audit placement and selection semantics. |
| 8 | Cinematic staging | Existing phase branch; recover exact scope and test authored staging. |
| 9 | Placement physics | Existing phase branch; reconcile with Phase 10 physics. |
| 10 | Physics foundation/simulation | Phase 10 and 10A/10B/10C lineage; verify current merged state. |
| 10R | REC reliability + universal scene-direction recording | PR #32 is the manual-performance foundation; lifecycle hardening and complete editable take workflow remain separate audit items. |
| 11A | Hyper-realism VFX | Proposed; profile mobile rendering and avoid duplicating existing effects. |
| 11B | Smart/Fast-Shot Director | Proposed: Ghost Mode, contextual actions, macros, linked reaction/proximity triggers. |
| 11C | Live performance + visual NLE timeline | Proposed: structured editable takes, timeline editing and deterministic replay. |
| 12 | Motion capture + animation cleanup | Proposed; feasibility, rig compatibility and mobile budget required. |
| 13 | Final production pipeline | Proposed; define export/recovery deliverables after upstream stabilization. |

## Smart Visual Tracking — six dedicated stages
1. Adaptive single-subject framing (PR #34; verification in progress).
2. Facial and rig-anchor tracking (head/face/eyes/selected supported bone).
3. Speaker and reaction tracking (explicit authored actor/timeline cues).
4. Multi-subject tracking (declared group bounds and compositions).
5. Object and action tracking (explicit props and authored action cues).
6. Predictive motion tracking (bounded velocity history, lead room and safe fallback).

Tracking must use one camera-transform authority: target resolver, cached bounds/anchor provider, composition solver, bounded motion estimator, transition manager, priority/override manager and diagnostics. Introduce shared services incrementally; no premature framework rewrite. Manual director/manual performance has priority over authored camera overrides, then enabled tracking, then existing camera behavior. Test exact precedence per phase.

## REC contract
Keep Video Take and editable Direction Take distinct. Operator controls stay visible/usable; video contains only rendered 3D stage and intended scene audio. Direction data captures supported manual actor/rig/prop/camera changes, is editable and replays deterministically. JSON/timeline playback remains available. Audit duplicate starts/stops, cancellation, teardown, codec fallback, post-processing, mobile memory, preview leakage and export integrity.

## Cross-phase gates
Backward-compatible saved scenes; deterministic playback/pause/seek; safe missing-target/rig/asset fallbacks; no per-frame scene/rig-wide scans; portrait and landscape coverage; mobile performance evidence; browser, CI, formatter and export tests pass. A phase is not complete until evidence is recorded.

## Branch policy
Phase planning branches start from the production baseline. The six tracking planning branches start from PR #34's latest recorded head. These are documentation-only branches; they do not alter app code or replace existing work branches/PRs. Implementation should be sequential from reviewed predecessors. No merge or deployment without separate approval.

## Phase plans
- PHASE-01-FOUNDATION.md
- PHASE-02-WORKFLOW-STUDIO.md
- PHASE-03-SCOPE-UNVERIFIED.md
- PHASE-04-WORLD-BUILDING.md
- PHASE-05-CINEMATOGRAPHY.md
- PHASE-06-MULTITRACK.md
- PHASE-07-DIRECTOR-PLACEMENT.md
- PHASE-08-CINEMATIC-STAGING.md
- PHASE-09-PLACEMENT-PHYSICS.md
- PHASE-10-PHYSICS.md
- PHASE-10R-REC.md
- PHASE-11A-VFX.md
- PHASE-11B-SMART-DIRECTOR.md
- PHASE-11C-PERFORMANCE-TIMELINE.md
- PHASE-12-MOCAP.md
- PHASE-13-PRODUCTION.md
- SMART-VISUAL-TRACKING.md

## Direct branch plans
Each link opens the planning README committed on its dedicated documentation branch:

### Main roadmap phases
- [Phase 1 — Foundation](https://github.com/darkmatinz24-rgb/rea/blob/docs/film-sandbox-phase-01-foundation/film-sandbox/roadmap/README.md)
- [Phase 2 — Workflow Studio](https://github.com/darkmatinz24-rgb/rea/blob/docs/film-sandbox-phase-02-workflow-studio/film-sandbox/roadmap/README.md)
- [Phase 3 — Scope unverified](https://github.com/darkmatinz24-rgb/rea/blob/docs/film-sandbox-phase-03-scope-unverified/film-sandbox/roadmap/README.md)
- [Phase 4 — World building](https://github.com/darkmatinz24-rgb/rea/blob/docs/film-sandbox-phase-04-world-building/film-sandbox/roadmap/README.md)
- [Phase 5 — Cinematography](https://github.com/darkmatinz24-rgb/rea/blob/docs/film-sandbox-phase-05-cinematography/film-sandbox/roadmap/README.md)
- [Phase 6 — Multitrack](https://github.com/darkmatinz24-rgb/rea/blob/docs/film-sandbox-phase-06-multitrack/film-sandbox/roadmap/README.md)
- [Phase 7 — Director placement](https://github.com/darkmatinz24-rgb/rea/blob/docs/film-sandbox-phase-07-director-placement/film-sandbox/roadmap/README.md)
- [Phase 8 — Cinematic staging](https://github.com/darkmatinz24-rgb/rea/blob/docs/film-sandbox-phase-08-cinematic-staging/film-sandbox/roadmap/README.md)
- [Phase 9 — Placement physics](https://github.com/darkmatinz24-rgb/rea/blob/docs/film-sandbox-phase-09-placement-physics/film-sandbox/roadmap/README.md)
- [Phase 10 — Physics](https://github.com/darkmatinz24-rgb/rea/blob/docs/film-sandbox-phase-10-physics/film-sandbox/roadmap/README.md)
- [Phase 10R — REC](https://github.com/darkmatinz24-rgb/rea/blob/docs/film-sandbox-phase-10r-rec/film-sandbox/roadmap/README.md)
- [Phase 11A — VFX](https://github.com/darkmatinz24-rgb/rea/blob/docs/film-sandbox-phase-11a-vfx/film-sandbox/roadmap/README.md)
- [Phase 11B — Smart Director](https://github.com/darkmatinz24-rgb/rea/blob/docs/film-sandbox-phase-11b-smart-director/film-sandbox/roadmap/README.md)
- [Phase 11C — Performance timeline](https://github.com/darkmatinz24-rgb/rea/blob/docs/film-sandbox-phase-11c-performance-timeline/film-sandbox/roadmap/README.md)
- [Phase 12 — Motion capture](https://github.com/darkmatinz24-rgb/rea/blob/docs/film-sandbox-phase-12-mocap/film-sandbox/roadmap/README.md)
- [Phase 13 — Production](https://github.com/darkmatinz24-rgb/rea/blob/docs/film-sandbox-phase-13-production/film-sandbox/roadmap/README.md)

### Smart Visual Tracking subphases
- [SVT-1 — Adaptive framing](https://github.com/darkmatinz24-rgb/rea/blob/docs/film-sandbox-tracking-phase-1-adaptive-framing/film-sandbox/roadmap/tracking/README.md)
- [SVT-2 — Facial/rig anchors](https://github.com/darkmatinz24-rgb/rea/blob/docs/film-sandbox-tracking-phase-2-facial-anchors/film-sandbox/roadmap/tracking/README.md)
- [SVT-3 — Speaker/reaction](https://github.com/darkmatinz24-rgb/rea/blob/docs/film-sandbox-tracking-phase-3-speaker-reaction/film-sandbox/roadmap/tracking/README.md)
- [SVT-4 — Multi-subject](https://github.com/darkmatinz24-rgb/rea/blob/docs/film-sandbox-tracking-phase-4-multi-subject/film-sandbox/roadmap/tracking/README.md)
- [SVT-5 — Object/action](https://github.com/darkmatinz24-rgb/rea/blob/docs/film-sandbox-tracking-phase-5-object-action/film-sandbox/roadmap/tracking/README.md)
- [SVT-6 — Predictive motion](https://github.com/darkmatinz24-rgb/rea/blob/docs/film-sandbox-tracking-phase-6-predictive-motion/film-sandbox/roadmap/tracking/README.md)


## Living roadmap and implementation updates

This master README and each dedicated phase README are living project records, not one-time planning notes.

Whenever work begins on a phase or subphase:
1. Read its existing README and reconcile it with the original discussion and current repository implementation.
2. Before implementation, update that phase README with the verified starting state, audit findings, scope, dependencies, risks, acceptance criteria and the specific work being undertaken.
3. During implementation, keep the README current as decisions change, work is completed, tests run, regressions are found and follow-up work is identified.
4. Record evidence-based status only: **Not started**, **Planning**, **Auditing**, **In progress**, **Blocked**, **Ready for review**, or **Complete**. Do not mark work complete without test/verification evidence.
5. Update this master README with the phase status, latest verified outcome, relevant branch/PR links and any dependency or sequencing change.
6. Preserve the original agreed scope. Any proposed scope change must be identified as a proposal and reconciled before implementation.

Documentation updates belong on the relevant documentation/working branch. Do not push implementation changes to production, merge a PR, deploy, or build an APK without the user's separate explicit approval. A README update does not itself authorize any of those actions.

### Work-in-progress tracking

At the start of each work session, identify the exact phase/subphase being continued and its current branch/PR. Do not silently switch to another roadmap. If the user refers to a particular chat section, map that discussion to its existing phase README and work only within that scope unless the user expands it.


## Current work session — PR #34 / Smart Visual Tracking Phase 1

**Status:** In progress — latest regression/CI validation pending · **PR:** [#34](https://github.com/darkmatinz24-rgb/rea/pull/34) · **Head:** `b7fa9e25bd3c634ac21ac192633e2f7a5b7c6822`.

Verified on the audited head:
- Browser smoke passed 22/22 on head `8695aa36fc8df2b3c406893da5d3b1a633b25f5e`.
- The latest added target-removal/recovery regression and CI/format checks are pending on the current head.
- No PR review submissions or inline review threads were present at audit time.

Remaining before Phase 1 can be considered complete:
- Add end-to-end manual preset override coverage and test animated/skinned bounds refresh.
- Complete the latest browser regression and CI/format checks.
- Profile tracking on Android in portrait and landscape.

PR #34 remains a draft and is not authorized for merge. No deployment or APK build is authorized.


Latest PR #34 implementation commits:
- `e7b6730cb9069be15339a092afdae8054f46a5b0`: camera-shot/tracking configuration validation and safe missing-target handling.
- `dfe83870e7db90502acf8cb3ca7b9ff274dc80c8`: regression tests for malformed configuration and unresolved declared targets.

The latest-head browser smoke and CI workflows are currently running. Previous-head passing checks are recorded in the Phase 1 README; they are not treated as final evidence for the latest commits.


Latest PR #34 implementation head: `d67c435160ef0e6f7f35bf3b3ef60ba1345d3d05`. Work completed since the initial audit includes imported-shot validation, safe missing-target behavior, visible target-loss/recovery diagnostics, reusable tracking scratch objects and additional regression tests. Browser smoke passed 22/22 on the earlier head `8695aa3`; the newest target lifecycle test and latest CI checks remain pending. The Phase 1 README contains the full commit-by-commit log and acceptance status.


Additional PR #34 hardening on `f2bc4e48347daee0b8cc7fc836b454cc95ec8143`: tracking now reports target disappearance/recovery, and imported-shot validation now matches runtime defaults when a configured minimum camera distance exceeds the default maximum. Regression coverage for both is included; final browser and CI/format validation is pending.


PR #34 now also has an end-to-end browser test for manual camera preset priority and manual REC priority. The test exercises the actual UI controls; latest browser and CI validation is pending on `d67c435160ef0e6f7f35bf3b3ef60ba1345d3d05`.
