# Светлое · Проверка трассы · #181

Run `python3 -m http.server 8181 --bind 127.0.0.1` from repository root and visit [the inspector](http://127.0.0.1:8181/experiments/concerns181/). Use localhost or HTTPS for the digest check. Choose queue, run, evidence and category. Click a result or pick a visible interval on the profile or axis. Ambiguous picks favor the closest interval and then its midpoint. Return restores the prior selection and camera with queue-wide filters. Sort magnitude within one category because units differ. The list includes extrema and unavailable checks as well as flags.

[Browser evidence](captures/) · [Machine report](report.json) · [Passport audit](../passport170/AUDIT.md)

## Publication audit

Main 5421f32 and passport e10ce07 differ only in experiments/passport170. Production index imports app.webgpu.v78.js?v=7. This sibling page uses the passport model, classifier and orthographic view directly. It never uses the optional edge mode, scenarios177 demonstration quantities, dashboard placeholders or visual offsets. The worker checks both source files by SHA-256 before building a per-publication cache. Reload for new data. Revalidate units, stage, alignment, ownership and diagnostics before updating pins. The report is for the pinned checkout only.

The full 37,991,945-byte curve file reproduced final distance excesses of 5.68434e-14 and 1.13687e-13 m. Assigning the exact final station restored F2 (110) and F3 (308) without tolerance changes. The passport normalizes high to low using known endpoints, drops identical repeats, rejects vertical ambiguities and uses binary interpolation. A purely uphill input needs external travel direction to distinguish it from a reversed downhill axis. The classifier retains source order and existing length shares, thresholds and average floor. No difficulty changes. Report length is horizontal XZ, ski is accumulated XYZ, reverse describes the source orientation. All 66 entries have continuous axis elevations and all three windows. 34 entries are reversed.

| Group | Entries | Verified pairs | Withheld |
|---|---:|---:|---:|
| I including shared |22|8|14|
| II own |27|27|0|
| II shared |17|6|11|
| Unique |49|35|14|

Shared objects are calculated once. Never join labels alone. The key contains queue, owner, ID and path. In I, A1 A4 A5 A6 B1 B3 C G1 G3 G4 H3 H4 H5 U1 lack accepted full profiles. The gate rejects incomplete, misaligned or folded pairs as a unit. This does not establish that physical boundaries are absent. No route has complete infrastructure checks. No global survey or local surface certification is implied.

## Measurement rules

All thresholds are exploratory project assumptions. No regulatory pass/fail rules are implemented. Values use metres, degrees and percentages. Each hit inherits route identity, coverage, criteria and source revision from its enclosing objects. Source vertices remain available in the original publication. No filtered elevations replace them.

* Positive grade is downhill. For each continuous measured block, evaluate a window whenever either endpoint is a vertex. The sliding elevation difference is piecewise linear between these events, so the two passes include every possible extreme value. Each endpoint lookup costs O(log n), total O(n log n) for fixed window count. A missing interval splits the domain. No short substitute. A tie shows one witness.
* Raw negative segments and 0–2% segments are grouped separately across at most 2 measured metres of interruption, minimum span 10 m including interruptions. Extrema include the interruption. The final 40 m is tagged for context. Check distribution areas, exits and intended speed manually.
* XZ is the plan, Y points up. With source travel +X, the generator calls +Z left, while physical right is travel cross up (+Z). Thus rightward drop is published Right Y minus Left Y, inverted for reversed travel. Divide by the paired plan chord, then take arctangent. Absolute 8% selects peak chords. Stage I display offset is removed by physical(). This is a boundary chord only. Local surface continuity inside the chord and center-to-edge slopes remain unverified.
* Width at or below 25 m or loss at least 20% from the station at or just upstream of 20 m back (clamped to start) selects constrictions. Groups span first to last qualifying station. A singleton has zero observed span. Before refers to the first baseline, after to the first sample at least 20 m beyond the last, null if absent. Peak rolling loss can differ from group loss. Inspect recovery, curves and station density before drawing conclusions.
* Compare adjacent 20 m chords at measured vertices, positive change means convex steepening, negative concave flattening. Report the largest absolute change in overlapping same-sign windows meeting 5° with the configured gap. This reduces short derivative noise but can merge successive events or miss a feature between vertices. It is not a radius or dynamic skier simulation.

## Evidence and dependencies

[ГОСТ Р 55881-2016, reproduced standard](https://files.stroyinf.ru/Data/628/62800.pdf) covers resort operations and marking including annex Д. It informs location references. Its present legal applicability and amendments require project review. [FIS Alpine ICR 2024, §703](https://assets.fis-ski.com/f/252177/x/8711974a95/icr_21-12-2024.pdf#page=90) discusses competition course width context, obstacle protection and terrain changes. These race considerations motivate inspecting approaches and recovery. No racing dimension is applied to public pistes. Neither reference establishes this tool's windows, crossfall, uphill, narrowing or transition triggers.

ski-lifts.json provides Y-up metre placements and templates for towers and stations. Safety fence modules generate display geometry. Parking curves provide plan context for roads and promenades. Scene buildings and water need verified footprints and vertical extents. Stage meshes include earthworks without a conflict policy for terraces or intentional contacts. Other axes have local XYZ but lack a junction graph and verified corridor volumes. None of these sources provides a complete stage-compatible clearance contract. The isolated crossing function tests finite line segments only, separates vertical evidence from plan overlap and accepts explicit junction intent. Parallel cases are indeterminate. No live conflict or proximity claims are made.

Request Maya object IDs, revision, scenario, units, transform, stage validity, physical solids or vertical intervals, surface masks, connection IDs, approved proximity criteria and travel direction. Then spatially index extents and inspect candidate segment pairs in 3D. For production, mount the panel behind an analysis flag, bind the dashboard selection key, isolate overlay disposal and camera history, and invalidate on asset or scenario change. Review with engineering before enabling.

## Reproduction and limits

From this directory run `node report.mjs`, `node --test test.mjs ../passport170/*.mjs` and `CHROME=/path/to/chromium python browser.py` with Python Playwright. From root run `node scripts/validate-project.mjs`. Browser tests use an ephemeral loopback server and check overflow, exceptions and restored camera pixels.

One Node 24 run measured 810 ms parse, 6.84 s full preparation and screening, 137 ms cached criteria change and 643 MB heap used after both passes. A separate cold F2 axis-only profile and screening took 185 ms excluding parse. Headless Chromium measured 15.28 s to first view, 655 ms for threshold submission to updated summary and 117 ms for an automated profile click including Playwright overhead. The 390 px check is desktop emulation. No handset, Safari or GPU timing. The worker keeps the UI responsive and sends selected geometry on demand, but full startup is expensive. Next split axes into lazy per-route chunks, store numeric station arrays compactly and stream a validated overview before detailed analysis. Avoid shipping this memory footprint to phones without profiling.
