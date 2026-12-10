import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
const entrypointMatch=html.match(/data-module-url="(\.\/app\.webgpu\.v\d+\.js(?:\?v=\d+)?)"/);
assert.ok(entrypointMatch,'the published page must declare its active WebGPU module URL');
const activeModulePath=entrypointMatch[1].split('?')[0].replace(/^\.\//,'');
const app=await readFile(new URL('../'+activeModulePath,import.meta.url),'utf8');

test('entering skier mode automatically enables safety fences even if Overview preference was off',()=>{
  const start=app.indexOf('async function setSceneMode(mode,{skierSpawnHint=null}={}){');
  const end=app.indexOf('\nfunction ensureSkierThirdPersonView(){',start);
  assert.ok(start>=0&&end>start,'scene mode switch handler must exist');
  const handler=app.slice(start,end);
  const skierBlock=handler.indexOf("if(mode==='skier'){");
  const enable=handler.indexOf('applySafetyFencesVisibility(true);',skierBlock);
  const presentation=handler.indexOf('applySkierPresentation();',skierBlock);
  assert.ok(skierBlock>=0&&enable>skierBlock&&presentation>enable,
    'enable the layer before applying skier presentation');
});

test('safety fences are rendered in skier mode and their build resumes after scene assets are ready',()=>{
  assert.ok(app.includes("return designedQueue&&!state.optimizeMode&&state.safetyFencesVisible&&['overview','skier','drone'].includes(state.mode);"));
  assert.ok(app.includes('if(state.safetyFencesVisible&&!state.safetyFenceGroup&&safetyFenceAutoStartAllowed){'));
  assert.ok(app.includes('if(!state.safetyFencesVisible)return;'));
  assert.ok(app.includes('buildSafetyFenceGroup(THREE,finalPlacements,texture,{visible:shouldRenderSafetyFences()})'));
});

test('published production page loads the active WebGPU entrypoint',()=>{
  const moduleUrl=entrypointMatch[1];
  assert.ok(html.includes(`const appUrl=new URL('${moduleUrl}',document.baseURI)`));
  assert.ok(html.includes('import(appUrl.href)'));
});
