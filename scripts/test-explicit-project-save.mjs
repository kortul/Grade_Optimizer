import fs from 'node:fs';
import assert from 'node:assert/strict';
for(const entry of ['index.html','preview-v75.html','analysis-integration.html']){
const html=fs.readFileSync(new URL('../'+entry,import.meta.url),'utf8');
const url=html.match(/data-module-url="([^"]+)"/)[1];
const source=fs.readFileSync(new URL('../'+url,import.meta.url),'utf8');
assert.match(html,/id="saveProjectToFolderButton"/);
assert.equal(source.match(/writeProjectSnapshotToFolder\(/g).length,2);
const save=source.slice(source.indexOf('async function saveProjectToFolder('),source.indexOf('async function writeProjectFileToFolder('));
assert.match(save,/await writeProjectSnapshotToFolder\(slug,draft.manifest\)/);
assert.equal(source.match(/saveProjectToFolder\b/g).length,2);
assert.ok(source.includes("getElementById('saveProjectToFolderButton').addEventListener('click',saveProjectToFolder)"));
const autosave=source.slice(source.indexOf('async function autosaveProjectToBrowser('),source.indexOf('async function openClientWorkspace('));
assert.doesNotMatch(autosave,/writeProjectSnapshotToFolder|writeProjectFileToFolder|removeProjectFileFromFolder/);
assert.match(autosave,/await writeProjectBrowserBackup/);

const block=source.slice(source.indexOf('function projectDataFileFingerprint('),source.indexOf('function shareClientWorkspace('));
const old={clientId:'test',assets:[1,2].map(n=>({id:'analysis_h_variant_'+n,phase:'analysis',file:'models/option'+n+'.fbx',visible:true})),dataFiles:{parkingCurves:'data/parking-curves.json'}};
for(const preview of [false,true]){
  const writes=[],deletes=[];
  const folder={queryPermission:async()=>'granted',getDirectoryHandle:async()=>folder,getFileHandle:async()=>({getFile:async()=>new Blob([JSON.stringify(old)])})};
  const save=Function('projectFolderHandle','state','writeProjectFileToFolder','removeProjectFileFromFolder','projectFolderWrittenModels','projectFolderWrittenSidecars',block+';return writeProjectSnapshotToFolder')(folder,{importedAssets:[]},(_,file,data)=>writes.push([file,data]),(_,file)=>deletes.push(file),new Map(),new Map());
  await save('test',{clientId:'test',assets:preview?[{...old.assets[0],visible:false}]:[]});
  assert.deepEqual(deletes,[]);
  assert.equal(writes.length,1);
  assert.deepEqual(JSON.parse(writes[0][1]),old);
}
}
console.log('Snapshot preserves loaded and unloaded Maya variants and deferred parking');
