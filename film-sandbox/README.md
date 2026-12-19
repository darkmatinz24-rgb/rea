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

Open https://darkmatinz24-rgb.github.io/rea/ after the current Pages workflow completes, or serve this directory over HTTP(S). ES modules do not run from `file://`.

## Compatibility note

The current `main` branch actor loader uses the Three.js r160 `RobotExpressive.glb` sample with SkeletonUtils clones and AnimationMixers. This Phase 2 UI preserves that existing loader and animation playback path; it does not introduce or claim to preserve an Avaturn/Xbot retargeting pipeline, which is not present in the inspected `main` branch source. Animation buttons map to available clip names at runtime.

## Scene editor

- Create a new scene from the current cast and camera setup, then add timed character actions, camera-mode changes, slow-motion ramps, camera shake/FOV changes, particle effects, flashes, and impact sounds.
- Script camera tracking with events such as { "time": 0, "type": "cameraMode", "value": "chase" }. Supported values are freeOrbit, chase, side, and lookAt.
- See the [Smart Visual Tracking roadmap](SMART-VISUAL-TRACKING-ROADMAP.md) for phase scope and implementation status.
- Opt into Smart Visual Tracking per camera shot with a `smartTracking` object. It estimates the declared actor's bounds, adapts camera distance to the active lens and viewport aspect ratio, and smoothly keeps the subject framed. Example: `"smartTracking": { "margin": 1.2, "minDistance": 2.5, "maxDistance": 18, "smoothing": 5 }`. Set `"enabled": false` to disable it for a shot.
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

The controls edit only the selected camera-shot entry. The declared shot target remains authoritative; if a shot has no target, the existing camera-target resolution rules apply. Choose **Full body**, **Head**, **Face center**, or **Eyes** as the framing target. Candidate anchors are discovered once when a character rig is initialized. The editor reports head, neck, face-center, eye, and jaw availability with match confidence or a missing-anchor reason; unavailable selected anchors automatically fall back to full-body framing. Disable the switch to remove Smart Visual Tracking from that shot and restore its previous camera behavior.

The complete Smart Visual Tracking plan, architecture, dependencies, privacy/performance guardrails, acceptance criteria, and validation status are documented in [SMART-VISUAL-TRACKING-ROADMAP.md](./SMART-VISUAL-TRACKING-ROADMAP.md). Phase 1 is merged via PR #34. Phase 2 facial and rig-anchor tracking is merged via PR #35 (merge commit `a2ccb83ca9d952c8b2f26eb1f9109eab8a1309f0`). Phase 3 speaker/reaction/two-shot/over-the-shoulder camera coverage, deterministic timeline transitions, override priority, and local cue-authoring controls are complete and merged via PR #38 (merge commit `dee09c0f509bb31f5e87708c4425e766812b92f0`). Phase 4 multi-subject tracking is integrated on `main`: it adds explicit actor groups per camera shot, bounded group framing, missing-subject fallback, and local authoring controls. Final browser and CI verification is pending. Group tracking uses the existing cached local actor bounds; it does not require AI, cloud processing, microphone access, or scene-data upload.

### Speaker and reaction tracking (Phase 3)

Phase 3 adds optional authored `dialogueCues[]` scene data, strict actor-reference and interval validation, and a deterministic timeline resolver. The camera coverage adapter maps speaker close-ups, listener reactions, two-shots, and over-the-shoulder cues to explicit scene actors; rig anchors are used when available and missing anchors fall back to actor bounds. Cue transitions are derived from timeline time so seeking and replay do not depend on event-fire history; when a higher-priority cue temporarily wins an overlap, the lower-priority cue's fade begins at the actual handoff boundary. Manual camera overrides, free-look operation, Director Mode, and manual performance recording retain priority. The Scenes editor provides local controls to add, update, and remove cues, including actor IDs, coverage, anchor, priority, timing, and transition durations. See [the Phase 3 design](./SPEAKER-REACTION-TRACKING-DESIGN.md).


### Multi-subject tracking (Phase 4)

Phase 4 adds an optional `multiSubjectTracking` object to an individual
`cameraShots[]` entry. Configure it in the Scenes panel by selecting a shot,
entering 2–8 comma-separated actor IDs, adjusting group spacing, framing margin,
and maximum camera distance, then choosing **Apply Group Tracking to Selected
Shot** followed by **Apply & Preview**. The first actor has the highest framing
priority; all available declared actors contribute to the group frame. Missing
required actors are skipped without losing the remaining group and are reported
in the status line. If the group cannot fit at the maximum distance, the camera
stops at that limit, biases framing modestly toward the highest-priority
available actor, and reports the constraint rather than zooming out
indefinitely. Camera control, Director Mode, and manual REC remain higher
priority.

