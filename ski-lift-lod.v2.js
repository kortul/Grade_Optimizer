import * as THREE from 'three';
let meshoptSimplifierPromise = null;

async function getMeshoptSimplifier() {
  if (!meshoptSimplifierPromise) {
    meshoptSimplifierPromise = import('three/addons/libs/meshopt_simplifier.module.js')
      .then(module => module.MeshoptSimplifier)
      .catch(() => null);
  }
  return meshoptSimplifierPromise;
}
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

export const SKI_LIFT_LOD_DISTANCES = Object.freeze({
  station: Object.freeze([0, 135, 320]),
  support: Object.freeze([0, 90, 250]),
  chair: Object.freeze([0, 65, 175])
});

const MEDIUM_VERTEX_RATIO = 0.58;
const FAR_VERTEX_RATIO = 0.24;

export function canBuildSkiLiftGeometryLods(geometry, material = null) {
  if (!geometry?.attributes?.position) return false;
  if (geometry.morphAttributes && Object.keys(geometry.morphAttributes).length) return false;
  if (geometry.groups?.length > 1) return false;
  if (Array.isArray(material) && material.length > 1) return false;
  if (geometry.drawRange && (geometry.drawRange.start !== 0 ||
      (Number.isFinite(geometry.drawRange.count) &&
       geometry.drawRange.count !== (geometry.index?.count ?? geometry.attributes.position.count)))) {
    return false;
  }
  return true;
}

function triangleCount(geometry) {
  return geometry?.index
    ? Math.floor(geometry.index.count / 3)
    : Math.floor((geometry?.attributes?.position?.count || 0) / 3);
}

function prepareSimplifiedGeometry(source, original, name, materialGroup) {
  source.name = name;
  source.userData = { ...(original.userData || {}), skiLiftLodGenerated: true };
  if (materialGroup && source.index) {
    source.clearGroups();
    source.addGroup(0, source.index.count, materialGroup.materialIndex || 0);
  }
  source.computeBoundingBox();
  source.computeBoundingSphere();
  return source;
}

/**
 * Builds conservative medium and far geometry copies. The original source
 * geometry is never modified; failed or unsupported reductions safely fall
 * back to the original model.
 */
