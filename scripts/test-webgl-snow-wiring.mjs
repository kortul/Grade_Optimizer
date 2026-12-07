import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app=readFileSync(new URL('../app.v295.js',import.meta.url),'utf8');
const productionHtml=readFileSync(new URL('../index.html',import.meta.url),'utf8');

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

assert.ok(productionHtml.includes('id="gradeOptimizerAppModuleBootstrap"'));
assert.match(productionHtml,/app\\.webgpu\\.v6\\.js\\?v=\\d+/,
  'production must load a versioned active WebGPU application module');
assert.ok(!productionHtml.includes('app.v295.js')&&!productionHtml.includes('renderer-bootstrap.v1.js'),
  'production must not load the archived WebGL app or its renderer bootstrap');

console.log('Archived WebGL snow implementation remains checked but is not loaded by production; WebGPU is the active renderer.');
