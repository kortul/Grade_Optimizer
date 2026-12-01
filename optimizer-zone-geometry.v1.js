/**
 * Split a triangle into exact polygonal regions using a linearly interpolated
 * scalar value at each vertex. Used by the optimizer only for cut/fill colors:
 * it does not alter the designed surface or any earthwork calculations.
 */
function clipScalarPolygon(vertices, threshold, keepAbove) {
  if (!vertices.length) return [];
  const output = [];
  const inside = value => keepAbove
    ? value >= threshold - 1e-12
    : value <= threshold + 1e-12;
  for (let index = 0; index < vertices.length; index++) {
    const current = vertices[index];
    const previous = vertices[(index + vertices.length - 1) % vertices.length];
    const currentInside = inside(current.value);
    const previousInside = inside(previous.value);
    if (currentInside !== previousInside) {
      const delta = current.value - previous.value;
      const t = Math.abs(delta) > 1e-12
        ? Math.max(0, Math.min(1, (threshold - previous.value) / delta))
        : 0;
      output.push({
        point: previous.point.map((component, axis) =>
          component + (current.point[axis] - component) * t
        ),
        value: threshold
      });
    }
    if (currentInside) output.push(current);
  }
  return output;
}

/**
 * Return cut / neutral / fill polygons for one triangle. Threshold crossings
 * are interpolated on triangle edges, so zone borders are straight segments
 * rather than whole-cell classifications based on an averaged height.
 *
 * @param {number[][]} points Three [x, y, z] vertices.
 * @param {number[]} values Signed design-minus-ground height at each vertex.
 * @param {number[]} thresholds [cutBoundary, fillBoundary].
 * @returns {{zone: 'cut'|'neutral'|'fill', points: number[][], values: number[]}[]}
 */
export function splitTriangleByScalarBands(
  points,
  values,
  thresholds = [-0.02, 0.02]
) {
  if (!Array.isArray(points) || points.length !== 3 ||
      !Array.isArray(values) || values.length !== 3 ||
      !Array.isArray(thresholds) || thresholds.length !== 2 ||
      !thresholds.every(Number.isFinite) || thresholds[0] >= thresholds[1] ||
      !points.every(point => Array.isArray(point) && point.length >= 3 &&
        point.slice(0, 3).every(Number.isFinite)) ||
      !values.every(Number.isFinite)) return [];

  const vertices = points.map((point, index) => ({
    point: point.slice(0, 3),
    value: values[index]
  }));
  const [cutLimit, fillLimit] = thresholds;
  const cut = clipScalarPolygon(vertices, cutLimit, false);
  const neutral = clipScalarPolygon(
    clipScalarPolygon(vertices, cutLimit, true),
    fillLimit,
    false
  );
  const fill = clipScalarPolygon(vertices, fillLimit, true);
  return [
    { zone: 'cut', vertices: cut },
    { zone: 'neutral', vertices: neutral },
    { zone: 'fill', vertices: fill }
  ].filter(region => region.vertices.length >= 3).map(region => ({
    zone: region.zone,
    points: region.vertices.map(vertex => vertex.point),
    values: region.vertices.map(vertex => vertex.value)
  }));
}
