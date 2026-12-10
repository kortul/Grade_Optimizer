import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
assert.ok(html.includes('data-module-url="./app.webgpu.v14.js?v=1"'),
  'production index must load the physical-sky app build');
const app=readFileSync(new URL('../app.webgpu.v14.js',import.meta.url),'utf8');
const weather=readFileSync(new URL('../weather-system.webgpu.v5.js',import.meta.url),'utf8');
const workflow=readFileSync(new URL('../.github/workflows/quality-check.yml',import.meta.url),'utf8');

assert.ok(app.includes("from './weather-system.webgpu.v5.js?v=1'"));
assert.ok(app.includes("import * as THREE from 'three/webgpu'"));
assert.ok(weather.includes("import { SkyMesh } from 'three/addons/objects/SkyMesh.js'"),
  'WebGPU atmosphere must use the official Three.js r187 SkyMesh addon');
assert.ok(weather.includes('this.skyMesh = new SkyMesh()'));
assert.ok(weather.includes('this.skyMesh.scale.setScalar(450000)'));
assert.ok(weather.includes('this.skyMesh.material.colorNode = this.skyMesh.material.colorNode.mul(this.skyExposureUniform)'),
  'sky exposure must be local and must not reduce global scene exposure');
assert.ok(weather.includes('this.skyExposureUniform = uniform(0.045)'));
assert.ok(weather.includes('this.skyMesh.sunPosition.value.copy(sunDirection).normalize()'));
assert.ok(weather.includes('this.skyMesh.cloudCoverage.value=skyCoverage'));
assert.ok(weather.includes('this.skyMesh.cloudDensity.value='));
assert.ok(weather.includes('this.skyMesh.showSunDisc.value=0'));
assert.ok(weather.includes('this.skyMesh.position.copy(this.cameraPosition)'));
assert.ok(weather.includes('this.skyBackgroundColor = new THREE.Color(0x3a83c8)'));
assert.ok(!weather.includes('skyDome'));
assert.ok(!weather.includes('skyCanvas'));
assert.ok(!weather.includes('skyTexture'));

assert.ok(weather.includes("this.params = { ...WeatherSystem.PRESETS.light, preset: 'light', groundFog: false, volumetrics: true }"));
assert.ok(html.includes('id="weatherVolumetrics" type="checkbox" checked'));
assert.ok(html.includes('data-weather-preset="light"'));
assert.ok(weather.includes('this.params.clouds>=0.52'),
  'the wide TSL cloud slab must not render for the light alpine preset');
assert.ok(weather.includes('function buildCloudVolumeNode(u){'));
assert.ok(weather.includes('function buildGroundFogVolumeNode(u){'));
assert.ok(weather.includes('this.groundFogVolumeMaterial.colorNode=groundFogOutput.rgb'));
assert.ok(weather.includes('this.groundFogVolumeMaterial.opacityNode=groundFogOutput.a'));

assert.ok(app.includes('latitude:60.52372')&&app.includes('longitude:29.80154'));
assert.ok(app.includes('timezoneOffsetHours:3')&&app.includes('northOffsetDegrees:254'));
assert.ok(app.includes('sunTemperatureKelvin:5600')&&app.includes('sunIlluminanceLux:100000'));
assert.ok(app.includes('geographicSunToSceneDirection(THREE,solar.azimuthDegrees,solar.elevationDegrees,northOffset+optimizerNorthAdjustment)'));
assert.ok(app.includes('sunPower:effectiveSunEnabled?1:0'));

assert.ok(app.includes('scene.fog = new THREE.Fog(0x7faedb, 7000, 28000)'));
assert.ok(app.includes('fogNear: 7000, fogFar: 28000'));
assert.ok(app.includes('scene.fog.near=Math.max(6500,diagonal*0.80)'));
assert.ok(app.includes('scene.fog.far=Math.max(26000,diagonal*4.6)'));
assert.ok(app.includes('const alpineFogColor=top.clone().lerp(horizon,0.58).lerp(new THREE.Color(0x6f9fce),0.20).multiplyScalar(0.82)'));
assert.ok(app.includes('const optimizerSkyDarkening=optimizerPresentation?0.025:1'));
assert.ok(app.includes('const effectiveSkyTwilight=optimizerPresentation?twilight*0.12:twilight'));
assert.ok(app.includes('twilight:effectiveSkyTwilight,atmosphereStrength:optimizerPresentation?0:1'));

assert.ok(workflow.includes('node scripts/test-optimizer-sky-presentation.mjs'));
assert.ok(workflow.includes('Verify native WebGPU SkyMesh against Three.js r187'));
console.log('Native Three.js WebGPU SkyMesh, alpine-blue fog, geographic sun and cloud-visibility regressions passed.');
