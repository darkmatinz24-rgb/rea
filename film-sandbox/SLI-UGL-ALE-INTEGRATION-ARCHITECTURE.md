# Film Sandbox + SLI / UGL / ALE Integration Architecture

**Status:** Planning and source-audit baseline, refreshed after the 2026-12-20 serial integration into `main`.  
**Scope:** Architecture proposal and implementation-status record. This document does not claim that proposed SLI, UGL/ALE adapters, node graph, AI Director, or unfinished production systems are implemented.  
**Repositories:** `darkmatinz24-rgb/rea` (`film-sandbox/`) and `human-amplified-intelligent-group/3d-builder`.

## 1. Product direction

Film Sandbox remains the animation, scene-direction, cinematography, and filmmaking studio. 3D Builder remains the character, object, geometry, and asset-production studio. They stay in separate repositories and keep their own user interfaces and release cycles.

The goal is to let both applications use compatible shared laws and execution contracts:

- **SLI — Shared Latent Intelligence:** capability discovery, strict micro-tool contracts, tool calling, typed node-graph composition, plan validation, execution orchestration, preview/approval, cancellation, diagnostics, and undo integration.
- **UGL — Universal Geometry Layer:** geometry, topology, transforms, spatial identity, mesh/asset structure, and geometry validation.
- **ALE — Animation Logic Engine:** animation, motion, timeline evaluation, temporal state, playback time, retiming, synchronization, and deterministic replay.
- **Film Sandbox:** scene direction, actors, props, cameras, cinematography, physics, VFX, audio, recording, and final filmmaking workflows.
- **3D Builder:** detailed characters and objects, sculpting, reconstruction, topology, materials, rigging/skin preparation, and asset export.

SLI coordinates capabilities; it must not become a second geometry engine, animation engine, physics engine, camera engine, or playback clock.

## 2. Film Sandbox roadmap audit — current evidence

This audit distinguishes code already on `main`, open/unmerged work, and proposals. A source implementation or an open PR is not equivalent to a merged, verified, device-accepted feature.

### 2.1 Broad Film Sandbox roadmap

| Workstream | Current evidence | Remaining status |
|---|---|---|
| Phase 1 — Three.js foundation | Existing browser Three.js application and scene editor. | Historical baseline; audit regressions when touching shared systems. |
| Phase 2 — Mobile Workflow Studio | Stage, World, Actors, Camera, Physics and Director workflows exist. | Existing foundation; physical Android acceptance remains a separate gate. |
| Phase 3 — Historical scope | Original exact phase scope has not been recovered. | Unresolved; do not invent requirements. |
| Phase 4 — World building | GLB prop import, primitive props, bone attachment, local asset storage and stage controls exist. | Reconcile the old phase branch lineage against current `main`; do not assume every historical proposal is complete. |
| Phase 5 — Cinematography | Camera presets, orbit/follow modes, lens controls, tracking, deterministic shot validation, target references, explicit fallbacks, transitions and centralized authority priorities are integrated via PR #45. | Partial: authored camera-path/keyframe editing, richer dolly/truck/crane/spline motion, composition/focus overlays and consolidated seek/transition/device acceptance remain. |
| Phase 6 — Chaos / multitrack | Scene timeline and animation/event lanes exist. | Recover the original phase contract; distinguish this from the more advanced Phase 11C NLE. |
| Phase 7 — Director placement | Placement, surface alignment, selection and transform workflows exist. | Audit selection identity, scene-state ownership and placement/navigation conflicts. |
| Phase 8 — Cinematic staging | Existing staging foundations and historical branch lineage. | Exact scope and repeatable staging/reload behavior need reconciliation. |
| Phase 9 — Placement physics | Placement collision and surface interaction foundations exist. | Reconcile with Phase 10 physics; do not duplicate collision or placement systems. |
| Phase 10 — Physics and cinematic staging | Rapier rigid bodies, prop collision, locomotion collision, floor grounding, surface alignment, IK and shared animation/physics time scale exist. | Partial: actor/prop contact and force exchange, actor-to-actor interactions, collider authoring, walkable/room semantics, stage zones, navigation bounds, environment coherence and mobile profiling remain. |
| Phase 10R — REC / Direction Take | Manual Performance captures sampled actor transforms, rig-bone rotations, prop transforms and camera pose; WebM captures the stage canvas. | Partial: reliable lifecycle, recovery, editable semantic Direction Takes and complete export/replay acceptance remain. Video Take and Direction Take must stay distinct. |
| Phase 11A — Advanced VFX | Basic particles, flashes, camera shake, slow-motion events and impact sounds exist. | Partial: hit-stop clock coordination, collision/material-aware effects, shared wind, reusable effect definitions, seeded deterministic replay and mobile quality controls remain. |
| Phase 11B — Smart Director | Manual controls, animation, IK, pose editing, camera and recording foundations exist. | Proposed: Fast-Shot Action Dock, contextual actor/prop actions, macros, linked reactions/Catch, proximity triggers and conflict/recovery rules. |
| Phase 11B — Ghost Mode | No established implementation on `main` in the audited roadmap. | Proposed: editor-only onion-skin poses synchronized to timeline, without changing physics or appearing in REC by default. |
| Phase 11C — Visual Multi-Track Timeline | PR #46 integrates stable timeline identities, multi-selection/group editing, track visibility/locking, configurable snapping, bounded ripple editing, animation source-slip, imported audio clips, waveforms, gain/fades/loop/speed controls and scene-time/REC synchronization. | Partial: keyframe/curve editing, track mute/solo, richer clip automation, semantic Direction Take and Android acceptance remain. Imported audio blobs remain device-local. |
| Phase 12 — Motion Capture | No complete webcam/phone capture pipeline established on `main`. | Proposed: local-first webcam/phone pose capture, calibration, tracking-loss handling, retargeting, smoothing, cleanup and editable takes. Begin with a reliable upper-body scope if full-body is not robust on target phones. |
| Phase 13 — Final Production | WebM recording, generated audio, impact cues and local asset/take storage exist; PR #46 adds imported audio media routed through preview and the existing REC audio destination. | Partial: final audio render/mastering, supported-rig lip-sync, chroma key, finishing controls, codec fallback, project packaging and production/recovery gates remain. |

