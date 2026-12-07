import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const [html,app]=await Promise.all([
  readFile(new URL('../index.html',import.meta.url),'utf8'),
  readFile(new URL('../app.webgpu.v6.js',import.meta.url),'utf8')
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

test('isometric skier mouse indicator points in the actual steering direction and stays centered at neutral',()=>{
  assert.ok(html.includes('id="skierMouseSteerIndicator" data-direction="center"'));
  const hudStart=html.indexOf('<div id="skierHud"');
  const hudHeader=html.slice(html.indexOf('<div class="mode-hud-header">',hudStart),html.indexOf('<div class="mode-hud-stats">',hudStart));
  assert.ok(hudHeader.includes('id="skierMouseSteerIndicator"'),'steering direction must remain visible when the tutorial is collapsed');
  assert.ok(app.includes("mouseDirection=Math.abs(mouseSteer)<0.12?'center':mouseSteer<0?'left':'right'"));
  assert.ok(app.includes("mouseDirection==='left'?'←':mouseDirection==='right'?'→':'⌖'"));
  assert.ok(html.includes('#skierMouseSteerIndicator[data-direction="center"]'));
});

test('fresh Overview sessions keep safety fences disabled while preserving a saved user preference',()=>{
  assert.ok(app.includes('let initialSafetyFencesVisible=false;'));
  assert.ok(app.includes("localStorage.getItem(SAFETY_FENCE_VISIBILITY_STORAGE_KEY)"));
  assert.match(html,/id="layerSafetyFencesVisible" type="checkbox"\/>/);
  assert.doesNotMatch(html,/id="layerSafetyFencesVisible" type="checkbox" checked/);
});

test('toolbar places Layers immediately after Skier and puts refresh, weather, settings and network behind a left chevron',()=>{
  const toolbarStart=html.indexOf('<div id="sceneBar">');
  const skier=html.indexOf('id="skierMode"',toolbarStart);
  const layers=html.indexOf('id="slopeLayersToggle"',toolbarStart);
  const drone=html.indexOf('id="droneModeButton"',toolbarStart);
  const drawer=html.indexOf('id="toolbarMoreToggle"',toolbarStart);
  const menu=html.indexOf('id="toolbarMoreIcons"',toolbarStart);
  assert.ok(toolbarStart>=0&&skier>toolbarStart&&layers>skier&&drone>layers);
  assert.match(html.slice(skier,menu),/id="skierMode"[\s\S]*?<\/div>\s*<button id="slopeLayersToggle"/);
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

console.log('Skier HUD, low-altitude piste picker, toolbar drawer and default fence checks passed.');
