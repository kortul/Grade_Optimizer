import { inspect, metrics } from './adapter.mjs'
import { loadedAssetSha256 } from './selection.mjs'
export const cases = [
  'Полная публикация',
  'Частичное покрытие',
  'Нет пакета',
  'Устаревшая геометрия',
  'Несовместимая база',
  'Неизвестная версия расчёта',
  'Нулевой объём',
  'Без геопривязки',
  'Историческое исследование H',
  'Локальный сценарий',
  'Предварительная оценка',
  'Неизвестный формат',
]
const values = [
  [8.25, 36, 140, 423500, 9120],
  [5.3, 18, null, 181000, 950],
  [13.55, 54, 170, 604500, 10070],
]
export async function example(n, stage, variant) {
  const bytes = new TextEncoder().encode('abc').buffer
  const digest = await loadedAssetSha256(bytes)
  const rows = Object.keys(metrics).map((id, i) => {
    const expected = {
      publicationId: 'D1',
      stageId: String(stage),
      designId: 'D',
      alternativeId: variant,
      gradingId: n === 9 ? 'local' : 'G1',
      baselineId: stage === 1 ? 'S1' : 'N',
      referenceRevision: 'B1',
      geometryRevision: 'R3',
      objectId: id,
      calculationRevision: 'C1',
      scope: 'demo',
      frameId: 'local',
      assetId: 'test',
      metersPerUnit: 1,
      assetSha256:
        'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    }
    const row = {
      ...expected,
      version: n === 11 ? 2 : 1,
      coverage: 'full',
      unit: metrics[id][1],
      kind: n === 9 ? 'local' : n === 10 ? 'estimate' : 'published',
      value: values[stage][i],
    }
    if (id === 'fill')
      Object.assign(
        row,
        {
          1: { coverage: 'partial' },
          3: { geometryRevision: 'R2' },
          4: { baselineId: 'X' },
          5: { calculationRevision: 'C9' },
          6: { value: 0 },
        }[n],
      )
    const result = inspect(id, expected, n === 2 ? null : row, digest)
    return {
      ...result,
      registration: n === 7 ? 'unknown' : 'demo',
      source: 'Учебный пример D1 · 28.12.2026',
      revision:
        n === 2 ? '—' : row.geometryRevision + ' / ' + row.calculationRevision,
      context:
        n === 2
          ? '—'
          : (stage === 1 ? 'Очередь 1' : 'Природный рельеф') +
            ' · B1 · ' +
            (n === 9 ? 'локальная планировка' : 'планировка G1'),
    }
  })
  return rows
}
