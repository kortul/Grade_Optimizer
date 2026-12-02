# Checkpoint — Overview ruler opacity and Stage 1 Geo picking (V289)

Date: 2026-12-02
Baseline: `app.v288.js` + `multiplayer.v16.js`
Target: `app.v289.js` + `multiplayer.v17.js`

## Requested behavior
- Ruler captions keep a fixed 95% opacity, regardless of the general `Лейблы` slider.
- The Overview ruler can place measurement points on visible Stage 1 Geo surfaces instead of picking only the underlying Terrain.

## Implementation
- Added `MEASURE_LABEL_OPACITY = 0.95` to the local ruler label material.
- Removed `measureGroup` from the global `applyLabelOpacity()` traversal so changes to the general label slider cannot overwrite ruler opacity.
- Added matching `SHARED_MEASUREMENT_LABEL_OPACITY = 0.95` to shared / remote ruler labels in `multiplayer.v17.js`.
- Changed ruler picking to use `getOverviewGeometryTargets()`, the same visible-geometry inventory used by Overview focus and shared flags. This includes imported asset roots from `state.importedAssets`, including Stage 1 Geo.
- The ruler now chooses the nearest valid mesh-face hit, rather than blindly taking the first intersection from only the base Terrain / design group.
- `index.html` now loads `app.v289.js?v=325`; the previous versioned files remain available for rollback.

## Regression coverage
- Added `scripts/test-overview-measurement.mjs` for the fixed local/shared ruler opacity and imported-geometry picker wiring.
- Updated the ski-lift wiring regression to read the active app v289.
- Added v289 / multiplayer v17 syntax checks and the ruler regression test to `.github/workflows/quality-check.yml`.

## Validation notes
- Code-level regression coverage is committed.
- A visual browser smoke test is still required to confirm the click result on the live Stage 1 Geo asset in the deployed scene.
