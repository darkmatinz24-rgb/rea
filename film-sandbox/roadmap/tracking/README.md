# Smart Visual Tracking — Phase 6: Predictive Motion Tracking

**Status:** Design only. Depends on stable target identity, bounded motion history and reliable camera transitions.

Estimate velocity from timestamped transforms; use short configurable prediction horizon; bias framing for lead room; support authored anticipation cues; clamp prediction for acceleration, turns, stale samples, teleports and timeline seeks; expose per-shot strength/lead-room; fall back when confidence is low.

**Acceptance:** restrained lead for predictable movement; no runaway camera on sudden changes; seek/teleport resets history; per-shot disable preserves base tracking; stability/performance measured on representative mobile hardware.