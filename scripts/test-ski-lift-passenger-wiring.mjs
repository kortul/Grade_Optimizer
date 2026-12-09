import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const moduleMatch=html.match(/<script\s+type=["']module["']\s+id=["']gradeOptimizerAppModuleBootstrap["']\s+data-module-url=["']([^"']+)["']/i);
assert.ok(moduleMatch,'index must declare the production WebGPU module bootstrap');
const modulePath=moduleMatch[1].replace(/^\.\//,'').split('?')[0];
const app = readFileSync(new URL('../'+modulePath, import.meta.url), 'utf8');
const controller = readFileSync(new URL('../skier-controller.v110.js', import.meta.url), 'utf8');
const lifts = readFileSync(new URL('../ski-lifts.webgpu.v4.js', import.meta.url), 'utf8');
const workflow = readFileSync(new URL('../.github/workflows/quality-check.yml', import.meta.url), 'utf8');

assert.ok(controller.includes("if (e.code === 'KeyE')"));
assert.ok(controller.includes('this.onLiftInteract()'));
assert.ok(controller.includes('boardLiftChair(pose, metadata = {})'));
assert.ok(controller.includes('updateLiftRide(pose)'));
assert.ok(controller.includes('_getLiftViewDirection(tangent)'));
assert.ok(controller.includes('.applyAxisAngle(new THREE.Vector3(0, 1, 0), this.lookYaw)'));
assert.ok(controller.includes('disembarkFromLiftChair(pose = this.liftRide?.lastPose)'));
assert.ok(controller.includes("spawnType: 'ski-lift-disembark'"));
assert.ok(controller.includes('setStaticObstacleBoxes(boxes = [])'));
assert.ok(controller.includes('_resolveObstacleMotion(targetX, targetZ)'));
assert.ok(controller.includes('obstacleCollisionHeight'));
assert.ok(lifts.includes("['stationRoot', station.worldMatrixMeters]"));

assert.ok(lifts.includes('findStationBoardingCandidate(worldPosition'));
assert.ok(lifts.includes('stationRadiusMeters = 10'));
assert.ok(lifts.includes('getPassengerPose(ride)'));
assert.ok(lifts.includes('record.chairPhase'));
assert.ok(lifts.includes('record.travelDirection'));
assert.ok(lifts.includes('multiplyScalar(record.travelDirection)'));
assert.ok(lifts.includes('chairDistributionAtExport?.invert_front'));
assert.ok(lifts.includes('chairCountsForBranches'));
assert.ok(lifts.includes('getSupportCollisionBoxes()'));
assert.ok(lifts.includes('supportCollisionBoxes'));

assert.ok(app.includes("onLiftInteract: () => handleSkierLiftInteraction()"));
assert.ok(app.includes("stationRadiusMeters:10,maxChairDistanceMeters:70"));
assert.ok(app.includes('skierController.disembarkFromLiftChair(pose)'));
assert.ok(app.includes('skierController.updateLiftRide(passengerPose)'));
assert.ok(app.includes('НА ПОДЪЁМНИКЕ'));
assert.ok(app.includes('function getSkierStaticObstacleBoxes()') &&
          app.includes('skiLiftSystem.getSupportCollisionBoxes()') &&
          app.includes('getSkierSceneCollisionBoxes()') &&
          app.includes('setStaticObstacleBoxes(getSkierStaticObstacleBoxes())'),
          'Skier collision refresh must combine lift-support and scene-asset collision boxes');
assert.ok(/^app\.webgpu\.v\d+\.js$/.test(modulePath)&&/app\.webgpu\.v\d+\.js\?v=\d+/.test(moduleMatch[1]));
assert.ok(!html.includes('renderer-bootstrap.v1.js')&&!html.includes('app.v295.js'), 'production must load WebGPU directly while retaining E-key lift interactions');
assert.ok(workflow.includes('scripts/test-ski-lift-passenger.mjs'));

console.log('Skier E-key lift boarding, upper/lower station access and passenger disembark wiring passed.');
