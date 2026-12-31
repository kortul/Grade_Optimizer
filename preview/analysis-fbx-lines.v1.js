// Three's FBXLoader keeps Line model transforms but skips their Geometry.
// Follow FBX object connections instead of assuming the order of the models.
export async function readAnalysisLines(buffer) {
  const data = new DataView(buffer);
  const decoder = new TextDecoder();
  const u32 = offset => data.getUint32(offset, true);
  const id = offset => Number(data.getBigInt64(offset, true));
  const wide = u32(23) >= 7500;
  const width = wide ? 8 : 4;
  const size = wide ? id : u32;
  const string = (offset, length) => decoder.decode(new Uint8Array(buffer, offset, length));
  function* nodes(start, limit) {
    for (let pos = start; pos + 3 * width < limit;) {
      const end = size(pos);
      if (!end) break;
      const header = pos + 3 * width;
      const length = data.getUint8(header);
      const props = header + 1 + length;
      const children = props + size(pos + 2 * width);
      if (end < children || end > limit) throw new Error('Invalid FBX node');
      yield { name: string(header + 1, length), props, children, end };
      pos = end;
    }
  }
  async function array(node, type, ArrayType) {
    const p = node.props;
    if (string(p, 1) !== type) throw new Error('Unexpected FBX line array');
    const count = u32(p + 1);
    const bytes = buffer.slice(p + 13, p + 13 + u32(p + 9));
    const raw = u32(p + 5) === 0 ? bytes : await new Response(
      new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'))
    ).arrayBuffer();
    if (raw.byteLength !== count * ArrayType.BYTES_PER_ELEMENT) throw new Error('Invalid FBX array size');
    return new ArrayType(raw);
  }
  const lines = new Map();
  const models = new Map();
  for (const section of nodes(27, buffer.byteLength)) {
    if (section.name !== 'Objects' && section.name !== 'Connections') continue;
    for (const node of nodes(section.children, section.end)) {
      const p = node.props;
      if (node.name === 'C' && string(p + 5, 2) === 'OO') {
        models.set(id(p + 8), id(p + 17));
      }
      if (node.name !== 'Geometry') continue;
      const kind = p + 14 + u32(p + 10);
      if (u32(kind + 1) !== 4 || string(kind + 5, 4) !== 'Line') continue;
      const fields = new Map(Array.from(nodes(node.children, node.end), n => [n.name, n]));
      const xyz = await array(fields.get('Points'), 'd', Float64Array);
      const indices = await array(fields.get('PointsIndex'), 'i', Int32Array);
      const points = Array.from(indices, (value, i) => {
        if (value < 0 && i !== indices.length - 1) throw new Error('Disconnected FBX line');
        const start = 3 * (value < 0 ? ~value : value);
        if (start + 2 >= xyz.length) throw new Error('Invalid FBX line index');
        return [xyz[start], xyz[start + 1], xyz[start + 2]];
      });
      lines.set(id(p + 1), points);
    }
  }
  return new Map(Array.from(lines, ([geo, points]) => [models.get(geo), points]));
}
