import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {
  buildSkiLiftGeometryLods,
  installSkiLiftMeshLod,
  writeSkiLiftInstancedLods
} from '../ski-lift-lod.v1.js';
import { SkiLiftSystem } from '../ski-lifts.webgpu.v8.js';

function matrixAt(x, y = 0, z = 0) {
  const matrix = new THREE.Matrix4();
  matrix.setPosition(x, y, z);
  return matrix;
}

test('meshoptimizer creates smaller medium and far lift geometry without mutating the source', async () => {
  const source = new THREE.SphereGeometry(12, 48, 32);
  source.name = 'Lift_LOD_Test';
  const originalTriangles = source.index.count / 3;
  const originalVertices = source.attributes.position.count;
  const variants = await buildSkiLiftGeometryLods(source);

  assert.ok(variants?.medium, 'a medium LOD should be generated for a dense static mesh');
  assert.ok(variants.medium.index.count / 3 < originalTriangles,
    'medium LOD must contain fewer triangles than the source');
  assert.ok(variants.medium.attributes.position.count < originalVertices,
    'medium LOD must contain fewer vertices than the source');
  if (variants.far) {
    assert.ok(variants.far.index.count / 3 < variants.medium.index.count / 3,
      'far LOD must be lighter than medium LOD');
  }
  assert.equal(source.index.count / 3, originalTriangles,
    'LOD generation must not change the original geometry');
  assert.equal(source.attributes.position.count, originalVertices);

  variants.medium.dispose();
  variants.far?.dispose();
  source.dispose();
});

test('station mesh LOD keeps the source geometry centre and complete world transform', async () => {
  const source = new THREE.SphereGeometry(8, 36, 24);
  const variants = await buildSkiLiftGeometryLods(source);
  assert.ok(variants?.medium);

  const scene = new THREE.Scene();
  const parent = new THREE.Group();
  parent.position.set(12, 4, -8);
  parent.rotation.set(0.1, 0.25, -0.08);
  scene.add(parent);

  const mesh = new THREE.Mesh(source, new THREE.MeshStandardMaterial({ color: 0x888888 }));
  mesh.position.set(30, 7, 22);
  mesh.rotation.y = 0.4;
  mesh.scale.set(1.2, 0.9, 1.1);
  parent.add(mesh);
  scene.updateMatrixWorld(true);

  source.computeBoundingSphere();
  const expectedCenter = source.boundingSphere.center.clone().applyMatrix4(mesh.matrixWorld);
  const lod = installSkiLiftMeshLod(mesh, variants, [0, 30, 80]);
  assert.ok(lod?.isLOD, 'source mesh should be replaced by a THREE.LOD object');
  scene.updateMatrixWorld(true);
  const highLevel = lod.levels[0].object;
  const actualCenter = source.boundingSphere.center.clone().applyMatrix4(highLevel.matrixWorld);
  assert.ok(actualCenter.distanceTo(expectedCenter) < 1e-5,
    'LOD wrapper must preserve the original mesh world-space geometry centre');
  assert.equal(lod.levels.length, variants.far ? 3 : 2);

  const camera = new THREE.PerspectiveCamera();
  camera.position.copy(expectedCenter);
  camera.updateMatrixWorld(true);
  lod.update(camera);
  assert.equal(lod.levels[0].object.visible, true, 'near camera should select high detail');

  camera.position.copy(expectedCenter).add(new THREE.Vector3(1000, 0, 0));
  camera.updateMatrixWorld(true);
  lod.update(camera);
  assert.equal(lod.levels.at(-1).object.visible, true, 'distant camera should select the farthest available detail');

  variants.medium.dispose();
  variants.far?.dispose();
  source.dispose();
  mesh.material.dispose();
});

