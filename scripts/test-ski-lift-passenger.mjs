import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { SkiLiftSystem } from '../ski-lifts.v1.js';

const identity = new THREE.Matrix4().identity().toArray();
function placementMatrix(x, y, z) {
  const matrix = new THREE.Matrix4();
  matrix.setPosition(x, y, z);
  return matrix.toArray();
}

function makeChairAsset() {
  const root = new THREE.Group();
  root.name = 'Lift_Chair_TEMPLATE_GRP';
  const geometry = new THREE.BoxGeometry(3, 0.25, 0.8);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: 0x777777 }));
  mesh.position.set(0, 1.5, 0);
  root.add(mesh);
  return root;
}

function makeLiftSystem() {
  const scene = new THREE.Scene();
  const system = new SkiLiftSystem({ scene });
  const manifest = {
    schemaVersion: '1.0',
    settings: { visible: true, speedKmh: 18, distributionMode: 'spacing', spacingMeters: 45, endOffsetMeters: 15 },
    templates: {
      chair: {
        assetId: 'lift_chair',
        transform: { worldMatrixMeters: identity },
        passengerSeatDropMeters: 2.1,
        anchors: {
          attach: { localPositionMeters: [0, 2, 0] },
          front: { localPositionMeters: [0, 1.5, 1] },
          rear: { localPositionMeters: [0, 1.5, -1] }
        }
      }
    },
    routes: [{
      id: 'loop-lift',
      name: 'Loop Lift',
      visible: true,
      stations: {
        lower: { worldMatrixMeters: placementMatrix(0, 100, 0) },
        upper: { worldMatrixMeters: placementMatrix(100, 100, 0) }
      },
      cable: {
        closed: true,
        pointsMeters: [
          [0, 100, 0],
          [100, 100, 0],
          [100, 100, 20],
          [0, 100, 20],
          [0, 100, 0]
        ],
        branchRanges: [
          { id: 'lower_to_upper', startDistanceMeters: 0, endDistanceMeters: 100 },
          { id: 'upper_to_lower', startDistanceMeters: 120, endDistanceMeters: 220 }
        ]
      },
      supports: { regular: [], stationLead: [] }
    }]
  };
  system.load(manifest, { assets: [{ id: 'lift_chair', root: makeChairAsset() }] });
  return system;
}

test('station boarding detects both the lower and upper stations within 10 metres', () => {
  const system = makeLiftSystem();
  const lower = system.findStationBoardingCandidate(new THREE.Vector3(2, 100, 1), {
    stationRadiusMeters: 10
  });
  assert.ok(lower, 'lower station should offer a chair');
  assert.equal(lower.stationSide, 'lower');
  assert.equal(lower.routeId, 'loop-lift');
  assert.ok(lower.stationDistanceMeters <= 10);
  assert.ok(lower.chairDistanceMeters < 70);
  assert.ok(Number.isInteger(lower.chairIndex));

  const upper = system.findStationBoardingCandidate(new THREE.Vector3(101, 100, 2), {
    stationRadiusMeters: 10
  });
  assert.ok(upper, 'upper station should offer a chair too');
  assert.equal(upper.stationSide, 'upper');
  assert.equal(upper.routeId, 'loop-lift');

  assert.equal(
    system.findStationBoardingCandidate(new THREE.Vector3(0, 100, 10.1), { stationRadiusMeters: 10 }),
    null,
    'boarding must be rejected outside the 10 metre station radius'
  );
});

test('passenger pose follows the selected chair around the complete cable loop', () => {
  const system = makeLiftSystem();
  const candidate = system.findStationBoardingCandidate(new THREE.Vector3(0, 100, 0));
  assert.ok(candidate);
  const record = system.routeRecords[0];
  const before = system.getPassengerPose(candidate);
  assert.ok(before);
  assert.equal(before.routeId, candidate.routeId);
  assert.equal(before.chairIndex, candidate.chairIndex);
  assert.equal(before.stationSide, 'lower');
  assert.ok(Math.abs(before.cablePosition.y - before.seatPosition.y - 2.1) < 1e-4,
    'the passenger seat point must be below the cable attachment');

  // Advancing the loop phase must move this same chair, without changing its identity.
  record.chairPhase = 8;
  const after = system.getPassengerPose(candidate);
  assert.ok(after);
  assert.equal(after.chairIndex, candidate.chairIndex);
  assert.ok(before.cablePosition.distanceTo(after.cablePosition) > 1,
    'the selected seat pose must follow the moving chair');
  assert.ok(Math.abs(after.tangent.length() - 1) < 1e-5,
    'the passenger orientation must receive a normalized cable tangent');
  assert.ok(after.quaternion.isQuaternion && after.quaternion.length() > 0.999,
    'the chair pose must expose a valid orientation for passenger camera alignment');

  // A passenger seated at the upper station is still attached to a valid loop seat.
  const upper = system.findStationBoardingCandidate(new THREE.Vector3(100, 100, 0));
  assert.ok(upper);
  assert.equal(upper.stationSide, 'upper');
  assert.ok(system.getPassengerPose(upper));
});

test('hidden lift routes cannot be used for passenger boarding', () => {
  const system = makeLiftSystem();
  system.setDisplayEnabled(false);
  assert.equal(system.findStationBoardingCandidate(new THREE.Vector3(0, 100, 0)), null);
});
