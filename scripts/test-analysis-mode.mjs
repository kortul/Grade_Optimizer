import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(path.join(root, 'index.html'), 'utf8');
const app = readFileSync(path.join(root, html.match(/data-module-url="([^"?]+)/)[1]), 'utf8');
const analysisTab = readFileSync(path.join(root, 'mound-analysis-tab.v5.js'), 'utf8');
const annotations = readFileSync(path.join(root, 'project-annotations.v2.js'), 'utf8');
const manifest = JSON.parse(readFileSync(path.join(root, 'clients/alpine-resort/scene.json'), 'utf8'));
const asset = manifest.assets.find(item => item.id === 'analysis_h_variant_1');

assert.ok(asset, 'Alpine Resort manifest must contain Analysis Variant 1');
assert.equal(asset.phase, 'analysis', 'Analysis Variant 1 must use its own phase');
assert.equal(asset.visible, true, 'Analysis Variant 1 must be available when its mode is entered');
assert.match(app, /phase==='analysis'\)return !!state\.moundAnalysisMode/, 'Analysis assets must be phase-gated');
assert.match(app, /const isMoundAnalysisVariant=\/\^analysis_h_variant_\\d\+\$\/i\.test\(String\(asset\.id\|\|''\)\);/, 'Analysis visibility must identify variant assets before applying the base-slope filter');
assert.match(app, /async function loadMoundAnalysisAssets/, 'Analysis FBX must have a dedicated on-demand loader');
assert.ok(app.includes("if(/^analysis_h_variant_\\d+$/i.test(String(item?.id||''))"), 'Analysis variants must be excluded from the regular scene loader');
assert.match(app, /unloadMoundAnalysisAssets/, 'Analysis FBX must be disposed on exit');
assert.match(app, /hasAvailableVariants:\(\)=>clientWorkspaceReady&&state\.moundAnalysisAssets\.length>0/, 'Analysis tab must remain available before its FBX is loaded');
assert.match(app, /!state\.moundAnalysisMode&&!DEMO_TREES_DISABLED&&state\.treesVisible/, 'Trees must be hidden in Analysis');
assert.ok(app.includes("return designedQueue&&!state.optimizeMode&&state.safetyFencesVisible&&['overview','skier','drone'].includes(state.mode);") && app.includes('shouldRenderSafetyFences()&&!state.moundAnalysisMode'), 'Safety fences keep their normal mode predicate but are hidden during Analysis');
assert.ok(app.includes("root.visible=state.parkingCurvesVisible&&(state.sceneLayer==='queue1'||state.sceneLayer==='queue2')&&state.mode==='overview'&&!state.optimizeMode;") && app.includes("if(state.moundAnalysisMode)root.visible=false;"), 'Parking lines retain normal queue visibility but are hidden during Analysis');
assert.match(app, /isAnalysisMode:\(\)=>state\.moundAnalysisMode/, 'Project annotations must receive Analysis mode state from the main app');
assert.match(annotations, /isAnalysisMode=\(\)=>false/, 'Project annotation system must accept the Analysis mode callback');
assert.match(annotations, /const overview=getMode\(\)==='overview'&&!isOptimizationOpen\(\)&&!isAnalysisMode\(\);annotationsRoot\.visible=overview;/, 'Project annotation markers and cards must be hidden while Analysis mode is active');
assert.match(app, /project-annotations\.v2\.js\?v=2/, 'Analysis annotation visibility fix must bust the cached module import');
assert.match(app, /hideBuildingForAnalysis=state\.moundAnalysisMode&&String\(asset\.id\|\|''\)==='spa'/, 'Only SPA is hidden; Ski Center remains visible');
assert.ok(app.includes('if(state.moundAnalysisMode)moundAnalysisTab.close();'), 'Overview, Skier and Drone transitions must exit Analysis');
assert.ok(app.includes('if(state.moundAnalysisMode&&layer!==state.sceneLayer)moundAnalysisTab.close();'), 'Queue changes must exit Analysis');
assert.ok(app.includes("overviewModeButton.classList.toggle('active',state.mode==='overview'&&!state.moundAnalysisMode)"), 'Overview tab must not remain active during Analysis');
const { readAnalysisLines } = await import('../analysis-fbx-lines.v1.js');
for (const [number, prefix] of [[1,'AA'],[2,'AB']]) {
  const model = manifest.assets.find(item => item.id === 'analysis_h_variant_' + number);
  const bytes = readFileSync(path.join(root, 'clients/alpine-resort', model.file));
  assert.equal(model.mayaExport.exportedRootName,'OPTION_'+prefix+'_Summit_And_Runs');
  const axes=['H1','H2','H3','H4','H5','H45_Common'].map(key=>prefix+'_'+key+'_Axis');
  if(model.file.endsWith('.fbx')){
    const lines=await readAnalysisLines(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength));
    assert.ok(lines.size>=6);
    for(const [id,points] of lines){
      assert.ok(Number.isSafeInteger(id)&&points.length>=2);
      assert.ok(points.every(p=>p.length===3&&p.every(Number.isFinite)));
    }
    for(const axis of axes)assert.ok(bytes.includes(axis));
  }else{
    assert.equal(bytes.toString('ascii',0,4),'glTF');
    assert.equal(bytes.readUInt32LE(8),bytes.length);
    const gltf=JSON.parse(bytes.toString('utf8',20,20+bytes.readUInt32LE(12)));
    for(const axis of axes){
      const node=gltf.nodes.find(n=>n.name===axis);
      const line=gltf.meshes[node.mesh].primitives[0];
      assert.equal(line.mode,3);
      assert.ok(gltf.accessors[line.attributes.POSITION].count>=2);
    }
    const surfaces=gltf.meshes.flatMap(m=>m.primitives).filter(p=>p.mode===4);
    assert.equal(surfaces.length,5);
    for(const p of surfaces){
      assert.equal(gltf.accessors[p.indices].count%3,0);
      const m=gltf.materials[p.material];
      assert.deepEqual(m.pbrMetallicRoughness.baseColorFactor.slice(0,3),model.mayaExport.materialColors[m.name]);
    }
  }
  assert.ok(analysisTab.includes("tag: '" + prefix + "', label: 'Вариант " + number + "'"));
}
assert.ok(app.includes('!isMoundAnalysisVariant||asset.root.userData.moundAnalysisPreviewSelected===true'));
assert.ok(analysisTab.includes("version.tag + '_H45_Common_Axis'"));
assert.doesNotMatch(analysisTab,/ANALYSIS_SURFACE_COLOR|ANALYSIS_SURFACE_EMISSIVE/);
assert.ok(app.includes('compactStageOneMaterialGroups(THREE,mesh)'));
assert.equal(manifest.assets.filter(a=>a.phase==='analysis').length,2);
assert.ok(html.includes('СКЛОНЫ H1–H5'));
assert.match(analysisTab, /selectedOpacity = 1/, 'Analysis variant must open at 100% opacity');
assert.match(analysisTab, /panel\.hidden = false;[\s\S]*?try \{/, 'Analysis panel must open immediately and show preparation feedback');
assert.match(analysisTab, /if \(getSceneMode\?\.\(\) !== 'overview'\)/, 'Scene preparation must run inside the guarded open flow');
assert.match(analysisTab, /Не удалось открыть анализ:/, 'Analysis loading failures must be visible in the open panel');
assert.match(analysisTab, /toggle\.addEventListener\('click', event => \{/, 'Analysis toolbar button must have an explicit click handler');
assert.match(analysisTab, /await setAnalysisMode\?\.\(true, prepare\)/, 'Panel must wait until its FBX has finished loading');
assert.match(html, /id="moundAnalysisToggle"[^>]*>АНАЛИЗ<\/button>/, 'Top-level tab label must be АНАЛИЗ');
assert.ok(html.indexOf('id="optimizerToggle"') < html.indexOf('id="moundAnalysisToggle"'));
assert.ok(html.indexOf('id="moundAnalysisToggle"') < html.indexOf('id="overviewMode"'));
assert.match(html, /id="moundAnalysisOpacity"[^>]*value="100"/, 'New variant must default to 100% opacity');
assert.match(html, /data-module-url="\.\/app\.webgpu\.v\d+\.js\?v=\d+"/, 'Production bootstrap must bust the cached app module');
assert.match(app, /mound-analysis-tab\.v5\.js\?v=6/, 'Analysis module imports must use a cache-busting version');
assert.match(html, /#sceneBar #moundAnalysisToggle\[hidden\]\{display:none!important\}/, 'Hidden Analysis button must not remain visually clickable');
assert.ok(app.includes('const moundAngles=new SlopeAngleMeshLabelSystem('));
assert.ok(analysisTab.includes('difficulty: section.difficulty'));
assert.ok(analysisTab.includes('setAngleLabels(null, [])'));
assert.doesNotMatch(analysisTab, /mound-analysis-axis-angle/);
console.log('✓ Analysis mode regression checks passed');

assert.ok(app.includes('const layerVisible=!state.moundAnalysisMode&&queue.active'));

assert.ok(html.includes('id="moundStudy" aria-live="polite" hidden'));
assert.ok(analysisTab.includes('showStudy(asset);'));
assert.doesNotMatch(analysisTab + html, /mound-study-pin|analysisOverlayGroup\.add\(marker\)/);
assert.ok(analysisTab.includes('color: source.color'));
assert.ok(analysisTab.includes('clone.colorNode = materialColor.rgb.mul(light)'));
assert.ok(analysisTab.includes('clone.mrtNode = analysisMask'));
assert.ok(analysisTab.includes('if (!isOpen || !studies[tag]) return;'));
assert.ok(analysisTab.includes('box.hidden = true; box.replaceChildren()'));

const palette = Function(analysisTab.slice(analysisTab.indexOf('function analysisSurfaceColor('),
  analysisTab.indexOf('const ANALYSIS_VARIANT_PREFIX'))+'; return analysisSurfaceColor')();
assert.equal(palette('openPBR_shader1'),null);
for(const tag of ['AA','AB']){
  const rgb = ['Summit_H2_H3_H4_H5_H6_Color','Horizontal_Terraces_Color','Level_Benches'].map(s=>palette(tag+'_'+s));
  assert.ok(rgb.every(Number.isInteger));
  assert.equal(new Set(rgb).size,3);
  const luminance = hex => [16,8,0].reduce((sum,shift,i)=>{
    const c=((hex>>shift)&255)/255;
    return sum+[0.2126,0.7152,0.0722][i]*(c<=0.04045?c/12.92:((c+0.055)/1.055)**2.4);
  },0);
  assert.ok((luminance(rgb[2])+0.05)/(luminance(rgb[1])+0.05)>3,'Benches must stand out against terrace faces');
}
assert.ok(analysisTab.includes('clone.color.setHex(accent)'));

assert.match(app,/await openClientWorkspace\(currentClientSlug,[\s\S]*?WORKSPACE_QUERY\.get\('tab'\)==='analysis'&&state\.moundAnalysisAssets\.length\)\{[\s\S]*?await moundAnalysisTab\.open\(\);[\s\S]*?await finishSceneLoading\(/);
