import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const root = new URL('../',import.meta.url);
const html = readFileSync(new URL('index.html',root),'utf8');
const app = readFileSync(new URL(html.match(/data-module-url="([^"]+)"/)[1],root),'utf8');
const source = app.slice(app.indexOf('function needsSlopeAnalysisFile('),app.indexOf('let deferredParkingCurveLoadSequence'));
const {dataFiles} = JSON.parse(readFileSync(new URL('clients/alpine-resort/scene.json',root),'utf8'));
for (const curves of [[{id:'h1'}],[],undefined]) {
  const requests=[];
  const load = Function('loadJSON','bust','STRAIGHT_SLOPES_DEMO_MODE',source+';return loadClientManifestDataFiles')(
    async url => {requests.push(url);return url.endsWith(dataFiles.slopeCurves)?{curves}:{ok:true}},()=>'',false);
  const result=await load({dataFiles},'alpine-resort');
  assert.equal(requests.some(url=>url.endsWith(dataFiles.slopeAnalysis)),!curves?.length);
  assert.equal(!!result.slopeAnalysis,!curves?.length);
  assert.ok(result.skiLifts && result.cadastralBoundary);
}
assert.ok(app.includes("if(key==='slopeAnalysis'&&!needsSlopeAnalysisFile(localBackup.manifest))"));
assert.ok(app.includes("String(item?.phase||'').trim().toLowerCase()==='analysis')continue;"));
console.log('Analysis startup and fallback checks passed');
