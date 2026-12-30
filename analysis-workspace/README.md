# Светлое · unified analysis review

[Native terrain review, verification matrix and limits](NATIVE.md) · supersedes the earlier frame-based checkpoint.

[Entry](../analysis-integration.html) · [Screenshots](evidence/) · [Browser test](browser.py) · [Export reconciliation](reconcile.mjs)

Serve the repository root over localhost or HTTPS. Open /analysis-integration.html and click АНАЛИЗ. The branch is a review candidate only. No Pages rollout. The project requires WebGPU and the production import map requires access to jsDelivr.

## Integration audit and rollback

Main 5421f328c691a10b20fb2be20da40e34ad585923 already includes #194. #193, #195 and #196 were open at audit. AI_START_HERE still describes v70. The three v78 references in index.html (including dynamic bootstrap) are authoritative. The experimental copy loads app.analysis.v78.1.js, derived from app.webgpu.v78.js?v=7. Both use Three r187, weather v8, lift v14, skier v123, drone v79, camera optics v7 and mound tab v5. No rendering work from the four #179 branches, later startup builds or CPU changes was merged.

Main is an ancestor of ccd0ef8. The chain runs through e10ce07 → 9eafc22 (F2/F3 station precision) → be8c82e → 8127a26 → ccd0ef8. Fast-forwarding kept one copy of each reviewed implementation. Production files and optimizer calculations are unchanged. Return to index.html for rollback. To discard all experiments use main. To resume from just the reviewed reports use ccd0ef8 on a new branch. No project data migration is needed.

| Component | Reuse and boundary |
|---|---|
| #169 06cf9bf | Reuse metric language and Russian number formatting. Bind totals directly to verified #188 rows. Keep the synthetic quantity packages, independent GLB viewer, local selection state and global CSS out. |
| #170 / #181 | catalog binds queue, ownership, curve ID and source path. profile normalizes direction, keeps endpoints and screens pair continuity. screen provides intervals, extrema and unavailable reasons. Skip the prototype viewer, camera and duplicate workers. Never use a display name as a join key. |
| #177 d0af075 | Reuse IndexedDB optimistic tokens and fallback through an injected validator. The original svetloe-local-177 and #188 draft clone use demo m³ inputs. Keep those drafts separate. A real review scenario filters flagged interval lengths only. It never changes geometric criteria, extrema or missing checks. |
| #186 ffe9809 | Reuse signed direction logic. The historical H assets come from v5. Its own focus is followed by restoration of the saved A/B pose. The two-renderer GLB demo, illustrative surfaces and synthetic registry are excluded. Queue count change is a coverage difference, not an H quantity. |
| #188 / #192 | extract now accepts an optional profile observer. Both formats use prepare with the same IDs and stage. Lazy module workers retain native relative font and library URLs. The PDF worker sends progress before bytes. The optional plan diagram uses its own mesh decoder. Camera capture uses the live canvas and camera optics. No reports192-v1 settings or fixture imports are applied as project quantities. |

## Ownership and lifecycle

workspace.mjs owns one panel, queue filter, selected route, station, interval, tool, return state, draft and report controls. Only the historical tabs open the original mound controller. Other tabs keep the overview scene. Queue buttons and the selector switch actual layers. All/shared are aggregate filters over the active scene. Double-click near a projected axis in Трассы to select a sampled station. The slider interpolates full-resolution XYZ by downhill plan distance. Yellow indicates the nearest verified cross-section, orange the review interval. Projected picking uses a 14 px radius and does not resolve occlusion.

scene.mjs owns one removable Three group. A station change reuses the axis and marker. Closing restores camera and queue. Historical visibility and materials use the existing controller. Temporary graphics do not enter importedAssets or the explicit project snapshot. Scoped IDs and CSS avoid collisions with production #view and full-width button rules.

No analysis worker runs at overview startup. load.mjs checks the #181 reference revision and both source hashes before publishing. One pass extracts metrics, transferable Float64 axes, paired endpoints and thinned diagram paths. One in-memory result serves all tools. Jobs terminate on success, error or cancellation. Closing cancels unfinished work. Reopening a project invalidates the cache and active draft. An already open static publication does not poll for remote changes. A new publication needs matching hashes, a regenerated reference and review. Failure blocks dependent tools and leaves navigation and historical studies available. The project renderer still has its own geometry. The original 38 MB text is not reparsed separately by each analytical tab.

The only new persistent store is svetloe-review-intervals-v1. Drafts are revision-bound and explicit. Import generates a fresh ID. Reset returns to the publication without deleting the saved draft. Browser data is not written to the project folder. Existing ssgo_default_preset, layer preferences and optimizer persistence remain independent.

## Reproduce

