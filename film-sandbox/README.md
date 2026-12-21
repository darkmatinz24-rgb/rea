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
- Direct a fixed camera from an imported SLI environment marker by adding `environmentMarkerId` to a camera shot, for example: `{"start":0,"end":8,"environmentMarkerId":"camera-marker-id"}`. The marker's world-space transform and lens focal length are applied during timeline playback; environment scaling is respected. The marker ID must match an entry in the imported package manifest's `cameraMarkers` array.
- See the [Smart Visual Tracking roadmap](SMART-VISUAL-TRACKING-ROADMAP.md) for phase scope and implementation status.
- See the [SLI / UGL / ALE integration architecture](SLI-UGL-ALE-INTEGRATION-ARCHITECTURE.md) for the shared AI, geometry, animation/time, and Film Sandbox integration plan.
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
entering 2–8 required actor IDs and any optional actor IDs, adjusting group
spacing, framing margin, minimum/maximum camera distance, and follow smoothing,
then choosing **Apply Group Tracking to Selected Shot** followed by **Apply &
Preview**. Earlier IDs receive higher priority; required subjects are ranked
above optional subjects. Available optional actors join the group composition,
but their absence does not count as a required-target failure. The solver
centres the complete outer bounds envelope of the group, so unevenly spaced
actors do not pull the framing centre toward a dense cluster. Missing required
actors are skipped without losing the remaining group and are reported
separately from missing optional actors. If the group cannot fit at the maximum
distance, the camera stops at that limit, biases framing modestly toward the
highest-priority available actor, and reports the constraint rather than
zooming out indefinitely. Switching shots restores that shot's authored group
settings in the editor. Camera control, Director Mode, and manual REC remain
higher priority.

The Phase 4 completion implementation extends the existing `main` foundation
on a dedicated branch; it does not copy or depend on PR #39. New regression
coverage has been authored for uneven group layouts and optional-subject
degradation. Verification is deferred to the later consolidated `main` pass;
these tests have not yet been run.

## Visual multi-track timeline editor

The Director panel includes a visual, horizontally scrollable multi-track timeline using the existing scene data rather than a second playback engine. Imported audio clips use the existing scene playhead and Web Audio context; they do not introduce a second playback clock. It exposes camera shots, actor animation clips, pose keyframes, dialogue coverage cues, imported audio media, manual performance recordings, prop actions, camera cues, animation cues, and VFX/sound events in separate lanes. Clips can be selected, dragged, trimmed, split, duplicated, or deleted where the underlying source data supports the operation. Point events remain markers; manual performance recordings remain one sampled take and can be moved or removed, not split into synthetic takes.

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


#### Phase 11C — audio-media timeline implementation

Imported audio media now has a dedicated local IndexedDB store (`film-sandbox-audio`) separate from the 3D asset store. The Director panel can import browser-supported audio files up to 20 MB, decode them for playback, and add clips to the scene timeline. Scene JSON stores only asset IDs, clip settings, and compact waveform peaks; the original Blob remains device-local. If a scene is opened on another device without its source file, the clip editor marks the media reference as **MISSING MEDIA** rather than silently substituting another sound. Import the source file on that device, select the missing clip and imported asset, then use **Relink selected clip** to reconnect it.

The audio lane uses the same stable timeline identities and editing operations as other range lanes. Audio clips can be moved, trimmed, split, duplicated, deleted, ripple-moved, and source-slipped. Trimming the left edge advances the source in-point; trimming the right edge updates the source out-point; splitting advances the second clip's source in-point while keeping the original source range intact. Waveform peaks are compact scene metadata, not decoded PCM samples.

Each clip supports source in/out, playback speed (0.25–4×), gain (0–2), fade-in, fade-out, and looping. The audio controller uses the existing Web Audio context and scene playhead. It reconciles active clip sources during playback and stops/repositions them on pause, restart, seek, and scene changes. Scene slow motion and speed ramps are mapped to audio playback rate. Each clip is routed both to the preview speakers and the existing REC audio destination, so the recorded mix includes imported media.

