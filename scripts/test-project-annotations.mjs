import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { buildTerrainHeightLookup, sampleTerrainHeight } from '../safety-fences.v1.js';
import {
  RESORT_REFERENCE_ANALYTICS,
  calculateSampledEarthworkGrid,
  normalizeProjectAnnotationConfig,
  reconcileCanonicalQueue1Annotations,
  hasCanonicalQueue1Annotations,
  getProjectAnnotationsForScope,
  calculateQueueGeometryMetrics,
  calculateGeometryRevisionSignature,
  calculateAnnotationMarkerSurfaceOffset,
  filterProjectAnnotationsForActiveQueue,
  moveProjectAnnotationToQueue,
  calculateLiftRouteMetrics,
  calculateLiftMetrics,
  renumberProjectAnnotations
} from '../project-annotations.v1.js';

function triangleAsset(id, phase, points, visible=true) {
  const root = new THREE.Group();
  root.visible = visible;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
  root.add(mesh);
  root.updateMatrixWorld(true);
  return { id, name:id, root, meta:{ phase } };
}

test('resort reference totals reconcile and derived mean embankment heights are explicit', () => {
  const e = RESORT_REFERENCE_ANALYTICS.embankments;
  assert.equal(e.items.reduce((sum, item) => sum + item.volumeM3, 0), e.totalVolumeM3);
  assert.equal(e.items.reduce((sum, item) => sum + item.footprintM2, 0), e.totalFootprintM2);
  assert.equal(RESORT_REFERENCE_ANALYTICS.slopes.queue1AreaM2 +
    RESORT_REFERENCE_ANALYTICS.slopes.queue2AreaM2, RESORT_REFERENCE_ANALYTICS.slopes.totalAreaM2);
  assert.equal(RESORT_REFERENCE_ANALYTICS.lifts.reduce((sum, item) => sum + item.planLengthM, 0), 2543);
  assert.ok(Math.abs(e.totalVolumeM3 / e.totalFootprintM2 - 21.333196480938415) < 1e-8);
});

test('queue surface metrics sum actual world-space triangle areas, including hidden Queue 2 assets', () => {
  const queue1 = triangleAsset('q1', 'stage_1', [
    0,0,0, 3,0,0, 0,0,4
  ]);
  const queue2 = triangleAsset('q2', 'stage_2', [
    0,0,0, 3,0,0, 0,0,4
  ], false);
  const metrics = calculateQueueGeometryMetrics(THREE, [queue1, queue2]);
  assert.equal(metrics.queue1.surfaceAreaM2, 6);
  assert.equal(metrics.queue1.projectedAreaM2, 6);
  assert.equal(metrics.queue1.triangleCount, 1);
  assert.equal(metrics.queue2.surfaceAreaM2, 6);
  assert.equal(metrics.queue2.projectedAreaM2, 6);
  assert.equal(metrics.queue2.triangleCount, 1);
});

test('queue surface area applies world transforms and skips invisible child meshes', () => {
  const asset = triangleAsset('q1-transformed', 'stage_1', [
    0,0,0, 3,0,0, 0,4,0
  ]);
  asset.root.scale.set(2, 1, 1);
  asset.root.updateMatrixWorld(true);
  const metrics = calculateQueueGeometryMetrics(THREE, [asset]);
  assert.equal(metrics.queue1.surfaceAreaM2, 12);
  asset.root.children[0].visible = false;
  const empty = calculateQueueGeometryMetrics(THREE, [asset]);
  assert.equal(empty.queue1.triangleCount, 0);
});

