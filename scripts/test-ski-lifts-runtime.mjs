import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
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
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(1, 2, 1),
    new THREE.MeshStandardMaterial({ color: 0x777777 })
  );
  // In the source FBX, this mesh origin is the authoritative base anchor.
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

test('published lift sidecar restores route-local support offsets for every real route', () => {
  const manifest = JSON.parse(readFileSync(new URL('../clients/alpine-resort/data/ski-lifts.json', import.meta.url), 'utf8'));
  const anchor = manifest.templates.support.anchors.base.localPositionMeters;
  const scale = Number(manifest.templates.support.assetUnitScaleToMeters) || 0.01;
  const supportRoot = new THREE.Group();
  supportRoot.name = manifest.templates.support.rootNodeName;
  supportRoot.scale.setScalar(scale);
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1), new THREE.MeshStandardMaterial());
  mesh.position.set(anchor[0] / scale, anchor[1] / scale, anchor[2] / scale);
  supportRoot.add(mesh);

  const system = new SkiLiftSystem({ scene: new THREE.Scene() });
  system.load(manifest, { assets: [{ id: 'lift_support', root: supportRoot }] });
  assert.equal(system.routeRecords.length, 4);

  let totalSupports = 0;
  for (const record of system.routeRecords) {
    const regular = record.data.supports.regular || [];
    const stationLead = record.data.supports.stationLead || [];
    const expectedCount = regular.length + stationLead.length;
    assert.equal(record.supportPlacements, expectedCount, record.data.name);
    assert.equal(record.supportOffset.sampleCount, regular.length, record.data.name);
    assert.ok(record.supportOffset.maxResidual < 3, record.data.name + ' route offset should be consistent');
    assert.ok(Math.hypot(record.supportOffset.x, record.supportOffset.z) > 500, record.data.name + ' should recover its missing route translation');
    assert.equal(record.supportBatches.length, 1, record.data.name);

    const batch = record.supportBatches[0];
    assert.equal(batch.count, expectedCount, record.data.name);
    const placed = new THREE.Matrix4();
    for (let i = 0; i < regular.length; i++) {
      batch.getMatrixAt(i, placed);
      const actualBase = new THREE.Vector3().applyMatrix4(placed);
      const expectedOnCable = sampleRoutePoint(record.data.cable.pointsMeters, regular[i].distanceMeters);
      assert.ok(
        Math.hypot(actualBase.x - expectedOnCable.x, actualBase.z - expectedOnCable.z) < 2.5,
        record.data.name + ' support #' + i + ' must be placed in the resort world frame'
      );
      assert.ok(
        Math.abs(actualBase.y - regular[i].worldMatrixMeters[13]) < 1e-5,
        record.data.name + ' support #' + i + ' must preserve its Maya base elevation'
      );
    }
    totalSupports += expectedCount;
  }
  assert.equal(totalSupports, 33);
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