**Device and runtime limitations:** original audio Blobs and decoded buffers are local to the current browser/device; scene JSON does not upload or embed them. Browser decoding and codec support vary. Imported files are limited to 20 MB and five minutes, and waveform peaks are generated locally. Audio-media tests have been added for validation, waveform peaks, source slip, trim, and split semantics, but have not been run. Browser/mobile playback and REC synchronization remain unverified; no build, CI, deployment, or merge has been performed.

## Object and action tracking — Phase 5

Camera shots can target a prop by its stable local prop ID. In **Scenes → Smart Visual Tracking → Prop / Scene Object Target**, choose a prop and an optional fallback actor, then select **Apply Object Target**. The camera uses the same cached world-bounds framing path as actor tracking, so props can be followed while moving independently, simulating physics, or remaining attached to a character bone. Each shot can also carry bounded object-framing settings: margin (1.05–2.5×), minimum distance (1–30 m), maximum distance (2–60 m), and smoothing (0.5–20). These settings are preserved during scene validation instead of being silently discarded. If the prop is deleted or unavailable, only the explicitly configured fallback actor is used; editor selection is never substituted.

The **Object Action Cues** editor supports authored pickup, handoff, drop, throw, and impact intervals. Each cue identifies a prop and actor; handoffs also identify a different receiving actor. Cues use numeric start-inclusive/end-exclusive timing and deterministic priority resolution (priority, latest start, then stable cue ID), so seeking and replaying the scene resolve the same action. Cue framing can be tuned in JSON with the same bounded margin, distance, and smoothing settings. During a cue, the camera follows the declared prop; if it is unavailable, the cue's explicit fallback actor is used, or the action actor (the handoff receiver for a handoff). These cues describe camera intent and do not fabricate physical movement: use the existing animation, attachment, and physics tools to author the actual action.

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

