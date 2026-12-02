import assert from 'node:assert/strict';
import test from 'node:test';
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
