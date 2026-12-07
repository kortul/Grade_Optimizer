import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [html,app,skierController]=await Promise.all([
  readFile(new URL('../index.html',import.meta.url),'utf8'),
  readFile(new URL('../app.webgpu.v6.js',import.meta.url),'utf8'),
  readFile(new URL('../skier-controller.v120.js',import.meta.url),'utf8')
]);

test('skier HUD removes the beginner headline and keeps camera shortcuts in a responsive grid',()=>{
  assert.doesNotMatch(html,/Твой первый спуск/);
  const hudStart=html.indexOf('<div id="skierHud"');
  const hudEnd=html.indexOf('<div id="skierRouteAssistPanel"',hudStart);
  const hud=html.slice(hudStart,hudEnd);
  assert.match(hud,/<kbd>F<\/kbd><span>1-Е ЛИЦО<\/span>/);
  assert.match(hud,/<kbd>C<\/kbd><span>3-Е ЛИЦО<\/span>/);
  assert.match(hud,/<kbd>Z<\/kbd><span>ВИД СВЕРХУ<\/span>/);
  assert.ok(hud.includes('Обычная езда'));
  assert.ok(hud.includes('Показать</span><kbd>H</kbd>'));
  assert.ok(html.includes('grid-template-columns:repeat(6,minmax(0,1fr))!important'));
  assert.ok(html.includes('max-height:min(72dvh,calc(100dvh - 104px))!important'));
  assert.ok(html.includes('overflow-y:auto!important'));
  assert.ok(html.includes('max-width:calc(100vw - 24px)!important'));
});

test('the piste picker opens on first low-altitude entry and on descent through 28m, then rearms above 32m',()=>{
  assert.ok(app.includes('const SKIER_AUTO_ROUTE_PICKER_ALTITUDE_METERS=28;'));
  assert.ok(app.includes('const SKIER_AUTO_ROUTE_PICKER_REARM_METERS=32;'));
  assert.ok(app.includes('maybeOpenSkierRoutePickerAtLowAltitude();'));
  const start=app.indexOf('function maybeOpenSkierRoutePickerAtLowAltitude(){');
  const end=app.indexOf('\nfunction openSkierRouteAssistPicker(){',start);
  assert.ok(start>=0&&end>start,'the low-altitude picker handler must exist');
  const handler=app.slice(start,end);
  assert.ok(handler.includes('skierController.position?.y'));
  assert.ok(handler.includes('previousAltitude===null'));
  assert.ok(handler.includes('previousAltitude>=SKIER_AUTO_ROUTE_PICKER_ALTITUDE_METERS'));
  assert.ok(handler.includes('altitude>=SKIER_AUTO_ROUTE_PICKER_REARM_METERS'));
  assert.ok(handler.includes('skierLowAltitudePickerOpenedForDescent'));
  assert.ok(handler.includes('openSkierRouteAssistPicker()'));
  const pickerOpen=app.slice(app.indexOf('function openSkierRouteAssistPicker(){'),app.indexOf('function sampleSkierCurveStartAfterDistance',app.indexOf('function openSkierRouteAssistPicker(){')));
  assert.ok(pickerOpen.includes('document.exitPointerLock?.()'),
    'the route picker must release the captured cursor so its buttons can be selected');
  assert.ok(app.includes('skierLowAltitudePickerLastY=routeStart.position[1]'),
    'the selected spawn baseline must prevent the same picker from reopening immediately');
});

test('isometric skier changes the actual on-screen cursor with steering direction',()=>{
  assert.doesNotMatch(html,/skierMouseSteerIndicator/);
  assert.ok(app.includes('function updateSkierSteeringCursor(){'));
  assert.ok(app.includes("left:'url("));
  assert.ok(app.includes("right:'url("));
  assert.ok(app.includes("center:'crosshair'"));
  assert.ok(app.includes("Math.abs(steer)<0.12?'center':steer<0?'left':'right'"));
  assert.ok(app.includes('canvas.style.cursor!==nextCursor'));
  assert.ok(app.includes('document.pointerLockElement!==canvas'));
  assert.ok(app.includes("renderer.domElement.style.cursor='default'"));
  assert.ok(skierController.includes("this.setCameraPresentation('isometric')"),
    'mouse route mode must continue to default to isometric camera');
});

test('fresh Overview sessions keep safety fences disabled while preserving a saved user preference',()=>{
  assert.ok(app.includes('let initialSafetyFencesVisible=false;'));
  assert.ok(app.includes("localStorage.getItem(SAFETY_FENCE_VISIBILITY_STORAGE_KEY)"));
  assert.match(html,/id="layerSafetyFencesVisible" type="checkbox"\/>/);
  assert.doesNotMatch(html,/id="layerSafetyFencesVisible" type="checkbox" checked/);
});

