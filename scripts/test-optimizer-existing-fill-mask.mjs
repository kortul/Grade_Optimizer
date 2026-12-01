import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { activeEarthworkFraction, EXISTING_FILL_TOLERANCE_METERS, normalizeStageOneHeightForEarthwork, resolveOptimizerGroundHeight, sampleStageOneLookupHeight, STAGE_ONE_WEB_RENDER_LIFT_METERS } from '../optimizer-existing-fill-mask.v1.js';



test('samples Stage 1 builder output through its Slopes and AngledSlopes indexes',()=>{
  const slopes={cells:new Map()},angled={cells:new Map()};
  const visited=[];
  const lookup={byKind:{slopes,angled},stats:{triangleCount:123}};
  const height=sampleStageOneLookupHeight(lookup,12,34,(surface,x,z)=>{
    assert.equal(x,12);
    assert.equal(z,34);
    visited.push(surface);
    if(surface===slopes)return 104.25;
    if(surface===angled)return 107.5;
    return null;
  });
  assert.deepEqual(visited,[slopes,angled]);
  assert.equal(height,107.5,'highest indexed Stage 1 surface must be returned');
});

test('Stage 1 lookup sampling returns null when neither material index contains a hit',()=>{
  const lookup={byKind:{slopes:{cells:new Map()},angled:{cells:new Map()}},stats:{triangleCount:0}};
  assert.equal(sampleStageOneLookupHeight(lookup,0,0,()=>null),null);
});

test('low-level Stage 1 spatial indexes remain supported directly',()=>{
  const index={cells:new Map()};
  assert.equal(sampleStageOneLookupHeight(index,1,2,()=>99),99);
});

test('the existing Stage 1 top surface becomes the optimizer working ground, not the terrain underneath it',()=>{
  const original=100;
  const normalizedStageOne=normalizeStageOneHeightForEarthwork(105.10);
  assert.equal(resolveOptimizerGroundHeight(original,normalizedStageOne),105);
  assert.equal(activeEarthworkFraction([normalizedStageOne],[original]),0,
    'the same existing fill remains excluded from new earthwork quantities');
});

test('Original Terrain remains the working ground when Stage 1 is missing, lower, or within tolerance',()=>{
  assert.equal(resolveOptimizerGroundHeight(100,null),100);
  assert.equal(resolveOptimizerGroundHeight(100,99),100);
  assert.equal(resolveOptimizerGroundHeight(100,100.04),100);
  assert.equal(resolveOptimizerGroundHeight(100,100.08),100.08);
});

test('the 10 cm web-only Stage 1 display lift is removed before the existing-fill comparison',()=>{
  assert.equal(STAGE_ONE_WEB_RENDER_LIFT_METERS,0.10);
  const original=100;
  const webDisplayedStageOne=100.10;
  const comparable=normalizeStageOneHeightForEarthwork(webDisplayedStageOne);
  assert.equal(comparable,original);
  assert.equal(activeEarthworkFraction([comparable],[original]),1);
});

test('real Stage 1 fill remains excluded after removing the web-only display lift',()=>{
  const comparable=normalizeStageOneHeightForEarthwork(105.10);
  assert.equal(comparable,105);
  assert.equal(activeEarthworkFraction([comparable],[100]),0);
});

test('a Stage 1 surface fully above Original Terrain is excluded from all earthwork volume',()=>{
  assert.equal(activeEarthworkFraction([112,111,113,109,115],[100,101,102,100,103]),0);
});

test('a Stage 1 surface below or level with Original Terrain remains eligible for calculation',()=>{
  assert.equal(activeEarthworkFraction([99,100,99.9,100.04],[100,100,100,100]),1);
});

test('only the portion already raised by Stage 1 is removed from the sampled area',()=>{
  assert.equal(activeEarthworkFraction([112,111,null,99,104],[100,100,100,100,100]),0.4);
});

test('missing Stage 1 samples do not erase calculations outside the Stage 1 mesh footprint',()=>{
  assert.equal(activeEarthworkFraction([null,null],[100,100]),1);
  assert.equal(activeEarthworkFraction([],[]),1);
});

test('the mask uses a small tolerance to avoid classifying floating point noise as existing fill',()=>{
  assert.equal(EXISTING_FILL_TOLERANCE_METERS,0.05);
  assert.equal(activeEarthworkFraction([100.02,100.08],[100,100]),0.5);
});

test('the optimizer applies the mask to both corridor cells and outer-slope ray segments',()=>{
  const app=readFileSync(new URL('../app.v261.js',import.meta.url),'utf8');
  assert.match(app,/sampleStageOneSurfaceHeight/);
  assert.match(app,/sampleStageOneLookupHeight\(/);
  assert.match(app,/normalizeStageOneHeightForEarthwork\(sampled\)/);
  assert.match(app,/STAGE_ONE_WEB_RENDER_LIFT_METERS/);
  assert.match(app,/new Engine\(P,terrainUp,slopeOptimizerStageOneSurfaceLookup\)/);
  assert.match(app,/this\.coreEarthworkWeights/);
  assert.match(app,/const v=df\*this\.cellArea\[i\]\[j\]\*weight/);
  assert.match(app,/this\.earthworkFraction\(\[/);
  assert.match(app,/\*weight;\s*if\(v>=0\)fill\+=v;else cut-=v;/);
  assert.match(app,/await ensureSlopeOptimizerStageOneSurfaceLookup\(\)/);
});
