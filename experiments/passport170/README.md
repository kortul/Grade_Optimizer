# Светлое · Паспорт трассы · #170

Isolated review app based on 5421f328c691a10b20fb2be20da40e34ad585923. Serve the repository root with `python3 -m http.server 8000`. Open `http://localhost:8000/experiments/passport170/`. No build, third-party network imports, storage, editor session, app startup or deployment. Localhost or HTTPS is required for mesh checksum verification.

- Default uses current **axes** in data/slope-curves.json. Select a queue and route. Move over the profile to inspect, click or tap to focus, drag the chart after zooming, use the wheel or ±, or use arrows and Enter. Rotate by dragging the model. Click the coloured line to select a station. «Вернуться» restores the pre-focus camera. State is retained per route and queue until reload.
- `?edge` explicitly inspects **left edges**, using the real paired boundary publication and stage meshes. This QA mode never supplies a replacement axis. Edge length, slope and classification belong only to that edge. Shared IDs in this mode are pinned to this snapshot per scripts/queue2-geometry.mjs. Do not use it to classify runs.
- `?archive` uses the real historical A1 centre in assets/bak/slope1.curves.json, deliberately isolated from today's meshes and boundaries. `?archive&gap` omits heights at indices 96–110 in memory to exercise missing coverage. Neither mode edits any input.
- [Audit, validation and integration plan](AUDIT.md) · [model](model.js) · [production parity block](analysis.js) · [view](view.js) · [terrain](terrain.js) · [controller](app.js)

## Browser evidence

WebKitGTK captures. The 37,991,945-byte current centreline file could not be transferred into the test environment. No screenshot below claims to show current axis metrics.

| Geometry | Captures |
| --- | --- |
| H1 shared, left edge | [Overview 1280](captures/overview.jpg) · [Focus](captures/focus.jpg) · [Distribution 1920](captures/difficulty.jpg) · [Width 1440](captures/width.jpg) |
| Queue 2, left edges | [E1 1024](captures/queue2.jpg) · [H4 partial limits 768](captures/missing.jpg) · [H1 mobile 390](captures/mobile.jpg) |
| Archived A1 axis | [Profile](captures/archive.jpg) · [Controlled elevation gap](captures/gap.jpg) |

![Queue 2 E1 edge inspection](captures/queue2.jpg)

## Verification

Run from the root with Node 24.

```sh
node scripts/validate-project.mjs
node --test experiments/passport170/*.mjs
node --test scripts/test-queue2-optimizer.mjs scripts/test-slope-queue-ownership.mjs scripts/test-slope-difficulty.mjs
```

Open [test.html](test.html) over HTTP to exercise the edge workflow with actual canvas rendering. It reports synthetic pointer-to-next-animation-frame latency for 30 positions including scheduling time. Run at both narrow and desktop widths. The full axis regression automatically runs when the current sidecar is present. A skip is a review limitation.
