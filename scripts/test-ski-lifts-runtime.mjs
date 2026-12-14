import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import * as THREE from 'three';
import { SkiLiftSystem } from '../ski-lifts.v1.js';
import { SkiLiftSystem as WebGpuSkiLiftSystem } from '../ski-lifts.webgpu.v7.js';

const identity = new THREE.Matrix4().identity().toArray();

function placementMatrix(x, y, z, yaw = 0) {
  const matrix = new THREE.Matrix4().makeRotationY(yaw);
  matrix.setPosition(x, y, z);
  return matrix.toArray();
}

function makeSupportAsset(heightCentimeters = 2) {
  const root = new THREE.Group();
  root.name = 'Lift_Support_TEMPLATE_GRP';
  // Match the imported FBX: centimetre vertex coordinates are scaled to metres
  // by the client manifest's [0.01, 0.01, 0.01] asset transform.
  root.scale.setScalar(0.01);
  const geometry = new THREE.BufferGeometry();
  // Include the authoritative base anchor as an actual vertex at the mesh origin.
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([
    0, 0, 0,  0, heightCentimeters, 0,  100, 0, 0
  ], 3));
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: 0x777777 }));
  mesh.position.set(40000, 2000, -100000);
  root.add(mesh);
  return root;
}

function makeRuntime() {
  const scene = new THREE.Scene();
  const supportRoot = makeSupportAsset();
  scene.add(supportRoot);
  const system = new SkiLiftSystem({ scene });
  const firstPlacement = placementMatrix(123, 45, 678, Math.PI / 2);
  const secondPlacement = placementMatrix(-10, 52, 33, -Math.PI / 4);
  const manifest = {
    schemaVersion: '1.0',
    settings: { visible: true },
    templates: {
      support: {
        assetId: 'lift_support',
        transform: { worldMatrixMeters: identity },
        anchors: { base: { localPositionMeters: [400, 20, -1000] } }
      }
    },
    routes: [{
      id: 'test-lift',
      name: 'Test Lift',
      cable: {
        closed: true,
        pointsMeters: [[0, 100, 0], [0, 101, 10], [0, 100, 20]],
        branchRanges: []
      },
      supports: {
        regular: [{ transform: { worldMatrixMeters: firstPlacement } }],
        stationLead: [{ transform: { worldMatrixMeters: secondPlacement } }]
      }
    }]
  };
  system.load(manifest, { assets: [{ id: 'lift_support', root: supportRoot }] });
  return { system, firstPlacement, secondPlacement };
}

test('regular and station-lead supports align their exported base anchor to Maya placements', () => {
  const { system, firstPlacement, secondPlacement } = makeRuntime();
  const record = system.routeRecords[0];
  assert.equal(record.supportPlacements, 2);
  assert.equal(record.supportBatches.length, 1);
  const batch = record.supportBatches[0];
  assert.equal(batch.count, 2);

  const actual = new THREE.Matrix4();
  const localOrigin = new THREE.Vector3(0, 0, 0);
  const cases = [firstPlacement, secondPlacement];
  cases.forEach((values, index) => {
    batch.getMatrixAt(index, actual);
    const placedBase = localOrigin.clone().applyMatrix4(actual);
    const expected = new THREE.Vector3(400, 20, -1000)
      .applyMatrix4(new THREE.Matrix4().fromArray(values));
    assert.ok(
      placedBase.distanceTo(expected) < 1e-4,
      `support ${index} base mismatch: placed=${placedBase.toArray().join(',')} expected=${expected.toArray().join(',')}`
    );
  });

  const diagnostics = system.diagnostics();
  assert.equal(diagnostics.routes[0].supportPlacements, 2);
  assert.equal(diagnostics.routes[0].supportBatches, 1);
});

test('global display override hides lift geometry without overwriting user visibility settings', () => {
  const { system } = makeRuntime();
  assert.equal(system.root.visible, true);

  system.setDisplayEnabled(false);
  assert.equal(system.root.visible, false);
  assert.equal(system.diagnostics().displayEnabled, false);
  assert.equal(system.diagnostics().effectiveVisible, false);

  // The user's saved lift visibility preference remains independent from the
  // temporary optimizer-mode display override.
  system.setSettings({ visible: false }, { persist: false });
  system.setDisplayEnabled(true);
  assert.equal(system.root.visible, false);

  system.setSettings({ visible: true }, { persist: false });
  assert.equal(system.root.visible, true);
  assert.equal(system.toManifest().settings.visible, true);

  system.setDisplayEnabled(false);
  assert.equal(system.root.visible, false);
  assert.equal(system.toManifest().settings.visible, true);
});

test('cable is built as a high-contrast, diagnostically reported mesh', () => {
  const { system } = makeRuntime();
  const record = system.routeRecords[0];
  assert.ok(record.cableMesh);
  assert.equal(record.cableMesh.userData.skiLiftOwned, true);
  assert.equal(record.cableMesh.isLine2, true);
  assert.equal(record.cableMesh.material.color.getHex(), 0x87939a);
  assert.equal(record.cableMesh.material.linewidth, 3);
  assert.equal(record.cableMesh.geometry.attributes.instanceStart.count, 2);

  const routeDiagnostics = system.diagnostics().routes[0];
  assert.equal(routeDiagnostics.cableVisible, true);
  assert.equal(routeDiagnostics.cablePointCount, 3);
  assert.equal(routeDiagnostics.cableLineWidthPixels, 3);
  assert.equal(routeDiagnostics.cableLengthMeters > 0, true);
});

function makeChairRuntime(invertFront, direction = 'clockwise') {
  const scene = new THREE.Scene();
  const chairRoot = new THREE.Group();
  chairRoot.name = 'Lift_Chair_TEMPLATE_GRP';
  chairRoot.add(new THREE.Mesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({ color: 0x777777 })
  ));
  scene.add(chairRoot);
  const system = new WebGpuSkiLiftSystem({ scene });
  const identityMatrix = new THREE.Matrix4().identity().toArray();
  const manifest = {
    schemaVersion: '1.0',
    settings: { visible: true, speedKmh: 18 },
    templates: {
      chair: {
        assetId: 'lift_chair',
        rootNodeName: 'Lift_Chair_TEMPLATE_GRP',
        transform: { worldMatrixMeters: identityMatrix },
        anchors: {
          attach: { localPositionMeters: [0, 0, 0] },
          front: { localPositionMeters: [0, 0, 1] },
          rear: { localPositionMeters: [0, 0, -1] }
        }
      }
    },
    routes: [{
      id: 'chair-direction-test',
      name: 'Chair Direction Test',
      chairTravelDirection: (!!invertFront !== (direction === 'counterclockwise')) ? -1 : 1,
      chairDistributionAtExport: {
        mode: 'count', count: 6, spacing_m: 12,
        end_offset_m: 1, phase_m: 0,
        invert_front: !!invertFront, direction
      },
      cable: {
        closed: true,
        pointsMeters: [
          [0, 0, 0], [0, 0, 10], [0, 0, 20],
          [10, 0, 20], [10, 0, 10], [10, 0, 0], [0, 0, 0]
        ],
        branchRanges: [
          { id: 'lower_to_upper', startDistanceMeters: 0, endDistanceMeters: 20, direction: 1 },
          { id: 'upper_to_lower', startDistanceMeters: 30, endDistanceMeters: 50, direction: 1 }
        ]
      }
    }]
  };
  system.load(manifest, {
    assets: [{ id: 'lift_chair', root: chairRoot }]
  });
  return system;
}