export async function buildSkiLiftGeometryLods(
  geometry,
  {
    mediumRatio = MEDIUM_VERTEX_RATIO,
    farRatio = FAR_VERTEX_RATIO,
    mediumMaxError = 0.012,
    farMaxError = 0.035,
    mediumTriangleTarget = null,
    simplifyFarSeams = false,
    farTriangleTarget = null
  } = {}
) {
  const Meshopt = await getMeshoptSimplifier();
  // Older Three.js builds used by legacy QA do not ship the simplifier.
  // Keep full-detail lift models active there; production r187 has the module.
  if (!Meshopt) return null;
  await Meshopt.ready;
  const source = mergeVertices(geometry.clone());
  const position = source.getAttribute('position');
  const index = source.getIndex();
  if (!position || !index || position.count < 48 || index.count < 180) {
    source.dispose();
    return null;
  }

  const sourceVertexCount = position.count;
  const sourceTriangleCount = triangleCount(source);
  if (sourceTriangleCount < 60) {
    source.dispose();
    return null;
  }

  const positions = new Float32Array(sourceVertexCount * 3);
  for (let i = 0; i < sourceVertexCount; i++) {
    positions[i * 3] = position.getX(i);
    positions[i * 3 + 1] = position.getY(i);
    positions[i * 3 + 2] = position.getZ(i);
  }

  // Simplify only the position surface and enforce a strict normalized
  // geometric error. UVs and normals remain attached to the retained source
  // vertices; mergeVertices keeps authored UV / hard-normal seams disconnected.
  // This avoids letting a shading-attribute penalty silently disable LODs.
  const materialGroup = geometry.groups?.length === 1 ? geometry.groups[0] : null;

  const simplifyToRatio = (ratio, maxError, suffix, triangleTarget = null) => {
    const removeCount = Math.max(
      1,
      Math.min(sourceVertexCount - 4, Math.round(sourceVertexCount * (1 - ratio)))
    );
    const hasTriangleTarget = triangleTarget !== null &&
      triangleTarget !== undefined && Number.isFinite(Number(triangleTarget));
    const requestedIndexCount = hasTriangleTarget
      ? Math.max(3, Math.floor(Number(triangleTarget)) * 3)
      : Math.max(
        3,
        Math.floor(index.count * (1 - removeCount / sourceVertexCount) / 3) * 3
      );
    const targetIndexCount = Math.min(index.count, requestedIndexCount);
    if (targetIndexCount >= index.count) return null;
    // At long range, authored hard-normal and UV seams can prevent any
    // meaningful reduction. Permit seam collapses only on opted-in far LODs.
    const flags = simplifyFarSeams && suffix === 'FAR' ? ['Permissive'] : [];
    const [indices, achievedError] = Meshopt.simplify(
      index.array, positions, 3, targetIndexCount, maxError, flags
    );

    if (!indices?.length || indices.length >= index.count) return null;

    const [remap, unique] = Meshopt.compactMesh(indices);
    const simplifiedGeometry = new THREE.BufferGeometry();
    for (const name in source.attributes) {
      const attribute = source.getAttribute(name);
      const itemSize = attribute.itemSize;
      const array = new attribute.array.constructor(unique * itemSize);
      const compacted = new THREE.BufferAttribute(array, itemSize, attribute.normalized);
      for (let i = 0; i < remap.length; i++) {
        const target = remap[i];
        if (target === 0xffffffff) continue;
        for (let component = 0; component < itemSize; component++) {
          compacted.setComponent(
            target, component, attribute.getComponent(i, component)
          );
        }
      }
      simplifiedGeometry.setAttribute(name, compacted);
    }
    simplifiedGeometry.setIndex(new THREE.BufferAttribute(indices, 1));
    prepareSimplifiedGeometry(
      simplifiedGeometry, geometry,
      (geometry.name || 'LiftGeometry') + '__LOD_' + suffix,
      materialGroup
    );
    return { geometry: simplifiedGeometry, achievedError };
  };

  let medium = null;
  let far = null;
  try {
    const mediumResult = simplifyToRatio(
      mediumRatio, mediumMaxError, 'MEDIUM', mediumTriangleTarget
    );
    medium = mediumResult?.geometry || null;
    if (!medium || triangleCount(medium) >= sourceTriangleCount) {
      medium?.dispose?.();
      medium = null;
      return null;
    }

    const farResult = simplifyToRatio(
      farRatio, farMaxError, 'FAR', farTriangleTarget
    );
    far = farResult?.geometry || null;
    if (far && triangleCount(far) >= triangleCount(medium)) {
      far.dispose();
      far = null;
    }

    return {
      medium,
      far,
      stats: {
        sourceVertexCount,
        mediumVertexCount: medium.getAttribute('position').count,
        farVertexCount: far?.getAttribute('position').count || null,
        sourceTriangleCount,
        mediumTriangleCount: triangleCount(medium),
        farTriangleCount: far ? triangleCount(far) : null,
        mediumMaxError,
        mediumAchievedError: mediumResult?.achievedError ?? null,
        farMaxError: farMaxError,
        farAchievedError: farResult?.achievedError ?? null
      }
    };
  } catch (error) {
    medium?.dispose?.();
    far?.dispose?.();
    throw error;
  } finally {
    source.dispose();
  }
}

/**
 * Replaces one source mesh with a THREE.LOD node. The LOD origin is moved to
 * the mesh's geometric centre while child geometry is offset by the inverse,
 * preserving the exact original world-space placement and pivot.
 */
