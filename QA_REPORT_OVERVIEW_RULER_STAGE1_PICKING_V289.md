# QA Report — Overview ruler opacity and Stage 1 Geo picking (V289)

Date: 2026-12-02

## Checks added
- Local ruler label material is pinned to 95% opacity.
- Shared / remote ruler label material is pinned to the same 95% opacity.
- General label opacity updates no longer traverse the ruler group.
- Overview ruler picking uses the complete visible geometry target list, including imported asset roots, and selects a valid nearest mesh-face intersection.
- Active HTML entrypoint points to `app.v289.js?v=325`.

## Automated validation
- Added `scripts/test-overview-measurement.mjs`.
- CI syntax checks now include `app.v289.js` and `multiplayer.v17.js`.
- Ski-lift wiring checks now reference `app.v289.js`.

## Not yet visually verified
- The live browser scene has not been manually clicked on Stage 1 Geo in this QA pass. Confirm the point marker lands on the visible Stage 1 surface and that a second point produces the expected line / distance / angle.
