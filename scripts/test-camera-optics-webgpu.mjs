import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [html,app,optics]=await Promise.all([
  readFile(new URL('../index.html',import.meta.url),'utf8'),
  readFile(new URL('../app.webgpu.v13.js',import.meta.url),'utf8'),
  readFile(new URL('../camera-optics.webgpu.v3.js',import.meta.url),'utf8')
]);

test('production entrypoint loads current WebGPU Camera Lens adapter',()=>{
  assert.match(html,/app\.webgpu\.v13\.js\?v=1/);
  assert.match(app,/camera-optics\.webgpu\.v3\.js/);
});

test('each Camera Lens strength slider has its own ON/OFF switch',()=>{
  const pairs=[
    ['sceneBloom','sceneBloomEnabled'],
    ['sceneFlare','sceneFlareEnabled'],
    ['sceneDirt','sceneDirtEnabled'],
    ['sceneVignette','sceneVignetteEnabled'],
    ['sceneChromatic','sceneChromaticEnabled'],
    ['sceneDistortion','sceneDistortionEnabled'],
    ['sceneGrain','sceneGrainEnabled'],
    ['sceneSharpness','sceneSharpnessEnabled']
  ];
  for(const pair of pairs){
    const slider=pair[0],toggle=pair[1];
    assert.ok(html.includes('id="'+slider+'"'),'missing slider '+slider);
    assert.ok(html.includes('id="'+toggle+'"'),'missing toggle '+toggle);
    assert.ok(app.includes("['"+toggle+"'"),'missing change handler '+toggle);
  }
  assert.match(html,/id="sceneBokeh"/);
  assert.match(html,/id="sceneOpticsEnabled"/);
});

test('Camera Lens state is persisted, migrated from v3 and restored from project settings',()=>{
  assert.match(app,/grade_optimizer_optics_v4/);
  assert.match(app,/grade_optimizer_optics_v3/);
  for(const key of ['bloomEnabled','dirtEnabled','vignetteEnabled','chromaticEnabled','distortionEnabled','grainEnabled','sharpnessEnabled']){
    assert.ok(app.includes(key),'missing saved switch '+key);
  }
  assert.match(app,/JSON\.stringify\(\{\.\.\.opticsSettings/);
});

test('WebGPU render graph includes real TSL lens effects and optional DOF',()=>{
  for(const marker of ['chromaticAberration(','lensflare(','lensDirt(','vignetteFalloff','film(','dof(','convertToTexture(','sampledImage.sample(','motionBlur(']){
    assert.ok(optics.includes(marker),'missing TSL effect '+marker);
  }
  for(const key of ['distortionEnabled','sharpnessEnabled','flareEnabled','dirtEnabled']){
    assert.ok(optics.includes('this._preferences.'+key),'missing effect state '+key);
  }
});

test('skier performance profile bypasses Bloom and Bokeh without overwriting preferences',()=>{
  assert.match(optics,/setPerformanceProfile\(profile\)/);
  assert.match(app,/cameraOptics\.setPerformanceProfile\('skier'\)/);
  assert.match(app,/cameraOptics\.setPerformanceProfile\?\.\('default'\)/);
});