test('lift metrics calculate horizontal lower-to-upper polyline length from exported points', () => {
  const lower = new THREE.Matrix4().makeTranslation(0, 10, 0).toArray();
  const upper = new THREE.Matrix4().makeTranslation(3, 14, 4).toArray();
  const route = {
    id:'lift-test', name:'Test lift',
    stations:{ lower:{controllerWorldMatrixMeters:lower}, upper:{controllerWorldMatrixMeters:upper} },
    chairCountAtExport:20,
    cable:{
      pointsMeters:[[0,10,0],[3,14,0],[3,14,4]],
      branchRanges:[{id:'lower_to_upper',startDistanceMeters:0,endDistanceMeters:9,lengthMeters:9}]
    }
  };
  const metrics = calculateLiftRouteMetrics(route);
  assert.equal(metrics.planLengthM, 7);
  assert.equal(metrics.branchSpatialLengthM, 9);
  assert.equal(metrics.verticalDifferenceM, 4);
  assert.equal(metrics.lowerElevationM, 10);
  assert.equal(metrics.upperElevationM, 14);
  assert.equal(metrics.chairCount, 20);
  const summary = calculateLiftMetrics({routes:[route]});
  assert.equal(summary.routeCount, 1);
  assert.equal(summary.totalPlanLengthM, 7);
});

test('lift metrics preserve an explicit unknown instead of guessing when no upper branch is exported', () => {
  const route = { id:'missing-path', stations:{}, cable:{pointsMeters:[],branchRanges:[]} };
  const metrics = calculateLiftRouteMetrics(route);
  assert.equal(metrics.planLengthM, null);
  assert.equal(metrics.verticalDifferenceM, null);
});

test('geometry digest is memoizable by cheap asset revisions and changes on transforms or buffer updates', () => {
  const asset = triangleAsset('revision-q1', 'stage_1', [
    0,0,0, 3,0,0, 0,0,4
  ]);
  const first = calculateGeometryRevisionSignature(THREE, [asset], null, 'alpine-resort');
  const unchanged = calculateGeometryRevisionSignature(THREE, [asset], null, 'alpine-resort');
  assert.equal(first, unchanged);

  asset.root.position.x = 12;
  const transformed = calculateGeometryRevisionSignature(THREE, [asset], null, 'alpine-resort');
  assert.notEqual(transformed, first);

  const position = asset.root.children[0].geometry.attributes.position;
  position.array[0] = 2;
  position.needsUpdate = true;
  const edited = calculateGeometryRevisionSignature(THREE, [asset], null, 'alpine-resort');
  assert.notEqual(edited, transformed);

  const liftManifest = {generatedAtUtc:'2026-12-16T00:00:00Z',routes:[{
    id:'lift-1',cable:{pointsMeters:[[0,0,0],[1,1,1]]}
  }]};
  const liftBefore = calculateGeometryRevisionSignature(THREE, [asset], liftManifest, 'alpine-resort');
  liftManifest.routes[0].cable.pointsMeters[1][0] = 9;
  const liftAfter = calculateGeometryRevisionSignature(THREE, [asset], liftManifest, 'alpine-resort');
  assert.notEqual(liftAfter, liftBefore);
});


test('surface-placed annotation markers keep a 50 cm clear gap beyond their visible edge', () => {
  assert.equal(calculateAnnotationMarkerSurfaceOffset(10,[0,1,0],[0,1,0]),0.5);
  assert.equal(calculateAnnotationMarkerSurfaceOffset(10,[0,1,0],[1,0,0]),5.5);
  assert.equal(calculateAnnotationMarkerSurfaceOffset(10,[0,1,0],[0,0.6,0.8]),4.5);
});

test('annotation list order automatically determines the displayed marker numbers', () => {
  const items = [{id:'second',number:'9'},{id:'first',number:'4'},{id:'third',number:'20'}];
  const ordered = renumberProjectAnnotations(items);
  assert.deepEqual(ordered.map(item=>item.number), ['1','2','3']);
  assert.deepEqual(ordered.map(item=>item.id), ['second','first','third']);
  assert.deepEqual(items.map(item=>item.number), ['9','4','20']);
});


test('sampled XZ earthwork grid integrates a flat embankment and tracks exact cell areas', async () => {
  const result=await calculateSampledEarthworkGrid({bounds:{minX:0,maxX:10,minZ:0,maxZ:10},
    sampleDesignHeight:()=>2,sampleOriginalHeight:()=>0,targetCellSizeMeters:5,maxCells:1000});
  assert.equal(result.fillM3,200);assert.equal(result.cutM3,0);
  assert.equal(result.fillFootprintAreaM2,100);assert.equal(result.sampledAreaM2,100);
  assert.equal(result.coverageRatio,1);assert.equal(result.cellSizeMeters,5);
});

