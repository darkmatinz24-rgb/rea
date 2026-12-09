# Phase 3 — Speaker and Reaction Tracking Design

**Status:** Phase 3 implementation has started on an isolated branch. The first slice adds authored dialogue-cue validation and a pure deterministic timeline resolver; camera integration and authoring UI remain outstanding.

**Baseline:** `main` at `581118a2a5041e58f6ab45350d032397f74af1e0` (Phase 1 / PR #34 merge).

**Isolation rule:** This design is based on the merged Phase 1 baseline only. It does not import, copy, cherry-pick, or depend on code from PR #35. The Phase 3 cue schema and resolver work without Phase 2 anchors. Any later rig-anchor adapter is optional and must wait until PR #35 is independently validated, reviewed, and merged.

## 1. Source audit — what exists on the Phase 1 baseline

Inspected `film-sandbox/src/main.js` on `main`:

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

Phase 3 should first use only stable Phase 1 target/framing behavior. Head/face/eye anchor preferences may be integrated later through a validated Phase 2 public contract; do not import PR #35 implementation files or couple Phase 3 to its current branch shape.

### Priority and overrides

Preserve the established order: active manual director operation/manual performance take; explicit authored camera shot/override; enabled automatic coverage intent; existing tracking/free-orbit behavior. Define how a director override is released and how the current cue is resumed without a snap. Do not let camera-mode events and dialogue cues independently compete to write camera state.

## 3. Implementation slices

1. **Cue schema and validation — implemented:** optional `dialogueCues[]` scene field; stable unique IDs; strict numeric timestamps/priorities/transitions; explicit non-empty string speaker/listener actor references; coverage enum; default fades scale down for short cues, while explicitly authored transition windows cannot exceed the cue interval. Existing scenes without the field remain valid.
2. **Pure cue resolver — implemented:** resolves directly from timeline time; gaps return `null`; interval end is exclusive; overlaps use priority descending, then latest start descending, then a locale-independent code-point cue-ID comparison. It does not depend on event-fire history or editor selection.
3. **Coverage intent adapter:** translate cue to a declarative camera goal using Phase 1 target/framing only; no direct camera writes.
4. **Transition and override integration:** blend cue changes through one camera authority; manual director and manual REC take precedence.
5. **Authoring UI:** add/edit speaker, listener, coverage, timing, and transition settings without requiring hand-edited JSON for normal use.
6. **Regression and device validation:** browser tests plus mobile performance and recording-boundary checks.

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

Phase 3 work is based on the Phase 1 merge commit only. No PR #35 source files or commits are imported. The cue schema and resolver are intentionally independent of rig anchors. Phase 2 head/face/eye integration remains blocked until PR #35 independently passes validation and review; if it fails or requires rework, Phase 3 continues without it. Any later Phase 2 integration must be an explicit, separately reviewed adapter, and Phase 3 must remain functional without it.

## 7. First implementation slice

- Added `film-sandbox/src/dialogue-cues.js` with `validateDialogueCues()` and `resolveDialogueCue()`.
- Integrated optional `dialogueCues[]` validation into `validateSceneDraft()`; actor IDs must exist in the scene. The field remains optional so existing scene JSON stays backward-compatible.
- Exposed the pure resolver through the existing test/debug surface; no camera transform is changed by this slice.
- Added unit-style Playwright assertions for interval boundaries, deterministic overlap ordering, gaps, duplicate IDs, missing speaker/listener actors, out-of-range intervals, transition bounds, and priority bounds.
- Added browser smoke coverage proving scene validation accepts valid cues and rejects undeclared actor IDs.
- Review corrections reject coercible non-numeric values and empty/malformed listener IDs; short cues receive proportionally shorter default fades, explicit fades cannot exceed the cue interval, and overlap tie-breaking does not depend on runtime locale.
- The strict-validation correction head passed formatter, browser smoke, and CI. The subsequent short-cue/default-fade refinement requires its own fresh checks before the slice is considered fully validated.
