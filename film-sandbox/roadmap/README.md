# Phase 4 — World Building

**Evidence:** Existing branch lineage includes `feature/film-sandbox-phase-4-world-building`; current README documents world-building capabilities. Branch existence alone does not prove merge/completion.

## Audit scope
GLB prop import; primitive crates/barrels/walls; prop-to-bone attachment; ground materials/background plates; surface-aware character placement; local asset persistence and removal tombstones.

## Plan
Diff historical branch/PR against production baseline. Verify GLB validation, asset size/quota failures, attachment lifecycle, actor/prop deletion, surface alignment/facing and touch hit-testing.

## Acceptance
Invalid GLBs cannot corrupt scene; no orphan nodes; attachments/placements survive reload as documented; placement works on supported surfaces; storage errors recover safely. No cloud sync, marketplace or procedural generation is implied.