test('per-pair Builder chair count is preserved and Invert Front reverses chair travel', () => {
  const normal = makeChairRuntime(false);
  const normalRecord = normal.routeRecords[0];
  assert.equal(normalRecord.branchPlacements.length, 6,
    'Builder By count must remain a total count split across both branches');
  assert.equal(normalRecord.travelDirection, 1,
    'non-inverted chairs must travel along the cable forward tangent');
  normal.update(0.1);
  assert.ok(Math.abs(normalRecord.chairPhase - 0.5) < 1e-6,
    'non-inverted chair phase must move forwards around the closed cable');
  const normalPose = normal.getPassengerPose({
    routeId: 'chair-direction-test', chairIndex: 0, stationSide: 'lower'
  });
  assert.ok(normalPose && normalPose.tangent.z > 0.99,
    'passenger tangent must follow the chair front along the forward cable tangent');

  const inverted = makeChairRuntime(true);
  const invertedRecord = inverted.routeRecords[0];
  assert.equal(invertedRecord.branchPlacements.length, 6);
  assert.equal(invertedRecord.travelDirection, -1,
    'inverted chairs must travel opposite the unflipped cable tangent');
  inverted.update(0.1);
  assert.ok(Math.abs(invertedRecord.chairPhase - (invertedRecord.cableData.length - 0.5)) < 1e-6,
    'inverted chair phase must move backwards around the closed cable');
  const invertedPose = inverted.getPassengerPose({
    routeId: 'chair-direction-test', chairIndex: 0, stationSide: 'lower'
  });
  assert.ok(invertedPose && invertedPose.tangent.z < -0.99,
    'passenger tangent must follow the flipped chair front');

  const counterClockwise = makeChairRuntime(false, 'counterclockwise');
  const counterClockwiseRecord = counterClockwise.routeRecords[0];
  assert.equal(counterClockwiseRecord.travelDirection, -1,
    'counter-clockwise must reverse the default clockwise passenger direction');
  const counterClockwisePose = counterClockwise.getPassengerPose({
    routeId: 'chair-direction-test', chairIndex: 0, stationSide: 'lower'
  });
  assert.ok(counterClockwisePose && counterClockwisePose.tangent.z < -0.99,
    'passenger tangent must follow the selected counter-clockwise direction');
  const counterClockwiseChairForward = new THREE.Vector3(0, 0, 1)
    .applyQuaternion(counterClockwisePose.quaternion);
  assert.ok(counterClockwiseChairForward.z < -0.99,
    'chair front must reverse with the per-pair counter-clockwise setting');

  const doubleFlip = makeChairRuntime(true, 'counterclockwise');
  assert.equal(doubleFlip.routeRecords[0].travelDirection, 1,
    'counter-clockwise combined with Invert Front must preserve the base direction');
});

function sampleRoutePoint(points, targetDistance) {
  let travelled = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    const span = new THREE.Vector3(...a).distanceTo(new THREE.Vector3(...b));
    if (travelled + span >= targetDistance) {
      const t = span > 1e-9 ? (targetDistance - travelled) / span : 0;
      return new THREE.Vector3(...a).lerp(new THREE.Vector3(...b), t);
    }
    travelled += span;
  }
  return new THREE.Vector3(...points.at(-1));
}


function parsePublishedFbx(path, unitScale) {
  const bytes = readFileSync(new URL(path, import.meta.url));
  const arrayBuffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const root = new FBXLoader().parse(arrayBuffer, '../clients/alpine-resort/models/');
  root.scale.setScalar(unitScale);
  root.updateWorldMatrix(true, true);
  return root;
}

function nearestLoadedMeshSurfacePoint(mesh, target) {
  const geometry = mesh.geometry, position = geometry.attributes.position, index = geometry.index;
  const count = index ? Math.floor(index.count / 3) : Math.floor(position.count / 3);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const closest = new THREE.Vector3(), triangle = new THREE.Triangle();
  const inverseWorld = mesh.matrixWorld.clone().invert();
  let best = Infinity, bestWorld = null;
  for (let i = 0; i < count; i++) {
    const ia = index ? index.getX(i * 3) : i * 3;
    const ib = index ? index.getX(i * 3 + 1) : i * 3 + 1;
    const ic = index ? index.getX(i * 3 + 2) : i * 3 + 2;
    a.fromBufferAttribute(position, ia).applyMatrix4(mesh.matrixWorld);
    b.fromBufferAttribute(position, ib).applyMatrix4(mesh.matrixWorld);
    c.fromBufferAttribute(position, ic).applyMatrix4(mesh.matrixWorld);
    triangle.set(a, b, c).closestPointToPoint(target, closest);
    const distance = closest.distanceToSquared(target);
    if (distance < best) { best = distance; bestWorld = closest.clone(); }
  }
  return bestWorld ? {
    local: bestWorld.clone().applyMatrix4(inverseWorld),
    world: bestWorld,
    distance: Math.sqrt(best)
  } : null;
}


function prepareStageOneMayaGround(path, asset) {
  const root = parsePublishedFbx(path, 1);
  // Match the exact hierarchy normalization / CAD Bridge restoration used by
  // the WebGPU client before comparing a Maya-exported support with its source.
  const sketchfabGroup = root.getObjectByName('ToSketchfab');
  root.traverse(node => {
    if (node !== root) node.scale.set(1, 1, 1);
  });
  if (sketchfabGroup) sketchfabGroup.position.set(0, 0, 0);
  root.updateWorldMatrix(true, true);

  const bridge = asset.mayaExport?.cadBridge;
  if (bridge?.inverseApplied === true) {
    const record = (bridge.workingGroups || []).find(item =>
      Array.isArray(item?.originalOffset) &&
      item.originalOffset.length === 3 &&
      Number.isFinite(Number(item?.originalScale)) &&
      Number(item.originalScale) > 0
    );
    assert.ok(record, 'Stage 1 CAD Bridge metadata must include its original offset and scale');
    const offset = record.originalOffset.map(Number);
    const scale = Number(record.originalScale);
    assert.ok(offset.every(Number.isFinite), 'Stage 1 CAD Bridge offset must be finite');
    const processed = new Set();
    root.traverse(object => {
      const geometry = object.geometry;
      const position = geometry?.attributes?.position;
      if (!object.isMesh || !position || processed.has(geometry)) return;
      processed.add(geometry);
      for (let index = 0; index < position.count; index++) {
        position.setXYZ(
          index,
          (position.getX(index) - offset[0]) * scale,
          (position.getY(index) - offset[1]) * scale,
          (position.getZ(index) - offset[2]) * scale
        );
      }
      position.needsUpdate = true;
      geometry.boundingBox = null;
      geometry.boundingSphere = null;
      geometry.computeBoundingBox();
      geometry.computeBoundingSphere();
    });
  }

  const transform = asset.transform || {};
  const position = Array.isArray(transform.position) ? transform.position : [0, 0, 0];
  const rotation = Array.isArray(transform.rotation) ? transform.rotation : [0, 0, 0];
  const scale = Array.isArray(transform.scale) ? transform.scale : [0.01, 0.01, 0.01];
  // scene.json adds a +10 cm display-only lift to Stage 1 to separate it from
  // Original Terrain. The support exporter and this source-ground test use
  // Maya's actual ground datum, so deliberately omit that web-only Y offset.
  root.position.set(Number(position[0]) || 0, 0, Number(position[2]) || 0);
  root.rotation.set(Number(rotation[0]) || 0, Number(rotation[1]) || 0, Number(rotation[2]) || 0);
  root.scale.fromArray(scale.map(Number));
  root.updateWorldMatrix(true, true);
  return root;
}

