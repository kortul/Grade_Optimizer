import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import * as THREE from 'three';
import { SkiLiftSystem } from '../ski-lifts.v1.js';

const identity = new THREE.Matrix4().identity().toArray();

function placementMatrix(x, y, z, yaw = 0) {
  const matrix = new THREE.Matrix4().makeRotationY(yaw);
  matrix.setPosition(x, y, z);
  return matrix.toArray();
}

function makeSupportAsset() {
  const root = new THREE.Group();
  root.name = 'Lift_Support_TEMPLATE_GRP';
  // Match the imported FBX: centimetre vertex coordinates are scaled to metres
  // by the client manifest's [0.01, 0.01, 0.01] asset transform.
  root.scale.setScalar(0.01);
  const geometry = new THREE.BufferGeometry();
  // Include the authoritative base anchor as an actual vertex at the mesh origin.
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([
    0, 0, 0,  0, 2, 0,  1, 0, 0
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
    const expected = new THREE.Vector3().setFromMatrixPosition(new THREE.Matrix4().fromArray(values));
    assert.ok(
      placedBase.distanceTo(expected) < 1e-5,
      `support ${index} base should land on its exported Maya placement`
    );
  });

  const diagnostics = system.diagnostics();
  assert.equal(diagnostics.routes[0].supportPlacements, 2);
  assert.equal(diagnostics.routes[0].supportBatches, 1);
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


function terrainRayHit(terrainRoot, x, z) {
  const raycaster = new THREE.Raycaster(
    new THREE.Vector3(x, 1000, z),
    new THREE.Vector3(0, -1, 0),
    0,
    2000
  );
  return raycaster.intersectObject(terrainRoot, true)[0] || null;
}

test('diagnose actual terrain clearance under each published lift support', () => {
  const manifest = JSON.parse(readFileSync(new URL('../clients/alpine-resort/data/ski-lifts.json', import.meta.url), 'utf8'));
  const sceneManifest = JSON.parse(readFileSync(new URL('../clients/alpine-resort/scene.json', import.meta.url), 'utf8'));
  const supportItem = sceneManifest.assets.find(item => item.id === 'lift_support');
  const terrainItem = JSON.parse(readFileSync(new URL('../assets/real-terrain.json', import.meta.url), 'utf8'));
  const terrainRoot = parsePublishedFbx('../assets/real-terrain.fbx', terrainItem.mayaExport.metersPerUnit);
  terrainRoot.updateWorldMatrix(true, true);
  const supportRoot = parsePublishedFbx('../clients/alpine-resort/models/lift_support.fbx',
    manifest.templates.support.assetUnitScaleToMeters || supportItem.transform.scale[0]);
  const supportMesh = [];
  supportRoot.traverse(node => { if (node.isMesh && node.geometry?.attributes?.position) supportMesh.push(node); });
  assert.equal(supportMesh.length, 1);
  supportMesh[0].geometry.computeBoundingBox();
  const anchorTarget = new THREE.Vector3(...manifest.templates.support.anchors.base.localPositionMeters);
  const anchorHit = nearestLoadedMeshSurfacePoint(supportMesh[0], anchorTarget);
  assert.ok(anchorHit && anchorHit.distance < 1);

  const system = new SkiLiftSystem({ scene: new THREE.Scene() });
  system.load(manifest, { assets: [{ id: 'lift_support', root: supportRoot }] });
  const result = [];
  for (const record of system.routeRecords) {
    const regular = record.data.supports.regular || [];
    const lead = record.data.supports.stationLead || [];
    const all = [...regular, ...lead];
    const batch = record.supportBatches[0];
    const instance = new THREE.Matrix4();
    const rows = all.map((item, index) => {
      batch.getMatrixAt(index, instance);
      const base = anchorHit.local.clone().applyMatrix4(instance);
      const ground = terrainRayHit(terrainRoot, base.x, base.z);
      const box = supportMesh[0].geometry.boundingBox;
      const corners = [];
      for (const x of [box.min.x, box.max.x])
        for (const y of [box.min.y, box.max.y])
          for (const z of [box.min.z, box.max.z])
            corners.push(new THREE.Vector3(x, y, z).applyMatrix4(instance));
      const topY = Math.max(...corners.map(point => point.y));
      return {
        kind: index < regular.length ? 'regular' : 'stationLead',
        side: item.side || null,
        distanceMeters: item.distanceMeters,
        base: base.toArray(),
        groundY: ground ? ground.point.y : null,
        baseBelowGround: ground ? ground.point.y - base.y : null,
        towerTopY: topY,
        topBelowGround: ground ? ground.point.y - topY : null,
        hitFace: ground?.faceIndex ?? null
      };
    });
    result.push({ route: record.data.name, samples: rows });
  }
  console.log('[LIFT-DIAG] terrain-clearance', JSON.stringify(result));
});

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

test('real lift_support.fbx places all 33 supports on their published Maya anchors and cable routes', () => {
  const manifest = JSON.parse(readFileSync(new URL('../clients/alpine-resort/data/ski-lifts.json', import.meta.url), 'utf8'));
  const unitScale = Number(manifest.templates.support.assetUnitScaleToMeters) || 0.01;
  const supportRoot = parsePublishedFbx('../clients/alpine-resort/models/lift_support.fbx', unitScale);
  supportRoot.visible = false;
  const supportMeshes = [];
  supportRoot.traverse(node => {
    if (node.isMesh && node.geometry?.attributes?.position) supportMeshes.push(node);
  });
  assert.equal(supportMeshes.length, 1, 'published support FBX must contain one usable mesh');
  const sourceMesh = supportMeshes[0];
  sourceMesh.geometry.computeBoundingBox?.();
  const sourceMaterials = (Array.isArray(sourceMesh.material) ? sourceMesh.material : [sourceMesh.material]).map(material => ({
    type: material?.type,
    name: material?.name,
    visible: material?.visible,
    color: material?.color?.getHex?.(),
    opacity: material?.opacity,
    transparent: material?.transparent,
    alphaTest: material?.alphaTest,
    depthWrite: material?.depthWrite,
    side: material?.side
  }));
  console.log('[LIFT-DIAG] support-source', JSON.stringify({
    rootScale: supportRoot.scale.toArray(),
    rootVisible: supportRoot.visible,
    meshName: sourceMesh.name,
    positionCount: sourceMesh.geometry.attributes.position.count,
    geometryBounds: sourceMesh.geometry.boundingBox ? {
      min: sourceMesh.geometry.boundingBox.min.toArray(),
      max: sourceMesh.geometry.boundingBox.max.toArray()
    } : null,
    meshWorld: sourceMesh.matrixWorld.toArray(),
    materials: sourceMaterials
  }));

  const baseAnchor = new THREE.Vector3(...manifest.templates.support.anchors.base.localPositionMeters);
  const anchorHit = nearestLoadedMeshSurfacePoint(supportMeshes[0], baseAnchor);
  assert.ok(anchorHit.distance < 1,
    'Maya base vertex must exist in the actual FBX after cm-to-m conversion; residual=' + anchorHit.distance);

  const system = new SkiLiftSystem({ scene: new THREE.Scene() });
  system.load(manifest, { assets: [{ id: 'lift_support', root: supportRoot }] });
  assert.equal(system.routeRecords.length, 4);

  let totalSupports = 0;
  for (const record of system.routeRecords) {
    const regular = record.data.supports.regular || [];
    const stationLead = record.data.supports.stationLead || [];
    const supportItems = [...regular, ...stationLead];
    const expectedCount = supportItems.length;
    assert.equal(record.supportPlacements, expectedCount, record.data.name);
    assert.equal(record.supportOffset.sampleCount, regular.length, record.data.name);
    assert.ok(record.supportOffset.maxResidual < 3, record.data.name + ' route frame correction must be consistent');
    assert.ok(record.supportAnchorResidualMeters < 1,
      record.data.name + ' FBX base anchor must match the Maya vertex');
    assert.equal(record.supportBatches.length, 1, record.data.name);

    const batch = record.supportBatches[0];
    assert.equal(batch.count, expectedCount, record.data.name);
    assert.equal(batch.frustumCulled, false, record.data.name);
    const placed = new THREE.Matrix4();
    for (let i = 0; i < expectedCount; i++) {
      batch.getMatrixAt(i, placed);
      const actualBase = anchorHit.local.clone().applyMatrix4(placed);
      const expected = new THREE.Matrix4().fromArray(supportItems[i].worldMatrixMeters);
      expected.elements[12] += record.supportOffset.x;
      expected.elements[14] += record.supportOffset.z;
      const expectedBase = new THREE.Vector3().setFromMatrixPosition(expected);
      assert.ok(actualBase.distanceTo(expectedBase) < 0.02,
        record.data.name + ' support #' + i + ' actual base must land on its corrected Maya placement');
    }
    for (let i = 0; i < regular.length; i++) {
      const cablePoint = sampleRoutePoint(record.data.cable.pointsMeters, Number(regular[i].distanceMeters));
      batch.getMatrixAt(i, placed);
      const actualBase = anchorHit.local.clone().applyMatrix4(placed);
      assert.ok(Math.hypot(actualBase.x - cablePoint.x, actualBase.z - cablePoint.z) < 2.5,
        record.data.name + ' support #' + i + ' must be horizontally aligned with its cable station');
    }
    totalSupports += expectedCount;
  }
  assert.equal(totalSupports, 33);
  system.root.updateWorldMatrix(true, true);
  console.log('[LIFT-DIAG] support-runtime', JSON.stringify({
    rootVisible: system.root.visible,
    routeCount: system.routeRecords.length,
    routes: system.routeRecords.map(record => ({
      name: record.data.name,
      groupVisible: record.group.visible,
      placementCount: record.supportPlacements,
      offset: record.supportOffset,
      anchorResidual: record.supportAnchorResidualMeters,
      anchorWorld: record.supportAnchorPointMeters,
      batches: record.supportBatches.map(batch => {
        const materials = (Array.isArray(batch.material) ? batch.material : [batch.material]).map(material => ({
          type: material?.type, visible: material?.visible, color: material?.color?.getHex?.(),
          opacity: material?.opacity, transparent: material?.transparent, alphaTest: material?.alphaTest,
          depthWrite: material?.depthWrite
        }));
        const box = new THREE.Box3().setFromObject(batch);
        return {
          visible: batch.visible, frustumCulled: batch.frustumCulled, count: batch.count,
          matrixCount: batch.instanceMatrix.count,
          bounds: { min: box.min.toArray(), max: box.max.toArray(), size: box.getSize(new THREE.Vector3()).toArray() },
          materials
        };
      })
    }))
  }));
});

test('real lift_station.fbx mirrors House around its FBX Maya scaling pivot, without moving that pivot', () => {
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
  const pivotValues = sourceHouse.userData?.transformData?.scalingPivot;
  assert.ok(Array.isArray(pivotValues) && pivotValues.length === 3,
    'FBXLoader must expose the House Maya scaling pivot');
  console.log('[LIFT-DIAG] house-source', JSON.stringify({
    name: sourceHouse.name,
    localPosition: sourceHouse.position.toArray(),
    localRotation: [sourceHouse.rotation.x, sourceHouse.rotation.y, sourceHouse.rotation.z],
    localScale: sourceHouse.scale.toArray(),
    matrix: sourceHouse.matrix.toArray(),
    transformData: sourceHouse.userData?.transformData,
    sourceBounds: new THREE.Box3().setFromObject(sourceHouse).getSize(new THREE.Vector3()).toArray(),
    sourceCenter: new THREE.Box3().setFromObject(sourceHouse).getCenter(new THREE.Vector3()).toArray()
  }));
  sourceHouse.updateMatrix();
  const sourceMatrix = sourceHouse.matrix.clone();
  const pivot = new THREE.Vector3(...pivotValues);
  const pivotBefore = pivot.clone().applyMatrix4(sourceMatrix);

  const system = new SkiLiftSystem({ scene: new THREE.Scene() });
  system.load(manifest, { assets: [{ id: 'lift_station', root: stationRoot }] });
  let mirroredHouses = 0, houseCount = 0;
  for (const record of system.routeRecords) {
    const houses = [];
    record.group.traverse(node => {
      if (String(node.name || '').split(':').pop().toLowerCase() === 'house') houses.push(node);
    });
    assert.equal(houses.length, 2, record.data.name);
    for (const [index, side] of ['lower', 'upper'].entries()) {
      const item = record.data.stations[side];
      const house = houses[index];
      const pivotAfter = pivot.clone().applyMatrix4(house.matrix);
      assert.ok(pivotAfter.distanceTo(pivotBefore) < 1e-4,
        record.data.name + ' ' + side + ' House must keep its Maya pivot fixed');
      const relativeDeterminant = house.matrix.determinant() / sourceMatrix.determinant();
      if (item.houseMirrored) {
        mirroredHouses++;
        assert.ok(relativeDeterminant < 0, record.data.name + ' ' + side + ' House must be mirrored');
      } else {
        assert.ok(relativeDeterminant > 0, record.data.name + ' ' + side + ' House must retain its orientation');
      }
      houseCount++;
    }
  }
  assert.equal(houseCount, 8);
  assert.equal(mirroredHouses, 3);
  system.root.updateWorldMatrix(true, true);
  const housePlacementDiagnostics = [];
  for (const record of system.routeRecords) {
    for (const [index, side] of ['lower', 'upper'].entries()) {
      const item = record.data.stations[side];
      const wrapper = record.group.children.find(node => node.name === 'Lift_' + side.toUpperCase() + '_Placement');
      const house = wrapper && (() => {
        let found = null;
        wrapper.traverse(node => {
          if (!found && String(node.name || '').split(':').pop().toLowerCase() === 'house') found = node;
        });
        return found;
      })();
      if (!house) continue;
      const bounds = new THREE.Box3().setFromObject(house);
      const center = bounds.getCenter(new THREE.Vector3());
      const station = new THREE.Vector3(item.worldMatrixMeters[12], item.worldMatrixMeters[13], item.worldMatrixMeters[14]);
      housePlacementDiagnostics.push({
        route: record.data.name, side, mirrored: item.houseMirrored,
        pivot: house.userData?.transformData?.scalingPivot,
        houseCenter: center.toArray(), stationOrigin: station.toArray(),
        centerOffsetFromStation: center.sub(station).toArray(),
        boundsSize: bounds.getSize(new THREE.Vector3()).toArray(),
        worldMatrix: house.matrixWorld.toArray(),
        wrapperWorld: wrapper.matrixWorld.toArray()
      });
    }
  }
  console.log('[LIFT-DIAG] house-placement', JSON.stringify(housePlacementDiagnostics));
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
