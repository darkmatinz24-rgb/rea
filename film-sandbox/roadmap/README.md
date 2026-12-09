# Phase 5 — Cinematography

**Evidence:** Branch lineage includes `feature/film-sandbox-hotfix3-phase5-cinematography`. Recover full original PR scope before expanding.

## Audit scope
Camera presets (wide/medium/close/low/dutch), Free Orbit, Chase, Side Tracking, Look-At, FOV/lens, shake and touch orbit. Scripted camera execution is separately tracked by PR #33.

## Acceptance
Presets are reproducible; Free Orbit remains intentionally trackless; manual camera stays authoritative; shot transitions do not snap/reset each tick; timeline seek restores shot state; scenes without new metadata preserve behavior. Do not conflate this phase with Smart Visual Tracking or automatic shot selection.