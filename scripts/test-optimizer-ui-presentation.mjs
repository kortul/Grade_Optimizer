import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const moduleMatch=html.match(/<script\s+type=["']module["']\s+id=["']gradeOptimizerAppModuleBootstrap["']\s+data-module-url=["']([^"']+)["']/i);
assert.ok(moduleMatch,'index must declare the active WebGPU app module');
const modulePath=moduleMatch[1].replace(/^\.\//,'').split('?')[0];
const app = readFileSync(new URL('../'+modulePath, import.meta.url), 'utf8');

test('visual defaults are 10% Original Terrain, 20% labels and 0% Queue 1 geometry', () => {
  assert.match(app, /labelOpacity:0\.2, stageOneGeometryOpacity:0/);
  assert.match(app, /terrainVisible:true, terrainOpacity:0\.1/);
  assert.match(html, /id="pTerrOp"[^>]*value="10"/);
  assert.match(html, /id="pLabelOp"/);
  assert.ok(app.includes('labelOpacityInput.value=String(Math.round(state.labelOpacity*100));'),
    'the active runtime must initialize the label slider from the 20% state default');
  assert.ok(app.includes("labelOpacityValue.textContent=Math.round(state.labelOpacity*100)+'%';"),
    'the displayed label percentage must be synchronized from the same runtime state');
  assert.match(html, /id="stageOneGeometryOpacity"[^>]*value="0"/);
  assert.match(html, /id="vTerrOp">10%/);
  assert.match(html, /id="vLabelOp">50%/);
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
  assert.match(legend,/id="stageTwoGeometryOpacity"[^>]*value="0"/);
  assert.match(legend,/id="vStageTwoGeometryOpacity">0%/);
  assert.doesNotMatch(legend,/Снежный рельеф/);
  assert.match(legend,/background:#ffe000/);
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
  assert.doesNotMatch(legend,/Освещённость солнца|100 000 lux/);
  assert.ok(legend.includes('Поворот света'));
  assert.ok(legend.includes('aria-label="Поворот света"'));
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
  assert.ok(/^app\.webgpu\.v\d+\.js$/.test(modulePath)&&/app\.webgpu\.v\d+\.js\?v=\d+/.test(moduleMatch[1]), 'active app entrypoint must load the cache-busted WebGPU version');
  assert.doesNotMatch(html, /renderer-bootstrap\.v1\.js|app\.v295\.js/, 'production must not load a WebGL app');
  assert.match(app, /optimize:true/, 'soil-balance auto-pick must be enabled by default');
  assert.match(html, /id="pOptimize" checked/, 'auto-pick checkbox must start checked');
  assert.match(moduleMatch[1],/^\.\/app\.webgpu\.v\d+\.js\?v=\d+$/);
});


test('toolbar icons share a size, online status is last, and flag cleanup sits beside the ruler',()=>{
  const toolbarStart=html.indexOf('<div id="sceneBar">');
  const layerPosition=html.indexOf('id="slopeLayersToggle"',toolbarStart);
  const onlinePosition=html.indexOf('id="multiplayerStatus"',toolbarStart);
  const nextViewControl=html.indexOf('id="sceneLayerSwitcher"',toolbarStart);
  assert.ok(toolbarStart>=0&&layerPosition>toolbarStart&&onlinePosition>layerPosition);
  assert.ok(nextViewControl>onlinePosition,'online status must be the final item in the top toolbar');
  const toolbar=html.slice(toolbarStart,nextViewControl);
  assert.doesNotMatch(toolbar,/id="clearMyFlags"/,'flag cleanup must not remain in the top toolbar');
  assert.ok(html.includes('class="multiplayer-status-icon"'),'online status must use a toolbar icon');
  assert.match(html,/#sceneBar #hardRefreshAppButton\.hard-refresh-button\{[^}]*width:38px!important[^}]*height:38px/s);
  assert.match(html,/#sceneBar #slopeLayersToggle\.slope-layers-icon-button\{[^}]*width:38px!important[^}]*height:38px/s);
  assert.match(html,/#sceneBar #multiplayerStatus\.multiplayer-status\{[^}]*width:38px[^}]*height:38px/s);
  const bottomStart=html.indexOf('<button id="measureBtn"');
  const bottomEnd=html.indexOf('<div id="screenshotStatus"',bottomStart);
  const bottom=html.slice(bottomStart,bottomEnd);
  assert.ok(bottom.indexOf('id="screenshotBtn"')>bottom.indexOf('id="measureBtn"'));
  assert.ok(bottom.indexOf('id="clearMyFlags"')>bottom.indexOf('id="screenshotBtn"'));
  assert.match(html,/#measureBtn\{right:70px!important\}/);
  assert.match(html,/#screenshotBtn\{right:124px!important\}/);
  assert.match(html,/#clearMyFlags\{[^}]*right:16px/s);
  assert.match(html,/#measureBtn,#screenshotBtn,#clearMyFlags\{[^}]*width:46px!important[^}]*height:46px!important/s);
});

console.log('Optimizer legend, default display, calculation order and cut-grid checks passed.');
