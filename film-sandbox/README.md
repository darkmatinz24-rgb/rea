# Film Sandbox — Phase 1

A phone-first, browser-only Three.js character performance studio. No bundler, build step, server renderer, or cloud rendering.

## Run
Open the GitHub Pages URL after this PR is merged, or serve this directory with any static HTTP server. ES modules require HTTP(S), not file://.

## Controls
- Play / Pause / Restart: run the sample 10-second shot.
- Character rail: select Hero or Enemy.
- Animation rail: trigger a live animation override. It remains active until that actor's next scripted clip boundary.
- Camera rail: select a camera preset. It remains active until the next scripted camera cut.
- REC: countdown, then record from zero (default). Stop the recording from the recording control to save the take.
- Takes: preview, download, share, delete; Download All exports a ZIP.

## Compatibility notes
Recording uses canvas.captureStream(30), Web Audio capture, and MediaRecorder. Browser codec support varies; the app checks MediaRecorder support before starting. IndexedDB stores takes locally on this device. No uploads or cloud rendering occur. Sharing requires a browser that supports navigator.share({files}); otherwise download is used.

## Assets
RobotExpressive is from the Three.js examples (CC0 per upstream model README). Xbot is from the requested Three.js examples URL. See ASSET_CREDITS.md.

## Phase 1 scope
Single shot JSON playback, actor animation/transform tracks, camera presets and hard cuts, SFX/light flash events, live overrides, local WebM recording and take management. No multi-shot editor, timeline editing, cloud sync, or AI features.
