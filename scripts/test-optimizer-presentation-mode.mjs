import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../app.v284.js', import.meta.url), 'utf8');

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
  source.includes('state.optimizeMode=false;\n    syncEffectiveSunIntensityControls();\n    updateDaylight(state.dayTime);\n    syncStageOneShadowCasterOverrides();\n    syncSlopeBoundaryPreviewVisibility();\n    restoreStageOneGeometryOpacityOverrides();\n    applyTerrainLook();\n    applyDesignLook();\n    syncTreesVisibility();\n    syncSafetyFenceModeVisibility();'),
  'entering and leaving optimizer mode must apply and restore the temporary visibility overrides'
);

assert.ok(
  source.includes('state.optimizeMode = open;\\n  skiLiftSystem.setDisplayEnabled(!open);') &&
  source.includes('captureOverviewSnapshot();\\n    skiLiftSystem.setDisplayEnabled(true);'),
  'ski lifts must be hidden only in slope optimization and restored in every other scene mode'
);
console.log('Optimizer presentation visibility overrides passed.');

assert.ok(
  source.includes('No Stage 1 Slopes / AngledSlopes surface was indexed; optimizer continues without the existing-fill mask.') &&
  source.includes(".catch(error=>{\n    console.warn('[Grade Optimizer] Stage 1 existing-fill mask unavailable; optimizer continues without it.',error);\n    return null;"),
  'a missing or invalid Stage 1 lookup must not stop optimizer geometry and label generation'
);


assert.ok(
  source.includes('const effectiveOpacity=state.optimizeMode') &&
  source.includes(':1;') &&
  source.includes('material.opacity=effectiveOpacity') &&
  source.includes('material.transparent=transparent') &&
  source.includes('material.depthWrite=!transparent') &&
  source.includes('material.blending=THREE.NormalBlending') &&
  source.includes('material.side=THREE.DoubleSide') &&
  source.includes('material.alphaTest=0'),
  'Original Terrain must be fully opaque, depth-writing and double-sided outside optimizer mode'
);
assert.ok(
  source.includes('state.terrainVisible=overviewSnapshot.terrainVisible') &&
  source.includes('applyTerrainLook();\n}\nfunction applySkierPresentation()') &&
  source.includes('applyTerrainLook();\n  // Skier physics always needs its ground'),
  'Overview restore and Skier entry must reassert opaque terrain'
);
assert.ok(
  source.includes('function syncSlopeBoundaryPreviewVisibility()') &&
  source.includes("state.slopeBoundaryPreviewGroup.visible=state.optimizeMode&&state.mode==='overview'") &&
  source.includes("group.visible=state.optimizeMode&&state.mode==='overview'") &&
  source.includes('syncSlopeBoundaryPreviewVisibility();'),
  'Left / Right preview curves must only be visible in optimizer mode'
);
assert.ok(
  source.includes('state.terrainLabelsGroup.visible=state.optimizeMode&&state.terrainLabelsVisible') &&
  source.includes('state.designGroup.visible=state.optimizeMode&&state.designVisible') &&
  source.includes('state.labelsGroup.visible=state.optimizeMode&&state.labelsVisible'),
  'alignment labels, original soil elevations/slopes, new slope and segment grid must be optimizer-only'
);
const optimizerToggleStart=source.indexOf('async function setOptimizerOpen(open)');
const optimizerToggleEnd=source.indexOf('optimizerToggleButton.addEventListener',optimizerToggleStart);
const optimizerToggleSource=source.slice(optimizerToggleStart,optimizerToggleEnd);
assert.ok(
  optimizerToggleSource.includes('applyTerrainLook();') &&
  optimizerToggleSource.includes('applyDesignLook();'),
  'opening and closing the optimizer must immediately refresh its mode-scoped layers'
);
console.log('Optimizer-only terrain opacity and overlay visibility passed.');

assert.ok(
  /state\.optimizeMode=false;\s*syncEffectiveSunIntensityControls\(\);\s*updateDaylight\(state\.dayTime\);/.test(source),
  'switching directly from optimizer to Skier / Drone must immediately restore the 100% sunlight presentation'
);