function terrainRayHitClosestToBase(terrainRoot, x, z, baseY, expectedOffset) {
  const bounds = new THREE.Box3().setFromObject(terrainRoot);
  const raycaster = new THREE.Raycaster(
    new THREE.Vector3(x, bounds.max.y + 100, z),
    new THREE.Vector3(0, -1, 0),
    0,
    bounds.max.y - bounds.min.y + 200
  );
  const targetGroundY = baseY - expectedOffset;
  const hits = raycaster.intersectObject(terrainRoot, true);
  hits.sort((a, b) =>
    Math.abs(a.point.y - targetGroundY) - Math.abs(b.point.y - targetGroundY)
  );
  return hits[0] || null;
}

function isDescendantOf(object, root) {
  for (let node = object; node; node = node.parent) {
    if (node === root) return true;
  }
  return false;
}

function terrainRayHit(terrainRoot, x, z) {
  const bounds = new THREE.Box3().setFromObject(terrainRoot);
  const raycaster = new THREE.Raycaster(
    new THREE.Vector3(x, bounds.max.y + 100, z),
    new THREE.Vector3(0, -1, 0),
    0,
    bounds.max.y - bounds.min.y + 200
  );
  return raycaster.intersectObject(terrainRoot, true)[0] || null;
}

test('published WebGPU app cache-busts the ski-lift runtime module', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const moduleMatch=html.match(/<script\s+type=["']module["']\s+id=["']gradeOptimizerAppModuleBootstrap["']\s+data-module-url=["']([^"']+)["']/i);
  assert.ok(moduleMatch,'index must declare the production WebGPU module bootstrap');
  const modulePath=moduleMatch[1].replace(/^\.\//,'').split('?')[0];
  const app = readFileSync(new URL('../'+modulePath, import.meta.url), 'utf8');
  assert.match(app, /from '\.\/ski-lifts\.webgpu\.v6\.js\?v=2'/,
    'active WebGPU app must load the versioned WebGPU ski-lift runtime');
  assert.ok(/^app\.webgpu\.v\d+\.js$/.test(modulePath)&&/app\.webgpu\.v\d+\.js\?v=\d+/.test(moduleMatch[1]),
    'index must cache-bust and activate the production WebGPU app through its module bootstrap');
  assert.doesNotMatch(html, /renderer-bootstrap\.v1\.js|app\.v295\.js/,
    'production must not load the WebGL renderer');
});

function samplePolylinePointAtDistance(polyline, distance) {
  const points=polyline.points, cumulative=polyline.cumulative;
  if(!Array.isArray(points)||points.length<2||!Array.isArray(cumulative))return null;
  const target=Math.max(0,Math.min(Number(distance),Number(cumulative[cumulative.length-1])));
  let upper=1;
  while(upper<cumulative.length-1&&cumulative[upper]<target)upper++;
  const lower=upper-1;
  const span=Number(cumulative[upper])-Number(cumulative[lower]);
  const t=span>1e-9?(target-Number(cumulative[lower]))/span:0;
  return new THREE.Vector3(
    points[lower].x+(points[upper].x-points[lower].x)*t,
    points[lower].y+(points[upper].y-points[lower].y)*t,
    points[lower].z+(points[upper].z-points[lower].z)*t
  );
}

test('all published supports preserve Maya Base anchors and authored transforms', () => {
  const manifest = JSON.parse(readFileSync(new URL('../clients/alpine-resort/data/ski-lifts.json', import.meta.url), 'utf8'));
  const terrainItem = JSON.parse(readFileSync(new URL('../assets/real-terrain.json', import.meta.url), 'utf8'));
  const sceneManifest = JSON.parse(readFileSync(new URL('../clients/alpine-resort/scene.json', import.meta.url), 'utf8'));
  const stageOneAsset = sceneManifest.assets.find(asset => asset.id === 'slopes_stage1');
  assert.ok(stageOneAsset, 'published scene must identify the Stage 1 surface used to place the supports');
  const terrainRoot = parsePublishedFbx('../assets/real-terrain.fbx', terrainItem.mayaExport.metersPerUnit);
  const stageOneRoot = prepareStageOneMayaGround(
    '../clients/alpine-resort/models/slopes_stage1.fbx',
    stageOneAsset
  );
  const supportGroundReference = new THREE.Group();
  supportGroundReference.name = 'Maya_Source_Ground_References';
  supportGroundReference.add(terrainRoot, stageOneRoot);
  supportGroundReference.updateWorldMatrix(true, true);
  const supportRoot = parsePublishedFbx('../clients/alpine-resort/models/lift_support.fbx',
    manifest.templates.support.assetUnitScaleToMeters || 0.01);
  const supportMesh = [];
  supportRoot.traverse(node => { if (node.isMesh && node.geometry?.attributes?.position) supportMesh.push(node); });
  assert.equal(supportMesh.length, 1);
  supportMesh[0].geometry.computeBoundingBox();
  const anchorLocalPosition = manifest.templates.support.anchors.base.localPositionMeters;
  const anchorTarget = new THREE.Vector3(...anchorLocalPosition)
    .applyMatrix4(new THREE.Matrix4().fromArray(manifest.templates.support.transform.worldMatrixMeters));
  const nearestSurface = nearestLoadedMeshSurfacePoint(supportMesh[0], anchorTarget);
  assert.ok(nearestSurface && nearestSurface.distance < 1,
    'published FBX should retain the captured support anchor close to its surface');
  const anchorLocal = anchorTarget.clone().applyMatrix4(supportMesh[0].matrixWorld.clone().invert());
  const supportBounds = new THREE.Box3().setFromObject(supportRoot);
  const templateHeight = supportBounds.max.y - anchorTarget.y;
  assert.ok(templateHeight > 0.1, 'published support template must have a measurable height above its Base anchor');

  const system = new WebGpuSkiLiftSystem({ scene: new THREE.Scene() });
  system.load(manifest, { assets: [{ id: 'lift_support', root: supportRoot }], terrain: supportGroundReference });
  let checked = 0;
  for (const record of system.routeRecords) {
    const regular = record.data.supports.regular || [];
    const lead = record.data.supports.stationLead || [];
    const items = [...regular, ...lead];
    const batch = record.supportBatches[0];
    assert.ok(batch, record.data.name + ' must create a visible support batch');
    assert.equal(record.supportGroundSnapCount, 0, record.data.name);
    assert.equal(record.supportGroundMissCount, 0, record.data.name);
    assert.equal(record.supportCenterlineSnapCount, 0, record.data.name);
    assert.equal(record.supportBaseAnchorPlacementCount, items.length, record.data.name);
    assert.equal(record.supportScalePreservedCount, items.length, record.data.name);
    assert.equal(record.stationLeadBaseHeightPreservedCount, lead.length, record.data.name);
    assert.equal(record.stationLeadScalePreservedCount, lead.length, record.data.name);

    const instance = new THREE.Matrix4();
    const forwardBranch=(record.data.cable?.branchRanges||[]).find(item=>
      String(item.id||'').toLowerCase()==='lower_to_upper'
    )||(record.data.cable?.branchRanges||[])[0];
    const reverseBranch=(record.data.cable?.branchRanges||[]).find(item=>
      String(item.id||'').toLowerCase()==='upper_to_lower'
    )||(record.data.cable?.branchRanges||[])[1];
    const forwardLength=Number(forwardBranch?.endDistanceMeters)-Number(forwardBranch?.startDistanceMeters);
    const reverseLength=Number(reverseBranch?.endDistanceMeters)-Number(reverseBranch?.startDistanceMeters);
    record.group.updateWorldMatrix(true,true);
    for (let index = 0; index < items.length; index++) {
      batch.getMatrixAt(index, instance);
      const base = anchorLocal.clone().applyMatrix4(instance);
      const item = items[index];
      const isLead = index >= regular.length;
      const detail = record.supportPlacementDetails[index];
      const sourceMatrix = new THREE.Matrix4().fromArray(detail.sourceMatrixElements);
      const expectedBase = new THREE.Vector3(...anchorLocalPosition).applyMatrix4(sourceMatrix);
      assert.ok(base.distanceTo(expectedBase) < 0.05,
        record.data.name + ' support #' + index + ' actual Base must match the Maya root transform, Base anchor and applied local grounding correction');

      // Verify the visible geometry's actual lower-footprint centroid, not only
      // the exported root pivot. The placed footprint must remain centred on
      // the Base anchor transformed by the complete Maya root matrix.
      const baseVertices = [];
      const position = supportMesh[0].geometry.attributes.position;
      const vertex = new THREE.Vector3();
      for (let vertexIndex = 0; vertexIndex < position.count; vertexIndex++) {
        vertex.fromBufferAttribute(position, vertexIndex).applyMatrix4(instance);
        if (vertex.y <= base.y + 0.1) baseVertices.push(vertex.clone());
      }
      assert.ok(baseVertices.length >= 3,
        record.data.name + ' support #' + index + ' must expose measurable base-footprint vertices');
      const footprintCenter = baseVertices.reduce(
        (sum, point) => sum.add(point), new THREE.Vector3()
      ).multiplyScalar(1 / baseVertices.length);
      assert.ok(Math.hypot(footprintCenter.x - expectedBase.x, footprintCenter.z - expectedBase.z) < 0.05,
        record.data.name + ' support #' + index + ' actual base footprint must remain centred on the Maya Base anchor');

      assert.deepEqual(detail.placementMatrixElements.slice(0, 12), detail.sourceMatrixElements.slice(0, 12),
        record.data.name + ' support #' + index + ' must preserve its complete Maya linear transform');

      if(!isLead&&Number.isFinite(Number(item.distanceMeters))&&forwardBranch){
        const cableDistance=Number(forwardBranch.startDistanceMeters||0)+Number(item.distanceMeters);
        const returnDistance=Number(reverseBranch?.startDistanceMeters)+
          (1-(cableDistance-Number(forwardBranch.startDistanceMeters||0))/forwardLength)*reverseLength;
        const returnProfile=record.cableVerticalCorrectionProfile.find(entry=>
          entry.sources?.includes('regular-support-return-'+(index+1))
        );
        assert.ok(returnProfile,record.data.name+' support #'+index+' must mirror its grounding correction onto the return cable branch');
        assert.ok(Math.abs(returnProfile.distanceMeters-returnDistance)<0.05,
          record.data.name+' support #'+index+' return cable correction must map to the same physical tower; expected='+
          returnDistance+' actual='+returnProfile.distanceMeters);
        const cablePoint=samplePolylinePointAtDistance(record.cableData,cableDistance);
        assert.ok(cablePoint,record.data.name+' support #'+index+' must map to a cable sample');
        const worldInstance=record.group.matrixWorld.clone().multiply(instance);
        const placedSupportMesh=new THREE.Mesh(supportMesh[0].geometry,new THREE.MeshBasicMaterial());
        placedSupportMesh.matrixAutoUpdate=false;
        placedSupportMesh.matrix.copy(worldInstance);
        placedSupportMesh.matrixWorld.copy(worldInstance);
        const cableContact=nearestLoadedMeshSurfacePoint(placedSupportMesh,cablePoint);
        assert.ok(cableContact&&cableContact.distance<2,
          record.data.name+' support #'+index+' cable must meet the actual loaded tower geometry; gap='+
          (cableContact?.distance??'unavailable')+' m');
        placedSupportMesh.material.dispose();
      }

      if (isLead) {
        assert.equal(detail.verticalBaseHeightPreserved, true);
        assert.equal(detail.verticalScalePreserved, true);
        assert.equal(detail.scalePreserved, true);
        assert.equal(detail.heightScaleY, 1);
        assert.ok(base.distanceTo(expectedBase) < 0.05,
          record.data.name + ' station-lead Base must follow the Maya Base anchor, not the root pivot');
      } else {
        const regularLiftSetting = manifest.settings?.supportLayout?.regular_support_lift_m;
        if (Number.isFinite(Number(regularLiftSetting))) {
          const expectedTerrainOffset = Number(regularLiftSetting) + 0.05;
          const ground = terrainRayHitClosestToBase(
            supportGroundReference, base.x, base.z, base.y, expectedTerrainOffset
          );
          assert.ok(ground, record.data.name + ' regular support #' + index + ' must intersect a published source-ground surface');

          // This was the old false regression: Stage1_Center_Left support #4
          // was about 20.236 m above Original Terrain because Maya placed it on
          // the raised Stage 1 piste. Prove we compare that point with Stage 1.
          if (record.data.name === 'Stage1_Center_Left' && index === 4) {
            // The fifth regular support is the reported "#4" in the historical
            // diagnostic. It sits over Stage1_40M7, not Original Terrain.
            assert.ok(isDescendantOf(ground.object, stageOneRoot),
              'Stage1_Center_Left regular support #4 must be measured against Stage 1, not Original Terrain');
          }
          assert.ok(Math.abs((base.y - ground.point.y) - expectedTerrainOffset) < 0.2,
            record.data.name + ' regular support #' + index + ' Base must retain the Maya source-terrain lift; delta=' + (base.y - ground.point.y));
        }
      }

      checked++;
    }
  }
  const expectedSupportCount = manifest.routes.reduce(
    (sum, route) => sum +
      (route.supports?.regular || []).length +
      (route.supports?.stationLead || []).length,
    0
  );
  assert.equal(checked, expectedSupportCount,
    'every exported regular and station-lead support must be checked');
});

test('station-lead supports align their Maya Base without deforming the original shape', () => {
  const supportRoot = makeSupportAsset(2000);
  const matrix = new THREE.Matrix4().compose(
    new THREE.Vector3(100, -12, 88),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.35),
    new THREE.Vector3(1, 2.5, 1)
  );
  const manifest = {
    schemaVersion: '1.0',
    settings: { visible: true },
    templates: {
      support: {
        assetId: 'lift_support',
        transform: { worldMatrixMeters: identity },
        anchors: { base: { localPositionMeters: [400, 20, -1000] } }
      }
    },
    routes: [{
      id: 'station-lead-height',
      cable: {
        pointsMeters: [[0, 20, 0], [10, 20, 0], [20, 20, 0]],
        branchRanges: [
          { id: 'lower_to_upper', startDistanceMeters: 0, endDistanceMeters: 20 },
          { id: 'upper_to_lower', startDistanceMeters: 25, endDistanceMeters: 45 }
        ]
      },
      supports: {
        regular: [],
        stationLead: [{
          side: 'LOWER', distanceMeters: 5, worldMatrixMeters: matrix.toArray()
        }]
      }
    }]
  };
  const system = new SkiLiftSystem({ scene: new THREE.Scene() });
  system.load(manifest, { assets: [{ id: 'lift_support', root: supportRoot }] });
  const record = system.routeRecords[0];
  const batch = record.supportBatches[0];
  assert.ok(batch, 'station-lead support batch should exist');

  const placed = new THREE.Matrix4();
  batch.getMatrixAt(0, placed);
  const templateBase = new THREE.Vector3(400, 20, -1000);
  const expectedBase = templateBase.clone().applyMatrix4(matrix);
  const detail = record.supportPlacementDetails[0];
  const base = templateBase.clone().applyMatrix4(new THREE.Matrix4().fromArray(
    detail.sourceMatrixElements
  ));
  assert.ok(base.distanceTo(expectedBase) < 1e-5,
    'station lead Base must be transformed from the Maya-authored local Base anchor');
  assert.deepEqual(detail.placementMatrixElements.slice(0, 12), detail.sourceMatrixElements.slice(0, 12),
    'station lead must preserve the complete authored rotation, scale and shear');
  assert.equal(record.supportGroundSnapCount, 0);
  assert.equal(record.supportHeightScaleCount, 0);
  assert.equal(record.supportGroundMissCount, 0);
  assert.equal(record.supportBaseAnchorPlacementCount, 1);
  assert.equal(record.supportScalePreservedCount, 1);
  assert.equal(record.stationLeadBaseHeightPreservedCount, 1);
  assert.equal(record.stationLeadScalePreservedCount, 1);
  assert.equal(record.supportCenterlineSnapCount, 0);
  assert.equal(detail.heightScaleY, 1);
  assert.equal(detail.verticalScalePreserved, true);
  assert.equal(detail.scalePreserved, true);
});


