# QA Report — Remove legacy Maya elevation datum offset (V292)

Date: 2026-12-02

## Source review
- Active `app.v292.js`: no `ELEV_OFF` identifier and no `21.21` literal remains.
- Active shared ruler client `multiplayer.v19.js`: no `21.21` literal or shared elevation-offset constant remains.
- Active local and remote ruler point-height labels use raw world Y coordinates.
- Optimizer designed and source-terrain height overlays no longer add the old datum correction.
- Index activates `app.v292.js?v=328`.

## Preserved behavior
- Ruler label opacity remains fixed at 95%.
- Ruler point picking still uses all visible Overview geometry, including imported Stage 1 Geo.
- Text sprites remain visually lifted above the point / line; this is presentation placement, not a height-reading offset.

## Distinct, unrelated parameter
- Skier visual rig uses a 0.10 m visual clearance. It is not the obsolete Maya datum correction.

## Validation
- JavaScript syntax checks passed for the new active app and current multiplayer module.
- Automated ruler regression initially exposed an incorrect test selector range; the assertion was corrected to check the actual pointer handler / raw-Y expression.
- GitHub Actions was rerun for the corrected regression test; final result is pending at checkpoint creation.