test('toolbar places Skier, Drone and Layers in order and keeps service icons behind a left chevron',()=>{
  const toolbarStart=html.indexOf('<div id="sceneBar">');
  const skier=html.indexOf('id="skierMode"',toolbarStart);
  const layers=html.indexOf('id="slopeLayersToggle"',toolbarStart);
  const drone=html.indexOf('id="droneModeButton"',toolbarStart);
  const drawer=html.indexOf('id="toolbarMoreToggle"',toolbarStart);
  const menu=html.indexOf('id="toolbarMoreIcons"',toolbarStart);
  assert.ok(toolbarStart>=0&&skier>toolbarStart&&drone>skier&&layers>drone);
  assert.match(html.slice(skier,menu),/id="skierMode"[\s\S]*?id="droneModeButton"[\s\S]*?id="slopeLayersToggle"/);
  assert.ok(drawer>drone&&menu>drawer);
  const more=html.slice(menu,html.indexOf('</div>',html.indexOf('id="multiplayerStatusText"',menu)));
  for(const id of ['hardRefreshAppButton','weatherToggle','editorToggle','multiplayerStatus'])assert.ok(more.includes('id="'+id+'"'));
  assert.ok(html.includes('path d="m15 18-6-6 6-6"'));
  assert.ok(html.includes("menu.classList.toggle('is-expanded',expanded)"));
  assert.ok(html.includes('.toolbar-more-icons{display:none'));
  assert.ok(html.includes('.toolbar-more-icons.is-expanded{display:flex}'));
  assert.ok(html.includes('M3 2v6h6'));
  assert.ok(html.includes('M21 22v-6h-6'));
});