test('instanced lift LOD batches split individual placements by camera distance', () => {
  const highGeometry = new THREE.BoxGeometry(1, 1, 1);
  const mediumGeometry = highGeometry.clone();
  const farGeometry = highGeometry.clone();
  const material = new THREE.MeshStandardMaterial();
  const high = new THREE.InstancedMesh(highGeometry, material, 3);
  const medium = new THREE.InstancedMesh(mediumGeometry, material, 3);
  const far = new THREE.InstancedMesh(farGeometry, material, 3);
  const batch = {
    meshes: [high, medium, far],
    distances: [0, 20, 60],
    lodCenter: new THREE.Vector3(),
    material,
    capacity: 3
  };
  const matrices = [matrixAt(0), matrixAt(40), matrixAt(100)];
  const counts = writeSkiLiftInstancedLods(batch, matrices, new THREE.Vector3());

  assert.deepEqual(counts, [1, 1, 1]);
  assert.equal(high.count, 1);
  assert.equal(medium.count, 1);
  assert.equal(far.count, 1);

  highGeometry.dispose();
  mediumGeometry.dispose();
  farGeometry.dispose();
  material.dispose();
});

test('WebGPU lift runtime enables LOD on stations, support towers and moving chairs', async () => {
  const scene = new THREE.Scene();
  const material = new THREE.MeshStandardMaterial({ color: 0x777777 });

  const stationAsset = new THREE.Group();
  const stationTemplate = new THREE.Group();
  stationTemplate.name = 'Lift_Station_TEMPLATE_GRP';
  stationTemplate.add(new THREE.Mesh(new THREE.SphereGeometry(5, 36, 24), material));
  stationAsset.add(stationTemplate);

  const supportAsset = new THREE.Group();
  const supportTemplate = new THREE.Group();
  supportTemplate.name = 'Lift_Support_TEMPLATE_GRP';
  supportTemplate.add(new THREE.Mesh(new THREE.SphereGeometry(2, 36, 24), material));
  supportAsset.add(supportTemplate);

  const chairAsset = new THREE.Group();
  const chairTemplate = new THREE.Group();
  chairTemplate.name = 'Lift_Chair_TEMPLATE_GRP';
  chairTemplate.add(new THREE.Mesh(new THREE.SphereGeometry(1, 80, 48), material));
  chairAsset.add(chairTemplate);

  const manifest = {
    schemaVersion: '1.0',
    settings: { visible: true, speedKmh: 18 },
    templates: {
      station: {
        assetId: 'lift_station', rootNodeName: 'Lift_Station_TEMPLATE_GRP',
        assetUnitScaleToMeters: 1, houseScaleX: 1
      },
      support: {
        assetId: 'lift_support', rootNodeName: 'Lift_Support_TEMPLATE_GRP',
        assetUnitScaleToMeters: 1,
        transform: { worldMatrixMeters: matrixAt(0).toArray() },
        anchors: { base: { localPositionMeters: [0, 0, 0] } }
      },
      chair: {
        assetId: 'lift_chair', rootNodeName: 'Lift_Chair_TEMPLATE_GRP',
        assetUnitScaleToMeters: 1,
        transform: { worldMatrixMeters: matrixAt(0).toArray() },
        anchors: {
          attach: { localPositionMeters: [0, 0, 0] },
          front: { localPositionMeters: [0, 0, 1] },
          rear: { localPositionMeters: [0, 0, -1] }
        }
      }
    },
    routes: [{
      id: 'lod-integration',
      name: 'LOD Integration',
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
      },
      stations: {
        lower: { worldMatrixMeters: matrixAt(0).toArray() },
        upper: { worldMatrixMeters: matrixAt(500).toArray() }
      },
      supports: {
        regular: [
          { worldMatrixMeters: matrixAt(0).toArray() },
          { worldMatrixMeters: matrixAt(150).toArray() },
          { worldMatrixMeters: matrixAt(400).toArray() }
        ],
        stationLead: []
      },
      chairTravelDirection: 1,
      chairDistributionAtExport: {
        mode: 'count', count: 6, spacing_m: 12,
        end_offset_m: 1, phase_m: 0, invert_front: false,
        direction: 'clockwise'
      }
    }]
  };

  const system = new SkiLiftSystem({ scene });
  system.load(manifest, {
    assets: [
      { id: 'lift_station', root: stationAsset },
      { id: 'lift_support', root: supportAsset },
      { id: 'lift_chair', root: chairAsset }
    ]
  });
  await system.waitForLods();

  const diagnostics = system.diagnostics();
  assert.equal(diagnostics.lod.status, 'ready');
  assert.equal(diagnostics.lod.generatedGeometryCount, 3,
    'station, support and chair source meshes should each receive generated LOD geometry');
  assert.equal(diagnostics.routes[0].stationLodMeshes, 2,
    'both station placements should have their own LOD selector');
  assert.equal(diagnostics.routes[0].supportLodBatches, 1,
    'support placements should be distributed across instanced LOD batches');
  assert.equal(diagnostics.routes[0].chairLodBatches, 1,
    'moving chairs should use instanced LOD batches');

  const camera = new THREE.PerspectiveCamera();
  camera.position.set(0, 0, 0);
  camera.updateMatrixWorld(true);
  system.update(0, camera);

  const supportBatches = system.routeRecords[0].supportLodBatchRecords[0].meshes;
  assert.deepEqual(supportBatches.map(batch => batch.count), [1, 1, 1],
    'near, middle and far supports should be in separate LOD batches');
  assert.equal(system.stationLodNodes.length, 2);
});

