import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
const activeAppFile=html.match(/(app\.webgpu\.v\d+\.js)\?v=\d+/)?.[1];
assert.ok(activeAppFile,'production entrypoint must declare its active WebGPU app module');
const app=await readFile(new URL('../'+activeAppFile,import.meta.url),'utf8');
const opticsFile=app.match(/from ['"]\.\/(camera-optics\.webgpu\.v\d+\.js)(?:\?v=\d+)?['"]/)?.[1];
assert.ok(opticsFile,'active WebGPU app must import a versioned Camera Lens adapter');
const optics=await readFile(new URL('../'+opticsFile,import.meta.url),'utf8');

test('production entrypoint loads the active versioned WebGPU app and Camera Lens adapter',()=>{
  assert.match(html,/app\.webgpu\.v\d+\.js\?v=\d+/);
  assert.ok(app.includes(opticsFile),'active app must load the discovered Camera Lens adapter');
  assert.match(opticsFile,/^camera-optics\.webgpu\.v\d+\.js$/);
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

test('piste and CAD annotations bypass global grading without disabling depth occlusion',()=>{
  assert.ok(optics.includes("convertToTexture, renderOutput\n} from 'three/tsl'"));
  assert.ok(optics.includes("overlayMask:vec4(0,0,0,0)"));
  assert.ok(optics.includes("scenePass.getTextureNode('overlayMask').r.greaterThan(0.5)"));
  assert.ok(optics.includes("renderOutput(current,toneMapping,outputColorSpace)"));
  assert.ok(optics.includes("renderOutput(beauty,THREE.NoToneMapping,outputColorSpace)"));
  assert.ok(optics.includes("overlayMask.select(annotationOutput,processedOutput)"));
  assert.ok(optics.includes("this.pipeline.outputColorTransform=false"));
});

test('skier performance profile bypasses Bloom and Bokeh without overwriting preferences',()=>{
  assert.match(optics,/setPerformanceProfile\(profile\)/);
  assert.match(app,/cameraOptics\.setPerformanceProfile\('skier'\)/);
  assert.match(app,/cameraOptics\.setPerformanceProfile\?\.\('default'\)/);
});