### 2.2 Smart Visual Tracking — six dedicated phases

| Phase | Current evidence | Remaining status |
|---|---|---|
| SVT 1 — Adaptive single-subject framing | Merged via PR #34. | Treat as baseline; retain regression coverage. |
| SVT 2 — Facial/rig anchors | Merged via PR #35. | Treat as baseline; preserve safe fallback for rigs without anchors. |
| SVT 3 — Speaker/reaction coverage | Merged via PR #38, including deterministic dialogue cues and coverage. | Treat as baseline; retain deterministic seek/replay and manual override rules. |
| SVT 4 — Multi-subject | Foundation and PR #41 hardening are merged into `main`. PR #39 is explicitly discarded and excluded. | Final browser, CI and physical-device verification remain open. |
| SVT 5 — Object/action tracking | Core implementation and PR #42 hardening are merged into `main`. | Continue target-lifecycle, fallback, camera-intent and replay verification; tests/device acceptance remain separate. |
| SVT 6 — Predictive motion | Core implementation and PR #43 hardening are merged into `main`. | Verify prediction, reset/fallback and representative mobile behavior; authored tests have not yet been executed. |

### 2.3 Remaining open work and branch reconciliation

The serial integration has updated `main`. The following disposition is current as of 2026-12-20:

- PR #45 — merged after reconciling its camera-contract changes with the newer #46 timeline/audio baseline.
- PR #46 — merged; advanced timeline and local audio-media editing are now integrated.
- PR #41 → #42 → #43 — merged in dependency order; multi-subject, object/action and predictive-motion hardening are integrated.
- PR #44 — merged; camera foundation audit and roadmap are integrated.
- PR #40 — this architecture/roadmap document; merged into main.
- PR #36 — its original dialogue cue foundation is superseded by the later merged Phase 3 implementation in PRs #37/#38. Its older module is not to be copied over the current implementation.
- PR #33 — older scripted-camera execution work is superseded by the reconciled camera contract in PR #45; do not merge its stale branch.
- PR #28 — temporary CI baseline only; it does not add Film Sandbox product functionality and is not part of the feature integration sequence.
- PR #39 and PR #9 — explicitly discarded by the project owner and excluded from integration.