test('Maya 5 m support and 20 m clearing widths render as centred terrain corridors', () => {
  const supportRoot = makeSupportAsset();
  const terrainRoot = new THREE.Group();
  const terrain = new THREE.Mesh(
    new THREE.PlaneGeometry(200, 200, 20, 20),
    new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })
  );
  const terrainPositions = terrain.geometry.attributes.position;
  for (let i = 0; i < terrainPositions.count; i++) {
    terrainPositions.setZ(i,
      0.03 * terrainPositions.getX(i) + 0.015 * terrainPositions.getY(i));
  }
  terrainPositions.needsUpdate = true;
  terrain.geometry.computeVertexNormals();
  terrain.rotation.x = -Math.PI / 2;
  terrainRoot.add(terrain);
  terrainRoot.updateWorldMatrix(true, true);

  const manifest = {
    schemaVersion: '1.0',
    settings: { visible: true },
    templates: {
      support: {
        assetId: 'lift_support',
        transform: { worldMatrixMeters: identity },
        anchors: { base: { localPositionMeters: [400, 20, -1000] } }
      }
    },
    routes: [{
      id: 'corridor-width-test',
      name: 'Corridor Width Test',
      stations: {
        // Child station geometry roots are deliberately displaced / elevated.
        // Terrain corridors must follow the controller transforms, not these.
        lower: {
          worldMatrixMeters: placementMatrix(-30, 50, 40),
          controllerWorldMatrixMeters: placementMatrix(-30, 49.1, 0)
        },
        upper: {
          worldMatrixMeters: placementMatrix(30, 80, 40),
          controllerWorldMatrixMeters: placementMatrix(30, 80.9, 0)
        }
      },
      cable: { pointsMeters: [[-30, 5, 0], [30, 5, 0]], branchRanges: [] },
      terrainCorridor: {
        width5Meters: 5, width20Meters: 20,
        alongStepMeters: 5, acrossStepMeters: 0.5,
        source: 'terrainProfile'
      },
      supports: { regular: [], stationLead: [] }
    }]
  };
  const system = new SkiLiftSystem({ scene: new THREE.Scene() });
  system.load(manifest, {
    assets: [{ id: 'lift_support', root: supportRoot }],
    terrain: terrainRoot
  });
  const record = system.routeRecords[0];
  assert.equal(record.terrainCorridorMeshes.length, 2);
  const widths = new Map(record.terrainCorridorMeshes.map(mesh => {
    mesh.geometry.computeBoundingBox();
    return [mesh.userData.skiLiftCorridorType,
      mesh.geometry.boundingBox.max.z - mesh.geometry.boundingBox.min.z];
  }));
  assert.ok(Math.abs(widths.get('support5m') - 5) < 0.01);
  assert.ok(Math.abs(widths.get('clearing20m') - 20) < 0.01);
  const clearingMesh = record.terrainCorridorMeshes.find(
    mesh => mesh.userData.skiLiftCorridorType === 'clearing20m'
  );
  clearingMesh.geometry.computeBoundingBox();
  assert.ok(Math.abs(clearingMesh.geometry.boundingBox.getCenter(new THREE.Vector3()).z) < 0.01,
    'clearing corridor must be centred on the Maya controller axis, not the station geometry root');
  assert.ok(Math.abs(clearingMesh.geometry.boundingBox.min.x + 30) < 0.01);
  assert.ok(Math.abs(clearingMesh.geometry.boundingBox.max.x - 30) < 0.01);
  assert.equal(record.terrainCorridorSettings.source, 'terrainProfile');
  assert.equal(record.terrainCorridorSettings.width5Meters, 5);
  assert.equal(record.terrainCorridorSettings.width20Meters, 20);
  assert.ok(record.terrainCorridorMeshes.every(mesh => mesh.userData.skiLiftOwned));
  assert.equal(record.terrainCorridorAxis.source, 'mayaStationControllers');
  assert.deepEqual(record.terrainCorridorAxis.lowerControllerMeters, [-30, 49.1, 0]);
  assert.deepEqual(record.terrainCorridorAxis.upperControllerMeters, [30, 80.9, 0]);
  assert.ok(record.terrainCorridorVerticalCorrectionsMeters.every(value => Math.abs(value) < 1e-5),
    'terrain-conformed corridors must not apply station elevation as a vertical offset');
  assert.ok(record.terrainCorridorControllerClearanceMeters.every((value, index) =>
    Math.abs(value - [50, 80][index]) < 1e-4),
    'station controller heights must be recorded for diagnostics but must not lift the corridor; actual=' +
    JSON.stringify(record.terrainCorridorControllerClearanceMeters));

  for (const mesh of record.terrainCorridorMeshes) {
    const positions = mesh.geometry.attributes.position;
    for (let i = 0; i < positions.count; i++) {
      const actual = positions.getY(i);
      if (!Number.isFinite(actual) || actual === 0) continue;
      const sampledTerrainY = system.terrainHeightSampler.sample(
        positions.getX(i), positions.getZ(i)
      );
      assert.ok(Math.abs(actual - sampledTerrainY - 0.075) < 1e-4,
        'every corridor vertex must sit 7.5 cm above the sampled terrain; delta=' +
        (actual - sampledTerrainY));
    }
  }
});

