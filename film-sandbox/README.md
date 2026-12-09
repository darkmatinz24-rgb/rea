# Workflow Studio — Film Sandbox Phase 4

A phone-first, browser-only Three.js scene director. No bundler or build step. Three.js and addons are loaded from the v0.160.0 import map.

## Workflow Studio

- **Stage:** Clear/Rain weather, Day/Golden Hour/Night lighting, 0–100 fog density, Studio Grid/Concrete/Grass ground materials, and local background image plates.
- **World:** Import GLB props, spawn native crates/barrels/walls, and attach imported props to character bones.
- **Actors:** Import and persist local GLB characters in IndexedDB, restore them on reload, select/locate characters with a one-second locator ping, remove characters, and trigger available animation overrides.
- **Camera:** Wide, Medium, Close, Low and Dutch presets, Free Orbit, Chase Cam, Side Tracking, and Look-At lock-on modes, plus touch-enabled OrbitControls, camera shake, and lens controls.
- **Physics:** A touch joystick and Auto-Forward locomotion use lightweight cached THREE.Box3 bounds to prevent characters passing through un-attached world props or other characters; character roots are clamped to the floor.
- **Director:** Play/Pause/Reset, a seekable timeline, 35% slow motion, WebM recording and local take management.

Recording captures the WebGL canvas and generated audio, not the interface. The workflow UI is hidden during recording; a compact Stop control remains available so recording can be ended on a phone. Takes remain in local IndexedDB.

## Run

Open https://darkmatinz24-rgb.github.io/rea/ after the Phase 2 pull request is merged and the Pages workflow completes, or serve this directory over HTTP(S). ES modules do not run from `file://`.

## Compatibility note

The current `main` branch actor loader uses the Three.js r160 `RobotExpressive.glb` sample with SkeletonUtils clones and AnimationMixers. This Phase 2 UI preserves that existing loader and animation playback path; it does not introduce or claim to preserve an Avaturn/Xbot retargeting pipeline, which is not present in the inspected `main` branch source. Animation buttons map to available clip names at runtime.

## Scene editor

- Create a new scene from the current cast and camera setup, then add timed character actions, camera-mode changes, slow-motion ramps, camera shake/FOV changes, particle effects, flashes, and impact sounds.
- Script camera tracking with events such as { "time": 0, "type": "cameraMode", "value": "chase" }. Supported values are freeOrbit, chase, side, and lookAt.
- Opt into Smart Visual Tracking per camera shot with a `smartTracking` object. It estimates the declared actor's bounds, adapts camera distance to the active lens and viewport aspect ratio, and smoothly keeps the subject framed. Example: `"smartTracking": { "margin": 1.2, "minDistance": 2.5, "maxDistance": 18, "smoothing": 5 }`. Set `"enabled": false` to disable it for a shot.
- See the [Smart Visual Tracking roadmap](SMART-VISUAL-TRACKING-ROADMAP.md) for phase scope and implementation status.
- Apply and preview scene changes immediately in the browser. Edit the full scene JSON when needed.
- Save multiple scenes in this browser's local storage, import JSON scenes, or export a JSON backup. Local scene saves do not create Git commits or trigger GitHub Actions.
- Scene files use the existing runtime schema (`duration`, `fps`, `actors`, `cameraShots`, and `events`). Imported scenes are validated before they can be applied.

## Recording

The recorder continues to use canvas capture, Web Audio and MediaRecorder, with IndexedDB take storage. Browser codec support varies. Recording is local to the device; no uploads or cloud rendering occur.

## Local assets and world building

Imported character and prop GLB files are stored in browser IndexedDB and restored on the same browser/device. Removing a default cast member stores a local tombstone so it remains removed after refresh. Clearing site storage removes these locally stored assets.

The stage floor spans 10,000 world units; free-look OrbitControls clamp the polar angle and limit zoom distance to 50 units. Ground materials can be switched between Studio Grid, Concrete, and Grass. Background plates are local image files applied to the scene background.

The World panel can spawn primitive crates, barrels, and walls. Imported GLB props can be parented to any discovered character bone, including hand bones where present. Bone names depend on the imported rig.

## Character pose and surface placement

In Director Mode, enable **Align characters to surface** in the World panel before placing a character to orient its root to the clicked floor, slope, wall, or ceiling. To reorient an existing actor, select it in the Actors panel, return to World, choose **Pick Surface for Selected Character**, then click the target surface. The character keeps its projected facing direction and is seated against the selected surface.

The Actors panel's **Character Pose** section detects bones in the selected character's GLB skeleton. Choose a joint and edit its local X/Y/Z rotation offsets in degrees. Reset a single joint or the complete pose, then use **Save Character Pose** to persist it. Use **Add Pose Keyframe** at the current timeline position to animate between authored poses; joint offsets interpolate between saved keys while existing animation clips continue to play beneath them.

The **IK Targets** controls expose compatible left/right hand and foot end-effectors. Enable a target to capture the current limb position, then edit its world-space X/Y/Z coordinates or choose **Show Viewport Gizmo** to drag the X/Y/Z handles directly in Director Mode. The gizmo moves the selected hand or foot target while a two-bone solver adjusts the connected joints. Targets persist with the actor transform. Automatic foot-grounding IK remains active when no manual foot target is enabled. Characters without a usable skeleton remain placeable and can still be surface-aligned, but skeletal and IK controls are disabled.

Custom-character poses and transforms are stored with the character's IndexedDB asset record. Default cast pose and transform overrides are stored in this browser's local storage. These saves are device-local and are not synced between browsers.

## Imported animation

The Actors panel's animation controls discover embedded GLB clips for imported characters and animated props. Unnamed and duplicate clip names are assigned stable display labels. Select an animation target and clip to play, pause/resume, stop, restart, change loop behaviour, or adjust playback speed; switching actions uses a short cross-fade. Animated props use their own AnimationMixer and embedded node tracks.

