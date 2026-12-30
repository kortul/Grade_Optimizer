# Светлое · #167 · provisional receiver

In the isolated workspace open АНАЛИЗ → Отчёты → Насыпь → Загрузить тест.
Only this action reads fixtures167. The string model.txt stands in for parsed bytes.
Its loader supplies mock identity, frame and scale separately from selection.json and
result.json. Neither the displayed volume nor its dependencies describe the scene.
The only receiver export is DEMO-167.json. No changes to XLSX, PDF or project serialization.
The A1 helper and selection tests come from 055a82ae3179003828f566cf8eea5ccd99f2afa2.

Run node --test scripts/test-analysis-selection.mjs analysis-workspace/test-receiver.mjs.
With Playwright Chromium installed and python -m http.server 8071 running at root,
run python analysis-workspace/browser167.py. This exercises the extracted Reports
panel and actual download function in isolation. It does not exercise WebGPU or scene saves.

## Before accepting real data

1. Review Maya_Toolkit #77 and #87 jointly. Agree optional discovery path, schema/version,
   digest byte boundaries, unit source and transform, local frame ID, surface identities,
   revision ownership, date, fill scope, coverage denominator, precision and missing states.
   Do not relabel fixture data. Add a separately reviewed real schema adapter.
2. Obtain frozen Светлое terrain, baseline, graded mound and independent Maya report.
   Capture the exact parsed sourceBuffer before presentation offsets, hash it and compare
   with the independent publication manifest and result. Confirm scale with a known local
   distance. Reject unknown scale, 100× changes both ways and altered same-name bytes.
3. Bind currentAsset to actual model ownership. Clear on edits, reloads and selection
   changes. Validate stage, design, alternative, grading, baseline, reference, geometry,
   calculation, object and scope independently. Compare full-coverage m³ with Maya
   at agreed precision. Check zero, gaps and AA → AB → AA with delayed successes/errors.
   Keep survey, vertical datum and Atlas separate from local eligibility.
4. Open an older publication with network and IndexedDB tracing. Check progressive
   loading, zero automatic writes and no package fetch. Explicitly save a disposable
   copy, reopen and compare serialized scene and controls with base. Check camera,
   optimizer and multiplayer. Inspect XLSX/PDF for fixture leakage and compare real
   export provenance with the selected report. Hold production until these pass.
