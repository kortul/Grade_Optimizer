import { loadedAssetSha256 } from './selection.mjs'
import {
  isSkierRouteCurveAllowedForQueue as allowed,
  getSkierRouteCurveQueue as owner,
} from '../../skier-route-queue.v3.js'
const hashes = {
  'data/centerlines-v75.bin':
    '35e5641d0e68650b61be705ee64fd82c1fa71191b3c18143f522e2728eaeb4d0',
  'models/slopes_stage1.glb':
    '884463287a8b3f3ddd897a57ce876a921adf0bcba00266c662a98f4f73b71224',
  'models/stage_2.glb':
    '3b7b107b82dd21a18247f5344c254c903d28915f74ba2521c648fab0a78f596e',
}
export async function read(path) {
  const bytes = await (
    await fetch('../../clients/alpine-resort/' + path)
  ).arrayBuffer()
  if ((await loadedAssetSha256(bytes)) !== hashes[path])
    throw Error('Другая ревизия')
  return bytes
}
export function inStage(lines, stage) {
  return lines.filter((c) =>
    stage === 1
      ? owner(c) === 'queue2'
      : allowed(c, stage ? 'queue2' : 'queue1'),
  )
}
export async function axes() {
  const buffer = await read('data/centerlines-v75.bin')
  const worker = new Worker('../../startup-worker.v75.mjs', { type: 'module' })
  try {
    const { payload, coords } = await new Promise((resolve, reject) => {
      worker.onmessage = (e) => resolve(e.data)
      worker.onerror = reject
      worker.postMessage(buffer, [buffer])
    })
    let offset = 0
    return payload.curves.map(({ id, name, queue, sourcePath, points }) => {
      const line = []
      for (let i = 0; i < points; i += Math.max(1, Math.floor(points / 180)))
        line.push(coords.slice(offset + 3 * i, offset + 3 * i + 3))
      offset += 3 * points
      line.push(coords.slice(offset - 3, offset))
      return { id, name, queue, sourcePath, line }
    })
  } finally {
    worker.terminate()
  }
}
