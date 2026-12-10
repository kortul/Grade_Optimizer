import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [app,html]=await Promise.all([
  readFile(new URL('../app.webgpu.v11.js',import.meta.url),'utf8'),
  readFile(new URL('../index.html',import.meta.url),'utf8')
]);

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

test('published production page loads the updated WebGPU entrypoint',()=>{
  assert.ok(html.includes("new URL('./app.webgpu.v11.js?v=1',document.baseURI)"));
  assert.ok(html.includes("data-module-url=\"./app.webgpu.v11.js?v=1\""));
});
