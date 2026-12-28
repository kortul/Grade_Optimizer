// The identity is computed on the bytes actually parsed, including browser drafts.
// No display matrix, visual offset, filename or geographic control enters the digest.
export async function loadedAssetSha256(buffer) {
  if (!(buffer instanceof ArrayBuffer) || !buffer.byteLength) {
    throw new TypeError('Нет исходных данных модели');
  }
  const bytes = await globalThis.crypto.subtle.digest('SHA-256', buffer);
  return Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2, '0')).join('');
}

// Re-check ownership after every asynchronous operation. An aborted operation may
// still resolve (for example a digest in progress or a cached response).
export function createAnalysisSelection() {
  let active;
  function clear() {
    const previous = active;
    active = undefined;
    previous?.abort();
  }
  async function select({ asset, currentAsset, read, display, fail }) {
    clear();
    const request = active = new AbortController();
    const buffer = asset.sourceBuffer;
    const id = asset.id;
    const current = () => active === request && currentAsset() === asset &&
      asset.sourceBuffer === buffer && asset.id === id;
    try {
      const result = await read(request.signal, buffer);
      if (current()) display(result);
    } catch (error) {
      if (current()) fail(error);
    }
  }
  return { clear, select };
}

// Internal comparison of normalized evidence. The expected record must originate
// from the active publication and selection, independently of the result.
// Geographic status is deliberately outside this local comparison.
const dependencies = [
  'publicationId', 'stageId', 'designId', 'alternativeId', 'gradingId',
  'baselineId', 'referenceRevision', 'geometryRevision', 'objectId',
  'calculationRevision', 'scope', 'frameId', 'assetId'
];

export function localMismatch(expected, result, loadedDigest) {
  if (!expected || !result) return 'identity';
  for (const key of dependencies) {
    if (typeof expected[key] !== 'string' || !expected[key].trim() ||
        expected[key] !== result[key]) return key;
  }
  if (!Number.isFinite(expected.metersPerUnit) || expected.metersPerUnit <= 0 ||
      expected.metersPerUnit !== result.metersPerUnit) return 'scale';
  if (typeof loadedDigest !== 'string' || !/^[a-f0-9]{64}$/.test(loadedDigest) ||
      expected.assetSha256 !== loadedDigest || result.assetSha256 !== loadedDigest) return 'asset';
  return null;
}
