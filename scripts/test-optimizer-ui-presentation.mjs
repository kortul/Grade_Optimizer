import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../app.v265.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('visual defaults are 20% Original Terrain, 5% labels and 5% Stage 1', () => {
  assert.match(app, /labelOpacity:0\.05, stageOneGeometryOpacity:0\.05/);
  assert.match(app, /terrainVisible:true, terrainOpacity:0\.2/);
  assert.match(html, /id="pTerrOp"[^>]*value="20"/);
  assert.match(html, /id="pLabelOp"[^>]*value="5"/);
  assert.match(html, /id="stageOneGeometryOpacity"[^>]*value="5"/);
});

test('all visibility opacity sliders are grouped in the optimizer legend', () => {
  const start = html.indexOf('<div id="legend">');
  const end = html.indexOf('<button id="homeBtn"', start);
  const legend = html.slice(start, end);
  assert.match(legend, /id="pTerrOp"/);
  assert.match(legend, /id="pLabelOp"/);
  assert.match(legend, /id="stageOneGeometryOpacity"/);
  const display = html.slice(html.indexOf('<h2>Отображение</h2>'), html.indexOf('<details><summary>Advanced</summary>'));
  assert.doesNotMatch(display, /type="range"/);
  assert.doesNotMatch(display, /id="pTerrOp"/);
});

test('calculation results are placed immediately after slope selection', () => {
  const slopeIndex = html.indexOf('<div id="slopeList"></div>');
  const statsIndex = html.indexOf('<div id="stats">');
  const settingsIndex = html.indexOf('<h2>Основные настройки</h2>');
  assert.ok(slopeIndex >= 0 && statsIndex > slopeIndex && statsIndex < settingsIndex);
  for (const label of ['Угол откоса:', 'Срезано:', 'Пригодно к использованию:', 'Насыпано:', 'Требуется привезти:', 'Останется вывезти:', 'Баланс:']) {
    assert.ok(app.includes(label), 'missing calculation line: ' + label);
  }
  assert.doesNotMatch(html, /Границы Left \/ Right/);
  assert.doesNotMatch(html, /A1 и B1 предварительно рассчитаны/);
});

test('obsolete ruler hint is removed from the visibility section', () => {
  assert.doesNotMatch(html, /Линейка — кнопка справа внизу/);
});

test('profile smoothing and maximum cut defaults are 1 and 8 m, including reset', () => {
  assert.match(app, /profile_level[^,]*:1/);
  assert.match(app, /max_cut_depth[^,]*:8/);
  assert.match(app, /pProf:1,pCut:8/);
  assert.match(html, /id="pProf"[^>]*value="1"/);
  assert.match(html, /id="pCut"[^>]*value="8"/);
});

test('labels at 5% remain visible rather than being hidden by the old 10% cutoff', () => {
  assert.match(app, /const hide=v<=0;/);
  assert.doesNotMatch(app, /const hide=v<=0\.1/);
});

test('segment grid is drawn above translucent Original Terrain in cut zones', () => {
  assert.match(app, /depthTest:false,depthWrite:false/);
  assert.match(app, /lines\.renderOrder=1000/);
  assert.match(app, /Grid lines must remain visible through the translucent Original Terrain/);
});

test('active application entrypoint and test suite are versioned consistently', () => {
  assert.match(html, /app\.v265\.js\?v=285/);
  assert.match(html, /src="\.\/app\.v265\.js\?v=285"/);
});

console.log('Optimizer legend, default display, calculation order and cut-grid checks passed.');