For skinned characters without embedded clips, the loader can use the optional canonical retarget package and its built-in animation sources after supported rig-name normalization. Rig diagnostics report bone/skinned-mesh counts, normalization status, and retarget coverage failures.

Character and prop animation can be authored on one shared scene timeline. Add a **Unified Character / Prop Animation** event, choose any animated character or imported prop and one of its clips, then configure start time, fade-in, speed, and looping. Tracks are evaluated from the scene playhead on playback and seek, so a scrub reconstructs the correct clip and local time instead of relying only on one-shot event dispatch. These events are saved with the local scene draft. The earlier Prop Animation event remains supported for existing saved scenes.

The Animation Retarget section accepts a separate animated source GLB. Select an imported target character, import a source GLB containing a skinned humanoid and embedded clips, choose a clip, and retarget it to the target skeleton. Bone names are canonicalized before matching; diagnostics report source/target rig counts, matched-bone coverage, duplicate source names, ambiguous target bones, and unmatched target bones. Retargeting uses Three.js SkeletonUtils with the source skinned mesh and does not replace the target character's mesh, materials, or scene placement. The retargeted clip is added to the target character's in-session clip list.

Animation setup persistence stores each character/prop's active clip, playback position, pause state, loop mode, and speed. Imported character and prop settings are stored with their IndexedDB asset records; built-in actor settings use browser local storage. This is device-local persistence, not cloud sync.

The unified animation timeline supports multiple character and prop tracks, including overlapping events on different targets. For a given target, the most recent track event at or before the playhead controls its active clip. Existing actor shot clips and legacy propAction events remain compatible.

**Current limitations:** source GLBs must contain an embedded animation and a recognizable skinned humanoid rig; ambiguous or insufficient bone-name matches are reported and rejected rather than guessed. Imported source GLBs and generated retargeted clips remain session-local and are not yet serialized into reusable asset records. Legacy propAction events remain supported for existing scenes; new assetAnimation events author both character and prop clips on the unified scene timeline.

## Animation, locomotion, and physics synchronization

The simulation uses one shared time scale for character locomotion and Rapier rigid-body stepping. Slow-motion and authored speed ramps therefore affect dynamic props and character movement consistently instead of allowing rigid bodies to continue at real-time speed while character animation slows down. The physics inspector exposes the active simulation time scale and fixed-step accumulator for diagnostics.

Animated skinned-character collision bounds are refreshed from the evaluated pose while an animation is running or manual IK targets are active. This keeps the existing swept-AABB movement resolver aligned with the current character pose rather than only the bind-pose bounds.

## Smart Visual Tracking

Smart Visual Tracking is opt-in per `cameraShots[]` entry and uses local Three.js geometry only; it does not call an AI service or upload scene data. The declared shot target remains authoritative. The camera fits the subject's cached world bounds to the current vertical/horizontal field of view, applies configurable framing margin and distance limits, and eases camera motion to reduce abrupt changes. Bounds are refreshed at 5 Hz to limit per-frame work on mobile devices. Manual camera preset overrides and manual performance recording take precedence. Director Mode remains manual; automatic tracking runs in Simulation Mode when a tracking camera mode is active.

### Configure Smart Visual Tracking in the editor

1. Open **Scenes** in the bottom navigation.
2. Under **Smart Visual Tracking**, choose the camera shot you want to configure.
3. Turn on **Enable smart tracking**.
4. Adjust framing margin, minimum/maximum camera distance, and follow smoothing.
5. Select **Apply & Preview** to apply the edited scene. Save locally if you want to keep it in this browser, or export the scene JSON for backup.

The controls edit only the selected camera-shot entry. The declared shot target remains authoritative; if a shot has no target, the existing camera-target resolution rules apply. Disable the switch to remove Smart Visual Tracking from that shot and restore its previous camera behavior.

The complete Smart Visual Tracking plan, architecture, dependencies, privacy/performance guardrails, acceptance criteria, and validation status are documented in [SMART-VISUAL-TRACKING-ROADMAP.md](./SMART-VISUAL-TRACKING-ROADMAP.md). Phase 1 is merged into `main` via PR #34 (merge commit `581118a2a5041e58f6ab45350d032397f74af1e0`). Phase 2 is implemented in open draft PR #35; its current implementation head is recorded and validated in the roadmap. Phase 3 is implemented as an independent dialogue-cue foundation in open draft PR #36, based directly on Phase 1 and not dependent on PR #35; The implementation head `46fffdf7bcb00bb959111048343ed4a82e77422e` passed the reported validation: CI run [48379555186](https://github.com/darkmatinz24-rgb/rea/actions/runs/48379555186) completed successfully, including package build, static checks, source tests, Windows native controls, and all 12 test shards; browser smoke run [48379555187](https://github.com/darkmatinz24-rgb/rea/actions/runs/48379555187) also passed. Jobs excluded by change classification were skipped, not failed. This documentation update is a subsequent docs-only commit and requires its own fresh validation. The PR remains open, draft, mergeable, and unmerged; no merge or deployment has been performed. Camera coverage integration and authoring UI remain unimplemented.

### Speaker and reaction tracking (Phase 3)

Phase 3 dialogue cues are authored scene data, not inferred from audio or chat. The first implementation slice adds optional `dialogueCues[]` validation and a deterministic timeline resolver. Each cue names its speaker actor explicitly; reaction, two-shot, and over-shoulder cues also name a listener actor. Existing scenes without dialogue cues remain valid. Camera coverage integration and editor authoring controls are not implemented in this first slice; see [the Phase 3 design](./SPEAKER-REACTION-TRACKING-DESIGN.md).