## Visual multi-track timeline editor

The Director panel includes a visual, horizontally scrollable multi-track timeline using the existing scene data rather than a second playback engine. It exposes camera shots, actor animation clips, pose keyframes, dialogue coverage cues, manual performance recordings, prop actions, camera cues, animation cues, and VFX/sound events in separate lanes. Clips can be selected, dragged, trimmed, split, duplicated, or deleted where the underlying source data supports the operation. Point events remain markers; manual performance recordings remain one sampled take and can be moved or removed, not split into synthetic takes.

Timeline editing supports quarter-second snapping, zoom, pointer/touch dragging, keyboard undo/redo, and bounded in-memory history. Edits update the existing scene JSON and live actor definitions. Timeline drafts are automatically persisted locally in IndexedDB and can be recovered after reload. Existing scene JSON remains compatible; no cloud service or scene upload is introduced.

Seeking now reconstructs actor/prop animation tracks and manual performance frames in addition to actor transforms and camera state. The render loop selects either the post-processing composer or the direct renderer once per frame, preventing direct rendering from overwriting cinematic post-processing output.

### Phase 11C — stable identity and multi-selection

The timeline editor assigns a persistent `timelineId` to editable scene items the first time they are discovered. Timeline operations resolve items by this identity rather than trusting a lane's current array index, so an insertion or deletion elsewhere in the same collection does not silently redirect an existing selection. Splitting and duplicating an item create a new identity for the new item; the original keeps its identity.

Select one item normally. On touch devices, turn on **Multi-select** in the timeline toolbar, then tap items to add them; tap an already selected item to remove it. Turn the mode off to return to single selection. On desktop, Ctrl-click, Cmd-click, or Shift-click also adds or removes items. Dragging a selected item moves the selected, unlocked items together using one shared time offset; the group is clamped as a unit at the scene boundaries. Delete removes the selected editable items while retaining the existing protection against deleting the final camera shot. Duplicate and Split remain single-item operations. Escape clears selection; Delete/Backspace removes the current editable selection.

Each lane has **Hide/Show** and **Lock/Unlock** controls. Hiding affects only timeline presentation; it does not mute, disable, or remove scene playback. Locking prevents edits on that lane while leaving its scene data and playback intact. Snapping is configurable as Off, 0.1, 0.25, 0.5, or 1 second. The selected interval is stored in the scene's local `timelineSettings` object and follows existing local scene-draft persistence.

### Phase 11C — bounded ripple editing

The timeline toolbar includes **Ripple: Off/On**. With Ripple enabled, dragging one selected range shifts that range and all later ranges in the same source collection by the same bounded offset. Earlier items and other actor/prop collections are not shifted. The operation preserves each range's duration and the gaps between downstream ranges, clamps at the scene start/end, and refuses a no-op when the requested movement cannot fit. Ripple is intentionally unavailable for point events and the single manual-performance take.

**Animation clip ranges now support a source in-point through Slip mode:** select an actor animation clip and drag horizontally to change which part of its named GLB animation is played, without changing the clip's scene start/end. The source in-point is stored as `sourceStart` in seconds, clamped to the available GLB clip duration during playback, and applied by the existing scene-time resolver so seeking and playback use the same offset. The lane label displays the active source in-point.

Actor animation overlaps now resolve deterministically: among clips active at the current scene time, the one with the latest start wins; if none is active, the most recently ended clip remains the fallback, preserving the existing end-of-scene behavior. This makes overlap precedence explicit without silently shifting or deleting authored ranges.


#### Phase 11C — audio-media editing audit and next implementation

The current source does **not** contain an imported-audio clip model. The existing Web Audio context is used for generated impact sounds and as the audio input to the REC `MediaStreamDestination`; REC captures that generated audio alongside the WebGL canvas. Scene `sfx` entries are point events that trigger the procedural impact sound. They are not imported media clips. The local asset database stores 3D assets, while the timeline-draft database stores scene JSON; neither currently stores audio source files. There is no audio file picker, decoded-source cache, waveform data, or audio clip lane.

The next implementation must add an explicit `audioClips[]` scene collection and a separate IndexedDB audio-asset store for the source Blob and metadata. Each clip should reference an asset ID and carry scene `start`, source `sourceStart`, optional `sourceEnd`, `speed`, `gain`, `fadeIn`, `fadeOut`, and loop settings. The timeline editor should expose audio clips as range items with stable `timelineId` values and support move, trim, split, duplicate, delete, ripple, and source-slip without duplicating the audio bytes in scene JSON. Source media must remain device-local; exported scene JSON should report unresolved asset references rather than silently embedding large binary data.

