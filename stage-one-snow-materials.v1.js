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
  const stats = { meshCount: 0, materialCount: 0, uvVertexCount: 0 };

  root.traverse(object => {
    if (!object.isMesh || !object.geometry?.attributes?.position || !object.material) return;
    const sourceMaterials = Array.isArray(object.material)
      ? object.material
      : [object.material];
    const slopesSlots = sourceMaterials.map(isMainSlopesMaterial);
    if (!slopesSlots.some(Boolean)) return;

    // World-aligned UVs keep the 7–9 cm ribs consistent across separate FBX
    // meshes and avoid depending on the source model's UV unwrap.
    const geometry = object.geometry.clone();
    const position = geometry.attributes.position;
    const uv = new Float32Array(position.count * 2);
    for (let index = 0; index < position.count; index++) {
      worldPosition.fromBufferAttribute(position, index).applyMatrix4(object.matrixWorld);
      uv[index * 2] = worldPosition.x / tileSize;
      uv[index * 2 + 1] = worldPosition.z / tileSize;
    }
    geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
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
    tileMeters: tileSize
  };
  return stats;
}
