# Phase 3 — Speaker and Reaction Tracking Design

**Status:** The cue schema and deterministic resolver were merged via PR #37 (`106ec07943e811419fef54bd67930c682a47ce1d`). The consolidated Phase 3 completion branch combines camera coverage integration, timeline-derived transitions and override arbitration, Scenes-panel authoring controls, and integrated regression coverage in one delivery.

**Baseline:** Current `main` includes Phase 1 (PR #34) and Phase 2 (PR #35), with Phase 2 merge commit `a2ccb83ca9d952c8b2f26eb1f9109eab8a1309f0`. The reconciliation branch is based on that merged baseline.

**Isolation rule:** The cue schema and resolver do not import or depend on the Phase 2 rig-anchor API. Phase 2 anchors are available in the baseline but remain an optional later camera-coverage enhancement; Phase 3 must continue to work without them.

## 1. Source audit — inherited timeline and camera primitives

Inspected `film-sandbox/src/main.js` on the merged Phase 1 + Phase 2 `main` baseline:

- Scene scripts already contain a time-ordered `events[]` collection. Current validation requires a non-negative `time` and string `type`, and performs additional validation for camera-mode, prop-animation, and unified asset-animation events.
- `dispatchSceneEvent()` handles one-shot effects and commands including `lightFlash`, `sfx`, `cameraShake`, `cameraMode`, `cameraFOV`, `vfx`, and actor animation/action events.
- `triggerActorAction()` currently resolves `actorId || actor || selected`. That editor-selection fallback is unsuitable for authored dialogue identity and must not be reused by speaker/reaction cues.
- `scriptedCamera(t)` resolves the active camera-shot interval. `resolveCameraActor()` can also fall back to the editor-selected actor when no target is declared. Phase 3 authored cues must instead require explicit actor IDs and fail safely; they must never inherit selection as a speaker/listener.
- `applyCamera()` applies a preset against an actor target. `updateCamera()` changes the active preset/target when the camera-shot key changes. The audited path does not yet provide a dialogue-aware coverage planner or a dedicated cue-transition contract.
- `fireEvents(from, to)` dispatches events crossed during forward playback and tracks fired event indices. Timeline scrubbing clears/rebuilds the fired set for events at or before the playhead; restart clears it. This is appropriate for one-shot effects but is not, by itself, a sufficient source of truth for a currently active dialogue cue during arbitrary seeking.
- Manual performance recording/playback is a separate path and must remain higher priority than automatic dialogue coverage.

This audit found useful event/timeline primitives, but no existing semantic speaker identity, listener/reaction cue model, dialogue coverage state, or deterministic dialogue-shot resolver.

## 2. Proposed Phase 3 model

### Authored cue data

Prefer a dedicated, validated dialogue cue track (or a clearly namespaced cue type with equivalent interval semantics) rather than overloading one-shot effects. Each cue should contain:

- Stable cue ID.
- Explicit `start` and `end` (or start plus validated duration).
- Required `speakerActorId`.
- Optional explicit `listenerActorId` for reaction coverage.
- Coverage intent: `speaker`, `reaction`, `twoShot`, or `overShoulder`.
- Optional explicit camera-side/over-shoulder subject where needed.
- Bounded transition-in/out durations and an explicit priority for intentional overlaps.

Do not infer who is speaking from audio, microphone input, lip motion, chat, or AI. The script/timeline author supplies the speaker and listener identities.

### Deterministic cue resolver

Resolve the active cue as a pure function of the current timeline time and authored cue data. Define deterministic overlap rules (priority, then start time, then stable cue ID) and explicit gap behavior. Seeking backward/forward, pause/resume, restart, and repeated playback must produce the same camera intent at the same timestamp. Do not depend on whether a one-shot event happened to fire earlier in the session.

Missing, deleted, hidden, or invalid actor IDs must produce a diagnostic and a configured safe fallback/hold; never silently substitute the selected actor or another cast member.

### Coverage intent and camera ownership

The cue resolver emits a declarative shot intent (target actor(s), coverage type, anchor preference, and transition parameters). It does not mutate camera transforms. A single camera-director/composition path remains the only authority for camera position, orientation, FOV, and orbit target.

The current cue schema and resolver do not call rig-anchor APIs. A later coverage adapter may optionally consume the merged Phase 2 head/face/eye anchors through an explicit stable contract, but the cue layer must remain functional without them.

### Priority and overrides

Preserve the established order: active manual director operation/manual performance take; explicit authored camera shot/override; enabled automatic coverage intent; existing tracking/free-orbit behavior. Define how a director override is released and how the current cue is resumed without a snap. Do not let camera-mode events and dialogue cues independently compete to write camera state.

## 3. Implementation slices

1. **Cue schema and validation — implemented:** optional `dialogueCues[]` scene field; stable unique IDs; strict numeric timestamps/priorities/transitions; explicit non-empty string speaker/listener actor references; coverage enum; default fades scale down for short cues, while explicitly authored transition windows cannot exceed the cue interval. Existing scenes without the field remain valid.
2. **Pure cue resolver — implemented:** resolves directly from timeline time; gaps return `null`; interval end is exclusive; overlaps use priority descending, then latest start descending, then a locale-independent code-point cue-ID comparison. It does not depend on event-fire history or editor selection.
3. **Coverage intent adapter:** the active implementation maps speaker close-up, listener reaction, two-shot, and over-the-shoulder cues to declarative camera goals. Phase 2 anchors are optional; actor bounds are the fallback.
4. **Transition and override integration:** the active implementation derives cue transition progress from timeline time and calculates the actual winner-handoff boundary for overlapping cues, so a lower-priority cue does not skip its fade when it becomes active after a higher-priority cue ends. Camera transforms stay under the existing tracking-camera path. Manual director input, camera preset overrides, free-look, and manual performance REC/playback retain priority.
5. **Authoring UI:** the active implementation adds local add/update/remove controls for cue identity, timing, speaker/listener, coverage, anchor, priority, and transitions.
6. **Regression and device validation:** integrated Playwright coverage is being added for authoring and runtime priority; full CI/browser/formatter validation remains pending on the final branch head.

## 4. Acceptance criteria

- A scripted exchange alternates speaker close-ups and listener reactions from explicit actor IDs.
- Two-shot and over-the-shoulder cues use explicitly declared subjects and never infer them from editor selection.
- Same timeline timestamp always resolves to the same cue and camera intent after cold start, seek, restart, pause/resume, and replay.
- Overlap, gaps, cue boundaries, missing actors, deleted actors, and invalid references have documented deterministic behavior.
- Cue transitions are continuous and do not fight with camera-mode events or the camera controller.
- Manual camera operation, Director Mode, manual performance recording/playback, and REC scene-only capture remain authoritative.
- Existing scenes without dialogue cues retain their previous behavior.
- No microphone, speech recognition, private chat access, AI inference, cloud processing, or scene-data upload is introduced.
- Performance is bounded on mobile; cue resolution does not scan the full scene hierarchy every frame.

## 5. Explicit non-goals

- Automatic speech recognition or audio-based speaker detection.
- Emotion, identity, or intent inference.
- Reading private messages or conversation history.
- Generating dialogue, facial animation, or character performances.
- Replacing the existing camera system with multiple competing camera controllers.

## 6. Phase 2 isolation gate

The reconciliation branch starts from current `main`, which includes the separately merged Phase 2 implementation. The cue schema and resolver remain independent of rig-anchor APIs and do not import or call them. Any later anchor integration must use an explicit adapter with separate regression coverage, and Phase 3 must remain functional when anchor data is unavailable.

## 7. First implementation slice

- Added `film-sandbox/src/dialogue-cues.js` with `validateDialogueCues()` and `resolveDialogueCue()`.
- Integrated optional `dialogueCues[]` validation into `validateSceneDraft()`; actor IDs must exist in the scene. The field remains optional so existing scene JSON stays backward-compatible.
- Exposed the pure resolver through the existing test/debug surface; no camera transform is changed by this slice.
- Added unit-style Playwright assertions for interval boundaries, deterministic overlap ordering, gaps, duplicate IDs, missing speaker/listener actors, out-of-range intervals, transition bounds, and priority bounds.
- Added browser smoke coverage proving scene validation accepts valid cues and rejects undeclared actor IDs.
- Review corrections reject coercible non-numeric values and empty/malformed listener IDs; short cues receive proportionally shorter default fades, explicit fades cannot exceed the cue interval, and overlap tie-breaking does not depend on runtime locale.
- The final reconciled head `21186f23dcac16dbb74516e63bd009c0039d9bfd` passed current-head CI and browser smoke. CI included source tests, static architecture checks, typed lint, package build, and all 12 test-shard jobs. The dedicated formatter workflows and CodeQL were skipped by change classification, not failed.
