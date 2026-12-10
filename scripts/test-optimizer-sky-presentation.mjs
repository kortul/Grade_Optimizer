import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const activeAppFile=html.match(/data-module-url=["']\.\/(app\.webgpu\.v\d+\.js)\?v=\d+["']/)?.[1];
assert.ok(activeAppFile,'production index must load a versioned WebGPU app module');
const app=readFileSync(new URL('../'+activeAppFile,import.meta.url),'utf8');
const activeWeatherFile=app.match(/from ['"]\.\/(weather-system\.webgpu\.v\d+\.js)(?:\?v=\d+)?['"]/)?.[1];
assert.ok(activeWeatherFile,'active app must import a versioned WebGPU weather module');
const weather=readFileSync(new URL('../'+activeWeatherFile,import.meta.url),'utf8');
const workflow=readFileSync(new URL('../.github/workflows/quality-check.yml',import.meta.url),'utf8');

assert.ok(app.includes(activeWeatherFile),'active WebGPU app must load its discovered weather module');
assert.ok(app.includes("import * as THREE from 'three/webgpu'"));
assert.ok(weather.includes("import { SkyMesh } from 'three/addons/objects/SkyMesh.js'"));
assert.ok(weather.includes('this.skyMesh = new SkyMesh()'));
assert.ok(weather.includes('this.skyMesh.scale.setScalar(450000)'));
assert.ok(weather.includes('this.skyExposureUniform = uniform(0.045)'));
assert.ok(weather.includes('this.skyMesh.material.colorNode = this.skyMesh.material.colorNode.mul(this.skyExposureUniform)'));
assert.ok(weather.includes('this.skyMesh.sunPosition.value.copy(sunDirection).normalize()'));
assert.ok(weather.includes('this.skyMesh.cloudCoverage.value=skyCoverage'));
assert.ok(weather.includes('this.skyMesh.cloudDensity.value='));
assert.ok(weather.includes('this.skyMesh.showSunDisc.value=0'));
assert.ok(weather.includes('this.skyMesh.position.copy(this.cameraPosition)'));
assert.ok(weather.includes('this.skyBackgroundColor = new THREE.Color(0x3a83c8)'));
assert.ok(!weather.includes('skyDome')&&!weather.includes('skyCanvas')&&!weather.includes('skyTexture'));
assert.ok(weather.includes('this.params.clouds>=0.52'));
assert.ok(weather.includes('function buildCloudVolumeNode(u){'));
assert.ok(!/groundFog|GroundFog|ground fog/i.test(weather), 'ground fog implementation must be fully removed');
assert.ok(weather.includes("this.params = { ...WeatherSystem.PRESETS.light, preset: 'light', volumetrics: true }"));
assert.ok(html.includes('data-weather-preset="light"'));
assert.ok(html.includes('id="weatherVolumetrics" type="checkbox" checked'));

assert.ok(app.includes('latitude:60.52372')&&app.includes('longitude:29.80154'));
assert.ok(app.includes('timezoneOffsetHours:3')&&app.includes('northOffsetDegrees:254'));
assert.ok(app.includes('sunTemperatureKelvin:5600')&&app.includes('sunIlluminanceLux:100000'));
assert.ok(app.includes('geographicSunToSceneDirection(THREE,solar.azimuthDegrees,solar.elevationDegrees,northOffset+optimizerNorthAdjustment)'));
assert.ok(app.includes('sunPower:effectiveSunEnabled?1:0'));

assert.ok(app.includes('camera.far=Math.max(20000,diagonal*4)'));
assert.ok(app.includes('scene.fog = new THREE.Fog(0x7faedb, 14000, 56000)'));
assert.ok(app.includes('fogNear: 14000, fogFar: 56000'));
assert.ok(app.includes('scene.fog.near=Math.max(13000,diagonal*1.60)'));
assert.ok(app.includes('scene.fog.far=Math.max(52000,diagonal*9.2)'));
assert.ok(app.includes('const alpineFogColor=top.clone().lerp(horizon,0.58).lerp(new THREE.Color(0x4f9bdc),0.28).multiplyScalar(0.90)'));
assert.ok(app.includes('const optimizerSkyDarkening=optimizerPresentation?0.025:1'));
assert.ok(app.includes('const effectiveSkyTwilight=optimizerPresentation?twilight*0.12:twilight'));

assert.ok(workflow.includes('Verify native WebGPU SkyMesh against Three.js r187'));
assert.ok(workflow.includes('node scripts/test-optimizer-sky-presentation.mjs'));
assert.ok(weather.includes('this.skyMesh.turbidity.value = 1.05'));
assert.ok(weather.includes('1.0+atmosphericHaze*1.5+clouds*0.35+snowfall*1.0'));
assert.ok(weather.includes('this.skyMesh.rayleigh.value = 3.0'));
assert.ok(weather.includes('this.skyMesh.mieCoefficient.value = 0.0004'));
assert.ok(weather.includes('0.00035+atmosphericHaze*0.0015+clouds*0.0005+snowfall*0.0015'));
assert.ok(!/groundFog|GroundFog|Ground fog|Наземный туман/i.test(app+html));
console.log('Native r187 SkyMesh, reduced atmospheric haze, clear blue horizon, no ground fog, geographic sun and cloud regressions passed.');