test('Queue 2 sampled volume excludes cells already raised by Queue 1', async () => {
  const result=await calculateSampledEarthworkGrid({bounds:{minX:0,maxX:10,minZ:0,maxZ:10},
    sampleDesignHeight:()=>3,sampleOriginalHeight:()=>0,sampleExistingFillHeight:x=>x<5?2:0,
    targetCellSizeMeters:5,maxCells:1000});
  assert.equal(result.fillM3,153.75);assert.equal(result.fillFootprintAreaM2,100);assert.equal(result.cutM3,0);
});

test('legacy shared annotations migrate to Queue 1 and Queue 2 assignments are preserved', () => {
  const config=normalizeProjectAnnotationConfig({version:2,activeScope:'queue2',annotations:[
    {id:'old-shared',scope:'shared',title:'Old note',body:'Legacy',anchor:[1,2,3],eye:[4,5,6],target:[7,8,9]},
    {id:'q2-existing',scope:'queue2',title:'Queue 2 note'}
  ]});
  assert.equal(config.version,3);
  assert.equal(config.activeScope,'queue2');
  assert.equal(config.annotations.find(item=>item.id==='old-shared').scope,'queue1');
  assert.equal(config.annotations.find(item=>item.id==='old-shared').title,'Old note');
  assert.equal(config.annotations.find(item=>item.id==='old-shared').body,'Legacy');
  assert.deepEqual(config.annotations.find(item=>item.id==='old-shared').anchor,[1,2,3]);
  assert.deepEqual(config.annotations.find(item=>item.id==='old-shared').eye,[4,5,6]);
  assert.deepEqual(config.annotations.find(item=>item.id==='old-shared').target,[7,8,9]);
  assert.equal(config.annotations.find(item=>item.id==='q2-existing').scope,'queue2');
  assert.ok(config.annotations.some(item=>item.id==='queue1-overview'&&item.scope==='queue1'));
  assert.ok(config.annotations.some(item=>item.id==='queue2-overview'&&item.scope==='queue2'));
  assert.ok(config.annotations.every(item=>item.scope==='queue1'||item.scope==='queue2'));
});
test('a new annotation project starts with Queue 1 and Queue 2 markers only', () => {
  const config=normalizeProjectAnnotationConfig(null);
  assert.deepEqual(config.annotations.map(item=>item.scope),['queue1','queue2']);
});

test('annotation marker numbering restarts independently in Queue 1 and Queue 2', () => {
  const result=renumberProjectAnnotations([{id:'q1a',scope:'queue1'},{id:'q2a',scope:'queue2'},{id:'q1b',scope:'queue1'}]);
  assert.deepEqual(result.map(item=>item.number),['1','1','2']);
});
test('a selected annotation can be moved between queues without losing its content or camera pose', () => {
  const items=[
    {id:'q1-a',scope:'queue1',number:'1',title:'Keep this',body:'Description',eye:[1,2,3],target:[4,5,6]},
    {id:'q2-a',scope:'queue2',number:'1',title:'Queue 2'}
  ];
  const moved=moveProjectAnnotationToQueue(items,'q1-a','queue2');
  assert.deepEqual(moved.map(item=>[item.id,item.scope,item.number]),[['q2-a','queue2','1'],['q1-a','queue2','2']]);
  assert.equal(moved[1].title,'Keep this');
  assert.equal(moved[1].body,'Description');
  assert.deepEqual(moved[1].eye,[1,2,3]);
  assert.deepEqual(moved[1].target,[4,5,6]);
});


test('3D annotation visibility follows the active queue and never shows markers from the other queue', () => {
  const items=[
    {id:'q1a',scope:'queue1',visible:true},
    {id:'q2a',scope:'queue2',visible:true},
    {id:'hidden-q1',scope:'queue1',visible:false}
  ];
  assert.deepEqual(filterProjectAnnotationsForActiveQueue(items,'queue1').map(item=>item.id),['q1a']);
  assert.deepEqual(filterProjectAnnotationsForActiveQueue(items,'queue2').map(item=>item.id),['q2a']);
  assert.deepEqual(filterProjectAnnotationsForActiveQueue(items,'original'),[]);
});

