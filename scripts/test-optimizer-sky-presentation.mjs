import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../app.v265.js', import.meta.url), 'utf8');
const weather = readFileSync(new URL('../weather-system.v15.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const workflow = readFileSync(new URL('../.github/workflows/quality-check.yml', import.meta.url), 'utf8');

assert.match(app, /import \{ WeatherSystem \} from '\.\/weather-system\.v15\.js'/,
  'active app must use the weather module with temporary cloud visibility');
assert.equal((app.match(/camera\.far=Math\.max\(camera\.far\|\|0,20000,distance\+radius\*20\)/g)||[]).length,2,
  'both piste and editor camera framing must preserve the 16 km sky dome');
assert.match(weather, /this\.skyDomeGeometry = new THREE\.SphereGeometry\(16000/,
  'the test must track the actual 16 km sky dome radius');
assert.match(app, /const optimizerNightSky=state\.optimizeMode/,
  'optimizer must use its intentionally dark night-sky presentation');
assert.match(app, /sunDirection:optimizerNightSky\?optimizerNightSkyDirection:sunDir/,
  'optimizer night sky must show stars and a visible moon direction');
assert.match(app, /sunVisible:!optimizerNightSky&&sunEnabled/,
  'optimizer night presentation must not draw the daytime sun');
assert.match(app, /weatherSystem\.setCloudsVisible\(!open\);/,
  'optimizer entry/exit must hide and restore clouds without mutating weather values');

assert.match(weather, /this\.cloudsVisible = true/,
  'cloud visibility must default to the normal weather presentation');
assert.match(weather, /setCloudsVisible\(visible\)/,
  'weather system must expose a temporary cloud visibility API');
assert.match(weather, /this\.clouds\.forEach\(\(cloud,index\) => \{\s*cloud\.sprite\.visible = this\.cloudsVisible && index < active;/,
  'temporary override must hide individual cloud sprites');
assert.match(weather, /this\.cloudVolume\.visible=this\.cloudsVisible&&this\.sceneReady&&volumetrics&&coverage>0\.015/,
  'temporary override must hide volumetric clouds during weather updates');
assert.match(weather, /this\.cloudsVisible && this\.sceneReady && this\.params\.volumetrics/,
  'scene-ready updates must respect the temporary cloud override');

const methodStart=weather.indexOf('  setCloudsVisible(visible) {');
const methodEnd=weather.indexOf('\n  setCustom(values)',methodStart);
assert.ok(methodStart>=0&&methodEnd>methodStart,'temporary cloud API must be implemented');
const method=weather.slice(methodStart,methodEnd);
assert.match(method,/this\.params\.clouds/, 'cloud visibility override must not reset weather coverage');
assert.doesNotMatch(method,/applyWeather\(|this\.params\s*=/,
  'show/hide override must not mutate or persist the user's saved weather settings');

assert.match(html,/app\.v265\.js\?v=285/, 'index must activate the new sky module');
assert.match(workflow,/node scripts\/test-optimizer-sky-presentation\.mjs/,
  'sky presentation regression test must run in CI');

console.log('Optimizer sky framing, night presentation and temporary cloud visibility passed.');
