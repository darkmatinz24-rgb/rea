# Smart Visual Tracking — Phase 4: Multi-Subject Tracking

**Status:** Design only. Depends on shared bounds provider/composition solver and stable Phase 1; Phase 2 anchors recommended but not mandatory.

Explicitly select multiple actors; compute combined bounds; keep required subjects in safe frame; support two-shots/group shots/priority subjects; configure spacing/margin/max distance; handle entry/exit and missing subjects; report when all constraints cannot fit.

**Acceptance:** subjects remain framed in supported layouts; distance changes smoothly; one missing actor does not invalidate group; no unbounded zoom-out; tests cover two-/multi-person movement, missing targets and narrow mobile viewports.