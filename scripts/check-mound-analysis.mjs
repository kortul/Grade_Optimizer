import assert from 'node:assert/strict';

// Exercise the tab without a browser or GPU. Keep measurement, startup,
// selection and table rendering intact. Skip only the Three.js overlay.
export async function checkMoundAnalysis(source, html) {
  const element = () => ({
    classList: { add() {}, toggle() {} },
    addEventListener(type, handler) { this[type] = handler; },
    setAttribute() {}, querySelector() {}, replaceChildren() {}, append() {}
  });
  const buttons = [1, 2].map(number => {
    assert.match(html, new RegExp('data-mound-variant="' + number + '"[^>]*>Вариант ' + number + '</button>'));
    return { ...element(), dataset: { moundVariant: String(number) } };
  });
  const document = {
    addEventListener() {}, createElement: element, querySelectorAll: () => buttons,
    getElementById: id => ['moundAnalysisPanel', 'moundAnalysisToggle', 'moundAnalysisSlopeRows'].includes(id) ? element() : null
  };
  const body = source.slice(source.indexOf('const ANALYSIS_VARIANT_PREFIX'))
    .replace('export function createMoundAnalysisTab', 'function createMoundAnalysisTab')
    .replace(/function buildVariantCurveAnalysis\(asset\) \{[\s\S]*?\n  \}/,
      'function buildVariantCurveAnalysis(asset) { activeCurveResults = comparisons.get(asset.id); }');
  const createTab = Function('document', body + '\nreturn createMoundAnalysisTab;')(document);
  class Vector3 {
    fromBufferAttribute(position, i) {
      [this.x, this.y, this.z] = position.points[i];
      return this;
    }
    applyMatrix4() { return this; }
  }
  const runs = [1, 2, 3, 4, 5];
  const assets = ['AA', 'AB'].map((tag, index) => {
    const axis = (key, points) => ({
      name: tag + '_' + key + '_Axis', updateWorldMatrix() {},
      geometry: { attributes: { position: { points, count: points.length } } }
    });
    const axes = runs.map(i => axis('H' + i, [[i, index, 0], [0, index, 0]]));
    // Reversed common approach with one coincident endpoint.
    axes.push(axis('H45_Common', [[0, index, 2], [0, index, 0]]));
    return {
      id: 'analysis_h_variant_' + (index + 1), sourcePath: 'analysis_' + tag.toLowerCase() + '.glb',
      root: { userData: {}, updateWorldMatrix() {}, traverse: visit => axes.forEach(visit) }
    };
  });
  const calls = [];
  const tab = createTab({
    THREE: { Vector3 }, getAssets: () => assets,
    camera: { position: { clone() {} } }, controls: { target: { clone() {} } },
    analyzeCenterline(curve) { calls.push(curve); return { sections: [{}] }; },
    async setAnalysisMode(enabled, prepare) {
      if (enabled) for (const asset of assets) await prepare(asset.id);
      return enabled;
    }
  });
  assert.equal(await tab.open(), true, 'Both Mound H variants should load');
  assert.equal(calls.length, 10);
  for (const index of [0, 1]) {
    assert.equal(buttons[index].textContent, 'Вариант ' + (index + 1));
    assert.equal(buttons[index].disabled, false);
    for (const i of runs) {
      const points = [[i, index, 0], [0, index, 0]];
      if (i >= 4) points.push([0, index, 2]);
      assert.deepEqual(calls[index * 5 + i - 1], { id: 'h' + i, name: 'H' + i, points });
    }
  }
  function checkSelection(index, tag) {
    assert.equal(tab.getSelectedVariantId(), assets[index].id);
    assert.deepEqual(assets.map(a => a.root.visible), [index === 0, index === 1]);
    assert.deepEqual(tab.getCurveResults().map(r => r.sourceAxis),
      runs.map(i => tag + '_H' + i + '_Axis' + (i >= 4 ? ' + ' + tag + '_H45_Common_Axis' : '')));
  }
  checkSelection(0, 'AA');
  buttons[1].click();
  checkSelection(1, 'AB');
  buttons[0].click();
  checkSelection(0, 'AA');
}
