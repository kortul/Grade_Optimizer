/**
 * Apply procedural snow and corduroy only to the semantic Stage 1 "Slopes"
 * material. The Original Terrain and AngledSlopes surfaces are intentionally
 * left untouched.
 */
function isMainSlopesMaterial(material) {
  const semanticKind = String(material?.userData?.gradeOptimizerStageOneSurfaceKind || '')
    .trim().toLowerCase();
  if (semanticKind) return semanticKind === 'slopes';
  return String(material?.name || '').trim().toLowerCase() === 'slopes';
}

export function applyStageOneSnowCorduroy(THREE, root, {
  map = null,
  bumpMap,
  bumpScale = 0.045,
  tileMeters = 120
} = {}) {
  if (!THREE?.BufferAttribute || !THREE?.Vector3) {
    throw new TypeError('applyStageOneSnowCorduroy requires THREE.BufferAttribute and THREE.Vector3.');
  }
  if (!root?.traverse) {
    return { meshCount: 0, materialCount: 0, uvVertexCount: 0 };
  }
  if (!bumpMap) {
    throw new TypeError('A corduroy bumpMap is required.');
  }
  const tileSize = Number(tileMeters);
  const heightScale = Number(bumpScale);
  if (!Number.isFinite(tileSize) || tileSize <= 0 ||
      !Number.isFinite(heightScale) || heightScale <= 0) {
    throw new RangeError('tileMeters and bumpScale must be positive finite numbers.');
  }

  root.updateWorldMatrix(true, true);
  const worldPosition = new THREE.Vector3();
  const worldNormal = new THREE.Vector3();
  const worldNormalMatrix = new THREE.Matrix3();
  const gravity = new THREE.Vector3(0, -1, 0);
  const stats = { meshCount: 0, materialCount: 0, uvVertexCount: 0 };

  root.traverse(object => {
    if (!object.isMesh || !object.geometry?.attributes?.position || !object.material) return;
    const sourceMaterials = Array.isArray(object.material)
      ? object.material
      : [object.material];
    const slopesSlots = sourceMaterials.map(isMainSlopesMaterial);
    if (!slopesSlots.some(Boolean)) return;

    // Derive a stable per-mesh surface frame from its world-space normals.
    // Projecting gravity onto the average tangent plane gives the true fall-line
    // direction. The rib texture varies across that line, so each rib itself
    // runs downhill instead of staying aligned to global X/Z.
    const geometry = object.geometry.clone();
    const position = geometry.attributes.position;
    if (!geometry.attributes.normal) geometry.computeVertexNormals();
    const normals = geometry.attributes.normal;
    worldNormalMatrix.getNormalMatrix(object.matrixWorld);
    const averageNormal = new THREE.Vector3();
    if (normals && normals.count === position.count) {
      for (let index = 0; index < normals.count; index++) {
        worldNormal.fromBufferAttribute(normals, index)
          .applyMatrix3(worldNormalMatrix)
          .normalize();
        if (worldNormal.y < 0) worldNormal.negate();
        averageNormal.add(worldNormal);
      }
    }
    if (averageNormal.lengthSq() > 1e-10) averageNormal.normalize();
    if (averageNormal.y < 0) averageNormal.negate();

    const downhill = gravity.clone();
    if (averageNormal.lengthSq() > 1e-10) {
      downhill.addScaledVector(averageNormal, -gravity.dot(averageNormal));
    }
    // A genuinely flat mesh has no downhill vector. Keep a deterministic
    // horizontal fallback there; inclined Slopes meshes use the projected
    // gravity vector calculated above.
    if (downhill.lengthSq() < 1e-8) downhill.set(1, 0, 0);
    downhill.normalize();
    const acrossSlope = new THREE.Vector3().crossVectors(downhill, averageNormal);
    if (acrossSlope.lengthSq() < 1e-8) acrossSlope.set(0, 0, 1);
    acrossSlope.normalize();

    const uv = new Float32Array(position.count * 2);
    for (let index = 0; index < position.count; index++) {
      worldPosition.fromBufferAttribute(position, index).applyMatrix4(object.matrixWorld);
      uv[index * 2] = worldPosition.dot(downhill) / tileSize;
      uv[index * 2 + 1] = worldPosition.dot(acrossSlope) / tileSize;
    }
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geometry.userData = {
      ...(geometry.userData || {}),
      gradeOptimizerCorduroyFrame: {
        alignment: 'local-slope-fall-line',
        averageWorldNormal: averageNormal.toArray(),
        downhillWorld: downhill.toArray(),
        acrossSlopeWorld: acrossSlope.toArray()
      }
    };
    object.geometry = geometry;
    object.receiveShadow = true;
    stats.meshCount++;
    stats.uvVertexCount += position.count;

    const applyMaterial = (material, isSlopes) => {
      if (!isSlopes || !material) return material;
      material.map = map || material.map || null;
      material.bumpMap = bumpMap;
      material.bumpScale = heightScale;
      material.roughness = Math.max(0.92, Number(material.roughness) || 0);
      material.metalness = 0;
      material.userData = {
        ...(material.userData || {}),
        gradeOptimizerSnowSurface: 'corduroy',
        gradeOptimizerSnowRibSpacingMeters: tileSize * 8 / (24 * 512)
      };
      material.needsUpdate = true;
      stats.materialCount++;
      return material;
    };

    object.material = Array.isArray(object.material)
      ? sourceMaterials.map((material, index) => applyMaterial(material, slopesSlots[index]))
      : applyMaterial(sourceMaterials[0], true);
  });

  root.userData = root.userData || {};
  root.userData.gradeOptimizerSnowCorduroy = {
    ...stats,
    material: 'Slopes',
    bumpScale: heightScale,
    tileMeters: tileSize,
    alignment: 'per-mesh-gravity-projected-slope-frame'
  };
  return stats;
}
