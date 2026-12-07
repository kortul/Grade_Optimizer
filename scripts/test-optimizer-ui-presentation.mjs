import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../app.webgpu.v6.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('visual defaults are 10% Original Terrain, 20% labels and 0% Queue 1 geometry', () => {
  assert.match(app, /labelOpacity:0\.2, stageOneGeometryOpacity:0/);
  assert.match(app, /terrainVisible:true, terrainOpacity:0\.1/);
  assert.match(html, /id="pTerrOp"[^>]*value="10"/);
  assert.match(html, /id="pLabelOp"[^>]*value="20"/);
  assert.match(html, /id="stageOneGeometryOpacity"[^>]*value="0"/);
  assert.match(html, /id="vTerrOp">10%/);
  assert.match(html, /id="vLabelOp">20%/);
  assert.match(html, /id="vStageOneGeometryOpacity">0%/);
});

test('all visibility opacity sliders are grouped in the optimizer legend', () => {
  const start = html.indexOf('<div id="legend">');
  const end = html.indexOf('<button id="homeBtn"', start);
  const legend = html.slice(start, end);
  assert.match(legend, /id="pTerrOp"/);
  assert.match(legend, /id="pLabelOp"/);
  assert.match(legend, /id="stageOneGeometryOpacity"/);
  assert.match(legend, /Геометрия Очередь 1/);
  assert.doesNotMatch(legend, /Геометрия Stage 1/);
  const display = html.slice(html.indexOf('<h2>Отображение</h2>'), html.indexOf('<details><summary>Advanced</summary>'));
  assert.doesNotMatch(display, /type="range"/);
  assert.doesNotMatch(display, /id="pTerrOp"/);
});

test('the six display options are hidden from the left optimizer panel and remain in the legend', () => {
  assert.match(html, /id="optimizerDisplayPanel" class="group"/);
  assert.ok(html.includes('#app.optimizer-open #panel #optimizerDisplayPanel{display:none!important}'));
  const legendStart=html.indexOf('<div id="legend">');
  const legendEnd=html.indexOf('<button id="homeBtn"', legendStart);
  const legend=html.slice(legendStart,legendEnd);
  for (const id of ['legendPTerrain','legendPDesign','legendPLabels','legendPTerrainLabels','legendPTerrainSlopes','legendPGrid']) {
    assert.ok(legend.includes('id="' + id + '"'), id + ' must remain available in the legend');
  }
});
test('optimizer display switches and sun rotation are mirrored in the legend', () => {
  const start = html.indexOf('<div id="legend">');
  const end = html.indexOf('<button id="homeBtn"', start);
  const legend = html.slice(start, end);
  assert.ok(legend.includes('class="optimizer-legend-display"'));
  assert.ok(legend.includes('Отображение'));
  for (const id of ['legendPTerrain','legendPDesign','legendPLabels','legendPTerrainLabels','legendPTerrainSlopes','legendPGrid']) {
    assert.ok(legend.includes('id="' + id + '"'), id + ' must exist in the legend');
  }
  for (const label of ['Показать оригинальную почву','Показать новый склон','Показать подписи уклонов / высот','Оригинальные высоты почвы','Оригинальные уклоны оси','Сетка сегментов']) {
    assert.ok(legend.includes(label), label + ' must be shown in the legend');
  }
  assert.match(legend, /id="optimizerSunRotation"[^>]*min="0"[^>]*max="360"/);
  assert.ok(legend.includes('Освещённость солнца</span><strong>100 000 lux</strong>'));
  assert.ok(legend.includes('Коррекция North offset'));
  assert.ok(legend.includes('aria-label="Коррекция North offset"'));
  assert.ok(html.includes('#app.optimizer-open #legend .optimizer-legend-display{display:block}'));
  for (const [panel,mirror] of [
    ['pTerrain','legendPTerrain'],['pDesign','legendPDesign'],['pLabels','legendPLabels'],
    ['pTerrainLabels','legendPTerrainLabels'],['pTerrainSlopes','legendPTerrainSlopes'],['pGrid','legendPGrid']
  ]) {
    assert.ok(app.includes("['" + panel + "','" + mirror + "']"), panel + ' must be synchronized with the legend');
  }
});

