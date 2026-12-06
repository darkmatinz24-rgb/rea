# Film Sandbox — Phase 1

A phone-first, browser-only Three.js character performance studio. No bundler, build step, server renderer, or cloud rendering.

## Run

After this PR is merged and the GitHub Pages workflow completes, open https://darkmatinz24-rgb.github.io/rea/. The workflow publishes only this directory from `main`. You can also serve this directory with any static HTTP server. ES modules require HTTP(S), not file://.

## Controls

- Play / Pause / Restart: run the sample 10-second shot.
- Character rail: select Hero or Enemy.
- Animation rail: trigger a live animation override. It remains active until that actor's next scripted clip boundary.
- Camera rail: select a camera preset. It remains active until the next scripted camera cut.
- REC: countdown, then record from zero (default). Video and generated sound are captured into a WebM take. Recording is capped at 960×540 and 24 fps to reduce device load. A very low-level noise floor keeps the audio track active before the first scripted sound cue. The recorder prefers VP8/Opus, then generic WebM, then VP9/Opus.
- Takes: preview, download, share, delete; Download All exports a ZIP.

## Compatibility notes

Recording uses a dedicated 2D capture canvas sourced from the Three.js WebGL canvas, canvas.captureStream(24), Web Audio capture, and MediaRecorder. Browser codec support varies; the app checks MediaRecorder support before starting. IndexedDB stores takes locally on this device. No uploads or cloud rendering occur. Sharing requires a browser that supports navigator.share({files}); otherwise download is used.

## Assets and audio

The Hero and Enemy are separate animated clones of the Three.js `RobotExpressive` sample model. The Enemy clone is tinted blue. The model is loaded from the Three.js `r160` release and is CC0 1.0; its creator is Tomás Laulhé, with modifications by Don McCurdy. The impact cue is synthesized with the Web Audio API, so no missing `audio/hit.mp3` file is required.

## Phase 1 scope

Single shot JSON playback, actor animation/transform tracks, camera presets and hard cuts, SFX/light flash events, live overrides, local WebM recording and take management. No multi-shot editor, timeline editing, cloud sync, or AI features.