test('height lookup includes a hidden Queue 2 root when explicitly requested', async () => {
  const root=new THREE.Group();root.visible=false;
  const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute([0,2,0,10,2,0,0,2,10],3));
  root.add(new THREE.Mesh(geometry,new THREE.MeshBasicMaterial()));
  const lookup=await buildTerrainHeightLookup(THREE,root,{cellSize:2,includeHiddenRoot:true,yieldControl:()=>Promise.resolve()});
  assert.equal(lookup.triangleCount,1);assert.equal(sampleTerrainHeight(lookup,1,1),2);
  const hidden=await buildTerrainHeightLookup(THREE,root,{cellSize:2,yieldControl:()=>Promise.resolve()});
  assert.equal(hidden,null);
});

test('annotation manifest is written by LOCAL SYNC autosave into the connected repository folder', () => {
  const source=readFileSync(new URL('../app.webgpu.v46.js',import.meta.url),'utf8');
  const annotationModuleSource=readFileSync(new URL('../project-annotations.v1.js',import.meta.url),'utf8');
  assert.match(source,/projectAnnotations:projectAnnotationSystem\.exportConfig\(\)/);
  assert.match(source,/getActiveQueue:\(\)=>state\.sceneLayer/);
  assert.match(source,/setActiveQueue:queue=>setGlobalSceneLayer\(queue,\{preserveEditor:true\}\)/);
  assert.match(source,/async function setGlobalSceneLayer\(layer,\{preserveEditor=false\}=\{\}\)/);
  assert.match(annotationModuleSource,/group\.dataset\.annotationField='scope'/);
  assert.match(annotationModuleSource,/moveProjectAnnotationToQueue\(config\.annotations,a\.id,nextScope\)/);
  assert.match(annotationModuleSource,/async function editorChange\(event\)/);
  assert.match(source,/project-annotations\.v1\.js\?v=8/);
  assert.match(source,/markClientProjectDirty\('настройки 3D-аннотаций'\)/);
  assert.match(source,/await writeProjectSnapshotToFolder\(currentClientSlug,manifest\)/);
  assert.ok(source.includes("await writeProjectFileToFolder(projectFolderHandle,'clients/'+slug+'/scene.json',sceneJson)"));
  const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
  assert.match(html,/app\\.webgpu\\.v46\\.js\\?v=8/,
    'index.html must load the refreshed WebGPU app entrypoint');
});


test('simple Queue 1 summary cards do not append automatic geometry analytics', () => {
  const source=readFileSync(new URL('../project-annotations.v1.js',import.meta.url),'utf8');
  assert.match(source,/q1-summary-earthworks.*q1-summary-slopes.*q1-summary-lifts/);
});

test('Alpine resort Queue 1 contains the three requested concise annotation notes', () => {
  const manifest=JSON.parse(readFileSync(new URL('../clients/alpine-resort/scene.json',import.meta.url),'utf8'));
  const annotations=manifest.projectAnnotations.annotations;
  const queue1=annotations.filter(item=>item.scope==='queue1');
  assert.deepEqual(queue1.map(item=>item.id),['q1-summary-earthworks','q1-summary-slopes','q1-summary-lifts']);
  assert.match(queue1[0].body,/3 637 310 м³/);
  assert.match(queue1[0].body,/170 500 м²/);
  assert.match(queue1[1].body,/379 000 м²/);
  assert.match(queue1[2].body,/568,5 м/);
  assert.equal(annotations.filter(item=>item.scope==='queue2').length,0);
});


