import {loadedAssetSha256, localMismatch} from '../../analysis-selection.v1.js';

export async function inspect(bytes, expected, result, distance) {
  const require = (ok, field) => { if (!ok) throw Error(field); };
  const id = v => typeof v === 'string' && v.trim().length > 0;
  require(expected?.schema === 'g-selection/0.1' && result?.schema === 'g-fill/0.1'
    && expected.fixture === false && result.fixture === false
    && expected.draft === false && result.draft === false, 'Версия или статус');
  const digest = await loadedAssetSha256(bytes);
  const mismatch = localMismatch(expected, result, digest);
  require(!mismatch, 'Несовпадение · ' + mismatch);
  require(expected.stageId === 'S1' && expected.scope === 'fill' && result.unit === 'm³' &&
    [1, 0.01].includes(expected.metersPerUnit), 'Единицы');
  require(typeof result.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(result.date)
    && Number.isFinite(Date.parse(result.date)) &&
    new Date(result.date).toISOString().slice(0,10) === result.date, 'Дата расчёта');
  const model = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  require(model.schema === 'g-mesh/0.1' && model.role === 'analytical' &&
    model.up === 'Y' && model.group === 'G' && model.handedness === 'right', 'Геометрия G');
  for (const key of ['assetId','objectId','geometryRevision','frameId','metersPerUnit'])
    require(model[key] === expected[key], key);
  const {vertices:v, triangles:t, runIds} = model;
  require(Array.isArray(runIds) && runIds.every(id) && new Set(runIds).size === runIds.length &&
    id(expected.runId) && runIds.includes(expected.runId), 'ID трассы');
  require(Array.isArray(v) && v.length >= 3 && v.every(p => Array.isArray(p) &&
    p.length === 3 && p.every(Number.isFinite)), 'Вершины');
  const valid = i => Number.isInteger(i) && i>=0 && i<v.length;
  require(Array.isArray(t) && t.length && t.every(f => Array.isArray(f) &&
    f.length === 3 && f.every(valid) && new Set(f).size === 3), 'Индексы граней');
  const pair = expected.control;
  require(Array.isArray(pair) && pair.length === 2 && pair.every(valid) &&
    pair[0] !== pair[1] && Number.isFinite(distance) && distance > 0, 'Контрольные точки');
  const length = Math.hypot(...v[pair[0]].map((x,i)=>x-v[pair[1]][i])) * model.metersPerUnit;
  require(length > 0 && Math.abs(length-distance) <= Math.min(0.001,distance*0.001), 'Масштаб');
  require(Number.isFinite(expected.domainM2) && expected.domainM2 > 0 &&
    expected.domainM2 === result.domainM2 && Number.isFinite(result.coveredM2) &&
    result.coveredM2 >= 0 && result.coveredM2 <= result.domainM2 &&
    result.coverage === result.coveredM2/result.domainM2, 'Покрытие');
  require(Array.isArray(result.warnings) && result.warnings.every(id), 'Предупреждения');
  const out = {objectId:model.objectId,runId:expected.runId,geometryRevision:model.geometryRevision,
    length,coverage:result.coverage,warnings:result.warnings};
  if (result.coveredM2 !== result.domainM2 || result.value == null)
    return {...out,status:'Неполное покрытие или нет значения'};
  require(Number.isFinite(result.value) && result.value >= 0, 'Объём');
  return {...out,status:'Для совместной сверки',value:result.value,unit:result.unit};
}
