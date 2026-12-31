import assert from 'node:assert/strict';
import {stats,caps} from './bench.mjs';
assert.throws(()=>stats([]));
assert.deepEqual(stats([4,1,3,2]),{n:4,median:2.5,p95:4});
assert.equal(stats(Array.from({length:20},(_,i)=>20-i)).p95,19);
assert.deepEqual(Object.values(caps).map(x=>Math.min(x,1.5)),[1.5,1,1.35,1.5]);
assert.ok(Object.values(caps).every(x=>Math.min(x,.72)===.72));

// Simulated renderer and clock ticks. No GPU performance claims.
const {mount}=await import('./bench.mjs');
globalThis.window=globalThis;
globalThis.devicePixelRatio=2;
globalThis.location={search:'?graphics205'};
globalThis.addEventListener=()=>{};
globalThis.document={
  createElement:()=>({style:{},children:[{},{},{}]}),
  body:{append(){}},addEventListener(){},querySelector:()=>null
};
let ratio=2;
const renderer={
  backend:{},shadowMap:{enabled:true},info:{memory:{}},domElement:{},
  setPixelRatio(value){ratio=value},getPixelRatio(){return ratio},setSize(){}
};
const matrix={elements:[1,0,0,1]};
const g=mount({renderer,camera:{matrixWorld:matrix,projectionMatrix:matrix},
  state:{root:true,mode:'overview'},visualComparison:{active:()=>false},view:{}});
const pending=g.suite();
for(let i=0;i<5;i++){
  const t=Math.ceil(performance.now());
  g.frame(t+100,500);
  g.frame(t+2100,10);
  g.frame(t+10100,20);
  await new Promise(resolve=>setImmediate(resolve));
}
await pending;
assert.deepEqual(g.report.samples.map(r=>r.ratio),[2,1,1.35,1.75,2]);
assert.deepEqual(g.report.samples.map(r=>r.shadows),[true,false,true,true,true]);
assert.ok(g.report.samples.every(r=>r.drawCalls.median===20&&r.frameMs.n===1));
const interrupted=g.suite();
document.hidden=true;
g.frame(performance.now(),0);
await interrupted;
assert.equal(g.report.failures.length,1);
assert.equal(g.report.samples.length,5);
assert.equal(ratio,2);
assert.equal(renderer.shadowMap.enabled,true);
