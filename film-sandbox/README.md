# Workflow Studio — Film Sandbox Phase 2

A phone-first, browser-only Three.js scene director. No bundler or build step. Three.js and addons are loaded from the v0.160.0 import map.

## Workflow Studio

- **Stage:** Clear/Rain weather, Day/Golden Hour/Night lighting and 0–100 fog density.
- **World:** Reserved placeholder for future props.
- **Actors:** Select a cast member and trigger Idle, Run or Punch when that clip exists on the loaded character.
- **Camera:** Wide, Medium, Close, Low and Dutch presets, camera shake, and touch-enabled OrbitControls Free Look. Disabling Free Look returns to the selected cinematic preset and selected actor.
- **Director:** Play/Pause/Reset, a seekable timeline, 35% slow motion, WebM recording and local take management.

Recording captures the WebGL canvas and generated audio, not the interface. The workflow UI is hidden during recording; a compact Stop control remains available so recording can be ended on a phone. Takes remain in local IndexedDB.

## Run

Open https://darkmatinz24-rgb.github.io/rea/ after the Phase 2 pull request is merged and the Pages workflow completes, or serve this directory over HTTP(S). ES modules do not run from `file://`.

## Compatibility note

The current `main` branch actor loader uses the Three.js r160 `RobotExpressive.glb` sample with SkeletonUtils clones and AnimationMixers. This Phase 2 UI preserves that existing loader and animation playback path; it does not introduce or claim to preserve an Avaturn/Xbot retargeting pipeline, which is not present in the inspected `main` branch source. Animation buttons map to available clip names at runtime.

## Recording

The recorder continues to use canvas capture, Web Audio and MediaRecorder, with IndexedDB take storage. Browser codec support varies. Recording is local to the device; no uploads or cloud rendering occur.
