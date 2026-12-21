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

test('Scene Look markup starts with optical effects off and Linear tone mapping selected',()=>{
  for(const id of ['sceneBloomEnabled','sceneFlareEnabled','sceneDirtEnabled','sceneVignetteEnabled','sceneChromaticEnabled','sceneDistortionEnabled','sceneGrainEnabled','sceneSharpnessEnabled']){
    const tag=html.match(new RegExp('<input id="'+id+'"[^>]*>'))?.[0]||'';
    assert.ok(tag,'missing UI toggle '+id);
    assert.ok(!tag.includes('checked'),'visual effect should start OFF: '+id);
  }
  assert.match(html,/value="linear" selected/);
  assert.match(html,/id="sceneGrain"[^>]*value="0"/);
});

test('Camera Lens neutral engineering defaults are used on a fresh browser profile',()=>{
  assert.match(app,/grade_optimizer_optics_v5/);
  assert.match(app,/bloomEnabled:false, bloom:0/);
  assert.match(app,/flare:false, flareStrength:0, dirtEnabled:false, dirt:0/);
  assert.match(app,/vignetteEnabled:false, vignette:0, chromaticEnabled:false, chromatic:0/);
  assert.match(app,/grainEnabled:false, grain:0, sharpnessEnabled:false, sharpness:0/);
  assert.match(app,/distortionEnabled:false, distortion:0/);
  assert.match(app,/shadowLift:0, highlightCompression:0/);
  assert.match(app,/contrast:100, saturation:100/);
  assert.match(app,/toneMapping:'linear'/);
  for(const key of ['bloomEnabled','dirtEnabled','vignetteEnabled','chromaticEnabled','distortionEnabled','grainEnabled','sharpnessEnabled']){
    assert.ok(app.includes(key),'missing saved switch '+key);
  }
  assert.match(app,/JSON\.stringify\(\{\.\.\.opticsSettings/);
  assert.match(app,/function applyOpticsSettingsFromProject\(saved\)/);
});

test('Camera Lens falls back to direct WebGPU rendering when its optional TSL pipeline fails',()=>{
  assert.ok(optics.includes('if(this.composerFailed||!this.enabled)'));
  assert.ok(optics.includes('this.composerFailureReason=String(error?.message||error)'));
  assert.ok(optics.includes('this.composerFailed=true'));
  assert.ok(optics.includes('this.renderer.render(this.scene,this.camera)'));
  assert.ok(optics.includes('Camera Lens pipeline failed; continuing with direct WebGPU rendering.'));
});

test('first-frame startup wait is bounded and reports captured WebGPU errors',()=>{
  assert.ok(app.includes('function waitForRenderedFrames(count=2,timeoutMs=20000)'));
  assert.ok(app.includes('WebGPU не отрисовал первый кадр за '));
  assert.ok(app.includes('Последняя ошибка WebGPU: '));
  assert.ok(app.includes("window.addEventListener('unhandledrejection'"));
});

test('CameraOptics constructor also starts with optional visual effects disabled',()=>{
  assert.match(optics,/this\.bloomPass=\{enabled:false\}/);
  assert.match(optics,/flareEnabled:false/);
  assert.match(optics,/chromaticEnabled:false/);
  assert.match(optics,/this\.saturation=uniform\(1\)/);
  assert.match(optics,/this\.contrast=uniform\(1\)/);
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
