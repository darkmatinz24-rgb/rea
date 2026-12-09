# Phase 10 — Physics Foundation and Simulation

**Evidence to verify:** Phase 10 branches exist. PR #27 (Phase 10A.8 unified character/prop animation timeline), PR #29 (Phase 10B simulation synchronization) and PR #30 (Phase 10C viewport IK gizmo) are recorded merged. PR #31 remains open; do not treat as merged. Phase 10A.5/10A.6 branches exist; inspect lineage.

## Plan
Verify Rapier lifecycle/fixed-step/time scale; slow-motion and speed ramps; animated skinned-character bounds; animation tracks and seek semantics; viewport IK gizmo, pose offsets and root transforms. Audit PR #31 separately. Identify duplicated physics/collision and legacy event paths before consolidation.

## Acceptance
Physics, locomotion and animation share a clock; seek/slow motion remain consistent; bounds update without full-rig per-frame scans; IK persists; legacy scenes/events remain compatible; browser, CI and formatter checks pass.