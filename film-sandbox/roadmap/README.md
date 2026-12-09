# Phase 1 — Initial Three.js Sandbox Foundation

**Status:** PR #1 is recorded as merged historically. This is an audit/maintenance plan, not a claim of current regression-free behavior.

## Historical scope
Phone-first Three.js sandbox; scripted short scene with animated character clones, actor transforms and camera cuts; director playback/selection/animation/camera controls; Web Audio cue and light flash; WebM capture with codec fallback; local IndexedDB take library with preview/download/share/delete/ZIP export; Pages workflow scoped to film-sandbox/.

## Audit
Compare current production baseline with the original feature set. Verify startup/rendering, animation and camera cuts; touch controls; codec/audio fallback; take CRUD/export; IndexedDB quota/error handling; Pages workflow scope.

## Acceptance
No mobile startup errors; deterministic playback/cuts; playable stage-only recording with expected audio; recoverable storage/export errors; no regression to later workflows. Require fresh browser smoke and recording/export evidence.