The accepted feature PRs were integrated serially. A merged PR is not equivalent to executed tests or physical Android acceptance; those remain separate verification gates.

### 2.4 Camera foundation — contract integrated, expansion remains

PR #45 is now integrated into `main`. The current camera foundation includes:

- Deterministic shot-range validation, ordering and gap-hold resolution.
- Target descriptors for actors, rig anchors, imported props, declared actor groups and fixed world-space points.
- Explicit required/optional target behavior and authored fallback descriptors; no silent editor-selection substitution for declared targets.
- Deterministic timeline-based transitions with linear, smooth, ease-in and ease-out sampling.
- Centralized authority ranking across dialogue coverage, object/action tracking, multi-subject tracking, target references, smart tracking and scripted shots.
- Manual camera direction, manual performance, orbit input and transform dragging remain higher-priority overrides.
- World-space actor transforms are used for camera preset/follow calculations.

The contract is integrated, but the camera foundation is not complete. Remaining work includes first-class authored camera movement/keyframes (dolly, truck, pedestal, crane, orbit, arc, handheld and spline paths), composition/focus overlays, shot-level authoring UI, transition interruption and target-loss regression coverage, and physical-device acceptance. The authored camera tests have not yet been executed.

## 3. Shared architecture

### 3.1 SLI — capability and execution orchestration

SLI should expose a versioned, domain-neutral protocol while each application retains its own runtime adapter.

Responsibilities:

1. Discover registered capabilities based on task, selected entities, permissions and available domain adapters.
2. Publish strict versioned tool descriptors with closed argument schemas, identity requirements, bounds and declared side effects.
3. Accept structured model tool calls only; never execute model-supplied JavaScript, source code, dynamic imports or arbitrary callbacks.
4. Validate plans against current scene/mesh/rig revisions and capability permissions.
5. Compose ordered tool calls or typed node graphs into a dependency-aware execution plan.
6. Stage changes in isolated transactions or domain-specific draft state.
7. Provide preview, diagnostics, cancellation, Apply/Cancel and reversible history.
8. Record stable execution/event IDs so the result can be inspected, replayed and edited.
9. Enforce device-aware operation, memory, vertex, actor, event and time budgets.

The 3D Builder already has a useful SLI-like foundation: latent micro-tool contracts, versioned skills, registries, strict validation, AI tool calling, staged geometry transactions and supervised preview/Apply. Its current transaction and registry are geometry-specific. Film Sandbox must not import those internals as if they were a universal scene runtime; extract or mirror only the stable protocol and provide Film-specific adapters.

### 3.2 Domain tool namespaces

Use explicit namespaces so the model and node editor cannot confuse geometry operations with animation or scene direction:

- `ugl.*` — create/inspect/transform/edit geometry; mesh diagnostics; topology; sculpt; remesh/retopology when supported; material/asset operations.
- `ale.*` — create/edit clips; keyframes; tracks; retime; blend; evaluate at time; synchronize motion and deterministic replay.
- `film.scene.*` — actor/prop placement, scene organization, staging and environment controls.
- `film.camera.*` — shot setup, target selection, camera paths, composition, focus and transitions.
- `film.physics.*` — collider configuration, forces, contact and simulation controls.
- `film.vfx.*` — authored effect events, hit-stop and material/physics-aware effect triggers.
- `film.audio.*` — audio clip and cue operations, mix controls and synchronization.
- `film.recording.*` — Video Take and Direction Take lifecycle, capture and export operations.

A descriptor must state its domain, version, input/output types, required IDs, revision preconditions, time semantics, resource bounds, reversible behavior, and whether it affects persistent scene data or transient preview state.

### 3.3 Node graph model

The node editor is a visual authoring surface over SLI contracts, not a second execution engine.

- Nodes have stable IDs, a versioned node type, typed input/output ports and validated parameters.
- Edges connect compatible typed ports; invalid connections are rejected with actionable diagnostics.
- Execution graphs are deterministic directed acyclic graphs by default. Any future loop/feedback node must have explicit iteration and resource limits.
- The graph compiler produces a validated SLI execution plan; only registered tools execute.
- Geometry, animation, camera, physics, VFX, audio and recording nodes use the same plan/preview/cancel/undo contract, with domain-specific staging.
- Graphs can be saved as reusable, editable macros and inserted into the timeline as structured events.
- No arbitrary JavaScript, hidden background action, implicit target selection or unbounded graph execution.

