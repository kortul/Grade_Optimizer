/**
 * Select only Stage1 AngledSlopes triangles for the embankment shadow proxy.
 * Regular Slopes surfaces are deliberately excluded from shadow casting.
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

  const sourceGroups = Array.isArray(groups) ? groups : [];
  if (!sourceGroups.length) {
    const wholeGeometry = materials.length === 1 && angledIndices.has(0);
    return {
      groups: [],
      wholeGeometry,
      triangleCount: wholeGeometry ? Math.floor(Math.max(0, Number(elementCount) || 0) / 3) : 0
    };
  }
  const selected = sourceGroups.filter(group => angledIndices.has(group.materialIndex ?? 0));
  return {
    groups: selected.map(group => ({ start: Number(group.start), count: Number(group.count), materialIndex: 0 })),
    wholeGeometry: false,
    triangleCount: selected.reduce((sum, group) => sum + Math.floor(Math.max(0, Number(group.count) || 0) / 3), 0)
  };
}
