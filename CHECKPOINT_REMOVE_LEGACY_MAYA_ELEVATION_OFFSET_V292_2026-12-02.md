# Checkpoint — Remove legacy Maya elevation datum offset (V292)

Date: 2026-12-02
Baseline: `app.v291.js` + `multiplayer.v19.js`
Target: `app.v292.js` + `multiplayer.v19.js`

## Finding
The legacy `+21.21 m` correction was not limited to the Overview ruler:
- Local ruler labels had an `ELEV_OFF` datum correction.
- Shared / remote ruler labels in `multiplayer.v17.js` added `21.21` directly.
- The active app's optimizer overlay label builder added `ELEV_OFF = 21.21` to designed centre / left / right heights and source-terrain elevations.

## Implementation
- Removed the ruler elevation offset completely; displayed point height now uses the sampled world Y value directly.
- The active app now imports `multiplayer.v19.js`, whose shared ruler labels also display raw point Y.
- Removed the optimizer overlay's `ELEV_OFF = 21.21` and all six uses. Both designed and original-terrain height labels now show their sampled / calculated values directly.
- Kept the ruler label opacity at 95% and preserved the visual label lift above the clicked surface (`+5 m` / `+7 m`); those only position the text sprites and are not measurement datum corrections.
- Updated `index.html` to load `app.v292.js?v=328`.

## Regression coverage
- `scripts/test-overview-measurement.mjs` now guards the whole active app against `ELEV_OFF` and `21.21`, and checks direct-Y local and shared ruler labels.
- Active app syntax / validator / ruler and ski-lift wiring tests track v292.

## Unrelated visual clearance
- `skier-controller.v110.js` contains `visualHeightOffset = 0.10`; this is a small avatar / ski-rig visual clearance, not the old 21.21 m terrain datum correction, and remains unchanged.

## Historical files
- Earlier numbered app and multiplayer files are kept as rollback snapshots. The active HTML entrypoint loads v292 and does not load the older offset-bearing release.
