import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import * as THREE from 'three/webgpu';
import { SkiLiftSystem } from '../ski-lifts.webgpu.v13.js';

const readJson = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));

function loadPublishedStationTemplate(manifest) {
  const bytes = readFileSync(new URL('../clients/alpine-resort/models/lift_station.fbx', import.meta.url));
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const root = new FBXLoader().parse(buffer, '../clients/alpine-resort/models/');
  const unitScale = Number(manifest.templates.station.assetUnitScaleToMeters) || 0.01;
  root.scale.setScalar(unitScale);
  root.updateWorldMatrix(true, true);
  return root;
}

function houseNode(wrapper) {
  let found = null;
  wrapper?.traverse(node => {
    if (!found && String(node.name || '').split(':').pop().toLowerCase() === 'house') found = node;
  });
  return found;
}

function maxMatrixError(actual, expected) {
  return Math.max(...actual.elements.map((value, index) => Math.abs(value - expected.elements[index])));
}

test('published ski-lift Houses preserve each Maya station-relative side and mirror transform', () => {
  const manifest = readJson('../clients/alpine-resort/data/ski-lifts.json');
  const template = loadPublishedStationTemplate(manifest);
  const system = new SkiLiftSystem({ scene: new THREE.Scene() });
  // This regression isolates station transforms. The separate ski-lift LOD
  // contract covers asynchronous optimization of station/support/chair meshes.
  // Keep the production station build path, but suppress unrelated LOD setup
  // because this fixture intentionally supplies only the station template.
  system._startLodPreparation = () => { system._lodPromise = Promise.resolve(); };
  system.load(manifest, { assets: [{ id: 'lift_station', root: template }] });
  system.root.updateWorldMatrix(true, true);

  const unitScale = new THREE.Matrix4().makeScale(0.01, 0.01, 0.01);
  let checkedStations = 0;
  let mirroredStations = 0;

  for (const route of manifest.routes) {
    const record = system.routeRecords.find(item => item.data.id === route.id);
    assert.ok(record, route.name + ' route must be created');

    for (const side of ['lower', 'upper']) {
      const item = route.stations?.[side];
      assert.ok(item, route.name + ' ' + side + ' station must exist');
      const wrapper = record.group.children.find(node => node.name === 'Lift_' + side.toUpperCase() + '_Placement');
      assert.ok(wrapper, route.name + ' ' + side + ' placement wrapper must exist');

      const placedHouse = houseNode(wrapper);
      assert.ok(placedHouse, route.name + ' ' + side + ' House must exist');
      const placementDiagnostic = record.groundingDiagnostics.houseGeometrySamples.find(sample => sample.side === side);
      const gateDiagnostic = {
        houseMirrored: item.houseMirrored,
        stationMatrixValid: Array.isArray(item.worldMatrixMeters) && item.worldMatrixMeters.length === 16 && item.worldMatrixMeters.every(value => Number.isFinite(Number(value))),
        houseMatrixValid: Array.isArray(item.houseWorldMatrixMeters) && item.houseWorldMatrixMeters.length === 16 && item.houseWorldMatrixMeters.every(value => Number.isFinite(Number(value))),
        foundHouseParent: placedHouse.parent?.name || null,
        foundHouseAncestors: (() => { const names=[]; for(let node=placedHouse;node;node=node.parent) names.push(node.name || node.type); return names; })(),
        placedHouseWorld: placedHouse.matrixWorld.toArray(),
        expectedHouseWorld: item.houseWorldMatrixMeters,
        placementSource: placementDiagnostic?.placementSource || null,
        placementMatrices: placementDiagnostic?.housePlacementMatrices || null
      };
      console.log('[HOUSE_PLACEMENT_GATE]', route.name, side, JSON.stringify(gateDiagnostic));
      if (item.houseMirrored) {
        const expected = new THREE.Matrix4().fromArray(item.houseWorldMatrixMeters).multiply(unitScale);
        const error = maxMatrixError(placedHouse.matrixWorld, expected);
        const sample = record.groundingDiagnostics.houseGeometrySamples.find(item => item.side === side);
        const placedStationRoot = wrapper.children.find(node => node.name === 'Lift_' + side.toUpperCase() + '_Station');
        assert.ok(error < 1e-4,
          route.name + ' ' + side + ' mirrored House must match its Maya instance transform; max matrix error=' + error +
          '; placementSource=' + sample?.placementSource +
          '; placementMatrices=' + JSON.stringify(sample?.housePlacementMatrices) +
          '; HouseParent=' + placedHouse.parent?.name +
          '; stationWorld=' + JSON.stringify(placedStationRoot?.matrixWorld.elements) +
          '; HouseLocal=' + JSON.stringify(placedHouse.matrix.elements) +
          '; actual=' + JSON.stringify(placedHouse.matrixWorld.elements) +
          '; expected=' + JSON.stringify(expected.elements));
        const stationFrame = new THREE.Matrix4().fromArray(item.worldMatrixMeters).multiply(unitScale);
        const relative = stationFrame.clone().invert().multiply(expected);
        const sideOffset = new THREE.Vector3().setFromMatrixPosition(relative).length();
        assert.ok(relative.determinant() < 0,
          route.name + ' ' + side + ' House mirror must agree with the Maya station-relative matrix');
        assert.ok(sideOffset > 10,
          route.name + ' ' + side + ' mirrored House must be placed on the opposite station side');
        mirroredStations++;
      }
      checkedStations++;
    }
  }

  assert.equal(checkedStations, manifest.routes.length * 2);
  assert.equal(mirroredStations, 3);

  const hRoute = manifest.routes.find(route => route.id === 'lift_pair_003');
  assert.ok(hRoute, 'the H lift pair must remain present');
  for (const side of ['lower', 'upper']) {
    assert.equal(hRoute.stations[side].houseMirrored, true, 'H ' + side + ' mirror flag must be retained');
    const stationFrame = new THREE.Matrix4().fromArray(hRoute.stations[side].worldMatrixMeters).multiply(unitScale);
    const houseFrame = new THREE.Matrix4().fromArray(hRoute.stations[side].houseWorldMatrixMeters).multiply(unitScale);
    const relative = stationFrame.clone().invert().multiply(houseFrame);
    assert.ok(new THREE.Vector3().setFromMatrixPosition(relative).length() > 10,
      'H ' + side + ' House must be offset to its Maya-authored side of the station');
  }
});