test('legacy manifests without Maya controller matrices never fall back to station geometry roots', () => {
  const terrainRoot = new THREE.Group();
  const terrain = new THREE.Mesh(
    new THREE.PlaneGeometry(200, 200, 1, 1),
    new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })
  );
  terrain.rotation.x = -Math.PI / 2;
  terrainRoot.add(terrain);
  terrainRoot.updateWorldMatrix(true, true);

  const manifest = {
    schemaVersion: '1.0',
    settings: { visible: true },
    routes: [{
      id: 'legacy-corridor-no-controller',
      name: 'Legacy Corridor No Controller',
      // These station-root coordinates are intentionally wrong by 20–50 m.
      stations: {
        lower: { worldMatrixMeters: placementMatrix(-30, 30, 40) },
        upper: { worldMatrixMeters: placementMatrix(30, 60, 40) }
      },
      cable: { pointsMeters: [[-30, 30, 40], [30, 60, 40]], branchRanges: [] },
      supports: { regular: [], stationLead: [] }
    }]
  };
  const system = new SkiLiftSystem({ scene: new THREE.Scene() });
  system.load(manifest, { terrain: terrainRoot });
  const record = system.routeRecords[0];
  assert.equal(record.terrainCorridorMeshes.length, 0);
  assert.match(record.terrainCorridorSkipReason, /controllerWorldMatrixMeters/);
  assert.ok(system.diagnostics().warnings.some(message =>
    message.includes('Station geometry transforms are not valid substitutes')
  ));
});

