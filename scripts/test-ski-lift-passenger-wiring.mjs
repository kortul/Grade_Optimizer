import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const app = readFileSync(new URL('../app.v286.js', import.meta.url), 'utf8');
const controller = readFileSync(new URL('../skier-controller.v107.js', import.meta.url), 'utf8');
const lifts = readFileSync(new URL('../ski-lifts.v1.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const workflow = readFileSync(new URL('../.github/workflows/quality-check.yml', import.meta.url), 'utf8');

assert.ok(controller.includes("if (e.code === 'KeyE')"));
assert.ok(controller.includes('this.onLiftInteract()'));
assert.ok(controller.includes('boardLiftChair(pose, metadata = {})'));
assert.ok(controller.includes('updateLiftRide(pose)'));
assert.ok(controller.includes('disembarkFromLiftChair(pose = this.liftRide?.lastPose)'));
assert.ok(controller.includes("spawnType: 'ski-lift-disembark'"));

assert.ok(lifts.includes('findStationBoardingCandidate(worldPosition'));
assert.ok(lifts.includes('stationRadiusMeters = 10'));
assert.ok(lifts.includes('getPassengerPose(ride)'));
assert.ok(lifts.includes('record.chairPhase'));

assert.ok(app.includes("onLiftInteract: () => handleSkierLiftInteraction()"));
assert.ok(app.includes("stationRadiusMeters:10,maxChairDistanceMeters:70"));
assert.ok(app.includes('skierController.disembarkFromLiftChair(pose)'));
assert.ok(app.includes('skierController.updateLiftRide(passengerPose)'));
assert.ok(app.includes('НА ПОДЪЁМНИКЕ'));
assert.ok(html.includes('./app.v286.js?v=321'));
assert.ok(workflow.includes('scripts/test-ski-lift-passenger.mjs'));

console.log('Skier E-key lift boarding, upper/lower station access and passenger disembark wiring passed.');