test('the bottom-right ruler is left of the screenshot camera and the trash can remains at the right edge',()=>{
  assert.ok(html.includes('#measureBtn{right:124px!important}'));
  assert.ok(html.includes('#screenshotBtn{right:70px!important}'));
  assert.match(html,/#clearMyFlags\{[^}]*right:16px/s);
});

test('the route picker no longer shows the 7.5m explanatory sentence but still spawns 7.5m down the piste',()=>{
  assert.doesNotMatch(html,/Сначала выбери склон\. Лыжник появится на выбранной трассе примерно в 7,5 м от её начала\./);
  assert.doesNotMatch(app,/Выбери склон для перехода\. Лыжник появится примерно в 7,5 м от начала центральной линии\./);
  assert.ok(app.includes("skierRouteAssistStatusEl.textContent=''"));
  assert.ok(app.includes('sampleSkierCurveStartAfterDistance(orderedPoints,7.5)'));
});

test('the skier H panel contains one clean control section and no redundant route/lift buttons',()=>{
  const hudStart=html.indexOf('<div id="skierHud"');
  const hudEnd=html.indexOf('<div id="skierRouteAssistPanel"',hudStart);
  const hud=html.slice(hudStart,hudEnd);
  assert.doesNotMatch(hud,/skierRouteAssistToggle|skierRouteAssistDisable|skierEasyLiftAction|skierRouteAssistHint/);
  assert.doesNotMatch(hud,/<section class="mode-tutorial">/);
  assert.ok(hud.includes('<section class="mode-controls">'));
  assert.ok(hud.includes('id="skierSwitchDrone"'));
  assert.ok(hud.includes('id="exitSkier"'));
  assert.ok(html.includes('#skierHud .mode-hud-collapsible{grid-template-columns:minmax(0,1fr)!important;'));
});

test('drone H panel explains that V switches to the skier in isometric mode by default',()=>{
  const droneStart=html.indexOf('<div id="droneHud"');
  const droneEnd=html.indexOf('<div id="mobileControls"',droneStart);
  const drone=html.slice(droneStart,droneEnd);
  assert.ok(drone.includes('drone-mode-shortcut-note'));
  assert.ok(drone.includes('Вернуться к лыжнику в прежнем виде'));
  assert.ok(drone.includes('<kbd>V</kbd>'));
  assert.ok(drone.includes('title="Показать подсказки · H · V — прежний вид лыжника"'));
  assert.ok(drone.includes('<strong>Вернуться к лыжнику в прежнем виде</strong>'));
  assert.ok(app.includes("mode==='drone'?' · V — прежний вид лыжника':'"));
});


test('toolbar order is Skier, Drone, then Layers while service icons stay in the drawer',()=>{
  const toolbarStart=html.indexOf('<div id="sceneBar">');
  const skier=html.indexOf('id="skierMode"',toolbarStart);
  const drone=html.indexOf('id="droneModeButton"',toolbarStart);
  const layers=html.indexOf('id="slopeLayersToggle"',toolbarStart);
  const drawer=html.indexOf('id="toolbarMoreToggle"',toolbarStart);
  assert.ok(toolbarStart>=0&&skier>toolbarStart&&drone>skier&&layers>drone&&drawer>layers);
});

test('V and the Drone header button return to the saved skier view and preserve the active piste route',()=>{
  assert.ok(app.includes('function captureSkierDroneHandoffState(){'));
  assert.ok(app.includes('function restoreSkierDroneHandoffState(){'));
  assert.ok(app.includes("if(previousMode==='skier'&&mode==='drone')"));
  assert.ok(app.includes("if(previousMode==='drone'&&!skierSpawnHint&&skierDroneHandoffState)"));
  assert.ok(app.includes('skierController.setRouteAssist(saved.routeAssist.points'));
  assert.ok(app.includes('skierController.setCameraPresentation(cameraView)'));
  assert.ok(app.includes('saved.isometricCameraOrbitYaw'));
  assert.ok(app.includes("document.getElementById('droneSwitchSkier').addEventListener('click',()=>setSceneMode('skier'))"));
  assert.ok(html.includes('id="droneSwitchSkier" class="drone-skier-header-action"'));
  assert.ok(html.indexOf('id="droneSwitchSkier"')<html.indexOf('id="toggleDroneTutorial"'));
  assert.ok(html.includes('Вернуться к лыжнику в прежнем виде'));
  assert.ok(html.includes("if(event.code!=='KeyV'||event.repeat)return"));
});

test('the real isometric steering cursor refreshes after mouse movement and drone handoff',()=>{
  assert.ok(app.includes("window.addEventListener('mousemove',updateSkierSteeringCursor"));
  assert.ok(app.includes("window.addEventListener('pointermove',updateSkierSteeringCursor"));
  assert.ok(app.includes('restoreSkierDroneHandoffState();'));
  assert.ok(app.includes('updateSkierSteeringCursor();'));
});

test('the piste picker is top-aligned, fully expanded, scroll-free and uses half-size route buttons',()=>{
  assert.ok(html.includes('top:10px!important;left:50%!important'));
  assert.ok(html.includes('max-height:none!important'));
  assert.ok(html.includes('overflow-y:visible!important'));
  assert.ok(html.includes('grid-template-columns:repeat(3,minmax(0,1fr))!important'));
  assert.ok(html.includes('width:30px!important;min-width:30px!important;max-width:30px!important'));
  assert.ok(html.includes('height:30px!important;min-height:30px!important'));
});

test('piste picker reliably closes and is always dismissed before Slope Optimization',()=>{
  assert.ok(app.includes("panel.setAttribute('hidden','')"));
  assert.ok(app.includes("panel.style.setProperty('display','none','important')"));
  assert.ok(app.includes("document.getElementById('closeSkierRouteAssist')?.addEventListener('click',event=>"));
  assert.ok(app.includes('if(open)closeSkierRouteAssistPicker();'));
  assert.ok(app.includes("mode!=='skier'&&skierRouteAssistPanelEl&&!skierRouteAssistPanelEl.hidden"));
});


test('ski-lift visibility checkbox is inside the Layers popup and absent from both toolbar and project queue switcher',()=>{
  const toolbarStart=html.indexOf('<div id="sceneBar">');
  const toolbarEnd=html.indexOf('</div>',html.indexOf('id="toolbarMoreIcons"',toolbarStart));
  const toolbar=html.slice(toolbarStart,toolbarEnd);
  const menuStart=html.indexOf('<div id="slopeLayersPanel"');
  const menuEnd=html.indexOf('</div>',html.indexOf('id="layerSafetyFencesVisible"',menuStart));
  const menu=html.slice(menuStart,menuEnd);
  const projectSwitcherStart=html.indexOf('<div id="sceneLayerSwitcher"');
  const projectSwitcherEnd=html.indexOf('</div>',projectSwitcherStart);
  const projectSwitcher=html.slice(projectSwitcherStart,projectSwitcherEnd);
  assert.ok(menuStart>toolbarStart&&menuEnd>menuStart);
  assert.match(menu,/id="layerSkiLiftsVisible" type="checkbox" checked/);
  assert.match(menu,/for="layerSkiLiftsVisible"[\s\S]*?Подъёмники[\s\S]*?Станции, опоры, кресла и тросы/);
  assert.doesNotMatch(toolbar,/sceneLayerLifts|layerSkiLiftsVisible/);
  assert.doesNotMatch(projectSwitcher,/sceneLayerLifts|layerSkiLiftsVisible/);
  assert.doesNotMatch(html,/scene-layer-tools-stack|ski-lifts-toolbar-placement/);
  assert.ok(app.includes("target?.id==='layerSkiLiftsVisible'&&target.type==='checkbox'"));
  assert.ok(app.includes('syncSkiLiftLayerVisibility();'));
  assert.ok(app.includes('SKI_LIFTS_VISIBILITY_STORAGE_KEY'));
});

console.log('Skier HUD, low-altitude piste picker, toolbar drawer and default fence checks passed.');