test('station House follows its exact per-station Maya world matrix', () => {
  const stationRoot = new THREE.Group();
  stationRoot.scale.setScalar(0.01);
  const templateRoot = new THREE.Group();
  templateRoot.name = 'Lift_Station_TEMPLATE_GRP';
  templateRoot.position.set(12345, 600, -9876);
  templateRoot.rotation.y = -0.42;
  templateRoot.scale.setScalar(100);
  stationRoot.add(templateRoot);

  const stationBody = new THREE.Mesh(
    new THREE.BoxGeometry(1800, 900, 1200),
    new THREE.MeshStandardMaterial({ color: 0x888888 })
  );
  templateRoot.add(stationBody);
  const house = new THREE.Group();
  house.name = 'House';
  house.position.set(15, 20, -35);
  templateRoot.add(house);
  house.add(new THREE.Mesh(
    new THREE.BoxGeometry(600, 500, 500),
    new THREE.MeshStandardMaterial({ color: 0xaaaaaa })
  ));
  stationRoot.updateWorldMatrix(true, true);

  const makeMayaMatrix = (position, yaw, scaleX = 100) => {
    const matrix = new THREE.Matrix4().compose(
      new THREE.Vector3(...position),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw),
      new THREE.Vector3(scaleX, 100, 100)
    );
    return matrix.toArray();
  };
  const lowerHouse = makeMayaMatrix([235, 34, 415], 0.61, 100);
  const upperHouse = makeMayaMatrix([812, 126, -965], -0.74, -100);
  const manifest = {
    schemaVersion: '1.0',
    settings: { visible: true },
    templates: {
      station: {
        assetId: 'lift_station',
        rootNodeName: 'Lift_Station_TEMPLATE_GRP',
        assetUnitScaleToMeters: 0.01,
        houseScaleX: 1
      }
    },
    routes: [{
      id: 'house-matrix-test',
      name: 'House matrix test',
      cable: { pointsMeters: [[0, 10, 0], [1, 10, 1]], branchRanges: [] },
      stations: {
        lower: {
          worldMatrixMeters: makeMayaMatrix([200, 30, 400], 0.2),
          houseWorldMatrixMeters: lowerHouse,
          houseMirrored: false
        },
        upper: {
          worldMatrixMeters: makeMayaMatrix([800, 120, -900], -0.5),
          houseWorldMatrixMeters: upperHouse,
          houseMirrored: true
        }
      },
      supports: { regular: [], stationLead: [] }
    }]
  };
  const system = new SkiLiftSystem({ scene: new THREE.Scene() });
  system.load(manifest, { assets: [{ id: 'lift_station', root: stationRoot }] });
  system.root.updateWorldMatrix(true, true);
  const unitScale = new THREE.Matrix4().makeScale(0.01, 0.01, 0.01);
  for (const side of ['lower', 'upper']) {
    const wrapper = system.routeRecords[0].group.children.find(
      node => node.name === 'Lift_' + side.toUpperCase() + '_Placement'
    );
    assert.ok(wrapper, side + ' station placement wrapper should exist');
    let placedHouse = null;
    wrapper.traverse(node => {
      if (!placedHouse && String(node.name || '').split(':').pop().toLowerCase() === 'house') {
        placedHouse = node;
      }
    });
    assert.ok(placedHouse, side + ' station should contain House');
    const expected = new THREE.Matrix4().fromArray(
      manifest.routes[0].stations[side].houseWorldMatrixMeters
    ).multiply(unitScale);
    const maxError = Math.max(...placedHouse.matrixWorld.elements.map(
      (value, index) => Math.abs(value - expected.elements[index])
    ));
    assert.ok(maxError < 1e-6,
      side + ' House must match its exact Maya world matrix; max error=' + maxError);
    assert.equal(Math.sign(placedHouse.matrixWorld.determinant()),
      Math.sign(expected.determinant()),
      side + ' House mirror state must be preserved by the authoritative matrix');
  }
});

