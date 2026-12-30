import assert from 'node:assert/strict';
import {stats,caps} from './bench.mjs';
assert.throws(()=>stats([]));
assert.deepEqual(stats([4,1,3,2]),{n:4,median:2.5,p95:4});
assert.equal(stats(Array.from({length:20},(_,i)=>20-i)).p95,19);
assert.deepEqual(Object.values(caps).map(x=>Math.min(x,1.5)),[1.5,1,1.35,1.5]);
assert.ok(Object.values(caps).every(x=>Math.min(x,.72)===.72));