test('moving chairs stay within 2,800 triangles and remove all source/high-poly chair meshes after activation', async () => {
  const scene = new THREE.Scene();
  const chairRoot = new THREE.Group();
  chairRoot.name = 'Lift_Chair_TEMPLATE_GRP';
  const originalGeometry = new THREE.SphereGeometry(3, 80, 48);
  const originalTriangles = originalGeometry.index.count / 3;
  const material = new THREE.MeshStandardMaterial({ color: 0x777777 });
  const sourceMesh = new THREE.Mesh(originalGeometry, material);
  sourceMesh.position.set(0, 1.5, 0);
  chairRoot.add(sourceMesh);
  scene.add(chairRoot);

  const system = new SkiLiftSystem({ scene });
  const manifest = {
    schemaVersion: '1.0',
    settings: { visible: true, speedKmh: 18 },
    templates: {
      chair: {
        assetId: 'lift_chair', rootNodeName: 'Lift_Chair_TEMPLATE_GRP',
        transform: { worldMatrixMeters: matrixAt(0).toArray() },
        anchors: {
          attach: { localPositionMeters: [0, 2, 0] },
          front: { localPositionMeters: [0, 1.5, 1] },
          rear: { localPositionMeters: [0, 1.5, -1] }
        }
      }
    },
    routes: [{
      id: 'low-poly-test', name: 'Low Poly Test',
      cable: {
        closed: true,
        pointsMeters: [[0, 10, 0], [0, 10, 20], [20, 10, 20], [20, 10, 0], [0, 10, 0]],
        branchRanges: [
          { id: 'lower_to_upper', startDistanceMeters: 0, endDistanceMeters: 20 },
          { id: 'upper_to_lower', startDistanceMeters: 40, endDistanceMeters: 60 }
        ]
      },
      supports: { regular: [], stationLead: [] },
      chairDistributionAtExport: {
        mode: 'count', count: 6, end_offset_m: 1, phase_m: 0,
        invert_front: false, direction: 'clockwise'
      }
    }]
  };
  system.load(manifest, { assets: [{ id: 'lift_chair', root: chairRoot }] });
  assert.equal(system.getPassengerPose({ routeId: 'low-poly-test', chairIndex: 0 }), null,
    'passenger positioning must remain disabled before verified low-poly chairs are ready');
  await system.waitForLods();

  const diagnostics = system.diagnostics().lod;
  assert.equal(diagnostics.chairLowPolyReady, true);
  assert.ok(diagnostics.chairLowPolyTriangles <= 2800,
    'the complete chair template must remain within 2,800 triangles');
  assert.ok(diagnostics.chairSourceTriangles > 2800);

  assert.equal(diagnostics.chairHighPolyFallbackUsed, false);
  assert.equal(diagnostics.chairLowPolyMode, 'low-poly-only');
  assert.equal(diagnostics.chairSourceMeshesRemoved, 1);

  const batchRecord = system.routeRecords[0].chairBatches[0];
  assert.equal(batchRecord.legacyMesh, undefined,
    'no original/high-poly chair instancing batch may be retained');
  assert.equal(batchRecord.sourceGeometry, null,
    'the imported source geometry must not be held as an active runtime fallback');
  assert.ok(batchRecord.mesh.userData.skiLiftLowPolyChair);
  assert.ok(batchRecord.mesh.geometry !== originalGeometry);
  assert.ok(batchRecord.mesh.geometry.userData.skiLiftLodGenerated);
  assert.ok(batchRecord.mesh.geometry.index.count / 3 <= 2800);
  assert.equal(originalGeometry.index.count / 3, originalTriangles,
    'low-poly generation must not mutate the source geometry');
  assert.equal(batchRecord.mesh.count, system.routeRecords[0].branchPlacements.length);
  assert.ok(system.getPassengerPose({ routeId: 'low-poly-test', chairIndex: 0 }),
    'passenger positioning should resume after the low-poly chair representation is ready');
  assert.equal(chairRoot.children.filter(node => node.isMesh).length, 0,
    'the original mesh nodes must be removed after the low-poly batch is activated');
  assert.ok(!system.routeRecords[0].group.children.some(node => node.name.includes('SourceHidden')),
    'no high-poly chair staging mesh may remain in the lift route');
});


