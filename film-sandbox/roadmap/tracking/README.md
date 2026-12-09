# Smart Visual Tracking — Phase 5: Object and Action Tracking

**Status:** Design only. Depends on generalized target descriptors, bounds provider, authored cue/event contract and transition manager.

Explicit prop/object targets; track independently or relative to actor; authored pickup/handoff/drop/throw/impact cues; actor↔prop target switches via stable IDs; support attached/detached props, physics motion, deletion and temporary occlusion; fallback to owner/configured alternate target.

**Exclusions:** no general-purpose pixel computer vision, unscripted action understanding, unbounded physics prediction or per-frame scene-wide searches.

**Acceptance:** props tracked through supported motion; handoffs preserve identity where possible; deleted targets trigger safe fallback; transitions deterministic; no full-scene scan each frame.