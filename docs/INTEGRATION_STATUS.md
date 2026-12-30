# Светлое · Integrated Preview 1 · 30 December 2026

Review only on preview/web-204 via analysis-integration.html. Runtime pin for #205–207 is b68219d5c506a582740719a560ae209f980a2d4a. Later evidence commits change only tests, screenshots and this record. Roll back to #201 by switching checkouts.

Both #201 fc4100086f3e8ec34635684a3fa15f1ea918bf55 (+3) and #203 ef682a8e08f5e53fb40b83b736c4648822dd05a9 (+2) descend from #198 9e0ae75caf0de2070dfa40ccf214979ea0996d0e. Disjoint paths. Copied the complete #203 delta onto #201 and matched tree 3f4847523edffc581bf908eb704c72189904e5e8. This retains #193 startup, #195 difficulty tests and #196 CPU work. Production still imports v78?v=7. No release.

Reviewed separately, excluded both validation changes. #199 c903b14f0690f6230e392c257a9a81fae7ab87d4 documents r160 publication triangulation vs native r187 A2 drift (0.068044 mm maximum). #200 4b6274746ee7b4d0be3ebb5f62893e674b56f8c8 reports historical overlap and five lost hits against newer geometry. Preserve original tolerances. Refer grounding to #206.

## Reproduce from repository root

Node 24, three@0.187.0 in parent, Python Playwright, CHROME set to Chromium executable. Use a fresh reports directory.

```bash
(cd experiments/export188 && node snapshot.mjs)
node --test scripts/test-{analysis-selection,runtime-performance,startup-reliability,slope-difficulty,explicit-project-save,camera-optics-webgpu,skier-isometric-camera,slope-queue-ownership,queue2-optimizer}.mjs analysis-workspace/test*.mjs server/test/*mjs
node scripts/validate-project.mjs
python analysis-workspace/save204.py
export REPORT_DIR=$(mktemp -d)
ISOLATED=1 python analysis-workspace/browser.py
node analysis-workspace/reconcile.mjs
python analysis-workspace/candidate-smoke.py
```

97/97 and validator passed. Queue lists 22 and 44 (27 own + 17 shared). Simulated wipe and section transforms, camera restoration, controls, offline protocol, explicit-write guard and late selection rejection passed. Browser backup remains enabled. Chromium origin-private storage round-tripped the extracted snapshot writer across reload with changed settings and retained legacy references. This bypasses the OS picker and full scene loader.

Headless Chromium 158, isolated panel with simulated scene. Missing, partial and stale data rejected. Summary 11.52 s cold / 0.061 s warm. 33 listeners before and after 40 switches. [F2](../analysis-workspace/evidence/panel-F2.jpg), shared H1 across queues, [H4 warning](../analysis-workspace/evidence/panel-H4.jpg), [local draft](../analysis-workspace/evidence/panel-scenario.jpg) copy/import. [Synthetic receiver](../analysis-workspace/evidence/panel-receiver.jpg) fetched only on explicit request. Separate labelled JSON, unknown registration. Two PDFs and three XLSX passed reconciliation checks after demo. No real Maya quantities.

With localhost server on 8071 run analysis-workspace/browser167.py (Playwright Chromium, locally supplied executable). GET only, v1 IndexedDB draft reopened, 404 cleared export. On 8111 run python analysis-workspace/terrain-browser.py "$CHROME" for six worker lifecycle checks at 390/1440. Both passed.

## Independent review hold

Full entry without package reached drone then SwiftShader failed with Instance dropped in popErrorScope, also documented on #201. No native hardware result. #207 must repeat live wipe, section picks, camera return, controls, progressive load, folder save/reopen and external write monitoring on disposable data, live multiplayer and physical mobile after #205/#206. Real #167 requires parsed asset binding, independent scale evidence and Maya reconciliation.