export function installSkiLiftMeshLod(mesh, geometryLods, distances = SKI_LIFT_LOD_DISTANCES.station) {
  if (!mesh?.isMesh || !mesh.parent || !geometryLods?.medium ||
      mesh.userData?.skiLiftLodInstalled) return null;

  if (mesh.matrixAutoUpdate) mesh.updateMatrix();
  if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
  const center = mesh.geometry.boundingSphere?.center?.clone() || new THREE.Vector3();
  const centerTranslation = new THREE.Matrix4().makeTranslation(center.x, center.y, center.z);
  const inverseCenterTranslation = new THREE.Matrix4().makeTranslation(-center.x, -center.y, -center.z);

  const lod = new THREE.LOD();
  lod.name = (mesh.name || 'LiftMesh') + '__LOD';
  lod.autoUpdate = false;
  lod.matrixAutoUpdate = false;
  lod.matrix.copy(mesh.matrix).multiply(centerTranslation);
  lod.matrixWorldNeedsUpdate = true;
  lod.layers.mask = mesh.layers.mask;
  lod.visible = mesh.visible;
  lod.renderOrder = mesh.renderOrder;
  lod.frustumCulled = mesh.frustumCulled;
  lod.userData = { ...(mesh.userData || {}), skiLiftLod: true };

  const addLevel = (geometry, level, distance) => {
    if (!geometry) return;
    const levelMesh = mesh.clone(false);
    levelMesh.name = (mesh.name || 'LiftMesh') + '__LOD_' + level;
    levelMesh.geometry = geometry;
    levelMesh.position.set(-center.x, -center.y, -center.z);
    levelMesh.rotation.set(0, 0, 0);
    levelMesh.quaternion.identity();
    levelMesh.scale.set(1, 1, 1);
    levelMesh.matrix.identity();
    levelMesh.matrixAutoUpdate = true;
    levelMesh.matrixWorldNeedsUpdate = true;
    levelMesh.userData = {
      ...(mesh.userData || {}),
      skiLiftLodLevel: level,
      skiLiftOwned: geometry !== mesh.geometry,
      skiLiftSharedMaterial: geometry !== mesh.geometry
    };
    lod.addLevel(levelMesh, distance, 0.12);
  };

  addLevel(mesh.geometry, 'HIGH', 0);
  addLevel(geometryLods.medium, 'MEDIUM', Number(distances[1]) || 135);
  addLevel(geometryLods.far, 'FAR', Number(distances[2]) || 320);

  // Preserve any child nodes that happened to be parented under this mesh.
  for (const child of [...mesh.children]) {
    if (child.matrixAutoUpdate) child.updateMatrix();
    child.matrix.premultiply(inverseCenterTranslation);
    child.matrixAutoUpdate = false;
    child.matrixWorldNeedsUpdate = true;
    lod.add(child);
  }

  const parent = mesh.parent;
  const originalIndex = parent.children.indexOf(mesh);
  parent.remove(mesh);
  parent.add(lod);
  const addedIndex = parent.children.indexOf(lod);
  if (originalIndex >= 0 && addedIndex !== originalIndex) {
    parent.children.splice(addedIndex, 1);
    parent.children.splice(originalIndex, 0, lod);
  }
  mesh.userData = { ...(mesh.userData || {}), skiLiftLodInstalled: true };
  return lod;
}

/**
 * Writes instance matrices into high/medium/far InstancedMesh batches based
 * on the camera distance to each instance's actual geometry centre.
 */
export function writeSkiLiftInstancedLods(batchRecord, matrices, cameraPosition = null, frustum = null) {
  const batches = batchRecord?.meshes || (batchRecord?.mesh ? [batchRecord.mesh] : []);
  if (!batches.length) return [];

  const counts = batches.map(() => 0);
  const distances = batchRecord.distances || [0, 90, 250];
  const center = batchRecord.lodCenter || new THREE.Vector3();
  const worldCenter = new THREE.Vector3();
  // All lift meshes are placed by world-space instance matrices. Use the
  // selected geometry's own bounds (simplification can shift its center).
  const sphere = new THREE.Sphere();
  for (const matrix of matrices || []) {
    let level = 0;
    if (cameraPosition && batches.length > 1) {
      worldCenter.copy(center).applyMatrix4(matrix);
      const distanceSq = worldCenter.distanceToSquared(cameraPosition);
      if (batches.length > 2 && distanceSq >= (distances[2] || Infinity) ** 2) level = 2;
      else if (distanceSq >= (distances[1] || Infinity) ** 2) level = 1;
    }
    const mesh = batches[level];
    if (frustum && mesh.geometry) {
      if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
      sphere.copy(mesh.geometry.boundingSphere).applyMatrix4(matrix);
      sphere.radius += 2; // margin for passenger camera movement
      if (!frustum.intersectsSphere(sphere)) continue;
    }
    mesh.setMatrixAt(counts[level]++, matrix);
  }
  for (let level = 0; level < batches.length; level++) {
    const mesh = batches[level];
    mesh.count = counts[level];
    mesh.visible = mesh.count > 0;
    if (!mesh.visible) continue;
    const attribute = mesh.instanceMatrix;
    attribute.clearUpdateRanges();
    attribute.addUpdateRange(0, mesh.count * 16);
    attribute.needsUpdate = true;
  }
  return counts;
}
