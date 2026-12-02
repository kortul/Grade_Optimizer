# QA Report — Ski-lift passenger boarding (V286)

Date: 2026-12-02

## Added coverage
- Lower- and upper-station boarding candidate selection within 10 m.
- No boarding outside the station interaction radius.
- Stable chair identity while the closed cable loop advances.
- Passenger seat position derived below the cable attachment anchor.
- Hidden lift routes cannot be boarded.
- E-key event, controller boarding/disembarking methods, application frame updates and HUD status wiring.

## Manual visual checks still required
- Confirm the 2.1 m default seat drop places the passenger exactly on the chair cushion of the published FBX asset.
- Test live boarding at the lower and upper stations, ride through the station turnaround, and disembark on the terrain.
- Confirm the terrain projection under the chair selects the intended piste where multiple terrain surfaces overlap.

The interaction path is implemented; exact visual seat alignment must be confirmed against the published chair FBX in the browser.
