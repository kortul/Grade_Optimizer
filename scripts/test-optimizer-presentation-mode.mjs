import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../app.v256.js', import.meta.url), 'utf8');

assert.ok(
  source.includes('function syncTreesVisibility()') &&
  source.includes('state.forestGroup.visible=state.treesVisible&&!state.optimizeMode') &&
  source.includes('forest.visible=state.treesVisible&&!state.optimizeMode'),
  'trees must be hidden in optimizer mode, including when the forest is rebuilt'
);

assert.ok(
  source.includes('return !state.optimizeMode&&state.safetyFencesVisible'),
  'safety fences must be hidden while optimizer mode is active without changing their saved toggle'
);

assert.ok(
  source.includes('root.visible=(overview||rideMode)&&!state.optimizeMode') &&
  source.includes("const hidden=state.optimizeMode||state.mode==='skier'"),
  'slope-analysis geometry and angle/name labels must auto-hide in optimizer mode'
);

assert.ok(
  source.includes('syncTreesVisibility();\n  syncSafetyFenceModeVisibility();\n  applySlopeAnalysisLayerVisibility();') &&
  source.includes('state.optimizeMode=false;\n    restoreStageOneGeometryOpacityOverrides();\n    syncTreesVisibility();\n    syncSafetyFenceModeVisibility();'),
  'entering and leaving optimizer mode must apply and restore the temporary visibility overrides'
);

console.log('Optimizer presentation visibility overrides passed.');

assert.ok(
  source.includes('No Stage 1 Slopes / AngledSlopes surface was indexed; optimizer continues without the existing-fill mask.') &&
  source.includes(".catch(error=>{\n    console.warn('[Grade Optimizer] Stage 1 existing-fill mask unavailable; optimizer continues without it.',error);\n    return null;"),
  'a missing or invalid Stage 1 lookup must not stop optimizer geometry and label generation'
);