Playback must be driven by the existing scene playhead and the existing Web Audio context. A single audio-timeline controller should reconcile active clip sources on play, pause, restart, seek, and scene changes; it must stop or reposition sources deterministically after scrubbing and avoid creating a new AudioContext or independent playback clock. Clip speed and scene slow-motion/ramp behaviour must be explicitly mapped to audio playback rate. Gain and fade automation must be applied through per-clip GainNodes, and the REC destination must receive the same mix heard during preview. Waveforms should be generated from decoded audio data and cached as compact peaks, not stored as full PCM arrays in scene JSON.

Implementation acceptance criteria:
- import common browser audio formats with size/type validation and persist the original Blob locally;
- preserve asset references across scene save/reload and show a clear missing-media state when a scene is opened on another device;
- add an audio lane with source in/out, clip gain, fades, speed, and waveform preview;
- keep audio aligned during play, pause, restart, seeking, slow motion, and REC capture;
- release source nodes, object URLs, decoded buffers, and database connections when no longer needed;
- add focused unit tests for clip bounds, source offsets, gain/fades, and seek reconciliation.

This is an audit and implementation specification, not a claim that audio editing has been implemented. Identity, group-editing, ripple, and source-slip test cases are present in `tests/smoke.spec.mjs`; they have not yet been run, and browser/mobile validation remains pending.


## Object and action tracking — Phase 5

Camera shots can target a prop by its stable local prop ID. In **Scenes → Smart Visual Tracking → Prop / Scene Object Target**, choose a prop and an optional fallback actor, then select **Apply Object Target**. The camera uses the same cached world-bounds framing path as actor tracking, so props can be followed while moving independently, simulating physics, or remaining attached to a character bone. If the prop is deleted or unavailable, only the explicitly configured fallback actor is used; editor selection is never substituted.

The **Object Action Cues** editor supports authored pickup, handoff, drop, throw, and impact intervals. Each cue identifies a prop and actor; handoffs also identify the receiving actor. Cues use start-inclusive/end-exclusive timing and deterministic priority resolution, so seeking and replaying the scene resolve the same action. During a cue, the camera follows the declared prop; if it is unavailable, the cue actor is used (the handoff receiver is used for a handoff). These cues describe camera intent and do not fabricate physical movement: use the existing animation, attachment, and physics tools to author the actual action.

Example scene JSON:

```json
{
  "objectActionCues": [
    {
      "id": "handoff-ball",
      "action": "handoff",
      "start": 2,
      "end": 3.5,
      "actorId": "hero1",
      "toActorId": "enemy1",
      "propId": "prop-unique-id",
      "priority": 5
    }
  ],
  "cameraShots": [
    {
      "start": 0,
      "end": 8,
      "preset": "medium",
      "target": "hero1",
      "objectTarget": {
        "id": "prop-unique-id",
        "fallbackActorId": "hero1"
      }
    }
  ]
}
```

Object/action tracking is local and deterministic. It does not use pixel-level computer vision, AI inference, cloud processing, or scene-data uploads. Manual camera operation, Director Mode, manual REC, and manual performance playback retain priority.


## Predictive motion tracking — Phase 6

Smart Visual Tracking can optionally lead a moving subject instead of framing only its latest measured position. In **Scenes → Smart Visual Tracking → Predictive Motion**, enable **Anticipate target movement**, then tune the prediction horizon (0.05–0.75 seconds) and lead strength (0–100%). The same per-shot settings apply when that shot is following an authored prop/action target. Group tracking also accepts a `predictiveMotion` object in its `multiSubjectTracking` configuration.

Prediction uses a small bounded history of world-space target centers and a filtered velocity estimate. Speed and acceleration are clamped; prediction is restrained during reversals and disabled when samples are stale or a target teleports. Timeline scrubbing and restart clear the history. A low-confidence or disabled predictor returns the ordinary measured target, so the existing framing system remains the fallback.

Example:

```json
{
  "smartTracking": {
    "margin": 1.2,
    "minDistance": 2.5,
    "maxDistance": 18,
    "smoothing": 5,
    "predictiveMotion": {
      "enabled": true,
      "horizon": 0.3,
      "strength": 0.65
    }
  }
}
```

Predictive tracking is deterministic, local, opt-in, and does not use cloud inference or visual AI. It does not replace animation or physics, select camera shots, or override manual camera operation and manual REC.
