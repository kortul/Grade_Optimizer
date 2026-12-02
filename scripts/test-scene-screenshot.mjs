import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const app = readFileSync(new URL('../app.v288.js', import.meta.url), 'utf8');

const ruler = html.indexOf('<button id="measureBtn"');
const screenshot = html.indexOf('<button id="screenshotBtn"');
assert.ok(ruler >= 0 && screenshot > ruler,
  'the screenshot button must be placed immediately beside the ruler button');
assert.match(html, /id="screenshotBtn"[^>]*title="Сохранить скриншот PNG"/);
assert.match(html, /aria-label="Сохранить скриншот сцены в PNG"/);
assert.match(html, /#screenshotBtn\{[^}]*right:70px/);
assert.match(html, /#screenshotBtn svg\{[^}]*width:24px/);
assert.match(html, /#app\.skier-mode #screenshotBtn/);
assert.match(html, /#app\.drone-mode #screenshotBtn/);
assert.match(html, /#app\.mobile-mode #screenshotBtn/);
assert.doesNotMatch(html, /#app\.optimizer-open[^{}]*#screenshotBtn/,
  'the screenshot button must remain available while slope optimization is open');

assert.ok(app.includes("const screenshotBtn=document.getElementById('screenshotBtn');"));
assert.ok(app.includes("cameraOptics.render(0,weatherSystem.sunGlow,controls.target);"),
  'the screenshot must render a fresh frame through the existing post-processing pipeline');
assert.ok(app.includes("renderer.domElement.toBlob(result=>") &&
  app.includes("},'image/png');"),
  'the viewport must be captured as a PNG blob');
assert.ok(app.includes("window.showSaveFilePicker({") &&
  app.includes("accept:{'image/png':['.png']}"),
  'supported browsers should open the native Save As picker with a PNG file type');
assert.ok(app.includes("link.download=filename;") &&
  app.includes("URL.createObjectURL(blob)"),
  'browsers without Save As picker support must download the PNG file');
assert.ok(app.includes("screenshotBtn?.addEventListener('click',saveSceneScreenshot);"));
assert.ok(app.includes("screenshotBtn.disabled=false;"),
  'the button must become available again after save or failure');

console.log('Scene screenshot button placement, PNG capture and save fallback passed.');