test('flipped House keeps the same world-space placement as its unflipped counterpart', () => {
  const manifest = JSON.parse(readFileSync(new URL('../clients/alpine-resort/data/ski-lifts.json', import.meta.url), 'utf8'));
  const unitScale = Number(manifest.templates.station.assetUnitScaleToMeters) || 0.01;
  const stationRoot = parsePublishedFbx('../clients/alpine-resort/models/lift_station.fbx', unitScale);
  const sourceHouse = (() => {
    let found = null;
    stationRoot.traverse(node => {
      if (!found && String(node.name || '').split(':').pop().toLowerCase() === 'house') found = node;
    });
    return found;
  })();
  assert.ok(sourceHouse, 'published station FBX must include House');

  const legacyManifest = structuredClone(manifest);
  for (const route of legacyManifest.routes) {
    for (const side of ['lower', 'upper']) delete route.stations[side].houseWorldMatrixMeters;
  }
  const referenceManifest = structuredClone(legacyManifest);
  for (const route of referenceManifest.routes) {
    route.stations.lower.houseMirrored = false;
    route.stations.upper.houseMirrored = false;
  }
  const mirroredSystem = new SkiLiftSystem({ scene: new THREE.Scene() });
  mirroredSystem.load(legacyManifest, { assets: [{ id: 'lift_station', root: stationRoot }] });
  const referenceSystem = new SkiLiftSystem({ scene: new THREE.Scene() });
  referenceSystem.load(referenceManifest, { assets: [{ id: 'lift_station', root: stationRoot }] });
  mirroredSystem.root.updateWorldMatrix(true, true);
  referenceSystem.root.updateWorldMatrix(true, true);

  let mirroredHouses = 0, houseCount = 0;
  for (let routeIndex = 0; routeIndex < mirroredSystem.routeRecords.length; routeIndex++) {
    const mirroredRecord = mirroredSystem.routeRecords[routeIndex];
    const referenceRecord = referenceSystem.routeRecords[routeIndex];
    for (const [index, side] of ['lower', 'upper'].entries()) {
      const item = mirroredRecord.data.stations[side];
      const findHouse = record => {
        const wrapper = record.group.children.find(node => node.name === 'Lift_' + side.toUpperCase() + '_Placement');
        if (!wrapper) return null;
        let found = null;
        wrapper.traverse(node => {
          if (!found && String(node.name || '').split(':').pop().toLowerCase() === 'house') found = node;
        });
        return found;
      };
      const mirroredHouse = findHouse(mirroredRecord);
      const referenceHouse = findHouse(referenceRecord);
      assert.ok(mirroredHouse && referenceHouse, mirroredRecord.data.name + ' ' + side);
      const mirroredBounds = new THREE.Box3().setFromObject(mirroredHouse);
      const referenceBounds = new THREE.Box3().setFromObject(referenceHouse);
      const mirroredCenter = mirroredBounds.getCenter(new THREE.Vector3());
      const referenceCenter = referenceBounds.getCenter(new THREE.Vector3());
      assert.ok(mirroredCenter.distanceTo(referenceCenter) < 0.001,
        mirroredRecord.data.name + ' ' + side + ' House must not translate when flipped');
      if (item.houseMirrored) {
        mirroredHouses++;
        assert.ok(mirroredHouse.matrix.determinant() / referenceHouse.matrix.determinant() < 0,
          mirroredRecord.data.name + ' ' + side + ' House must be mirrored');
      }
      houseCount++;
    }
  }
  assert.equal(houseCount, 8);
  assert.equal(mirroredHouses, 3);
});

test('Ski Lifts settings are mounted inside the Scene Editor tab, not a floating panel', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const runtime = readFileSync(new URL('../ski-lifts.v1.js', import.meta.url), 'utf8');
  const start = html.indexOf('id="sceneLookPanel-ski-lifts"');
  const end = html.indexOf('</section>', start);
  assert.ok(start >= 0 && end > start, 'Scene Editor must include the Ski Lifts tab panel');
  const panel = html.slice(start, end);
  for (const id of ['liftVisible', 'liftSpeed', 'liftDistributionMode', 'liftSpacing', 'liftCountPerBranch', 'liftEndOffset', 'liftPhase']) {
    assert.ok(panel.includes('id="' + id + '"'), 'Ski Lifts panel must contain ' + id);
  }
  assert.match(html, /data-look-tab="ski-lifts"/);
  assert.match(runtime, /getElementById\('skiLiftPanel'\)/);
  assert.doesNotMatch(runtime, /document\.body\.appendChild\(this\.panel\)/);
  assert.doesNotMatch(runtime, /position:fixed;right:18px/);
});


test('active WebGPU lift runtime excludes shadows and activates the 2,800-triangle chair made from the published FBX', async () => {
  const manifest = JSON.parse(readFileSync(new URL('../clients/alpine-resort/data/ski-lifts.json', import.meta.url), 'utf8'));
  const unitScale = id => Number(manifest.templates?.[id]?.assetUnitScaleToMeters) || 0.01;
  const assets = [
    { id: 'lift_station', root: parsePublishedFbx('../clients/alpine-resort/models/lift_station.fbx', unitScale('station')) },
    { id: 'lift_support', root: parsePublishedFbx('../clients/alpine-resort/models/lift_support.fbx', unitScale('support')) },
    { id: 'lift_chair', root: parsePublishedFbx('../clients/alpine-resort/models/lift_chair.fbx', unitScale('chair')) }
  ];
  const system = new WebGpuSkiLiftSystem({ scene: new THREE.Scene() });
  system.load(manifest, { assets });
  await system.waitForLods();
  const chairLod = system.diagnostics().lod;
  assert.equal(chairLod.chairLowPolyReady, true,
    'the actual published chair FBX must be converted within its triangle budget');
  assert.ok(chairLod.chairSourceTriangles > 2800,
    'the original chair FBX should have enough geometry to exercise reduction');
  assert.ok(chairLod.chairLowPolyTriangles <= 2800,
    'all chair source meshes together must stay within 2,800 triangles');
  assert.equal(chairLod.chairLowPolyOptimizedGeometryCount, 1,
    'the published single-mesh chair should produce one optimized geometry');
  const counts = { stations: 0, supportBatches: 0, chairBatches: 0, allMeshes: 0 };
  for (const record of system.routeRecords) {
    counts.stations += record.stationPlacements;
    counts.supportBatches += record.supportBatches.length;
    counts.chairBatches += record.chairBatches.length;
    assert.ok(record.stationPlacements > 0, record.data.name + ' must place station models');
    assert.ok(record.supportBatches.length > 0, record.data.name + ' must build support batches');
    assert.ok(record.chairBatches.length > 0, record.data.name + ' must build chair batches');
    record.group.traverse(object => {
      if (!object.isMesh) return;
      counts.allMeshes++;
      assert.equal(object.castShadow, false,
        (record.data.name || record.data.id) + '/' + object.name + ' must not cast sun shadows');
    });
  }
  assert.ok(counts.stations > 0 && counts.supportBatches > 0 && counts.chairBatches > 0,
    'station placements, support batches and moving-chair batches must all be checked');
  assert.ok(counts.allMeshes > 0, 'active WebGPU lift runtime must create mesh geometry');
  const activeChairBatch = system.routeRecords[0].chairBatches[0];
  assert.ok(activeChairBatch.legacyMesh, 'the original chair instancing batch must remain available');
  assert.equal(activeChairBatch.legacyMesh.visible, false);
  assert.ok(activeChairBatch.mesh.name.includes('__LOW_POLY_2800'),
    'published moving chairs must use the low-poly batch by default');
});


