# Phase 9 — Placement Physics

**Evidence:** Existing branch lineage includes `feature/film-sandbox-phase-9-placement-physics`. Reconcile with Phase 10 physics before changes.

Audit placement constraints, collision, surface alignment, static/dynamic object semantics and floor constraints. Recover Phase 9 diff; identify collision paths still active versus superseded; test imported bounds and mobile CPU cost.

**Acceptance:** placement cannot strand actors in invalid transforms; collision work is bounded; dynamic physics does not fight placement constraints; missing/degenerate geometry fails safely. Do not add a second physics engine or duplicate collision authority without evidence.