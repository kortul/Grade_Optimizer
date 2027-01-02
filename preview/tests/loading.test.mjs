import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import assert from 'node:assert/strict';

const src=readFileSync(new URL('../app.analysis.v78.1.js',import.meta.url),'utf8');
const start=src.indexOf('  if(currentClientSlug){',src.indexOf("markStartup('terrainReady')"));
const end=src.indexOf('  if(startupReport.deviceLost)return;',start);
const run=Function('openClientWorkspace','events',`
  const currentClientSlug='sample', clientWorkspaceStatus=null, state={}, camera={
    updateProjectionMatrix(){},updateMatrixWorld(){}
  }, STRAIGHT_SLOPES_DEMO_MODE=false, QUEUE1_DEMO_MODE=true;
  let startupStage;
  function setSceneLoadingProgress(value){events.push(value)}
  function markStartup(name){events.push(name)}
  function syncViewportSize(){}
  function waitForRenderedFrames(n){events.push('frames:'+n)}
  function finishSceneLoading(){events.push(100)}
  return (async()=>{${src.slice(start,end)}})();
`);

test('project failures never render or complete the loading screen',async()=>{
  const events=[];
  await assert.rejects(run(async()=>false,events),/Проект sample/);
  assert.deepEqual(events,[50]);
});

test('project progress precedes frame confirmation and completion',async()=>{
  const events=[];
  await run(async(slug,{onProgress})=>{
    onProgress(65,'model');
    return true;
  },events);
  assert.deepEqual(events,[50,65,'workspaceReady',96,'frames:2','frames:1',100]);
});

import {sceneWindow} from '../scene-window.mjs';
test('overlap downloads, cap queued buffers, preserve scene order',async()=>{
  const starts=[],order=[];
  const loads=sceneWindow([1,2,3,4,5],async id=>{
    starts.push(id);
    if(id===1)await new Promise(r=>setTimeout(r,10));
    return id*10;
  });
  for await(const {entry,data} of loads){
    if(entry===1)assert.deepEqual(starts,[1,2,3]);
    order.push(data);
  }
  assert.deepEqual(order,[10,20,30,40,50]);
});
test('a later download failure surfaces at its own manifest slot',async()=>{
  const loads=sceneWindow([1,2,3],async id=>{if(id===2)throw Error('missing');return id});
  assert.equal((await loads.next()).value.entry,1);
  await assert.rejects(loads.next(),/missing/);
});
