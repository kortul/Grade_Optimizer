import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { SkiLiftSystem } from '../ski-lifts.v1.js';
import { SkierController } from '../skier-controller.v111.js';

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
      // Geometry pivots are offset from the cable terminal, with high controller Y.
      stations: {
        lower: {
          worldMatrixMeters: placementMatrix(40, 100, 0),
          controllerWorldMatrixMeters: placementMatrix(0, 140, 0)
        },
        upper: {
          worldMatrixMeters: placementMatrix(140, 100, 0),
          controllerWorldMatrixMeters: placementMatrix(100, 140, 0)
        }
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
  const lower = system.findStationBoardingCandidate(new THREE.Vector3(2, 0, 1), {
    stationRadiusMeters: 10
  });
  assert.ok(lower, 'lower station should offer a chair');
  assert.equal(lower.stationSide, 'lower');
  assert.equal(lower.routeId, 'loop-lift');
  assert.ok(lower.stationDistanceMeters <= 10);
  assert.ok(lower.chairDistanceMeters < 70);
  assert.ok(Number.isInteger(lower.chairIndex));
  assert.equal(lower.stationAnchorKind, 'controller');
  const lowerAtVisibleModel = system.findStationBoardingCandidate(new THREE.Vector3(42, 0, 1), { stationRadiusMeters: 10 });
  assert.ok(lowerAtVisibleModel, 'visible lower-station model pivot must also allow boarding');
  assert.equal(lowerAtVisibleModel.stationSide, 'lower');
  assert.equal(lowerAtVisibleModel.stationAnchorKind, 'stationRoot');

  const upper = system.findStationBoardingCandidate(new THREE.Vector3(101, 0, 2), {
    stationRadiusMeters: 10
  });
  assert.ok(upper, 'upper station should offer a chair too');
  assert.equal(upper.stationSide, 'upper');
  assert.equal(upper.routeId, 'loop-lift');
  assert.equal(upper.stationAnchorKind, 'controller');
  const upperAtVisibleModel = system.findStationBoardingCandidate(new THREE.Vector3(142, 0, 2), { stationRadiusMeters: 10 });
  assert.ok(upperAtVisibleModel, 'visible upper-station model pivot must also allow boarding');
  assert.equal(upperAtVisibleModel.stationSide, 'upper');
  assert.equal(upperAtVisibleModel.stationAnchorKind, 'stationRoot');

  assert.equal(
    system.findStationBoardingCandidate(new THREE.Vector3(0, 0, 10.1), { stationRadiusMeters: 10 }),
    null,
    'boarding must be rejected outside the 10 metre station radius'
  );
});

test('lift passenger horizontal mouse yaw follows normal skier camera convention', () => {
  const controller = Object.create(SkierController.prototype);
  controller.lookPitch = 0;

  // A rightward mouse movement decreases lookYaw in _onMouseMove.
  controller.lookYaw = -0.4;
  const lookingRight = controller._getLiftViewDirection(new THREE.Vector3(0, 0, -1));
  assert.ok(lookingRight.x > 0.3, 'rightward mouse movement must turn view toward +X');
  assert.ok(Math.abs(lookingRight.y) < 1e-8, 'horizontal look must not affect vertical angle');

  controller.lookYaw = 0.4;
  const lookingLeft = controller._getLiftViewDirection(new THREE.Vector3(0, 0, -1));
  assert.ok(lookingLeft.x < -0.3, 'leftward mouse movement must turn view toward -X');
  assert.ok(Math.abs(lookingLeft.y) < 1e-8, 'horizontal look must not affect vertical angle');

  controller.lookYaw = 0;
  controller.lookPitch = 0.2;
  const lookingUp = controller._getLiftViewDirection(new THREE.Vector3(0, 0, -1));
  assert.ok(lookingUp.y > 0.15, 'vertical look remains controlled by lookPitch');
});

test('passenger pose follows the selected chair around the complete cable loop', () => {
  const system = makeLiftSystem();
  const candidate = system.findStationBoardingCandidate(new THREE.Vector3(0, 0, 0));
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
  const upper = system.findStationBoardingCandidate(new THREE.Vector3(100, 0, 0));
  assert.ok(upper);
  assert.equal(upper.stationSide, 'upper');
  assert.ok(system.getPassengerPose(upper));
});

test('hidden lift routes cannot be used for passenger boarding', () => {
  const system = makeLiftSystem();
  system.setDisplayEnabled(false);
  assert.equal(system.findStationBoardingCandidate(new THREE.Vector3(0, 100, 0)), null);
});

test('lift supports expose invisible 3 m cubes at their Base anchors', () => {
  const scene = new THREE.Scene();
  const system = new SkiLiftSystem({ scene });
  const supportRoot = new THREE.Group();
  supportRoot.name = 'Lift_Support_TEMPLATE_GRP';
  supportRoot.add(new THREE.Mesh(
    new THREE.BoxGeometry(1, 8, 1), new THREE.MeshBasicMaterial()
  ));
  system.load({
    settings: { visible: true },
    templates: {
      support: {
        assetId: 'lift_support',
        rootNodeName: 'Lift_Support_TEMPLATE_GRP',
        transform: { worldMatrixMeters: identity },
        anchors: { base: { localPositionMeters: [0, 0, 0] } }
      }
    },
    routes: [{
      id: 'support-route', visible: true,
      cable: { pointsMeters: [[0, 10, 0], [100, 10, 0]] },
      supports: {
        regular: [{ worldMatrixMeters: placementMatrix(12, 3, 24) }],
        stationLead: [{ worldMatrixMeters: placementMatrix(40, 5, 28) }]
      }
    }]
  }, { assets: [{ id: 'lift_support', root: supportRoot }] });
  const boxes = system.getSupportCollisionBoxes();
  assert.equal(boxes.length, 2);
  assert.deepEqual(boxes[0].center, [12, 3, 24]);
  assert.equal(boxes[0].sizeMeters, 3);
  assert.equal(boxes[0].minX, 10.5);
  assert.equal(boxes[0].maxZ, 25.5);
  assert.equal(boxes[0].minY, 1.5);
  assert.equal(boxes[0].maxY, 4.5);
  system.setRouteVisible('support-route', false);
  assert.equal(system.getSupportCollisionBoxes().length, 0);
});

test('skier stops at support cubes and can slide along their edges', () => {
  const controller = Object.create(SkierController.prototype);
  controller.position = new THREE.Vector3(0, 0, 0);
  controller.obstacleCollisionRadius = 0.6;
  controller.setStaticObstacleBoxes([{
    minX: 2, maxX: 4, minZ: -1.5, maxZ: 1.5, minY: -1.5, maxY: 1.5
  }]);
  const straight = controller._resolveObstacleMotion(6, 0);
  assert.equal(straight.x, 0, 'swept movement must not pass through the support cube');
  assert.equal(straight.blockedX, true);
  const diagonal = controller._resolveObstacleMotion(6, 4);
  assert.equal(diagonal.x, 0);
  assert.equal(diagonal.z, 4, 'the free axis should slide along the cube');
  assert.equal(diagonal.blockedX, true);
  assert.equal(diagonal.blockedZ, false);
  controller.position.y = 8;
  const aboveCube = controller._resolveObstacleMotion(6, 0);
  assert.equal(aboveCube.x, 6, 'a skier above the cube must not collide with its X/Z footprint');
  assert.equal(aboveCube.blockedX, false);
});
