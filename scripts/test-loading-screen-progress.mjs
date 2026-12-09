import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const moduleMatch=html.match(/<script\s+type=["']module["']\s+id=["']gradeOptimizerAppModuleBootstrap["']\s+data-module-url=["']([^"']+)["']/i);
assert.ok(moduleMatch,'index must declare the active WebGPU app module');
const modulePath=moduleMatch[1].replace(/^\.\//,'').split('?')[0];
const app = await readFile(new URL('../'+modulePath, import.meta.url), 'utf8');

assert.ok(html.includes('id="sceneLoading"'), 'the branded scene-loading overlay must exist');
assert.ok(html.includes('Подготавливаем склоны'), 'the loading title must say that the pistes are being prepared');
assert.ok(app.includes("sceneLoadingDom.title.textContent='Подготавливаем склоны'"), 'the active loader must use the requested title');
assert.ok(!app.includes('Создаём горный мир'), 'the old loading title must be removed');
assert.ok(html.includes('id="sceneLoadingMountainFill"'), 'the mountain silhouette must be fillable');
assert.ok(html.includes('id="sceneLoadingPercent"'), 'the live percentage must be visible');
assert.ok(html.includes('id="sceneLoadingTrack"') && html.includes('role="progressbar"'), 'the progress track must be accessible');
assert.ok(html.includes('#sceneLoading .load-card{\n  position:relative;\n  display:flex;'), 'the loading content must use a centered vertical layout');
assert.ok(html.includes('text-align:center;'), 'the loading content must be center aligned');
assert.ok(!html.includes('load-footer')&&!html.includes('load-phase-name')&&!html.includes('load-live'), 'the loading screen must stay free of extra status and footer labels');
assert.ok(html.includes('aria-valuenow="0"'), 'the progress bar must expose its initial value');
assert.ok(html.includes('GRADE OPTIMIZER'), 'the loader must use the product brand');
assert.ok(/^app\.webgpu\.v\d+\.js$/.test(modulePath)&&/app\.webgpu\.v\d+\.js\?v=\d+/.test(moduleMatch[1]), 'the loading-screen update must be shipped with the active versioned app bundle');

assert.ok(app.includes('function setSceneLoadingProgress('), 'the loader must expose one progress renderer');
assert.ok(app.includes('Math.max(sceneLoadingProgress,bounded)'), 'displayed progress must never move backwards');
assert.ok(app.includes("sceneLoadingDom.mountainFill.style.transform='scaleY('+(sceneLoadingProgress/100)+')'"), 'mountain fill must track the actual progress value');
assert.ok(app.includes('function updateSceneLoadingAssetProgress('), 'network transfer progress must be mapped into scene progress');
assert.ok(app.includes('loadCanonicalTerrainFbx(isCurrentLoad,event=>'), 'FBX terrain download must report progress');
assert.ok(app.includes("loadGLTF('./assets/'+id+'.gltf'+bust(),event=>"), 'fallback GLTF download must report progress');
assert.ok(app.includes("setSceneLoadingProgress(80,'Формируем зимний лес','LANDSCAPE',2)"), 'scene-building phases must advance after terrain loading');
assert.ok(app.includes('await finishSceneLoading(isCurrentLoad)'), 'the loading cover must wait for a rendered frame before fading out');

console.log('Loading screen progress and mountain reveal checks passed.');
