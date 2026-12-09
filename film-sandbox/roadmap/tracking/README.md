# Smart Visual Tracking — Phase 3: Speaker and Reaction Tracking

**Status:** Design only. Depends on target resolver, Phase 1 composition, Phase 2 anchors where available, and explicit dialogue/event source.

Scripts/timeline events identify speaker actor ID; authored listener/reaction cues specify actor ID and timing. Shot intents include speaker close-up, listener reaction, two-shot and over-the-shoulder. Transitions are configurable; director overrides and deterministic fallback are required.

**Privacy:** first implementation consumes authored scene/timeline events only. No microphone, speech recognition, private chat or AI inference. Any later audio-driven detection needs separate opt-in/privacy/consent review.

**Acceptance:** dialogue sequence replays identically after seeking; missing IDs never silently select editor actor; transitions use shared camera authority; manual operation and REC remain authoritative.