test('canonical Queue 1 annotations replace stale Shared notes in a newer local browser config', () => {
  const local=[
    {id:'embankments',scope:'queue1',title:'Old shared earthworks'},
    {id:'slopes',scope:'queue1',title:'Old shared slopes'},
    {id:'lifts',scope:'queue1',title:'Old shared lifts'},
    {id:'queue1-overview',scope:'queue1',title:'Old default marker'},
    {id:'local-q2',scope:'queue2',title:'My Queue 2 note',anchor:[10,20,30]}
  ];
  const project=[
    {id:'q1-summary-earthworks',scope:'queue1',number:'1',title:'Земляные работы',body:'Только объёмы',anchor:[1,2,3],eye:[4,5,6],target:[7,8,9]},
    {id:'q1-summary-slopes',scope:'queue1',number:'2',title:'Площади склонов',body:'379 000 м²',anchor:[11,12,13],eye:[14,15,16],target:[17,18,19]},
    {id:'q1-summary-lifts',scope:'queue1',number:'3',title:'Длина подъёмников',body:'Четыре ППКД',anchor:[21,22,23],eye:[24,25,26],target:[27,28,29]}
  ];
  const result=reconcileCanonicalQueue1Annotations(local,project);
  assert.deepEqual(result.map(item=>[item.id,item.scope,item.number]),[
    ['q1-summary-earthworks','queue1','1'],
    ['q1-summary-slopes','queue1','2'],
    ['q1-summary-lifts','queue1','3']
  ]);
  assert.equal(result[0].body,'Только объёмы');
  assert.deepEqual(result[0].anchor,[1,2,3]);
  assert.deepEqual(result[0].eye,[4,5,6]);
  assert.deepEqual(result[0].target,[7,8,9]);
  assert.equal(result.some(item=>item.id==='local-q2'),false);
});

test('the alpine-resort project contains exactly three Queue 1 notes', () => {
  const manifest=JSON.parse(readFileSync(new URL('../clients/alpine-resort/scene.json',import.meta.url),'utf8'));
  const annotations=manifest.projectAnnotations.annotations;
  assert.deepEqual(annotations.map(item=>[item.id,item.scope,item.number]),[
    ['q1-summary-earthworks','queue1','1'],
    ['q1-summary-slopes','queue1','2'],
    ['q1-summary-lifts','queue1','3']
  ]);
  assert.doesNotMatch(annotations[2].body,/Суммарная длина/);
  assert.match(annotations[1].body,/379 000 м²/);
});


test('canonical Alpine Resort project exposes exactly three annotations in Queue 1 and none in Queue 2', () => {
  const annotations=[
    {id:'q1-summary-earthworks',scope:'queue1',visible:true},
    {id:'q1-summary-slopes',scope:'queue1',visible:true},
    {id:'q1-summary-lifts',scope:'queue1',visible:true},
    {id:'queue1-overview',scope:'queue1',visible:true},
    {id:'old-shared-note',scope:'queue1',visible:true},
    {id:'queue2-overview',scope:'queue2',visible:true}
  ];
  assert.equal(hasCanonicalQueue1Annotations(annotations),true);
  assert.deepEqual(getProjectAnnotationsForScope(annotations,'queue1').map(item=>item.id),[
    'q1-summary-earthworks','q1-summary-slopes','q1-summary-lifts'
  ]);
  assert.deepEqual(getProjectAnnotationsForScope(annotations,'queue2'),[]);
  assert.deepEqual(filterProjectAnnotationsForActiveQueue(annotations,'queue1').map(item=>item.id),[
    'q1-summary-earthworks','q1-summary-slopes','q1-summary-lifts'
  ]);
});

test('exactly-three Queue 1 mode hides annotation add, group transfer, and reorder affordances', () => {
  const source=readFileSync(new URL('../project-annotations.v1.js',import.meta.url),'utf8');
  assert.match(source,/if\(!canonicalOnly\)\{\s*const actions=el\('div','go-pa-actions'\),add=/);
  assert.match(source,/if\(!canonicalOnly\)\{\s*edit\.appendChild\(el\('label','','Группа'\)\)/);
  assert.match(source,/remove\.disabled=canonicalOnly\|\|scopedAnnotations\.length<=1/);
  assert.match(source,/row\.draggable=!canonicalOnly/);
});

test('published canonical Queue 1 annotations replace stale annotations in an unsynced IndexedDB browser draft', () => {
  const source=readFileSync(new URL('../app.webgpu.v46.js',import.meta.url),'utf8');
  assert.match(source,/const publishedAnnotations=remoteManifest\.projectAnnotations/);
  assert.match(source,/hasPublishedCanonicalQueue1Annotations=\[/);
  assert.match(source,/localBackup\.manifest\.projectAnnotations=publishedAnnotations/);
  assert.match(source,/q1-summary-earthworks[\s\S]*q1-summary-slopes[\s\S]*q1-summary-lifts/);
});