### 3.4 UGL — geometry and spatial authority

UGL owns geometry truth: mesh identity, topology, transforms, bounds, spatial hierarchy, asset components and geometry validation. It must not own the film timeline, camera priority or animation playback clock.

Film Sandbox consumes UGL-produced assets and stable object/mesh identifiers. Film Sandbox may place, attach, constrain and simulate an asset through its own scene adapter, but it must not silently rewrite source geometry. If an in-film geometry edit is later supported, it must call the UGL contract and preserve revisions/undo.

### 3.5 ALE — animation and time authority

ALE owns temporal truth: the authoritative scene time, clip evaluation, animation tracks, keyframes, retiming, transitions, synchronization and deterministic replay.

Film Sandbox already has a shared scene playhead and time-scaled physics/animation behavior. Do not introduce a second playback engine or AudioContext. ALE integration should initially wrap/adapt the existing Film Sandbox clock and evaluation path, then migrate ownership only after parity is demonstrated.

A shared Scene Direction model should support stable event IDs, actor/prop/camera references, event types, parameters, start/duration, keyframes, dependencies, trigger conditions, conflicts, execution state, interruption/cancellation, recovery and deterministic ordering. The timeline is an editor/view of this model, not a competing event engine.

Keep:
- **Video Take:** rendered stage video and intended scene audio.
- **Direction Take:** editable structured actions, actor/prop/camera motion, keyframes, VFX/audio cues and dependencies.

The current sampled `manualPerformance` data is a useful foundation, not yet a complete semantic Direction Take.

### 3.6 AI Director

AI directing should be a co-pilot over SLI, not a hidden autonomous process.

Example request: "Stage a two-person conversation. Start with a wide shot, cut to the speaker, show the listener's reaction, then finish with a two-shot."

Expected pipeline:

