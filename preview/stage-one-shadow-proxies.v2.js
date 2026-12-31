/**
 * Stage 1 shadow selection and extraction.
 *
 * Slopes are thin overlays and must not cast shadows. Only triangles assigned
 * to the AngledSlopes semantic material are copied to an invisible shadow
 * caster, so the shadow pass cannot accidentally include the thin overlay.
 */
export function selectStageOneEmbankmentShadowGroups({
  groups = [],
  materials = [],
  elementCount = 0
} = {}, classifySurfaceKind = () => '') {
  const angledIndices = new Set();
  materials.forEach((material, index) => {
    if (classifySurfaceKind(material) === 'angled') angledIndices.add(index);
  });
  if (!angledIndices.size) return { groups: [], wholeGeometry: false, triangleCount: 0 };

  const count = Math.max(0, Number(elementCount) || 0);
  const sourceGroups = Array.isArray(groups) ? groups : [];
  if (!sourceGroups.length) {
    const wholeGeometry = materials.length === 1 && angledIndices.has(0);
    return {
      groups: [],
      wholeGeometry,
      triangleCount: wholeGeometry ? Math.floor(count / 3) : 0
    };
  }

  const selected = sourceGroups
    .filter(group => angledIndices.has(group.materialIndex ?? 0))
    .map(group => ({
      start: Number(group.start),
      count: Number(group.count),
      materialIndex: 0
    }))
    .filter(group =>
      Number.isInteger(group.start) &&
      Number.isInteger(group.count) &&
      group.start >= 0 &&
      group.count > 0 &&
      group.count % 3 === 0 &&
      group.start + group.count <= count
    );

  return {
    groups: selected,
    wholeGeometry: false,
    triangleCount: selected.reduce((sum, group) => sum + group.count / 3, 0)
  };
}

/**
 * Build a non-indexed geometry containing only the selected triangle ranges.
 * This is important: Three.js ignores geometry.groups when a Mesh has a
 * single material, so a proxy with selected groups alone can still render
 * the entire source geometry in the shadow pass.
 */
export function extractStageOneEmbankmentShadowGeometry(THREE, sourceGeometry, selection = {}) {
  if (!THREE?.BufferGeometry || !THREE?.BufferAttribute || !sourceGeometry?.attributes?.position) {
    return null;
  }
  if (Object.values(sourceGeometry.morphAttributes || {}).some(items => items?.length)) return null;

  const position = sourceGeometry.attributes.position;
  const sourceIndex = sourceGeometry.index;
  const elementCount = sourceIndex?.count ?? position.count;
  const ranges = selection.wholeGeometry
    ? [{ start: 0, count: elementCount }]
    : (Array.isArray(selection.groups) ? selection.groups : []);
  if (!ranges.length) return null;

  let totalElements = 0;
  for (const range of ranges) {
    const start = Number(range.start);
    const count = Number(range.count);
    if (
      !Number.isInteger(start) ||
      !Number.isInteger(count) ||
      start < 0 ||
      count <= 0 ||
      count % 3 !== 0 ||
      start + count > elementCount
    ) return null;
    totalElements += count;
  }
  if (!totalElements || totalElements % 3 !== 0) return null;

  const output = new THREE.BufferGeometry();
  output.name = (sourceGeometry.name || 'Stage1') + '_EmbankmentShadow';
  output.userData = { ...(sourceGeometry.userData || {}), gradeOptimizerShadowSubset: true };

  for (const [name, attribute] of Object.entries(sourceGeometry.attributes)) {
    if (
      !attribute?.array ||
      attribute.isInterleavedBufferAttribute ||
      attribute.isInstancedBufferAttribute ||
      !Number.isInteger(attribute.itemSize) ||
      attribute.itemSize < 1
    ) {
      output.dispose?.();
      return null;
    }

    const itemSize = attribute.itemSize;
    const values = new attribute.array.constructor(totalElements * itemSize);
    let writeOffset = 0;

    for (const range of ranges) {
      const start = Number(range.start);
      const end = start + Number(range.count);
      for (let element = start; element < end; element++) {
        const vertexIndex = sourceIndex ? sourceIndex.getX(element) : element;
        if (!Number.isInteger(vertexIndex) || vertexIndex < 0 || vertexIndex >= attribute.count) {
          output.dispose?.();
          return null;
        }
        const readOffset = vertexIndex * itemSize;
        values.set(attribute.array.subarray(readOffset, readOffset + itemSize), writeOffset);
        writeOffset += itemSize;
      }
    }

    const copied = new THREE.BufferAttribute(values, itemSize, attribute.normalized);
    copied.name = attribute.name || '';
    if (attribute.usage !== undefined && copied.setUsage) copied.setUsage(attribute.usage);
    if (attribute.gpuType !== undefined) copied.gpuType = attribute.gpuType;
    output.setAttribute(name, copied);
  }

  if (!output.attributes.position) {
    output.dispose?.();
    return null;
  }
  if (!output.attributes.normal) output.computeVertexNormals?.();
  output.setDrawRange(0, totalElements);
  output.computeBoundingBox?.();
  output.computeBoundingSphere?.();
  return output;
}