test('WebGPU lift models use only their named template subtrees and preserve station geometry transforms', () => {
  const scene = new THREE.Scene();
  const stationAsset = new THREE.Group();
  stationAsset.name = 'Lift_Station_ASSET_ROOT';
  stationAsset.position.set(1200, -350, 640);
  stationAsset.rotation.y = 0.27;
  stationAsset.scale.set(0.01, 0.01, 0.01);
  const stationTemplate = new THREE.Group();
  stationTemplate.name = 'Lift_Station_TEMPLATE_GRP';
  stationTemplate.position.set(12345, 600, -9876);
  stationTemplate.rotation.y = -0.42;
  stationTemplate.scale.setScalar(100);
  stationAsset.add(stationTemplate);
  const stationBody = new THREE.Mesh(
    new THREE.BoxGeometry(1800, 900, 1200),
    new THREE.MeshStandardMaterial({ color: 0x888888 })
  );
  stationBody.position.set(15, 20, -35);
  stationTemplate.add(stationBody);
  const house = new THREE.Group();
  house.name = 'House';
  house.position.set(15, 20, -35);
  house.add(new THREE.Mesh(
    new THREE.BoxGeometry(600, 500, 500),
    new THREE.MeshStandardMaterial({ color: 0xaaaaaa })
  ));
  stationTemplate.add(house);
  const unrelatedStationMesh = new THREE.Mesh(
    new THREE.BoxGeometry(10, 10, 10),
    new THREE.MeshStandardMaterial({ color: 0xff0000 })
  );
  unrelatedStationMesh.name = 'Unrelated_Asset_Geometry';
  stationAsset.add(unrelatedStationMesh);
  stationAsset.updateWorldMatrix(true, true);

  const supportAsset = new THREE.Group();
  const supportTemplate = makeSupportAsset();
  supportAsset.add(supportTemplate);
  const unrelatedSupportMesh = new THREE.Mesh(
    new THREE.BoxGeometry(2, 2, 2),
    new THREE.MeshStandardMaterial({ color: 0xff0000 })
  );
  unrelatedSupportMesh.name = 'Unrelated_Support_Geometry';
  supportAsset.add(unrelatedSupportMesh);

  const chairAsset = new THREE.Group();
  const chairTemplate = new THREE.Group();
  chairTemplate.name = 'Lift_Chair_TEMPLATE_GRP';
  const chairMesh = new THREE.Mesh(
    new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({ color: 0x777777 })
  );
  chairTemplate.add(chairMesh);
  chairAsset.add(chairTemplate);
  const unrelatedChairMesh = new THREE.Mesh(
    new THREE.BoxGeometry(2, 2, 2),
    new THREE.MeshStandardMaterial({ color: 0xff0000 })
  );
  unrelatedChairMesh.name = 'Unrelated_Chair_Geometry';
  chairAsset.add(unrelatedChairMesh);

  const stationWorld = new THREE.Matrix4().compose(
    new THREE.Vector3(235, 34, 415),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.61),
    new THREE.Vector3(1, 1, 1)
  );
  const manifest = {
    schemaVersion: '1.0',
    settings: { visible: true },
    templates: {
      station: {
        assetId: 'lift_station',
        rootNodeName: 'Lift_Station_TEMPLATE_GRP',
        assetUnitScaleToMeters: 0.01,
        houseScaleX: 1
      },
      support: {
        assetId: 'lift_support',
        rootNodeName: 'Lift_Support_TEMPLATE_GRP',
        assetUnitScaleToMeters: 0.01,
        transform: { worldMatrixMeters: identity },
        anchors: { base: { localPositionMeters: [400, 20, -1000] } }
      },
      chair: {
        assetId: 'lift_chair',
        rootNodeName: 'Lift_Chair_TEMPLATE_GRP',
        assetUnitScaleToMeters: 0.01,
        transform: { worldMatrixMeters: identity },
        anchors: {
          attach: { localPositionMeters: [0, 0, 0] },
          front: { localPositionMeters: [0, 0, 1] },
          rear: { localPositionMeters: [0, 0, -1] }
        }
      }
    },
    routes: [{
      id: 'template-scope-test',
      name: 'Template Scope Test',
      cable: {
        closed: true,
        pointsMeters: [[0, 10, 0], [0, 10, 10], [10, 10, 10], [10, 10, 0]],
        branchRanges: []
      },
      stations: {
        lower: { worldMatrixMeters: stationWorld.toArray() },
        upper: { worldMatrixMeters: placementMatrix(800, 120, -900, -0.5) }
      },
      supports: { regular: [{ worldMatrixMeters: identity }], stationLead: [] }
    }]
  };
  const system = new WebGpuSkiLiftSystem({ scene });
  system.load(manifest, {
    assets: [
      { id: 'lift_station', root: stationAsset },
      { id: 'lift_support', root: supportAsset },
      { id: 'lift_chair', root: chairAsset }
    ]
  });
  system.root.updateWorldMatrix(true, true);

  const unitScale = new THREE.Matrix4().makeScale(0.01, 0.01, 0.01);
  for (const side of ['lower', 'upper']) {
    const wrapper = system.routeRecords[0].group.children.find(
      node => node.name === 'Lift_' + side.toUpperCase() + '_Placement'
    );
    assert.ok(wrapper, side + ' station placement wrapper should exist');
    assert.equal(wrapper.children.length, 1, side + ' wrapper should contain only the template subtree');
    assert.equal(wrapper.children[0].name, 'Lift_' + side.toUpperCase() + '_Station');
    let clonedUnrelated = false;
    wrapper.traverse(node => { if (node.name === 'Unrelated_Asset_Geometry') clonedUnrelated = true; });
    assert.equal(clonedUnrelated, false, side + ' must not clone unrelated FBX root geometry');

    let bodyClone = null;
    wrapper.traverse(node => { if (node.isMesh && node.geometry === stationBody.geometry) bodyClone = node; });
    assert.ok(bodyClone, side + ' station must retain its source template mesh');
    const expected = new THREE.Matrix4().fromArray(
      manifest.routes[0].stations[side].worldMatrixMeters
    ).multiply(unitScale).multiply(stationBody.matrix);
    const maxError = Math.max(...bodyClone.matrixWorld.elements.map(
      (value, index) => Math.abs(value - expected.elements[index])
    ));
    assert.ok(maxError < 1e-5,
      side + ' station template geometry world transform must remain unchanged; max error=' + maxError);
  }

  const record = system.routeRecords[0];
  assert.equal(record.supportBatches.length, 1, 'one support template mesh should make one instanced batch');
  assert.equal(record.supportBatches[0].geometry, supportTemplate.children.find(node => node.isMesh).geometry);
  assert.equal(record.chairBatches.length, 1, 'one chair template mesh should make one moving-chair batch');
  assert.equal(record.chairBatches[0].mesh.geometry, chairMesh.geometry);
  assert.notEqual(record.supportBatches[0].geometry, unrelatedSupportMesh.geometry,
    'support batching must exclude unrelated FBX root geometry');
  assert.notEqual(record.chairBatches[0].mesh.geometry, unrelatedChairMesh.geometry,
    'chair batching must exclude unrelated FBX root geometry');
});