test('an already-under-budget Maya chair template is activated directly as the only chair geometry', async () => {
  const scene = new THREE.Scene();
  const chairRoot = new THREE.Group();
  chairRoot.name = 'Lift_Chair_TEMPLATE_GRP';
  const geometry = new THREE.SphereGeometry(1, 24, 16);
  const sourceTriangles = geometry.index.count / 3;
  const material = new THREE.MeshStandardMaterial({ color: 0x777777 });
  chairRoot.add(new THREE.Mesh(geometry, material));
  scene.add(chairRoot);
  const system = new SkiLiftSystem({ scene });
  const manifest = {
    schemaVersion: '1.0',
    settings: { visible: true, speedKmh: 18 },
    templates: {
      chair: {
        assetId: 'lift_chair', rootNodeName: 'Lift_Chair_TEMPLATE_GRP',
        transform: { worldMatrixMeters: matrixAt(0).toArray() },
        anchors: {
          attach: { localPositionMeters: [0, 2, 0] },
          front: { localPositionMeters: [0, 1.5, 1] },
          rear: { localPositionMeters: [0, 1.5, -1] }
        }
      }
    },
    routes: [{
      id: 'under-budget-chair', name: 'Under Budget Chair',
      cable: {
        closed: true,
        pointsMeters: [[0, 10, 0], [0, 10, 20], [20, 10, 20], [20, 10, 0], [0, 10, 0]],
        branchRanges: [
          { id: 'lower_to_upper', startDistanceMeters: 0, endDistanceMeters: 20 },
          { id: 'upper_to_lower', startDistanceMeters: 40, endDistanceMeters: 60 }
        ]
      },
      supports: { regular: [], stationLead: [] }
    }]
  };
  system.load(manifest, { assets: [{ id: 'lift_chair', root: chairRoot }] });
  const beforeReady = system.routeRecords[0].chairBatches[0].mesh;
  assert.equal(beforeReady.visible, false,
    'the imported source mesh must never be shown while low-poly checks are pending');
  await system.waitForLods();

  const diagnostics = system.diagnostics().lod;
  assert.equal(diagnostics.chairLowPolyReady, true);
  assert.equal(diagnostics.chairLowPolyTriangles, sourceTriangles);
  assert.ok(sourceTriangles < 2800);
  const active = system.routeRecords[0].chairBatches[0].mesh;
  assert.equal(active.geometry, geometry,
    'an updated Maya chair already under budget should not be needlessly simplified');
  assert.ok(active.userData.skiLiftLowPolyChair);
  assert.ok(active.name.includes('LOW_POLY_2800'));
  assert.equal(system.routeRecords[0].chairBatches[0].legacyMesh, undefined);
  assert.equal(chairRoot.children.filter(node => node.isMesh).length, 0);
});