test('calculation results are placed immediately after slope selection', () => {
  const slopeIndex = html.indexOf('<div id="slopeList"></div>');
  const statsIndex = html.indexOf('<div id="stats">');
  const settingsIndex = html.indexOf('<h2>Основные настройки</h2>');
  assert.ok(slopeIndex >= 0 && statsIndex > slopeIndex && statsIndex < settingsIndex);
  const calculationStart = app.indexOf("document.getElementById('stats').innerHTML=");
  const calculationEnd = app.indexOf("\n}", calculationStart);
  const calculation = app.slice(calculationStart, calculationEnd);
  const expectedOrder = ['Срезано:', 'Пригодно к использованию:', 'Насыпано:', 'Требуется привезти:', 'Останется вывезти:', 'Баланс:', 'Угол откоса:'];
  const positions = expectedOrder.map(label => calculation.indexOf(label));
  assert.ok(positions.every(position => position >= 0), 'all calculation lines must be present');
  assert.deepEqual(positions, [...positions].sort((a,b)=>a-b), 'calculation lines must follow the requested order');
  assert.equal((calculation.match(/class="stats-section"/g)||[]).length, 3, 'calculation must have three separated visual sections');
  assert.doesNotMatch(html, /Границы Left \/ Right/);
  assert.doesNotMatch(html, /A1 и B1 предварительно рассчитаны/);
});


test('debug output is cleared before every fresh optimizer calculation',()=>{
  assert.match(app,/function clearOptimizerDebug\(\)\{\s*dbgEl\.textContent='';\s*\}/);
  const applyStart=app.indexOf("document.getElementById('apply').addEventListener('click',()=>{");
  const applyEnd=app.indexOf("\n});",applyStart);
  const applyHandler=app.slice(applyStart,applyEnd);
  assert.ok(applyHandler.indexOf('clearOptimizerDebug();')>=0);
  assert.ok(applyHandler.indexOf('clearOptimizerDebug();')<applyHandler.indexOf("loadingEl.style.display='flex'"));
  const scheduleStart=app.indexOf('function scheduleRebuild(delay=150){');
  const scheduleEnd=app.indexOf('\nmap.forEach',scheduleStart);
  const scheduledRebuild=app.slice(scheduleStart,scheduleEnd);
  assert.ok(scheduledRebuild.indexOf('clearOptimizerDebug();')<scheduledRebuild.indexOf("loadingEl.style.display='flex'"));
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

test('labels at 20% remain visible rather than being hidden by the old 10% cutoff', () => {
  assert.match(app, /const hide=v<=0;/);
  assert.doesNotMatch(app, /const hide=v<=0\.1/);
});

test('segment grid is drawn above translucent Original Terrain in cut zones', () => {
  assert.match(app, /depthTest:false,depthWrite:false/);
  assert.match(app, /lines\.renderOrder=1000/);
  assert.match(app, /Grid lines must remain visible through the translucent Original Terrain/);
});

test('Scene Editor gear remembers a successful PIN in browser storage', () => {
  assert.match(app, /const SCENE_EDITOR_PIN_STORAGE_KEY='grade_optimizer_scene_editor_pin_verified_v1'/);
  const start = app.indexOf("editorToggleButton.addEventListener('click',()=>{");
  const end = app.indexOf("\ndocument.getElementById('closeEditor')", start);
  assert.ok(start >= 0 && end > start, 'Scene Editor gear click handler must exist');
  const handler = app.slice(start, end);
  assert.ok(handler.includes("localStorage.getItem(SCENE_EDITOR_PIN_STORAGE_KEY)==='true'"));
  assert.ok(handler.includes("const enteredPassword=window.prompt('Пароль для доступа к настройкам:');"));
  assert.ok(handler.includes("if(enteredPassword !== '1111')return;"));
  assert.ok(handler.includes("localStorage.setItem(SCENE_EDITOR_PIN_STORAGE_KEY,'true')"));
  assert.ok(handler.indexOf('if(open){') < handler.indexOf('setSceneMode'), 'PIN must be checked before the editor changes the active mode');
});

test('active application entrypoint and test suite are versioned consistently', () => {
  assert.ok(html.includes('id="gradeOptimizerAppModuleBootstrap"')&&/app\.webgpu\.v6\.js\?v=\d+/.test(html), 'active app entrypoint must load the cache-busted WebGPU version');
  assert.doesNotMatch(html, /renderer-bootstrap\.v1\.js|app\.v295\.js/, 'production must not load a WebGL app');
  assert.match(app, /optimize:true/, 'soil-balance auto-pick must be enabled by default');
  assert.match(html, /id="pOptimize" checked/, 'auto-pick checkbox must start checked');
  assert.match(html,/data-module-url="\.\/app\.webgpu\.v6\.js\?v=\d+"/);
});

console.log('Optimizer legend, default display, calculation order and cut-grid checks passed.');
