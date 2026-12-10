import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const moduleMatch=html.match(/<script\s+type=["']module["']\s+id=["']gradeOptimizerAppModuleBootstrap["']\s+data-module-url=["']([^"']+)["']/i);
assert.ok(moduleMatch,'index must declare the active WebGPU app module');
const modulePath=moduleMatch[1].replace(/^\.\//,'').split('?')[0];
const app = readFileSync(new URL('../'+modulePath, import.meta.url), 'utf8');
const weather = readFileSync(new URL('../weather-system.webgpu.v4.js', import.meta.url), 'utf8');
const workflow = readFileSync(new URL('../.github/workflows/quality-check.yml', import.meta.url), 'utf8');
assert.ok(app.includes("import { WeatherSystem } from './weather-system.webgpu.v4.js?v=1';"));
assert.ok(weather.includes("this.params = { ...WeatherSystem.PRESETS.light, preset: 'light', groundFog: false, volumetrics: true }"),
  'fresh-install weather defaults must be light cloud cover with volumetric effects enabled');
assert.ok(html.includes('id="weatherVolumetrics" type="checkbox" checked'),
  'volumetric effects must be enabled in the default weather UI');
assert.ok(html.includes('data-weather-preset="light"'),
  'light cloud cover must remain the default weather preset');

assert.ok(app.includes('twilight:effectiveSkyTwilight,atmosphereStrength:optimizerPresentation?0:1'),
  'only optimizer mode may disable atmospheric haze');
assert.match(weather,/drawSky\(\{top,horizon,bottom,sunColor,sunStrength=1,sunPower=1,sunDirection,sunVisible=true,twilight=0,atmosphereStrength=1\}\)/);
assert.ok(weather.includes("from 'three/tsl'"),'WebGPU volumetrics must compile through Three.js TSL');
assert.ok(weather.includes('function buildCloudVolumeNode(u){'));
assert.ok(weather.includes('for(let i=0;i<6;i++)'));
assert.ok(weather.includes('const integratedDensity=float(0).toVar();'));
assert.ok(weather.includes('const forwardScatter=max(viewDirection.dot(lightDirection),0).pow(7)'));
assert.ok(weather.includes('forwardScatter.mul(u.rayStrength).mul(1.45)'));
assert.ok(weather.includes('function buildGroundFogVolumeNode(u){'));
assert.ok(weather.includes('const alpha=float(1).sub(exp(integratedDensity.mul(-15.0)))'));
assert.ok(weather.includes('this.groundFogVolumeMaterial.colorNode=groundFogOutput.rgb'));
assert.ok(weather.includes('this.groundFogVolumeMaterial.opacityNode=groundFogOutput.a'));
assert.equal((app.match(/camera\.far=Math\.max\(camera\.far\|\|0,20000,distance\+radius\*20\)/g)||[]).length,2);
assert.match(weather, /this\.skyDomeGeometry = new THREE\.SphereGeometry\(16000/);
assert.ok(app.includes('const optimizerSkyDarkening=optimizerPresentation?0.025:1'),
  '2.5% sky brightness is reserved for slope optimization');
assert.ok(app.includes('const effectiveSkyTwilight=optimizerPresentation?twilight*0.12:twilight'),
  'optimizer-only twilight suppression must not affect Overview / Skier / Drone');
assert.ok(app.includes('twilight:effectiveSkyTwilight,atmosphereStrength:optimizerPresentation?0:1'));
assert.ok(app.includes('scene.fog.color.copy(optimizerPresentation?horizon.clone().multiplyScalar(optimizerSkyDarkening):horizon)'));
assert.ok(weather.includes('new THREE.CanvasTexture(this.skyCanvas)'));
assert.ok(weather.includes('this.skyDomeMaterial = new THREE.MeshBasicMaterial'));
assert.ok(weather.includes('map: this.skyTexture'));
assert.ok(weather.includes('this.skyBackgroundColor.copy(horizon)'));
assert.ok(app.includes('latitude:60.52372')&&app.includes('longitude:29.80154'));
assert.ok(app.includes('timezoneOffsetHours:3')&&app.includes('northOffsetDegrees:254'));
assert.ok(app.includes('sunTemperatureKelvin:5600')&&app.includes('sunIlluminanceLux:100000'));
assert.ok(app.includes('function getEffectiveSunIntensityLux(){return RESORT_SOLAR.sunIlluminanceLux;}'));
assert.ok(app.includes('const optimizerNorthAdjustment=optimizerPresentation?(Number(state.optimizerSunRotation)||0):0'));
assert.ok(app.includes('geographicSunToSceneDirection(THREE,solar.azimuthDegrees,solar.elevationDegrees,northOffset+optimizerNorthAdjustment)'));
assert.ok(app.includes('sun.color.copy(sunColor)'));
assert.ok(app.includes('sunPower:effectiveSunEnabled?1:0'));
assert.ok(app.includes('const RENDERER_SUN_REFERENCE_LUX=100000'));
assert.match(app,/const effectiveSunIntensityScale=\(RESORT_SOLAR\.sunIlluminanceLux\/RENDERER_SUN_REFERENCE_LUX\)\*\s*\(optimizerPresentation\?2\.5:1\)/);
assert.ok(app.includes('sun.intensity=effectiveSunEnabled?daylight*effectiveSunIntensityScale*weatherLighting.direct:0'));
assert.ok(app.includes('hemisphere.intensity=(0.10+daylight*0.72)*weatherLighting.ambient*ambientFillScale'));
assert.ok(app.includes('renderer.toneMappingExposure=BASE_TONE_MAPPING_EXPOSURE*Math.pow(2,opticsSettings.exposure);'));
assert.doesNotMatch(app,/toneMappingExposure[^\n]*RESORT_SOLAR\.sunIlluminanceLux/,
  'photometric lux must never be used to divide the global output exposure');
assert.ok(weather.includes('toneMapped: true'),
  'the WebGPU sky dome must share the normal output transform with the rest of the scene');
assert.ok(app.includes('function setSolarMonth(month'));
assert.ok(app.includes('twilight:effectiveSkyTwilight'));


assert.ok(app.includes('function syncEffectiveSunIntensityControls()'));
assert.ok(app.includes('input.disabled=true;'));
assert.ok(app.includes("weatherSunIntensityInput.addEventListener('input',()=>syncEffectiveSunIntensityControls())"));
assert.doesNotMatch(app,/sunIntensityScale/);
assert.match(html,/id="weatherSunIntensity"[^>]*disabled/);
assert.match(html,/id="sceneSunIntensity"[^>]*disabled/);
assert.ok(app.includes("syncEffectiveSunIntensityControls();"));

assert.ok(app.includes('sunDirection:sunDir'));
assert.ok(app.includes('sunStrength:daylight'));


assert.doesNotMatch(app, /optimizerNightSky|optimizerNightSkyDirection/);
assert.ok(app.includes('scene.fog.color.copy(optimizerPresentation?horizon.clone().multiplyScalar(optimizerSkyDarkening):horizon)'));
assert.ok(app.includes('weatherSystem.setCloudsVisible(!open);'));
assert.ok(app.includes('weatherSystem.setVolumetricsVisible(!open);'));
const modeWeatherStart=app.indexOf('function applyModeWeatherDefault(){');
const modeWeatherEnd=app.indexOf('\n}',modeWeatherStart);
assert.ok(modeWeatherStart>=0&&modeWeatherEnd>modeWeatherStart,'normal scene modes must have a weather visibility restore function');
const modeWeatherSource=app.slice(modeWeatherStart,modeWeatherEnd);
assert.ok(modeWeatherSource.includes('const weatherVisible=!state.optimizeMode')&&
  modeWeatherSource.includes('weatherSystem.setCloudsVisible(weatherVisible)')&&
  modeWeatherSource.includes('weatherSystem.setVolumetricsVisible(weatherVisible)'),
  'clouds and volumetrics must be visible in Overview / Skier / Drone and hidden only in slope optimization');
assert.doesNotMatch(modeWeatherSource,/setPreset\(|setVolumetrics\(/,
  'mode changes must restore temporary rendering visibility without overwriting saved weather preferences');

assert.ok(app.includes("optimizerSunRotationInput.addEventListener('input'"));
assert.match(html, /id="optimizerSunRotation"[^>]*min="0"[^>]*max="360"/);
assert.ok(weather.includes('this.cloudsVisible = true'));
assert.ok(weather.includes('this.volumetricsVisible = true'));
assert.ok(weather.includes('setCloudsVisible(visible)'));
assert.ok(weather.includes('setVolumetricsVisible(visible)'));
assert.ok(weather.includes('this.cloudsVisible&&this.volumetricsVisible&&this.sceneReady&&'));
assert.ok(weather.includes('shouldRenderVolumetricClouds(this.params.clouds,volumetrics)'));
assert.ok(weather.includes('this.cloudVolume.visible=this.cloudsVisible&&this.volumetricsVisible&&this.sceneReady&&'));
assert.ok(weather.includes('this.volumetricsVisible&&this.sceneReady&&this.params.groundFog&&volumetrics'));
assert.ok(weather.includes('const visibleCloudCoverage=this.cloudsVisible?this.params.clouds:0'));
assert.ok(weather.includes('direct: this.THREE.MathUtils.clamp(1 - visibleCloudCoverage * 0.56'));
const cloudStart=weather.indexOf('  setCloudsVisible(visible) {');
const volumeStart=weather.indexOf('  setVolumetricsVisible(visible) {',cloudStart);
assert.ok(cloudStart>=0&&volumeStart>cloudStart);
const cloudVisibilityMethod=weather.slice(cloudStart,volumeStart);
assert.ok(cloudVisibilityMethod.includes('this.cloudsVisible = !!visible;'));
assert.ok(cloudVisibilityMethod.includes('this.cloudVolume.visible=this.cloudsVisible&&this.volumetricsVisible&&this.sceneReady&&'),
  'hiding clouds must hide the volumetric TSL cloud layer as well as sprite clouds');
assert.doesNotMatch(cloudVisibilityMethod,/applyWeather\(|this\.params\s*=/);
const volumeEnd=weather.indexOf('  setCustom(values)',volumeStart);
assert.ok(volumeStart>=0&&volumeEnd>volumeStart);
assert.doesNotMatch(weather.slice(volumeStart,volumeEnd),/applyWeather\(|this\.params\s*=/);
assert.match(html, /app\.webgpu\.v\d+\.js\?v=\d+/);
assert.doesNotMatch(html, /renderer-bootstrap\.v1\.js|app\.v295\.js/);
assert.match(workflow, /node scripts\/test-optimizer-sky-presentation\.mjs/);

assert.ok(app.includes('scene.fog = new THREE.Fog(0x9bb4c8, 4500, 22000);'),
  'clear alpine visibility should keep scene fog well beyond nearby slopes');
assert.ok(app.includes('fogNear: 4500, fogFar: 22000'),
  'weather presets should preserve the extended visibility range');
assert.ok(app.includes('dayTop:new THREE.Color(0x347fc9),dayHorizon:new THREE.Color(0xa8d4f2),dayBottom:new THREE.Color(0x87b6d8)'),
  'daylight sky palette should be clearly blue');
assert.ok(app.includes('dayHemisphere:new THREE.Color(0xd4e9ff)'));
assert.ok(app.includes('const warm=1-smooth01(-1,10,elevationDegrees);'),
  'golden-hour tint should fade by 10 degrees solar elevation');
assert.ok(weather.includes('const hazeAlpha=(0.006+sunStrength*0.010+twilight*0.045)*atmosphere;'),
  'daylight horizon veil should be subtle');

console.log('Clear alpine-blue daylight sky, reduced horizon veil, extended visibility and solar rendering checks passed.');