test('an over-budget unsupported Maya chair is disabled instead of falling back to high-poly geometry', async () => {
  const scene = new THREE.Scene();
  const chairRoot = new THREE.Group();
  chairRoot.name = 'Lift_Chair_TEMPLATE_GRP';
  const geometry = new THREE.SphereGeometry(3, 80, 48);
  const indexCount = geometry.index.count;
  geometry.clearGroups();
  geometry.addGroup(0, Math.floor(indexCount / 2 / 3) * 3, 0);
  geometry.addGroup(Math.floor(indexCount / 2 / 3) * 3, indexCount - Math.floor(indexCount / 2 / 3) * 3, 1);
  const material = [
    new THREE.MeshStandardMaterial({ color: 0x777777 }),
    new THREE.MeshStandardMaterial({ color: 0x999999 })
  ];
  chairRoot.add(new THREE.Mesh(geometry, material));
  scene.add(chairRoot);
  const system = new SkiLiftSystem({ scene });
  const manifest = {
    schemaVersion: '1.0',
    settings: { visible: true, speedKmh: 18 },
    templates: {
      chair: {
        assetId: 'lift_chair', rootNodeName: 'Lift_Chair_TEMPLATE_GRP',
        transform: { worldMatrixMeters: matrixAt(0).toArray() },
        anchors: {
          attach: { localPositionMeters: [0, 2, 0] },
          front: { localPositionMeters: [0, 1.5, 1] },
          rear: { localPositionMeters: [0, 1.5, -1] }
        }
      }
    },
    routes: [{
      id: 'unsupported-chair', name: 'Unsupported Chair',
      cable: {
        closed: true,
        pointsMeters: [[0, 10, 0], [0, 10, 20], [20, 10, 20], [20, 10, 0], [0, 10, 0]],
        branchRanges: [
          { id: 'lower_to_upper', startDistanceMeters: 0, endDistanceMeters: 20 },
          { id: 'upper_to_lower', startDistanceMeters: 40, endDistanceMeters: 60 }
        ]
      },
      supports: { regular: [], stationLead: [] }
    }]
  };
  system.load(manifest, { assets: [{ id: 'lift_chair', root: chairRoot }] });
  const beforeReady = system.routeRecords[0].chairBatches[0].mesh;
  assert.equal(beforeReady.visible, false);
  await system.waitForLods();

  const diagnostics = system.diagnostics().lod;
  assert.equal(diagnostics.chairLowPolyReady, false);
  assert.equal(diagnostics.chairHighPolyFallbackUsed, false);
  assert.equal(diagnostics.chairLowPolyMode, 'disabled-no-high-poly-fallback');
  assert.equal(system.routeRecords[0].chairBatches.length, 0,
    'passenger boarding must not use a chair without a verified low-poly mesh');
  assert.equal(chairRoot.children.filter(node => node.isMesh).length, 0);
  assert.ok(system.loadWarnings.some(message => message.includes('без high-poly fallback')));
  assert.ok(!system.routeRecords[0].group.children.some(node =>
    node.isMesh && node.name.includes('SourceHidden')
  ));
});
