# Smart Visual Tracking — Phase 1: Adaptive Single-Subject Framing

**Status:** In progress in draft PR #34; follow-up verification remains. Latest recorded head: `825d9e1aa2bb3190ae7c9ec487647ccbb8ff8a6a`.

Opt-in per camera shot. Use the declared actor target (never infer/switch subject), cached world bounds with throttled 5 Hz refresh, active FOV/viewport aspect, framing margin, min/max distance and smoothing. Manual camera presets and manual performance REC take priority. Director Mode stays manual; tracking runs in Simulation Mode with an active tracking camera mode. Local Three.js only.

**Remaining:** avoid full descendant hierarchy traversal every tracking frame; add explicit tests for declared target vs editor selection, manual camera/REC priority, viewport/FOV adaptation and safe fallback; rerun browser, CI and formatter on final PR head.

**Acceptance:** backward compatibility; target authority; responsive smooth framing; safe empty/missing geometry; manual/REC priority; editor controls; all required checks pass.