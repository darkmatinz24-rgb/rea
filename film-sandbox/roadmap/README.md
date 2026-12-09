# Phase 10R — REC Reliability and Universal Scene-Direction Recording

**Status:** PR #32 is merged and provides the Manual Performance foundation. This does not prove all REC reliability work is complete.

## Two independent outputs
**Video Take:** stage canvas and intended scene audio only. Operator controls stay visible/usable but no HTML controls, panels, menus, buttons, sliders or stop indicators enter the video.

**Direction Take:** editable time-sampled scene data. PR #32 records actor transforms, rig-bone rotations, prop transforms and camera position/orientation/FOV in `shot.manualPerformance`. JSON/timeline playback remains a separate mode. Additional channels require schema audit and tests.

## Reliability audit
Duplicate start/stop, cancellation, teardown, MediaRecorder track cleanup, audio-node cleanup, post-processing capture, codec fallback, mobile memory pressure, storage quota, preview leakage, long recordings and export integrity.

## Acceptance
Manual operations replay/interpolate deterministically; seek/pause/resume reconstruct state; direction data is inspectable/editable; stage-only video verified; UI remains usable; audio/video sync and exported playback pass on supported mobile browsers. No cloud recording/rendering or AI/private-chat access.