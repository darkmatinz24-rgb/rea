# Phase 11C — Live Performance and Visual NLE Timeline

**Status:** Planned. PR #32 is a capture foundation, not a complete visual NLE.

## Intended workflow
Live manual directing → structured editable Direction Take → visual timeline review/edit → deterministic replay and clean stage-only render.

## Candidate capabilities
Time ruler/playhead/zoom/scrub; tracks for supported actor transforms, rig/pose, props and camera; select/trim/move/duplicate/delete; channel-appropriate interpolation; useful mute/solo/lock/conflict diagnostics; undo/redo; phone-usable layout.

## Acceptance
Original take is preserved; edits are non-destructive/recoverable; playback/pause/seek are deterministic; track conflicts have explicit rules; video remains stage-only; large takes do not freeze mobile devices.

Dependencies: stable Direction Take schema, deterministic evaluation, REC reliability and shared actor/prop/camera identity.