1. Read bounded scene context: declared actors/props, supported rigs/clips, camera, stage bounds, current timeline and available tools.
2. Discover relevant SLI capabilities and schemas.
3. Propose a structured action graph and explain dependencies or unsupported requests.
4. Validate actor/prop identity, rig capability, reach/contact constraints, camera targets, time ranges and resource budgets.
5. Preview actor blocking, camera path, animation, effects and timeline changes.
6. Require explicit Apply for scene-changing operations; Cancel must leave the scene unchanged.
7. Execute through registered tools, record editable Direction events and preserve undo/recovery.
8. Verify postconditions in the app (not by trusting the model's response).

AI may propose a shot, action, macro or effect; deterministic local systems execute and validate it. Manual directing and REC remain authoritative. No private chat access, unapproved microphone use, or default upload of scene assets.

## 4. 3D Builder ↔ Film Sandbox asset bridge

### 4.1 Current compatibility gap

3D Builder's current README documents GLB/glTF import as bounded self-contained **static** scenes and deliberately rejects animated/skinned/complex cases. Its export list includes GLB, glTF, OBJ and a conservative ASCII FBX implementation; the FBX path does not promise full material or scene fidelity.

Film Sandbox uses Three.js GLTFLoader and can import/persist GLB actors and props, discover embedded animation clips, use AnimationMixers, and retarget supported humanoid clips. However, imported source GLBs and generated retargeted clips are currently documented as session-local rather than reusable serialized asset records.

Therefore, a fully rigged, textured character round-trip from 3D Builder into Film Sandbox is **not yet established**. Do not advertise it as complete until the exporter, importer, skeleton/skin data, materials, textures and animation metadata are verified end to end.

### 4.2 Interchange contract

Use GLB as the first shared interchange target because it is already the strongest common path in both applications. Keep glTF as an equivalent supported variant. Treat OBJ as static geometry only. Treat FBX as a later compatibility target after independent target-application validation.

Add a versioned asset manifest alongside the interchange file containing:

- Asset ID, source project, revision, schema version and provenance.
- Asset kind (character, prop, environment, modular part) and stable object/mesh IDs.
- Unit scale, up-axis, forward-axis, origin/pivot and coordinate conversion.
- Mesh counts, bounds, LOD metadata and declared geometry budgets.
- Material and texture references, color-space/alpha metadata and missing-resource policy.
- Skeleton identity, bone hierarchy, rest pose, bind pose, skin weights and rig capability profile when present.
- Embedded animation clip IDs, names, duration, sample rate and supported track targets when present.
- Export warnings, unsupported features and validation results.

The manifest is additive metadata; the GLB/glTF remains the portable asset carrier. The importer must reject or visibly report unsupported features rather than silently dropping them.

### 4.3 Asset acceptance gates

1. Static prop round-trip: geometry, transforms, hierarchy, materials and textures.
2. Character round-trip: complete mesh, skeleton, skin weights, materials and facial/body mesh components.
3. Animation round-trip: embedded clips, stable clip identity, playback range and rig compatibility.
4. Retarget handoff: explicit source/target rig diagnostics, mapping coverage and safe rejection of ambiguous mappings.
5. Reusable persistence: imported assets and generated/retargeted clips survive reload, scene duplication and project backup/recovery.
6. Export compatibility: independent import in Film Sandbox and at least one external target application; do not treat a successful file write as proof of compatibility.

## 5. Dependency-ordered delivery plan

This is a consolidated sequence, not a demand for tiny isolated PRs.

### Gate A — Finish and stabilize Film Sandbox foundations

- Complete the remaining camera-path, composition and device-acceptance work on top of the integrated PR #45 contract; keep PR #33 and discarded PR #39 out of the merge path.
- Continue deterministic seek/replay and regression verification for the now-merged SVT Phase 4–6 chain.
- Close Phase 10 actor/prop contact and collider/stage semantics where required by Smart Director actions.
- Audit REC lifecycle and separate editable Direction Take from Video Take.
- Verify current baseline and mobile behavior before layering SLI.

### Gate B — Shared SLI contracts and typed graph

- Map 3D Builder's existing latent micro-tool/skill contracts into a documented versioned SLI protocol.
- Define Film Sandbox capability adapters for scene, actor, prop, animation, camera, physics, VFX, audio and recording.
- Add strict node/edge typing, graph validation, deterministic compilation, bounded execution and structured diagnostics.
- Preserve preview/Apply/Cancel, cancellation, undo and revision checks.
- Keep provider adapters separate; never expose API secrets in the browser.

### Gate C — ALE Scene Direction Engine and timeline

- Normalize the existing Film Sandbox event/timeline/shot/manual-performance structures behind one ALE-facing adapter.
- Define deterministic clock ownership, interpolation, event ordering, conflict policy and seek/restart semantics.
- Extend the now-integrated Phase 11C timeline with keyframe/curve editing and richer clip automation.
- Build structured Direction Takes without fabricating semantic actions from sampled transforms.
- Continue audio export/mix finishing without creating a second playback clock; PR #46 already integrates local audio clip playback and REC routing.

### Gate D — Smart Director and Ghost Mode

- Build the Fast-Shot Action Dock for supported actor/prop actions.
- Add compatibility checks for rigs, animation clips, IK, reach, contact anchors and physics.
- Add reusable macros and explicit linked reaction/Catch dependencies.
- Add opt-in spatial triggers and proximity actions with visible boundaries and conflict rules.
- Implement editor-only Ghost Mode with deterministic timeline sampling.
- AI Director composes these capabilities through SLI and previews the complete graph before execution.

### Gate E — VFX, motion capture and production

- Complete Phase 11A hit-stop and physics/material-aware VFX through ALE's shared clock and SLI event tools.
- Complete Phase 12 motion capture only after rig mapping, editable takes and mobile budgets are stable.
- Complete Phase 13 audio, lip-sync, chroma key, finishing, packaging, recovery and export gates.
- Add the 3D Builder asset bridge at the earliest point where static and character asset contracts are genuinely ready; do not wait for every Film Sandbox phase to finish before validating static prop exchange.

## 6. Non-negotiable integration rules

1. Keep the two application repositories separate.
2. Do not fork or duplicate geometry, animation, physics, camera or playback engines.
3. SLI coordinates registered tools; UGL owns geometry; ALE owns time/animation; Film Sandbox owns film-specific scene direction.
4. Preserve old scenes with versioned migrations and backward-compatible defaults.
5. Never use editor selection as an implicit AI target; every action references stable IDs.
6. AI plans and graph definitions are untrusted data; strict schemas and runtime validation are mandatory.
7. Preview/Apply/Cancel remains the default for scene-changing AI operations.
8. Manual direction, manual camera control and REC priorities remain explicit and testable.
9. Mobile budgets, cancellation, recovery and deterministic seek/replay are first-class acceptance criteria.
10. No hidden AI, private chat access, default scene/asset upload, or browser-exposed provider credentials.
11. A branch or open PR is not merged work; authored tests are not executed tests; a successful build is not physical Android acceptance.
12. Do not merge, deploy, publish, or change default branches as part of this planning document.

## 7. Dependency-ordered implementation sequence

The source-level dependency order has now been refined against the actual Film Sandbox main-branch implementation. Follow [FILM-SANDBOX-DEPENDENCY-ORDERED-IMPLEMENTATION-PLAN.md](./FILM-SANDBOX-DEPENDENCY-ORDERED-IMPLEMENTATION-PLAN.md) as the detailed delivery plan.

The first implementation delivery is **baseline evidence + shared scene identity/time/event contracts + actor–prop interaction**, not an AI Director button and not an immediate SLI rewrite. The existing physics engine currently simulates props; actor movement/collision is separate; current pickup/handoff/drop/throw cues primarily drive camera targeting rather than physical interaction. Those domain contracts must become real, deterministic and testable before SLI exposes them as tools.

Then deliver semantic Direction Takes and recording recovery, authored camera movement, professional staging/VFX, and only then the cross-app SLI capability adapters, typed node graph and AI Director co-pilot. Camera-path work may proceed alongside Direction Take after the shared scene-time contract is stable.

This ordering does not change the architecture boundary: SLI coordinates registered domain capabilities; UGL owns geometry; ALE owns animation/time; Film Sandbox owns its scene, camera, physics, VFX, audio and directing systems. The two applications remain separate.

## 8. Verification and status

This document is a source-audit and architecture proposal. It does not claim that the SLI bridge, UGL/ALE adapters, node graph, AI Director, asset round-trip or unfinished Film Sandbox roadmap phases have been implemented or verified.

### Current integration snapshot — 2026-12-20

The following feature PRs have been merged into `main` in serial order: #41, #42, #43, #44, #46, then #45. PR #40 is merged; the documentation update is present on main. PR #45 was reconciled against the newer #46 code rather than replacing the timeline/audio implementation.

The merged work includes the SVT Phase 4–6 hardening, camera foundation audit, deterministic camera-shot/target/transition/authority contracts, stable timeline identities and multi-selection, track visibility/locking, ripple/slip editing, and imported audio media synchronized to the existing scene clock and REC destination.

PR #39 and PR #9 are explicitly excluded. PR #33 is superseded by #45; PR #36's original dialogue cue module is superseded by the later Phase 3 implementation; PR #28 is temporary CI scaffolding and is not a product feature. Authored tests remain unexecuted unless separately reported; browser/mobile acceptance has not been claimed.


Record status separately for:
- source authored,
- tests authored,
- static read-back,
- tests executed,
- browser/CI verified,
- physical-device accepted,
- merged,
- deployed.

A feature is not complete until its stated acceptance evidence exists.


### Post-consolidation audit correction — 2026-12-20

The snapshot above is the authoritative disposition after PR #40 merged. Older text in this document that refers to PR #40 as in progress is historical and superseded. The current camera contract (PR #45) and timeline/audio work (PR #46) are both on main; #45 was reconciled against #46 rather than replacing it.

The current README and camera roadmap now carry the post-consolidation feature-status audit. In particular, integrated camera contracts and authored timeline/audio editing must not be confused with full camera-path authoring, a complete NLE, semantic Direction Takes, or physical Android acceptance. The shared SLI protocol, typed node graph, Film Sandbox adapters, AI Director, shared UGL/ALE runtimes and 3D Builder round-trip remain planned integration work, not completed features.
