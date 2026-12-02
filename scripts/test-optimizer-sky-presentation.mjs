import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const app = readFileSync(new URL('../app.v284.js', import.meta.url), 'utf8');
const weather = readFileSync(new URL('../weather-system.v17.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const workflow = readFileSync(new URL('../.github/workflows/quality-check.yml', import.meta.url), 'utf8');
assert.ok(app.includes("import { WeatherSystem } from './weather-system.v17.js';"));
assert.ok(weather.includes("this.params = { ...WeatherSystem.PRESETS.light, preset: 'light', groundFog: false, volumetrics: true }"),
  'fresh-install weather defaults must be light cloud cover with volumetric effects enabled');
assert.ok(html.includes('id="weatherVolumetrics" type="checkbox" checked'),
  'volumetric effects must be enabled in the default weather UI');
assert.ok(html.includes('data-weather-preset="light"'),
  'light cloud cover must remain the default weather preset');

assert.ok(app.includes('atmosphereStrength:optimizerPresentation?0:1'));
assert.match(weather,/atmosphereStrength=1/);
assert.match(weather,/const hazeAlpha=\(0\.025\+sunStrength\*0\.025\+twilight\*0\.075\)\*atmosphere/);
assert.match(weather,/\)\*atmosphere;[\s\S]*?if\(scatter>0\.001\)/);
assert.equal((app.match(/camera\.far=Math\.max\(camera\.far\|\|0,20000,distance\+radius\*20\)/g)||[]).length,2);
assert.match(weather, /this\.skyDomeGeometry = new THREE\.SphereGeometry\(16000/);
assert.ok(app.includes('const optimizerSkyDarkening=optimizerPresentation?0.025:1'));
assert.ok(app.includes('const effectiveSkyTwilight=optimizerPresentation?twilight*0.12:twilight'));
assert.ok(app.includes('twilight:effectiveSkyTwilight'));
assert.ok(app.includes('const effectiveSunIntensityScale=optimizerPresentation?2.5:1'));
assert.ok(app.includes('function getEffectiveSunIntensityPercent(){return state.optimizeMode?250:100;}'));
assert.ok(app.includes('function syncEffectiveSunIntensityControls()'));
assert.ok(app.includes('input.disabled=true;'));
assert.ok(app.includes("weatherSunIntensityInput.addEventListener('input',()=>syncEffectiveSunIntensityControls())"));
assert.doesNotMatch(app,/sunIntensityScale/);
assert.match(html,/id="weatherSunIntensity"[^>]*disabled/);
assert.match(html,/id="sceneSunIntensity"[^>]*disabled/);
assert.ok(app.includes("syncEffectiveSunIntensityControls();"));
assert.ok(app.includes('const effectiveSunRotation=optimizerPresentation?state.optimizerSunRotation:sunAzimuthOffset'));
assert.ok(app.includes('sunDirection:sunDir'));
assert.ok(app.includes('sunStrength:daylight'));
assert.ok(app.includes('sunPower:effectiveSunEnabled?effectiveSunIntensityScale:0'));
assert.ok(app.includes('sun.intensity=effectiveSunEnabled?daylight*effectiveSunIntensityScale*weatherLighting.direct:0'));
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
assert.ok(weather.includes('this.cloudsVisible&&this.volumetricsVisible&&this.sceneReady&&volumetrics&&coverage>0.015'));
assert.ok(weather.includes('this.volumetricsVisible&&this.sceneReady&&this.params.groundFog&&volumetrics'));
assert.ok(weather.includes('const visibleCloudCoverage=this.cloudsVisible?this.params.clouds:0'));
assert.ok(weather.includes('direct: this.THREE.MathUtils.clamp(1 - visibleCloudCoverage * 0.56'));
const cloudStart=weather.indexOf('  setCloudsVisible(visible) {');
const volumeStart=weather.indexOf('  setVolumetricsVisible(visible) {',cloudStart);
assert.ok(cloudStart>=0&&volumeStart>cloudStart);
assert.doesNotMatch(weather.slice(cloudStart,volumeStart),/applyWeather\(|this\.params\s*=/);
const volumeEnd=weather.indexOf('  setCustom(values)',volumeStart);
assert.ok(volumeStart>=0&&volumeEnd>volumeStart);
assert.doesNotMatch(weather.slice(volumeStart,volumeEnd),/applyWeather\(|this\.params\s*=/);
assert.match(html, /app\.v284\.js\?v=309/);
assert.match(workflow, /node scripts\/test-optimizer-sky-presentation\.mjs/);
console.log('Optimizer near-black sky without atmospheric haze, fixed 100% normal / 250% optimizer sun and temporary weather overrides passed.');