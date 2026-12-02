# Checkpoint — Ski-lift passenger boarding from Skier mode (V286)

Date: 2026-12-02
Baseline: `app.v285.js`
Target: `app.v286.js`

## Requested behavior
- Press `E` within 10 metres of either the lower or upper station to board a nearby moving chair.
- The passenger stays attached to the same chair index as it follows the full closed cable loop.
- Press `E` again to project the passenger's current chair position down to the loaded terrain and resume skiing there.
- Upper-station boarding uses the same path as lower-station boarding, including the return leg of the loop.

## Implementation
- SkiLiftSystem now finds the nearest available chair by station side and returns a passenger pose from the selected route/chair index and current phase.
- The chair seat position is derived from the exported attachment anchor with a configurable `passengerSeatDropMeters` and a 2.1 m fallback.
- SkierController handles the E key, suppresses skiing physics while seated, follows the seat each frame, and disembarks to the terrain under that seat.
- The app wires the interaction to both stations and exposes the E-key hint in the skier HUD.
- App module advanced to `app.v286.js`; controller module advanced to `skier-controller.v107.js`; ski-lift runtime cache key advanced to `?v=14`.

## Safety / expected behavior
- Boarding is allowed only when the skier is within 10 m of a station.
- A candidate chair must be within 70 m of that station's cable anchor.
- If no terrain surface is found below the chair, disembarking is rejected and the skier remains seated.
- Leaving Skier mode clears the temporary ride state with the controller stop flow.

## Validation
- Runtime test covers both station ends, the 10 m boarding radius, chair pose movement with loop phase, and hidden-lift rejection.
- Wiring test covers E-key handling, rider state, application update loop and HUD wiring.
