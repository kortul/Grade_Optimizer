import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { compactStageOneMaterialGroups } from '../stage-one-material-groups.v1.js';
import { shareStageOneMaterialsByKind } from '../stage-one-materials.v1.js';
function normalizeStageOneMayaHierarchy(root) {
  const sketchfabGroup = root.getObjectByName('ToSketchfab');
  if (!sketchfabGroup) return null;
  const removedOffset = sketchfabGroup.position.toArray();
  let normalizedScaleNodes = 0;
  root.traverse((node) => {
    if (node === root) return;
    if (node.scale.toArray().some((value) => Math.abs(value - 1) > 1e-4)) {
      node.scale.set(1, 1, 1);
      normalizedScaleNodes++;
    }
  });
  sketchfabGroup.position.set(0, 0, 0);
  root.updateMatrixWorld(true, true);
  return { removedOffset, normalizedScaleNodes };
}

function applyStageOneSurfaceMaterials(root) {
  const classify = (value) =>
    String(value || '')
      .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/_/g, '')
      .includes('angled')
      ? 'angled'
      : /slopes?/.test(
            String(value || '')
              .replace(/[^a-z0-9]/gi, '')
              .toLowerCase(),
          )
        ? 'slopes'
        : '';
  const visit = (object, inheritedKind = '') => {
    const objectKind = classify(object.name) || inheritedKind;
    if (object.isMesh && object.material) {
      const current = Array.isArray(object.material) ? object.material : [object.material];
      const next = current.map((material) => {
        if (!material) return material;
        const kind =
          classify(material.userData?.gradeOptimizerStageOneSurfaceKind) ||
          classify(material.userData?.gradeOptimizerFbxSourceMaterialName) ||
          classify(material.name) ||
          objectKind ||
          (/openpbr/i.test(material.name || '') ? 'slopes' : '');
        if (!kind) return material;
        material.userData = {
          ...(material.userData || {}),
          gradeOptimizerStageOneSurfaceKind: kind,
        };
        return material;
      });
      object.material = Array.isArray(object.material) ? next : next[0];
    }
    object.children?.forEach((child) => visit(child, objectKind));
  };
  visit(root);
  return shareStageOneMaterialsByKind(root, { defaultKind: 'slopes' });
}

export function restoreCadBridgeWorkingCoordinates(root, mayaExport) {
  const bridge = mayaExport?.cadBridge;
  if (bridge?.inverseApplied !== true) return null;
  const record = (bridge.workingGroups || []).find(
    (item) =>
      Array.isArray(item?.originalOffset) &&
      item.originalOffset.length === 3 &&
      Number.isFinite(Number(item?.originalScale)) &&
      Number(item.originalScale) > 0,
  );
  if (!record) throw new Error('CAD Bridge inverseApplied=true but original offset / scale are missing.');
  const offset = record.originalOffset.map(Number);
  const factor = Number(record.originalScale);
  const seen = new Set();
  let meshCount = 0,
    vertexCount = 0;
  root.traverse((object) => {
    if (!object.isMesh || !object.geometry || seen.has(object.geometry)) return;
    const geometry = object.geometry;
    const positions = geometry.attributes?.position;
    if (!positions || positions.count < 3) return;
    seen.add(geometry);
    const transform = (attribute, relative = false) => {
      for (let i = 0; i < attribute.count; i++) {
        const x = attribute.getX(i),
          y = attribute.getY(i),
          z = attribute.getZ(i);
        attribute.setXYZ(
          i,
          relative ? x * factor : (x - offset[0]) * factor,
          relative ? y * factor : (y - offset[1]) * factor,
          relative ? z * factor : (z - offset[2]) * factor,
        );
      }
      attribute.needsUpdate = true;
      vertexCount += attribute.count;
    };
    transform(positions);
    for (const morph of geometry.morphAttributes?.position || []) {
      transform(morph, geometry.morphTargetsRelative === true);
    }
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    meshCount++;
  });
  if (!meshCount) throw new Error('CAD Bridge restoration found no Stage1 polygon meshes.');
  root.updateMatrixWorld(true, true);
  return { offset, scale: factor, meshCount, vertexCount };
}

function applyNodeVisibility(root, records) {
  let applied = 0;
  for (const record of records || []) {
    if (!Array.isArray(record.path)) continue;
    let node = root;
    for (const index of record.path) {
      if (!Number.isInteger(index) || !node.children?.[index]) {
        node = null;
        break;
      }
      node = node.children[index];
    }
    if (!node) continue;
    node.visible = record.visible !== false;
    applied++;
  }
  return applied;
}

function applyAssetTransform(root, transform = {}) {
  if (Array.isArray(transform.position) && transform.position.length === 3)
    root.position.fromArray(transform.position);
  if (Array.isArray(transform.rotation) && transform.rotation.length === 3)
    root.rotation.set(...transform.rotation);
  if (Array.isArray(transform.scale) && transform.scale.length === 3) root.scale.fromArray(transform.scale);
  root.updateMatrixWorld(true, true);
}

import { buildStageOneSlopeSurfaceLookup } from '../safety-fences.v10.js';
const dir = 'clients/alpine-resort/';
export const read = (p) => JSON.parse(readFileSync(dir + p));
// The published sidecar was triangulated with r160. Keep the rendering
// dependency independent and expose its native triangles for comparison.
async function boundaryLoader() {
  if (THREE.REVISION === '160') return FBXLoader;
  const legacy = await import('three-boundary').catch(cause => {
    throw new Error('Install three-boundary@npm:three@0.160.0 alongside three (see docs/QUEUE2_BOUNDARY_PRECISION_AUDIT.md)', { cause });
  });
  if (legacy.REVISION !== '160') throw new Error('Expected three-boundary r160');
  return (await import('three-boundary/addons/loaders/FBXLoader.js')).FBXLoader;
}

export async function surface(id, { native = false, directory = dir } = {}) {
  const Loader = native ? FBXLoader : await boundaryLoader();
  const asset = JSON.parse(readFileSync(directory + 'scene.json')).assets.find((a) => a.id === id);
  const root = new Loader().parse(Uint8Array.from(readFileSync(directory + 'models/' + id + '.fbx')).buffer, '');
  root.updateMatrixWorld(true);
  const box = () => console.log(id, new THREE.Box3().setFromObject(root, true));
  if (id === 'slopes_stage1') {
    normalizeStageOneMayaHierarchy(root);
    applyStageOneSurfaceMaterials(root);
    root.traverse((o) => {
      if (o.isMesh) compactStageOneMaterialGroups(THREE, o);
    });
    applyNodeVisibility(root, asset.nodeVisibility);
  } else {
    root.traverse((o) => {
      console.log(
        o.name,
        o.position.toArray(),
        o.rotation.toArray(),
        o.scale.toArray(),
        o.matrixWorld.elements,
      );
      if (!o.isMesh) return;
      const counts = {};
      for (const g of o.geometry.groups) {
        const n = o.material[g.materialIndex].name;
        if (!['zzShapka_Angled', 'zzMainlandscape_Slopes'].includes(n)) throw Error(n);
        counts[n] = (counts[n] || 0) + g.count / 3;
      }
      console.log(o.geometry.groups.length, counts);
    });
  }
  box();
  restoreCadBridgeWorkingCoordinates(root, asset.mayaExport);
  box();
  applyAssetTransform(root, asset.transform);
  box();
  const { byKind, stats } = await buildStageOneSlopeSurfaceLookup(THREE, root, {
    yieldControl: async () => {},
  });
  console.log(stats);
  return {byKind,stats,root};
}