Use Node 22+, Three 0.187.0 available to Node in a parent node_modules, Python 3 (also available as python3), openpyxl, Python Playwright and installed Chrome. Use LF checkout. On Windows the existing validator uses literal newlines and launches python3. All paths below start at repository root.

~~~sh
node scripts/validate-project.mjs
node --test scripts/test-analysis-startup.mjs scripts/test-explicit-project-save.mjs scripts/test-loading-*.mjs scripts/test-optimizer-earthwork-volumes.mjs scripts/test-optimizer-existing-fill-mask.mjs scripts/test-optimizer-soil-balance-objective.mjs scripts/test-slope-difficulty.mjs scripts/test-slope-queue-ownership.mjs scripts/test-queue2-*.mjs
node --test experiments/passport170/test.mjs experiments/passport170/mesh.test.mjs
(cd experiments/concerns181 && node --test test.mjs)
(cd experiments/export188 && node snapshot.mjs && node --test test.mjs && python -X utf8 verify.py)
(cd experiments/reports192 && node --test test.mjs)
node --test analysis-workspace/test.mjs
python -X utf8 analysis-workspace/browser.py
node analysis-workspace/reconcile.mjs
ISOLATED=1 python -X utf8 analysis-workspace/browser.py
~~~

Expand globs explicitly on Windows. The browser test starts a loopback server and saves downloads one directory above the repository unless REPORT_DIR is set. Use the same directory for reconciliation. ISOLATED=1 intercepts HTML for a scene spy and injects absent, partial and stale reference responses. Only unprefixed evidence from the full runtime is committed. verify.py checks both summary-only names through their real summary and warnings contract. The two tracked demos remain subject to all demo checks. Generate the original full workbook set with experiments/export188/browser.py when running the full legacy verifier.

## Verification and release gate

The hash-checked snapshot matched #181. Queue 1 has 22 available routes, Queue 2 has 44 including 27 own and 17 shared. The union is 49. All 49 have sustained grades. 35 have verified paired sections and 14 withhold them. There are 294 extrema, 5,555 paired rows, 447 flagged intervals and 63 unavailable checks. These are regression expectations for this publication only.

The project validator passed. Of 59 selected production tests, 58 passed. test-queue2-real-ground.mjs:34 fails with “A2 inconsistent boundary height” identically on clean main and integration with Three r187. No tolerance or optimizer changes were made. Passport including mesh checks 14/14, screening 12/12, workbook and PDF model tests 1/1 each, workspace 5/5. The workbook verifier passed the three tracked examples. The new reader check verifies F2 plan and descent metres, revision prefix, H1 shared identity, H4 missing warning, local Excel label and embedded JPEG in the presentation.

Full headless Chrome run, Windows, WebGPU with unsafe software fallback flags. No physical GPU qualification. Times are observations from one run, not service targets. Overview ready 10.101 s, first analysis including all screening 6.561 s, cached reopen 85 ms, F2 selection 28 ms. F2 passport 728 / 429 ms, XLSX 990 / 506 ms, camera presentation 436 ms. Two batches of 20 route/summary switches took 1.344 / 1.397 s. CDP post-GC heap was 266.29 → 266.50 → 266.57 MB and event listeners 713 → 716 → 713. This short run does not establish a long-term GPU memory bound. Worker peak, isolated screening time and cold device startup remain unmeasured.

[Overview](evidence/overview.jpg) · [Summary](evidence/summary.jpg) · [F2](evidence/F2.jpg) · [Concern](evidence/concern.jpg) · [Station and section](evidence/station.jpg) · [H4](evidence/H4.jpg) · [Scenario](evidence/scenario.jpg) · [Exports](evidence/reports.jpg) · [Historical A/B](evidence/comparison.jpg) · [Mobile](evidence/390.jpg)

The full browser run used the actual renderer, tested the six requested widths, H1 across queues, F2 and H4 exports, scenario copy and JSON round trip, H switching, optimizer UI and the application mode API for skier, drone and overview. Desktop width emulation is not device testing. The run logged one unclassified HTTP 404. Dense legacy labels and black slope faces remain visible at some distances. The overview screenshot follows a zoom-out. Recheck default camera framing and visibility on office and Mac hardware.

**Hold production.** Next work is to profile the initial all-route worker, split independent availability where safe, test stale or changed geometry during an active session and cover more device, explicit-save and camera transitions. Test arbitrary route subsets, selected viewpoints across scope changes, long sessions, denied storage and all report layouts. Current export scopes are one route or a stage/filter. The scenario is a review filter, not an engineering alternative. Historical H geometry has no verified quantity pairing. Do not mix it with route publications. Wait for #167/#171/#172 compatible Maya publication IDs, stage baselines, grading and ungraded surfaces, construction solids, material assumptions, registration, and crossing intent before enabling volumes, incremental grading, scenario earthworks or difference surfaces. No certification is implied.
