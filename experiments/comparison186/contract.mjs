// Only the in-memory demonstration producer is trusted by this experiment.
export const source = 'adea28dfe09dd7c762d57578b3b20f19d2cbb778acd47b5a1dccb3b56cdb57a1'
export const fixture = Object.freeze({
  publicationId:'demo-186', objectId:'triangle-centres', geometryId:source,
  geometryRevision:'1', stageId:'test', designId:'fixture', alternativeId:'A',
  gradingId:'none', baselineId:'demo-ground', referenceRevision:'1',
  frame:'local-XZ-Y-up', metricVerified:true, metresPerUnit:1, unit:'m',
  calculationRevision:'centres-v1', scope:'H-window', coverage:'full',
  validity:'illustrative'
})
export const proposal = Object.freeze({...fixture, alternativeId:'B',gradingId:'wave',coverage:'partial'})

export function verify(record, expected) {
  if (!record || !expected) throw Error('Нет данных')
  for (const key of Object.keys(fixture)) {
    if (expected[key] == null || record[key] !== expected[key])
      throw Error('Устаревшие или несовместимые данные · '+key)
  }
  if (![fixture,proposal].includes(expected)) throw Error('Источник не поддерживается')
}
export function compare(a,b,expectedA=fixture,expectedB=proposal) {
  verify(a,expectedA)
  verify(b,expectedB)
  return (x,y) => {
    if (![x,y].every(Number.isFinite)) return {a:x,b:y,status:'missing',delta:null,percent:null}
    const delta=y-x
    return {a:x,b:y,status:'illustrative',delta,percent:x===0?null:100*delta/x}
  }
}
export function band(d,t) {
  return !Number.isFinite(d)?'missing':d>t?'up':d< -t?'down':'same'
}
