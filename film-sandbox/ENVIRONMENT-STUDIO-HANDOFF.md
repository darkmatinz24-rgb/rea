# Environment Studio → Film Sandbox handoff

## Purpose

This handoff records the camera-ready environment workflow implemented on the Film Sandbox feature branch. The target workflow is to build a reusable environment in SLI 3D Studio, export its GLB plus route/camera metadata, import it into Film Sandbox, author a continuous vehicle drive, review marker-based camera shots, and record the scene.

## Implemented workflow

1. **SLI Environment Studio** generates the Mountain Highway stage as editable Three.js geometry with terrain, road surface and markings, guardrails, trees, rocks, PBR materials, and Draft / Production / Cinematic quality budgets.
2. **Environment package export** carries matching GLB geometry and a versioned manifest with coordinate convention, vehicle/other routes, camera marker transforms, lens values, and tags.
3. **Film Sandbox import** validates the manifest and GLB byte length, imports the stage, and retains route/camera metadata on the environment root.
4. **Vehicle route runtime** samples the imported route by travelled distance, transforms positions/tangents into world space, and drives an imported prop on the scene timeline.
5. **Highway sequence builder** creates a continuous route event and distributes imported camera markers into ordered camera shots.
6. **Cinematic Preview** navigates shots, displays optional 16:9 safe-frame guides, reviews marker direction and lens/FOV, and checks the vehicle's projected bounds.
7. **Scan Current Shot** samples the route-driven vehicle against the authored marker camera at 0.5-second intervals and groups edge/off-frame intervals. It restores the live timeline position, camera pose/override state, and vehicle transform after scanning.

## Focused contract validation

The following dependency-free contract groups were exercised locally using isolated copies of the current branch source and tests:

| Area | Tests | Result |
|---|---:|---|
| Route validation and distance sampling | 4 | Passed |
| Highway sequence builder | 3 | Passed |
| Environment package manifest validation | 4 | Passed |
| Shot scan interval summarizer | 5 | Passed |
| **Total** | **16** | **Passed** |

This is not a full checkout test run. The repository connector did not provide a runnable checkout in this session. The branch currently reports zero GitHub Actions workflow runs, and no browser or Android acceptance run has been performed.

## Required browser/device acceptance before release

- Import an actual Mountain Highway GLB and its matching manifest exported by the current SLI branch.
- Confirm road, terrain, materials, route guides, and camera markers render at Draft, Production, and Cinematic quality.
- Import a vehicle prop and build the highway drive sequence.
- Scrub, play, pause, and restart; confirm the vehicle follows the route and restores its original transform outside the route event.
- Confirm each marker shot and its transition at the beginning, middle, and end of the transition interval.
- Run Scan Current Shot on an in-frame shot, an edge shot, and an off-frame shot; confirm the scan restores the preview state and reports useful intervals.
- Record a short take and verify that the camera output is clean and the DOM camera guides are not burned into the recording.
- Repeat on a mobile browser in portrait and landscape; profile frame rate and memory on the target device.

## Known limitations

- Shot scanning samples every 0.5 seconds; brief framing failures between samples may be missed.
- The scan checks projected vehicle bounds, not scenery occlusion, motion blur, wheel/suspension motion, or aesthetic composition.
- The scan requires an imported marker camera, overlapping route event, valid route, and imported vehicle prop.
- Route playback is a deterministic transform track; it is not collision-aware driving and does not animate wheels or suspension.
- Camera marker shots are authored fixed poses; automatic shot selection is not included.
- Browser, recording, real-GLB end-to-end, and Android performance acceptance remain outstanding.
- Route and camera metadata are exported to the environment package manifest; persistent authoring inside the SLI project document remains a separate integration item.

## Repository state

- Film Sandbox repository: `darkmatinz24-rgb/rea`
- Branch: `feature/environment-route-camera-runtime`
- Handoff commit: see the branch HEAD linked from the repository.
- SLI 3D Studio implementation is on its separate GitLab feature branch: `feature/environment-studio-mountain-highway`.

## Release decision

**Status: ready for controlled browser acceptance, not yet release-certified.**

No pull request was opened, no branch was merged, and no deployment was triggered by this work. Keep automatic deployment disabled until browser/device acceptance and an explicit release decision.
