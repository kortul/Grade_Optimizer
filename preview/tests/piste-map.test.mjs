import test from 'node:test';
import assert from 'node:assert/strict';
import {PerspectiveCamera} from 'three/webgpu';
import {describePiste,fitPisteCamera} from '../piste-map.mjs';

test('world-space distance and downhill orientation preserve source points',()=>{
  const points=[[0,0,0],[3,4,0],[3,4,12]];
  const line=describePiste({curve:{points},reverse:true});
  assert.equal(line.length,17);
  assert.equal(line.drop,4);
  assert.equal(line.grade,Math.atan2(4,15)*180/Math.PI);
  assert.deepEqual(line.samples[0].toArray(),points[2]);
  assert.deepEqual(points[0],[0,0,0]);
});

test('pistes fit between header and launch panel at different aspect ratios',()=>{
  const points=[[0,25,-1350],[490,153,-1900],[1520,162,-860],[890,30,-420],[550,24,-812]];
  const {samples}=describePiste({curve:{points}});
  const camera=new PerspectiveCamera(50,1,1,20000);
  for(const [w,h] of [[1440,900],[390,840],[820,390]]){
    fitPisteCamera(camera,samples,w,h,80,150);
    for(const sample of samples){
      const p=sample.clone().project(camera);
      assert.ok(Math.abs(p.x)<1);
      const y=(1-p.y)*h/2;
      assert.ok(y>80&&y<h-150);
    }
  }
});
