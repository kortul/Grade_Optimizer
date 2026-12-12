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
assert.ok(weather.includes('this.skyExposureUniform = uniform(0.10)'));
assert.ok(weather.includes('>0.5?0.10:0.001125'));
assert.ok(weather.includes('const atmosphericSkyColorNode = this.skyMesh.material.colorNode'));
assert.ok(weather.includes('const viewDirection = normalize(positionWorld.sub(cameraPosition))'));
assert.ok(weather.includes('const belowHorizon = float(1).sub(smoothstep(-0.055,0.035,viewDirection.y))'));
assert.ok(weather.includes('const horizonBlue = vec3(0.42,0.66,1.02)'));
assert.ok(weather.includes('const nadirBlue = vec3(0.18,0.39,0.78)'));
assert.ok(weather.includes('this.skyExposureUniform.div(0.10)'));
assert.ok(weather.includes('this.skyMesh.sunPosition.value.copy(sunDirection).normalize()'));
assert.ok(weather.includes('this.skyMesh.cloudCoverage.value=skyCoverage'));
assert.ok(weather.includes('this.skyMesh.cloudDensity.value='));
assert.ok(weather.includes('this.skyMesh.showSunDisc.value=0'));
assert.ok(weather.includes('this.skyMesh.position.copy(this.cameraPosition)'));
assert.ok(weather.includes('this.skyBackgroundColor = new THREE.Color(0x287fcf)'));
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
assert.ok(app.includes('scene.fog = null; // No distance haze: keep the alpine scene crisp.'));
assert.ok(!app.includes('new THREE.Fog(')&&!app.includes('scene.fog.near=')&&!app.includes('scene.fog.far='));
assert.ok(app.includes('const optimizerSkyDarkening=optimizerPresentation?0.025:1'));
assert.ok(app.includes('twilight:effectiveSkyTwilight,atmosphereStrength:optimizerPresentation?0:1'));
assert.ok(app.includes('top:top.clone().multiplyScalar(optimizerSkyDarkening)'));
assert.ok(app.includes('horizon:horizon.clone().multiplyScalar(optimizerSkyDarkening)'));
assert.ok(app.includes('bottom:bottom.clone().multiplyScalar(optimizerSkyDarkening)'));
assert.ok(app.includes('const effectiveSkyTwilight=optimizerPresentation?twilight*0.12:twilight'));

assert.ok(workflow.includes('Verify native WebGPU SkyMesh against Three.js r187'));
assert.ok(workflow.includes('node scripts/test-optimizer-sky-presentation.mjs'));
assert.ok(weather.includes('this.skyMesh.turbidity.value = 0.05'));
assert.ok(weather.includes('0.045+atmosphericHaze*0.045+clouds*0.035+snowfall*0.14'));
assert.ok(weather.includes('this.skyMesh.rayleigh.value=3.35'));
assert.ok(weather.includes('0.000004+atmosphericHaze*0.000006+clouds*0.000012+snowfall*0.00008'));
assert.ok(weather.includes('const zenithBlue = vec3(0.085,0.27,0.74)'));
assert.ok(weather.includes('const clearBlueMix = float(0.30).add(horizonInfluence.mul(0.66))'));
assert.ok(weather.includes('lerp(new THREE.Color(0x2b70b7),0.78)'));

assert.ok(weather.includes('vec3(0.48,0.59,0.72)'));
assert.ok(weather.includes('u.daylight.mul(0.58)'));
assert.ok(weather.includes('this.skyMesh.rayleigh.value = 3.0'));
assert.ok(weather.includes('this.skyMesh.mieCoefficient.value = 0.000005'));

assert.ok(!/groundFog|GroundFog|Ground fog|Наземный туман/i.test(app+html));
console.log('Native r187 SkyMesh, reduced atmospheric haze, clear blue horizon, no ground fog, geographic sun and cloud regressions passed.');
