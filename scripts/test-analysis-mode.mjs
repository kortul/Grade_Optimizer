import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(path.join(root, 'app.webgpu.v72.js'), 'utf8');
const html = readFileSync(path.join(root, 'index.html'), 'utf8');
const manifest = JSON.parse(readFileSync(path.join(root, 'clients/alpine-resort/scene.json'), 'utf8'));
const slopeCurves = JSON.parse(readFileSync(path.join(root, 'clients/alpine-resort/data/slope-curves.json'), 'utf8'));
const asset = manifest.assets.find(item => item.id === 'analysis_h_variant_1');

assert.ok(asset, 'Alpine Resort manifest must contain Analysis Variant 1');
assert.equal(asset.phase, 'analysis', 'Analysis Variant 1 must use its own phase');
assert.equal(asset.visible, true, 'Analysis Variant 1 must be available when its mode is entered');
const hCurves = slopeCurves.curves.filter(curve => {
  const id = String(curve.id || '').toLowerCase();
  const name = String(curve.name || '').toUpperCase();
  const sourcePath = String(curve.sourcePath || curve.projectedPath || '').replace(/[|\\\\]/g, '/').toLowerCase();
  return ['h1','h2','h3','h4','h5'].includes(id) && name === id.toUpperCase() &&
    curve.queue === 'shared' && sourcePath.includes('/shared/mound_1_and_2_sides/' + id);
});
assert.deepEqual(hCurves.map(curve => curve.name).sort(), ['H1','H2','H3','H4','H5'], 'Fresh angle analysis must select exactly the five current H centerlines');
assert.match(app, /phase==='analysis'\)return !!state\.analysisMode/, 'Analysis assets must be phase-gated');
assert.match(app, /loadAnalysisVariantAsset\(\)/, 'Variant must load on demand');
assert.match(app, /unloadAnalysisVariantAsset\(\)/, 'Variant must unload when Analysis is closed');
assert.match(app, /applyAnalysisVariantMaterial/, 'Variant must receive the pale blue-white material override');
assert.match(app, /#EAF9FF/, 'Variant material must be bright white-blue');
assert.match(app, /moundAnalysisVisibilityOverrides\\.set\\('slopes_stage1',false\\)/, 'The previous geometry must start hidden');
assert.match(app, /setMoundAnalysisAssetOpacity\\('analysis_h_variant_1',1\\)/, 'The new geometry must open fully visible');
assert.match(app, /buildAnalysisModeSlopeAnalysis/, 'Analysis mode must recalculate slope angles from exported centerlines');
assert.match(app, /analysis-mode-fresh-centerline-recalculation/, 'Fresh analysis must not use old cached slope statistics');
assert.match(app, /state\\.treesVisible&&!state\\.optimizeMode&&!state\\.analysisMode/, 'Trees must be hidden during Analysis');
assert.match(app, /designedQueue&&!state\\.analysisMode&&!state\\.optimizeMode&&state\\.safetyFencesVisible/, 'Safety fences must be hidden during Analysis');
assert.match(app, /!state\.optimizeMode&&!state\.analysisMode/, 'Parking lines must be hidden during Analysis');
assert.match(app, /getMode:\(\)=>state\.analysisMode\?'analysis':state\.mode/, 'Project annotations must be hidden in Analysis');
assert.match(app, /excludedAnalysisSpa=state\.analysisMode&&String\(asset\.id\|\|''\)==='spa'/, 'SPA must be hidden during Analysis');
assert.match(html, /id="analysisModeToggle"[^>]*>АНАЛИЗ<\/button>/, 'The top-level tab must be named АНАЛИЗ');
assert.ok(html.indexOf('id="optimizerToggle"') < html.indexOf('id="analysisModeToggle"'));
assert.ok(html.indexOf('id="analysisModeToggle"') < html.indexOf('id="overviewMode"'));
assert.match(html, /id="moundVariantOpacity"[^>]*value="100"/, 'The new variant must open at 100% opacity');
assert.match(html, /id="moundBaseVisible" type="checkbox"\/>/, 'The old geometry must be hidden by default');
assert.match(html, /app\.webgpu\.v72\.js\?v=1/, 'The production bootstrap must point to the new module');
console.log('✓ Analysis mode regression checks passed');
