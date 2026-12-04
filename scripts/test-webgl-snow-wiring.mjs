import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app=readFileSync(new URL('../app.v295.js',import.meta.url),'utf8');
const bootstrap=readFileSync(new URL('../renderer-bootstrap.v1.js',import.meta.url),'utf8');

assert.ok(app.includes("from './stage-one-snow-materials.v1.js'"));
assert.ok(app.includes("from './ski-snow-trails.v1.js'"));
assert.ok(app.includes("bump.name='GO_Stage1_Slopes_Corduroy_Bump'"));
assert.ok(app.includes('applySnowCorduroyToStageOneAsset(root)'));
assert.ok(app.includes("if(category==='slope'&&isMayaStageOneFbx(root,file.name))"));
assert.ok(app.includes('if(stageOneShadowAsset){'));
assert.ok(app.includes('new SkiSnowTrailSystem(scene'));
assert.ok(app.includes('skierSnowTrails.update(skierController'));
assert.ok(app.includes('skierSnowTrails.setVisible'));

const terrainMaterialFactory=app.slice(
  app.indexOf('function setTerrainSnowMaterial'),
  app.indexOf('function applySnowCorduroyToStageOneAsset')
);
assert.ok(terrainMaterialFactory.length>0);
assert.ok(!terrainMaterialFactory.includes('bumpMap'),
  'Original Terrain must remain a smooth snow surface without corduroy bump');

assert.ok(bootstrap.includes("await import('./app.v295.js?v=333')"),
  'WebGL fallback must activate the cache-busted app containing the same snow improvements');

console.log('WebGL fallback: Slopes-only corduroy, Original Terrain without bump and dynamic skier grooves are wired.');
