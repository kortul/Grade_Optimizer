# QA Report — Ski-lift model readability in Skier mode (V285)

Date: 2026-12-02

## Checks updated
- Confirm the Skier profile saves the initial CameraOptics, Bloom, Bokeh, lens-pass, and shadow-map states.
- Confirm Skier mode bypasses Bloom and depth-of-field without disabling the whole CameraOptics pipeline.
- Confirm the lens/color pass remains in the render chain when CameraOptics was enabled before entering Skier mode.
- Confirm every saved pass state and the shadow-map state are restored on exit.
- Confirm the reduced render pixel ratio and forest billboard throttling remain in place.

## Scope / limitation
The patch changes the render-mode transition only; SkiLiftSystem station/support geometry and imported source materials are not rewritten.
Automated repository validation is expected to cover source contracts. A live visual regression could not be run in this session, so final confirmation should be made in the browser by comparing the same station/support from Overview and Skier modes.
