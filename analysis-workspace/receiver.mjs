import {createAnalysisSelection, loadedAssetSha256, localMismatch} from '../analysis-selection.v1.js';

export async function inspectFill(asset, expected, result) {
  const status = (state, reason) => ({state, reason});
  if (result == null) return status('missing');
  if (result.schema !== 'provisional-167' || result.fixture !== true ||
      result.unit !== 'm³' || result.scope !== 'fill') return status('unsupported');
  if (asset.draft !== false || result.draft || asset.id !== expected?.assetId)
    return status('stale', 'model');
  if (asset.metersPerUnit !== expected?.metersPerUnit || asset.frameId !== expected?.frameId)
    return status('stale', 'scale/frame');
  const digest = await loadedAssetSha256(asset.sourceBuffer);
  const mismatch = localMismatch(expected, result, digest);
  if (mismatch) return status('stale', mismatch);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(result.date) ||
      !Number.isFinite(Date.parse(result.date)) ||
      new Date(result.date).toISOString().slice(0,10) !== result.date)
    return status('missing', 'date');
  if (result.coverage == null || result.value == null) return status('missing');
  if (!Number.isFinite(result.coverage) || result.coverage < 0 || result.coverage > 1 ||
      !Number.isFinite(result.value) || result.value < 0) return status('unsupported');
  if (result.coverage < 1) return status('partial');
  return {state:'demo', fixture:true, registration:'unknown', value:result.value,
    unit:result.unit, date:result.date, coverage:1, provenance:{...expected}};
}

const labels = {missing:'Нет данных', partial:'Неполное покрытие', stale:'Данные устарели или не совпадают',
  unsupported:'Формат не поддерживается', error:'Ошибка чтения', loading:'Проверка…'};

export function attachReceiver(root, save) {
  const request = createAnalysisSelection();
  const view = root.querySelector('pre');
  const download = root.querySelector('[data-json]');
  let current;
  function show(report) {
    download.hidden = report.state !== 'demo';
    download.onclick = download.hidden ? null : () =>
      save(JSON.stringify(report,null,2), 'DEMO-167.json');
    view.textContent = report.state === 'demo'
      ? 'ТОЛЬКО ТЕСТ · Насыпь H · AA · ' + report.value + ' м³\n' +
        report.date + ' · Покрытие 100%\nГеопривязка и высоты не проверены\n' +
        JSON.stringify(report.provenance,null,2)
      : labels[report.state] + (report.reason ? ' · ' + report.reason : '');
  }
  async function get(name, signal) {
    const response = await fetch(new URL('./fixtures167/'+name, import.meta.url), {signal});
    if (!response.ok) throw Error(name);
    return name === 'model.txt' ? response.arrayBuffer() : response.json();
  }
  root.querySelector('[data-demo]').onclick = () => {
    show({state:'loading'});
    // Separate synthetic loader. Never infer the loaded model from the result.
    current = {id:'mock-model', draft:false, metersPerUnit:0.01, frameId:'demo-local'};
    const asset = current;
    request.select({asset, currentAsset:()=>root.isConnected ? current : null,
      async read(signal) {
        const [sourceBuffer,expected,result] = await Promise.all(
          ['model.txt','selection.json','result.json'].map(name=>get(name,signal)));
        return inspectFill({...asset,sourceBuffer}, expected,result);
      }, display:show, fail:()=>show({state:'error'})});
  };
  return request.clear;
}