Prediction uses a small bounded history of world-space target centers and a filtered velocity estimate. Speed and acceleration are clamped; prediction is restrained during reversals and disabled when samples are stale or a target teleports. Timeline scrubbing and restart clear the history. A low-confidence or disabled predictor returns the ordinary measured target, so the existing framing system remains the fallback. Numeric settings and world-transform samples must be finite numbers; malformed strings and null values are rejected instead of silently coerced. Advanced JSON may additionally set `maxSpeed` (0.5–30 m/s, default 12) and `maxAcceleration` (1–100 m/s², default 32). These limits are applied to both single-target and multi-subject prediction.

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
      "strength": 0.65,
      "maxSpeed": 12,
      "maxAcceleration": 32
    }
  }
}
```

Predictive tracking is deterministic, local, opt-in, and does not use cloud inference or visual AI. It does not replace animation or physics, select camera shots, or override manual camera operation and manual REC.

## Camera foundation audit and roadmap

The existing camera system already includes timed shots, presets, Free Orbit, Chase / Side / Look-At, smart actor and prop framing, dialogue coverage, group tracking, predictive framing and manual camera performance capture. The next camera work should unify these capabilities rather than introduce a second camera engine.

See [CAMERA-FOUNDATION-AUDIT-ROADMAP.md](./CAMERA-FOUNDATION-AUDIT-ROADMAP.md) for the source-level audit, identified gaps, shared camera-authority contract, implementation stages and acceptance criteria. The audit is based on the current `main` source; it does not claim the proposed movement paths, composition overlays or unified transition system are implemented.

## Camera shot contract — integrated contract; acceptance pending

The camera shot contract now normalizes authored shot ranges into timeline order, rejects overlapping or out-of-scene ranges, validates declared actor targets, and deterministically holds the previous shot during authored gaps. Camera preset placement and basic follow modes use world-space actor transforms so parented actors are framed in the correct scene position.

This is the first implementation slice of the unified camera foundation work. It preserves the existing camera, tracking and manual-direction systems; it does not add a second camera controller. Automated tests have been added for shot ordering, gap resolution and invalid ranges, but they have **not** been run as part of the current implementation-only pass.

See [the camera foundation audit and roadmap PR](https://github.com/darkmatinz24-rgb/rea/pull/44) for the complete source audit and remaining stages.


### Unified target references — integrated; acceptance pending

Camera shots can now add an optional `targetRef` descriptor without changing the legacy `target` actor-ID field. The descriptor contract supports actor-body targets, rig anchors (head/face/eyes), imported props, explicitly declared actor groups, and fixed world-space points. A target may include an authored fallback descriptor; resolution does not consult the currently selected editor actor. Runtime resolution reuses the existing actor bounds, rig-anchor and imported-prop systems and the existing Three.js camera.

Target references are validated when camera shots are validated. Prop availability is resolved at runtime because imported assets may be loaded dynamically. Tests have been added for descriptor validation, group/point shape, fallback resolution and selection-independent behavior; they have **not** been run.


Optional camera target references (`required: false`) are distinct from required references. If an optional descriptor cannot resolve, the shot may use its explicitly authored legacy actor target (`targetRef` does not silently fall back to editor selection). Required descriptors remain unavailable rather than switching subjects. An explicit nested `fallback` descriptor is preferred when a different target type or ID is intended.


### Deterministic camera transitions and authority — integrated; acceptance pending

Camera shots may now declare a transition, for example:

```json
{
  "start": 4,
  "end": 9,
  "preset": "close",
  "target": "hero1",
  "transition": {
    "duration": 1.2,
    "easing": "smooth"
  }
}
```

Supported easing values are `linear`, `smooth`, `easeIn` and `easeOut`; duration is limited to 0–30 seconds. Omitted transition settings preserve immediate camera changes. Transition samples are derived from absolute timeline time, so a seek/restart does not depend on how many frames were previously played. Camera position, look target, FOV and roll are interpolated. A new shot samples from the previous authored shot goal, rather than from a stale in-progress frame; this also makes an interrupted transition reproducible after seeking.

Automatic camera authority is now ranked centrally: dialogue coverage, object/action tracking, multi-subject tracking, smart tracking, then the scripted/base shot. Manual camera overrides, manual performance capture/playback, orbit input and transform dragging remain hard overrides above automatic authorities. A handler that has no active target can yield to the next eligible authority.

Tests have been added for transition validation/sampling and authority ranking, but they have **not** been run.

#### Runtime target-reference integration

The active shot's `targetRef` now flows through the existing automatic camera tracking path rather than being used only to calculate a one-time preset pose. Actor-body and rig-anchor references reuse the existing smart-framing and smoothing path; imported props reuse world-space bounds; declared actor groups frame their resolved group center; and fixed points remain stable world-space targets. Nested fallbacks preserve the resolved target type and rig anchor, so a missing primary prop can correctly fall back to an authored eye/head anchor instead of silently reverting to the original descriptor or editor selection.

The target-reference runtime path remains below manual camera authority and below higher-priority dialogue/object-action/multi-subject authorities. When a required target cannot resolve, the camera reports the unavailable target and does not switch to an unrelated selected actor. Optional references may use only their authored fallback or explicit legacy actor target. These changes are implementation-only; tests and runtime verification remain pending.


## Consolidated roadmap audit — 2026-12-20

**Audit baseline:** `main` at `e3d706e570a1f02bc71d4f02a674e8a6d383546c`. This section supersedes older branch/PR status notes elsewhere in historical roadmap entries. Source presence and authored tests are not the same as executed verification or physical-device acceptance.

| Workstream | Current state on main | Remaining work / evidence gate |
|---|---|---|
| Core studio and scene editing | Three.js browser studio with Stage, World, Actors, Camera, Physics and Director workflows. | Physical Android portrait/landscape acceptance and performance profiling remain separate. |
| World and assets | GLB character/prop import, device-local IndexedDB storage, primitive crates/barrels/walls, bone attachment and surface placement. | Advanced modular set construction, reusable set dressing and cloud/project portability are not established by this baseline. |
| Character animation | Embedded clip discovery/playback, animation mixers, pose offsets/keyframes, IK targets and a retargeting path with rig diagnostics. | Reusable serialization of retargeted source assets and broader rig compatibility remain limited; do not imply a complete character pipeline. |
| Physics | Rapier rigid-body prop simulation, collision/grounding foundations, locomotion collision bounds and shared simulation time scale. | Actor/prop contact and force exchange, actor-to-actor interaction, collider authoring, walkable-zone semantics and mobile budgets remain. |
| Camera and tracking | SVT phases 1–6 and the PR #45 shot/target/transition/authority contract are integrated. | Camera path/keyframe authoring, movement primitives, composition/focus overlays, interruption/target-loss regression and device acceptance remain. The contract tests are authored but not yet confirmed executed in this audit. |
| Timeline and audio | PR #46 stable timeline identities, multi-select/group edits, hide/lock, configurable snap, bounded ripple, animation slip, audio clips/waveforms/gain/fades/loop/speed and shared scene-time/REC routing. | Keyframe/curve editing, track mute/solo, richer automation, audio finishing/export and Android acceptance remain. Audio assets are device-local. |
| Recording | Canvas/Web Audio WebM capture and local take storage; manual performance samples capture actor/prop/camera state. | Video Take is not an editable semantic Direction Take. Lifecycle recovery, editable event/take representation and full replay/export acceptance remain. |
| VFX and finishing | Basic particles, flashes, camera shake, slow-motion events, impact sounds and existing post-processing foundations. | Full compositing, advanced simulation (cloth/fluid/destruction), seeded deterministic VFX, color finishing, chroma key and production export are not established. |
| SLI / AI Director | Architecture and tool-boundary proposal documented; existing domain systems are available to be adapted. | No completed shared SLI protocol, typed node graph/compiler, Film Sandbox capability adapter or integrated AI Director is claimed here. |
| UGL / ALE | Shared ownership boundaries and integration plan documented. | No claim of a completed shared UGL geometry runtime or ALE time/animation runtime/adapters in Film Sandbox. |
| 3D Builder bridge | GLB is the intended first interchange boundary. | Static-prop round-trip and character/rig/animation transfer require explicit implementation and acceptance; no complete bridge is claimed. |

### Consolidated PR disposition

Merged into `main`: #41, #42, #43, #44, #46, #45 and #40. PR #45 was reconciled on top of #46 before merging. PR #39 and #9 remain explicitly discarded; #36 and #33 are superseded; #28 was temporary CI scaffolding. The live repository check reports zero open pull requests.

### Audit rules

- **Implemented** means source exists on the current branch; it does not automatically mean fully verified.
- **Partial** means the foundation exists but material scope or acceptance criteria remain.
- **Proposed** means architecture/roadmap only; do not present it as a working feature.
- Track source integration, tests authored, tests executed, CI/browser verification, physical-device acceptance and deployment independently.
- Do not create parallel geometry, camera, physics, animation or playback engines. SLI must orchestrate the existing domain systems; UGL owns geometry and ALE owns animation/time.


## Dependency-ordered implementation plan — 2026-12-20

The source-level planning pass is documented in [FILM-SANDBOX-DEPENDENCY-ORDERED-IMPLEMENTATION-PLAN.md](./FILM-SANDBOX-DEPENDENCY-ORDERED-IMPLEMENTATION-PLAN.md). It is a proposal only; no feature implementation is implied.

Recommended delivery order:

1. **Baseline and shared contracts:** compatibility fixtures, deterministic scene-time tests, stable event/identity contracts.
2. **Actor–prop interactions:** extend Rapier prop physics and existing actor rig/IK/collision paths to implement real pickup, handoff, drop, throw and contact events. Existing object-action cues are camera-target cues, not physical interaction execution.
3. **Semantic Direction Take:** build editable actor/prop/camera/event tracks and robust recovery on the existing manual-performance, timeline and IndexedDB foundations. Keep WebM video and semantic takes distinct but linked.
4. **Camera path authoring:** add deterministic movement/keyframe tracks and composition/focus overlays on the integrated camera-shot contract.
5. **Professional staging and VFX:** expand existing light, environment, particle and post-processing systems with device-aware quality budgets.
6. **SLI / node graph / AI Director:** expose stable domain capabilities through typed, permissioned, previewable and reversible tools; user approval remains required.
7. **3D Builder handoff and production acceptance:** GLB static assets first, then validated character/rig/animation transfer and project packaging.

Deliver these as substantial integrated batches on the existing development line, not a branch per roadmap stage. The full plan defines dependencies, scope, non-goals and acceptance criteria. Android portrait/landscape, performance, recovery and browser/CI verification are cross-cutting gates.


## Actor–prop interaction foundation — Delivery A (initial runtime slice)

The studio now has a separate, versioned `interactionEvents` scene contract for physical actor/prop intent. It is deliberately distinct from `objectActionCues`: object-action cues remain camera-framing instructions, while interaction events drive the existing Rapier prop bodies.

Supported authored actions are **pickup**, **handoff**, **drop** and **throw**. Events use stable IDs, explicit actor/prop IDs, scene-time ranges, a declared hand anchor and bounded release velocity. Ownership resolution is deterministic at arbitrary scene times and does not depend on editor selection or frame sampling. Handoff only transfers ownership when the declared actor currently owns the prop.

Rig discovery now exposes left/right hand bones where compatible names exist. When physics is enabled, dynamic imported props can be attached to those hand anchors through Rapier's kinematic body mode and released back to dynamic simulation. Throw velocity is bounded to 20 m/s. Fixed props, missing actors/hand anchors and unavailable physics bodies fail safely rather than being silently treated as successful interactions.

Example scene data:

```json
{
  "interactionEvents": [
    {
      "id": "hero-pickup-cup",
      "action": "pickup",
      "start": 1,
      "end": 1.25,
      "actorId": "hero",
      "propId": "cup",
      "anchor": "rightHand"
    },
    {
      "id": "hero-throw-cup",
      "action": "throw",
      "start": 3,
      "end": 3.1,
      "actorId": "hero",
      "propId": "cup",
      "releaseVelocity": { "x": 0, "y": 2, "z": 4 }
    }
  ]
}
```

**Current limits / acceptance still required:** this is the first physical-interaction runtime slice, not the full interaction roadmap. It requires a compatible hand bone and an enabled dynamic Rapier prop. The current implementation does not yet provide actor collision proxies, contact-driven pickup validation, handoff reach/overlap checks, collision filtering/self-collision exclusions, persistent physics checkpoints, or exact physical rewind/re-simulation for arbitrary seeks. A release event re-entered after a seek resets to the prop's authored initial body pose before release; it does not reconstruct a complete prior physics trajectory. These are explicit remaining Delivery A tasks, not completed features.

A dependency-free contract test suite is provided at `film-sandbox/tests/interaction-system.test.mjs`. Run it with:

```sh
node --test film-sandbox/tests/interaction-system.test.mjs
```

Tests are authored; execution and browser/Android acceptance are pending.


### Delivery A — contact-aware interaction hardening

The follow-up interaction pass adds Rapier kinematic capsule sensor proxies for actors. Proxy-to-prop overlap is tracked from Rapier collision events; actor sensors are filtered to interact with prop colliders, not other actor sensors. Prop collision events are also exposed as a bounded impact-event queue for later VFX/audio consumers.

Pickup and handoff now have a two-part gate: Rapier must report actor-prop overlap, and the target hand anchor must be within 0.85 metres of the prop body's center. Handoff validates the receiving actor's contact/reach and keeps the prop with its previous owner when the receiver is not yet in range. Drop and throw remain release operations and do not require a new contact gate.

Actor proxies are registered when physics is enabled, updated from the existing actor collision bounds, and removed when an actor is removed. This remains a coarse capsule proxy derived from the character bounds—not a per-bone or per-vertex collision rig. Contact data is produced by Rapier sensor overlap events, not by the camera cue system.

**Remaining limitations:** proxy bounds are coarse and should be calibrated across varied character proportions; the reach gate currently measures hand-to-prop-collider-surface distance rather than nearest collider surface; event-driven impact records are exposed but not yet connected to a polished impact/VFX timeline editor. Deterministic arbitrary-time physics reconstruction and full Android performance acceptance remain outstanding.


### Physics rewind foundation

The Rapier runtime now provides versioned, bounded in-memory physics checkpoints. Each checkpoint records all registered prop transforms, velocities, attachment/sleep state, gravity and fixed-step simulation time. Restore rejects mismatched prop sets or invalid state before changing the world, clears stale contact/impact queues, and updates the visible meshes. The runtime retains up to 24 checkpoints and exposes nearest-checkpoint restore plus bounded fixed-step advancement.

This is the physics foundation for timeline reconstruction, not a claim that arbitrary timeline seeking is complete. Timeline orchestration still needs to replay authored interaction and animation events in chronological order between the selected checkpoint and target time. Checkpoints are currently session-memory only; cross-device deterministic physics and Android acceptance are not claimed.


### Timeline physics reconstruction

When physics is enabled, timeline seeking now reconstructs the existing Rapier prop simulation from the authored initial state. The seek path evaluates actor animation/rig anchors and interaction ownership at 1/60-second scene-time increments, updates actor contact proxies, and advances the same physics world for each fixed step. This prevents a seek from simply leaving dynamic props at a stale state from the previously viewed time.

Replay is bounded to 10 minutes of scene time (36,000 fixed steps); fractional time below the next fixed step is left unsimulated. It currently replays from scene start, not from a retained mid-scene checkpoint. That is intentional: checkpoints do not yet include the complete actor pose, sensor-contact and interaction-runtime state needed for safe continuation. Cross-device bitwise determinism and Android acceptance are not claimed.



### Authoritative timeline and physics clock

Timeline playback and Rapier physics now consume the same scene-time delta. The delta combines render elapsed time with the effective animation scale, including slow motion and the active speed ramp. Physics advances only while the timeline is playing; pausing freezes rigid-body simulation, and actor/prop animation mixers stop receiving update time while paused.

Rapier continues to integrate at 1/60-second fixed steps. The bounded per-render substep budget is 13, sufficient for the 0.1-second render-delta cap at the maximum 2x speed ramp while retaining the previous frame's fractional accumulator without dropping scene time. The timeline playhead is no longer advanced by a separate FPS-quantized accumulator; shot FPS remains a frame/recording rate. Contract tests cover pause/resume semantics, time scaling and invalid inputs.

Nearest-checkpoint acceleration is still not implemented. Coupled actor, contact and interaction state must be added to checkpoints before mid-scene restore is safe. Cross-device bitwise determinism and Android acceptance are not claimed.


## SLI camera-ready environment packages

The Stage panel supports importing an SLI production package by selecting both its manifest JSON and matching GLB geometry file in the same file picker. The manifest is validated before the GLB is loaded, including package version, coordinate convention, geometry byte length, route point bounds, and camera marker transforms. The imported stage retains its route and camera marker metadata under the stage root and emits a `film-sandbox-environment-imported` event for directing integrations. Route paths and camera marker axes are shown as stage guides. The imported route and marker metadata are consumed by the vehicle route playback, marker-camera directing, and highway sequence tools described below. The original single-file GLB environment import remains available.


### One-click highway drive sequence

After importing an SLI production package and an imported vehicle prop, choose **Build Highway Drive Sequence** in the scene scripting panel. The builder selects the first route marked for vehicle use (or the first available route), selects the first unattached imported prop, creates one continuous `environmentRoute` event for the scene duration, and distributes the imported camera markers into non-overlapping timeline shots. The generated scene is immediately applied for preview; review the selected route/prop and shot timing before recording. Existing non-route events are retained, while the camera-shot list is replaced by the imported marker sequence. The route speed starts at 12 m/s and can be edited in the scene JSON.

The builder is a starting edit, not an autonomous camera director: marker shots are fixed authored camera poses. From the second marker shot onward, the builder authors a smooth 1.25-second-or-shorter transition from the preceding marker (30% of that shot's duration); the camera position, orientation, and lens blend deterministically as the timeline plays or is scrubbed. Set a shot's `transition` to `{ "duration": 0, "easing": "linear" }` in the scene JSON to disable blending for that cut. It does not add wheel rotation, suspension, collision-aware driving, or automatic shot selection.

Run its isolated contract tests with:

```sh
node --test film-sandbox/tests/environment-drive-sequence.test.mjs
```

### Imported environment vehicle route playback

An imported SLI environment route can drive an imported prop on the Film Sandbox timeline. Add an `environmentRoute` event to the scene JSON:

```json
{
  "time": 0,
  "end": 40,
  "type": "environmentRoute",
  "routeId": "highway-route-id",
  "propId": "imported-vehicle-prop-id",
  "speed": 12,
  "loop": false,
  "forwardAxis": "+z"
}
```

The event's `time` and `end` define its active timeline range; `speed` is metres per second. The route ID must match a route in the imported environment manifest, and the prop ID must match an imported prop. Route positions are sampled by travelled distance, transformed from environment-local coordinates into world space, and the prop is oriented along the route tangent. If `loop` is omitted, the route's own loop setting is used. Use `forwardAxis: "-z"` for vehicle models whose front faces negative Z. The prop's pre-playback transform is restored when the event is no longer active.

Run the route contract tests with:

```sh
node --test film-sandbox/tests/environment-route-runtime.test.mjs
```

This is timeline-driven transform playback; it does not yet provide wheel rotation, suspension, collision-aware driving, or automatic camera selection.


### Cinematic shot preview navigation

The Director panel includes a Cinematic Preview navigator for authored camera shots. It shows the active shot label and time range, and Previous / Next Shot pauses playback and seeks to the selected shot's start so the camera pose and timeline events can be reviewed before recording. The existing Play, Pause, Reset and timeline controls remain the full-sequence transport. Shot selection is derived from absolute timeline time; gaps resolve to the preceding shot and navigation follows chronological shot order.

Run its isolated contract tests with:

```sh
node --test film-sandbox/tests/camera-preview-navigation.test.mjs
```

The tests are authored; browser and device acceptance remain pending.


### Camera monitor and safe-frame guides

The Cinematic Preview panel can toggle a 16:9 camera monitor overlay on the stage. It includes a safe-frame boundary, rule-of-thirds guides, a centre reference, and a live shot label/type. The overlay is DOM/CSS-only and is not added to the Three.js scene, exported environment, or canvas recording output. Turn it off to return to an unobstructed stage view. The guides are a framing reference, not a broadcast/legal safe-area certification.


### Shot Quality Preview
The Cinematic Preview panel reviews the selected shot duration and, for imported environment camera markers, displays focal length and derived vertical field of view using the same 18 mm half-sensor parameter as the marker camera runtime. When a vehicle route is available, it compares the marker forward direction with the nearest route point and flags likely away-facing shots. Missing marker or route data is reported as unknown rather than treated as a failed shot. This is a directional screening aid, not an automated composition, visibility, obstruction, or subject-detection guarantee.

The shot review also checks the imported vehicle prop's world-space bounding box against the active camera projection while a route event is running. It reports in-frame, partial/edge, off-frame, or unavailable at the current playhead. This is a timeline-position check; it does not yet evaluate the full duration of a shot, occlusion by scenery, motion blur, or whether the vehicle is aesthetically composed.


### Shot-by-shot frame scan

The Cinematic Preview panel includes **Scan Current Shot** for imported marker-camera shots with an overlapping environment-route event and its vehicle prop. The scan samples the shot at 0.5-second intervals, evaluates the route-driven vehicle against the camera projection, and consolidates off-frame and edge intervals. It restores the live playhead, camera pose, and vehicle transform after scanning. This is a sampled screening tool: short visibility losses between samples, scenery occlusion, animation-dependent vehicle bounds, and aesthetic composition are not guaranteed to be detected. Shots without a linked imported marker, route, or vehicle are reported as unavailable rather than guessed.

Run the interval-summary tests with:

```sh
node --test film-sandbox/tests/shot-frame-scan.test.mjs
```


### Focused environment-to-camera validation

The route sampler, one-click sequence builder, package manifest validator, and shot-scan interval summarizer have dependency-free Node contract tests. Run the focused set with:

```sh
node --test film-sandbox/tests/environment-route-runtime.test.mjs film-sandbox/tests/environment-drive-sequence.test.mjs film-sandbox/tests/environment-package.test.mjs film-sandbox/tests/shot-frame-scan.test.mjs
```

These tests cover pure contracts and deterministic calculations. They do not replace browser testing of GLB import, Three.js camera projection, vehicle playback, recording output, or Android performance.
