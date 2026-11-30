import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../app.v252.js', import.meta.url), 'utf8');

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
  'slope analysis geometry and its CSS2D angle labels must be hidden in optimizer mode'
);

assert.ok(
  source.includes('syncTreesVisibility();\n  syncSafetyFenceModeVisibility();\n  applySlopeAnalysisLayerVisibility();') &&
  source.includes('state.optimizeMode=false;\n    syncTreesVisibility();\n    syncSafetyFenceModeVisibility();'),
  'entering and leaving optimizer mode must apply and restore the temporary visibility overrides'
);

console.log('Optimizer presentation visibility overrides passed.');
