import { materialColor, normalWorld, vec3 } from 'three/tsl';
import { readAnalysisLines } from './analysis-fbx-lines.v1.js';
// Only presentation materials use this palette. Both designs use the same
// terrace colors so that an option change does not imply a change of grade.
export function analysisSurfaceColor(name) {
  const match = /^(AA|AB)_(.+)$/i.exec(name || '');
  if (!match) return null;
  const [, option, part] = match;
  if (/^Summit_H[1-6]_.*_Color$/i.test(part)) return option.toUpperCase() === 'AA' ? 0x168bd9 : 0x00b4ba;
  if (/^Horizontal_Terraces_Color$/i.test(part)) return 0xb4572d;
  if (/^Level_Benches$/i.test(part)) return 0xc6ed75;
  if (/^Clear_Unload_.*_Color$/i.test(part)) return 0x18aa65;
  return null;
}

const ANALYSIS_VARIANT_PREFIX = 'analysis_h_variant_';
// Earthwork numbers are tied to the measured snapshots. A later FBX must not inherit them.
const studies = {
  AA: {
    title: 'Вариант 1 · Меньше отсыпки',
    overview: 'В сравнении с вариантом 2 объём насыпи на чувствительном рельефе меньше на 35 063 м³. Спуск H1 положе, но на H4 и H5 максимальный угол достигает 26,01°.',
    platform: '2 313,5 м²', fill: '872 321 м³', cut: '289 м³', total: '872 610 м³',
    sensitive: '51 862 м³', maxCut: '2,22 м', bank: '37,01°', clearance: '1,76 м',
    peaks: ['13,47°','20,47°','24,80°','26,01°','26,01°'],
    note: 'На 0,53 м² откос превышает 37°. До границы участка меньше желательных 5 м.'
  },
  AB: {
    title: 'Вариант 2 · Более пологие H2–H5',
    overview: 'Вершина смещена на 30,4 м относительно варианта 1. На H3 максимальный угол снизился с 24,80° до 18,82°. На H1 он вырос с 13,47° до 21,55°.',
    platform: '2 247,9 м²', fill: '881 940 м³', cut: '3 259 м³', total: '885 199 м³',
    sensitive: '86 925 м³', maxCut: '4,86 м', bank: '36,78°', clearance: '1,37 м',
    peaks: ['21,55°','18,50°','18,82°','20,83°','20,83°'],
    note: 'На чувствительном рельефе требуется на 35 063 м³ больше отсыпки, чем в варианте 1. Глубина выемки близка к пределу 5 м. До границы участка меньше желательных 5 м.'
  }
};
const versions = [
  { id: 'slopes_stage1', label: 'Этап 1' },
  { id: ANALYSIS_VARIANT_PREFIX + '1', tag: 'AA', label: 'Вариант 1' },
  { id: ANALYSIS_VARIANT_PREFIX + '2', tag: 'AB', label: 'Вариант 2' }
];

function formatMeters(value) {
  const number = Number(value);
  return Number.isFinite(number)
    ? number.toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + ' м'
    : '—';
}
function formatDegrees(value, digits = 1) {
  const number = Number(value);
  return Number.isFinite(number)
    ? number.toLocaleString('ru-RU', { minimumFractionDigits: digits, maximumFractionDigits: digits }) + '°'
    : '—';
}
function getVariantNumber(asset) {
  const match = new RegExp('^' + ANALYSIS_VARIANT_PREFIX + '(\\d+)$', 'i').exec(String(asset?.id || ''));
  return match ? Number(match[1]) : null;
}

export function createMoundAnalysisTab({
  THREE,
  analysisMask,
  setAngleLabels,
  CSS2DObject,
  scene,
  camera,
  controls,
  getAssets,
  syncVisibility,
  focusSceneObject,
  analyzeCenterline,
  getOriginalCurves,
  hasAvailableVariants=()=>false,
  setAnalysisMode,
  setSceneMode,
  getSceneMode,
  setSceneLayer,
  getSceneLayer,
  isOptimizerOpen,
  closeOptimizer
}) {
  const panel = document.getElementById('moundAnalysisPanel');
  const toggle = document.getElementById('moundAnalysisToggle');
  const closeButton = document.getElementById('moundAnalysisClose');
  const variantButtons = [...document.querySelectorAll('[data-mound-variant]')];
  const opacityInput = document.getElementById('moundAnalysisOpacity');
  const opacityValue = document.getElementById('moundAnalysisOpacityValue');
  const summary = document.getElementById('moundAnalysisGeometrySummary');
  const slopeRows = document.getElementById('moundAnalysisSlopeRows');
  const focusButton = document.getElementById('moundAnalysisFocus');
  const note = document.getElementById('moundAnalysisNote');

  if (!panel || !toggle || !slopeRows) {
    console.warn('[Mound Analysis] UI elements are missing; analysis tab was not initialized.');
    return { open: async () => false, close: () => false, refresh: () => {}, getSelectedVariantId: () => null };
  }

  let selectedVariantId = null;
  let previousCameraPose = null;
  let previousSceneLayer = null;
  let isOpen = false;
  let generation = 0;
  let loading = false;
  let requested = 1;
  let userSelected = false;
  let selectedOpacity = 1;
  let analysisOverlayGroup = null;
  let activeCurveResults = new Map();
  let originalMaterialsByMesh = new WeakMap();
  let analysisMaterials = [];
  let originalAxisVisibility = new Map();

  function getVariantAssets() {
    return (getAssets() || []).filter(asset => getVariantNumber(asset) !== null);
  }
  function getVariantAsset(id) {
    return getAssets().find(asset => String(asset.id) === String(id)) || null;
  }

  function applyAnalysisMaterial(asset) {
    if (!asset?.root) return;
    const materialClones = new Map();
    asset.root.traverse(object => {
      if (!object.isMesh || !object.material || originalMaterialsByMesh.has(object)) return;
      originalMaterialsByMesh.set(object, object.material);
      const sourceMaterials = Array.isArray(object.material) ? object.material : [object.material];
      const clones = sourceMaterials.map(source => {
        if (!source) return source;
        let clone = materialClones.get(source);
        if (!clone) {
          // Leave unrelated Maya materials at their authored color.
          // A bounded directional term shows relief without clipping bright faces.
          clone = new THREE.MeshBasicNodeMaterial({
            name: source.name, color: source.color, side: source.side,
            polygonOffset: source.polygonOffset, polygonOffsetFactor: source.polygonOffsetFactor,
            polygonOffsetUnits: source.polygonOffsetUnits, fog: false, toneMapped: false
          });
          const accent = analysisSurfaceColor(source.name);
          if (accent !== null) clone.color.setHex(accent);
          const light = normalWorld.dot(vec3(-0.48, 0.8, 0.36)).max(0).mul(0.64).add(0.36);
          clone.colorNode = materialColor.rgb.mul(light);
          clone.mrtNode = analysisMask;
          clone.userData = { ...(clone.userData || {}) };
          clone.userData.moundAnalysisBaseOpacity = Number.isFinite(Number(source.opacity)) ? Number(source.opacity) : 1;
          clone.userData.moundAnalysisBaseTransparent = !!source.transparent;
          clone.userData.moundAnalysisBaseDepthWrite = source.depthWrite !== false;
          materialClones.set(source, clone);
          analysisMaterials.push(clone);
        }
        return clone;
      });
      object.material = Array.isArray(object.material) ? clones : clones[0];
    });
    setVariantOpacity(asset, selectedOpacity);
  }
  function setVariantOpacity(asset, opacity) {
    if (!asset?.root) return;
    asset.root.traverse(object => {
      if (!object.isMesh || !object.material) return;
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      for (const material of materials) {
        if (!material?.userData || !Object.prototype.hasOwnProperty.call(material.userData, 'moundAnalysisBaseOpacity')) continue;
        const baseOpacity = Number(material.userData.moundAnalysisBaseOpacity ?? 1);
        material.opacity = baseOpacity * opacity;
        material.transparent = !!material.userData.moundAnalysisBaseTransparent || opacity < 0.999;
        material.depthWrite = opacity < 0.999 ? false : material.userData.moundAnalysisBaseDepthWrite !== false;
        material.needsUpdate = true;
      }
    });
  }
  function restoreAnalysisMaterials() {
    for (const asset of getVariantAssets()) {
      if (!asset?.root) continue;
      asset.root.traverse(object => {
        if (!object.isMesh || !originalMaterialsByMesh.has(object)) return;
        object.material = originalMaterialsByMesh.get(object);
        originalMaterialsByMesh.delete(object);
      });
    }
    for (const material of analysisMaterials) material?.dispose?.();
    analysisMaterials = [];
    originalMaterialsByMesh = new WeakMap();
  }

  function disposeAnalysisOverlay() {
    const box = document.getElementById('moundStudy');
    if (box) { box.hidden = true; box.replaceChildren(); delete box.dataset.option; }
    if (!analysisOverlayGroup) return;
    // Detach reusable glyphs before disposing the per-variant geometry.
    setAngleLabels(null, []);
    analysisOverlayGroup.traverse(object => {
      if (object.geometry) object.geometry.dispose();
      if (object.material) {
        const materials = Array.isArray(object.material) ? object.material : [object.material];
        materials.forEach(material => material?.dispose?.());
      }
      if (object.isCSS2DObject && object.element?.parentNode) object.element.parentNode.removeChild(object.element);
    });
    analysisOverlayGroup.parent?.remove(analysisOverlayGroup);
    analysisOverlayGroup = null;
    activeCurveResults = new Map();
  }

  function axisPointsInWorld(axisObject, root) {
    const geometry = axisObject?.geometry;
    const position = geometry?.attributes?.position;
    if (!position || position.count < 2) return [];
    root.updateWorldMatrix(true, true);
    axisObject.updateWorldMatrix(true, false);
    const result = [];
    const indices = geometry.index;
    const count = indices?.count || position.count;
    for (let i = 0; i < count; i++) {
      const index = indices ? indices.getX(i) : i;
      const point = new THREE.Vector3().fromBufferAttribute(position, index).applyMatrix4(axisObject.matrixWorld);
      if (![point.x, point.y, point.z].every(Number.isFinite)) continue;
      const tuple = [point.x, point.y, point.z];
      const previous = result[result.length - 1];
      if (!previous || Math.hypot(tuple[0] - previous[0], tuple[1] - previous[1], tuple[2] - previous[2]) > 1e-5) {
        result.push(tuple);
      }
    }
    return result;
  }

  function reversePath(points) {
    return points.slice().reverse().map(point => point.slice());
  }
  function joinAxisPaths(first, second) {
    if (!first?.length) return second || [];
    if (!second?.length) return first || [];
    const candidates = [
      { distance: distance3(first[first.length - 1], second[0]), points: first.concat(second.slice(1)) },
      { distance: distance3(first[first.length - 1], second[second.length - 1]), points: first.concat(reversePath(second).slice(1)) },
      { distance: distance3(first[0], second[0]), points: reversePath(first).concat(second.slice(1)) },
      { distance: distance3(first[0], second[second.length - 1]), points: second.concat(first.slice(1)) }
    ];
    candidates.sort((a, b) => a.distance - b.distance);
    return candidates[0].points;
  }
  function distance3(a, b) {
    return Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  }

  function createCurveLabel(text, className, position) {
    if (!CSS2DObject) return;
    const element = document.createElement('div');
    element.className = className;
    element.textContent = text;
    const label = new CSS2DObject(element);
    label.position.set(position[0], position[1] + 1.25, position[2]);
    analysisOverlayGroup.add(label);
  }

  const comparisons = new Map();
  async function measure(version) {
    const results = new Map();
    const asset = getVariantAsset(version.id);
    if (!asset?.root) return results;
    const original = version === versions[0];
    const axes = new Map();
    const lines = !original && /\.fbx$/i.test(asset.sourcePath)
      ? await readAnalysisLines(asset.sourceBuffer) : new Map();
    asset.root.updateWorldMatrix(true, true);
    const pointsFor = name => {
      const object = axes.get(name);
      const points = object && lines.get(object.ID);
      if (!points) return axisPointsInWorld(object, asset.root);
      return points.map(p => new THREE.Vector3(...p).applyMatrix4(object.matrixWorld).toArray());
    };
    if (!original) asset.root.traverse(object => {
      const name = String(object.name || '').trim();
      if (!name.startsWith(version.tag + '_')) return;
      if (!/^(AA|AB)_(H[1-5]_Axis|H45_Common_Axis|Access_H(?:[1-5]|45)|Summit_Plateau)$/.test(name)) return;
      axes.set(name, object);
      if (!originalAxisVisibility.has(object)) originalAxisVisibility.set(object, object.visible);
      object.visible = false;
    });
    for (let i = 1; i <= 5; i++) {
      const name = 'H' + i;
      const id = name.toLowerCase();
      let sourceAxis = version.tag + '_' + name + '_Axis';
      let points;
      if (original) {
        const curve = getOriginalCurves().find(c => c.id === id && c.queue === 'shared');
        if (!curve) continue;
        points = curve.points;
        sourceAxis = curve.name;
      } else {
        points = pointsFor(sourceAxis);
        if (points.length < 2) continue;
        if (i === 4 || i === 5) {
          const common = version.tag + '_H45_Common_Axis';
          const shared = pointsFor(common);
          if (shared.length < 2) continue;
          points = joinAxisPaths(points, shared);
          sourceAxis += ' + ' + common;
        }
      }
      const result = analyzeCenterline({ id, name, points });
      if (result?.sections?.length) results.set(name, { ...result, points, sourceAxis });
    }
    return results;
  }

  function showStudy(asset) {
    const box = document.getElementById('moundStudy');
    if (!box) return;
    box.replaceChildren();
    box.hidden = true;
    const { tag, label } = versions.find(v => v.id === asset.id) || {};
    if (!isOpen || !studies[tag]) return;
    const current = String(asset.sourcePath).split('/').pop() === 'analysis_' + tag.toLowerCase() + '.glb';
    const study = current ? studies[tag] : null;
    box.hidden = false;
    box.dataset.option = tag;
    const details = document.createElement('details');
    details.open = true;
    box.append(details);
    function add(parent, type, value) {
      const el = document.createElement(type);
      el.textContent = value;
      parent.append(el);
      return el;
    }
    add(details, 'summary', study?.title || label + ' · Обновлённая модель');
    if (study) {
      add(details, 'p', study.overview);
      const grid = document.createElement('dl');
      details.append(grid);
      for (const [key,value] of [
        ['Площадь вершины',study.platform],['Насыпь',study.fill],['Выемка',study.cut],
        ['Земляные работы',study.total],['Отсыпка на чувствительном рельефе',study.sensitive],
        ['Глубина выемки до',study.maxCut],['Макс. угол откоса',study.bank],
        ['Расчётный отступ от границы',study.clearance]
      ]) {
        add(grid, 'dt', key);
        add(grid, 'dd', value);
      }
      add(details, 'p', study.note);
      add(details, 'p', 'Пики на 20 м в плане · ' + study.peaks.map((v,i) => 'H' + (i+1) + ' ' + v).join(' · '));
      add(details, 'p', 'Предварительная оценка. 11 уровней террас. Объёмы рассчитаны с шагом 0,8 м. Чувствительные участки учтены без повторов.').className = 'study-method';
    } else {
      add(details, 'p', 'Модель обновлена. Углы рассчитаны по текущим осям. Объёмы земляных работ требуют повторного расчёта.');
    }

  }

  function buildVariantCurveAnalysis(asset) {
    disposeAnalysisOverlay();
    activeCurveResults = comparisons.get(asset.id) || new Map();
    analysisOverlayGroup = new THREE.Group();
    analysisOverlayGroup.name = 'MoundAnalysis_' + asset.id;
    analysisOverlayGroup.userData.isMoundAnalysisOverlay = true;
    scene.add(analysisOverlayGroup);
    const angles = [];
    const axisRows = Array.from(activeCurveResults, ([name, result]) => ({ name, points: result.points, result }));
    for (const row of axisRows) {
      const curveGeometry = new THREE.BufferGeometry().setFromPoints(
        row.points.map(point => new THREE.Vector3(point[0], point[1] + 0.55, point[2]))
      );
      const curveMaterial = new THREE.LineBasicMaterial({
        color: 0x48dcff, transparent: true, opacity: 0.98,
        depthTest: true, depthWrite: false, toneMapped: false
      });
      const line = new THREE.Line(curveGeometry, curveMaterial);
      line.name = 'MoundAnalysis_Centerline_' + row.name;
      line.frustumCulled = false;
      line.renderOrder = 1002;
      analysisOverlayGroup.add(line);
      createCurveLabel(row.name, 'mound-analysis-axis-name', row.result.namePosition || row.points[Math.floor(row.points.length / 2)]);
      for (const section of row.result.sections) {
        if (!Number.isFinite(Number(section.angleDegrees)) || !Array.isArray(section.labelPosition)) continue;
        const sectionLength = Number(section.endMeters) - Number(section.startMeters);
        if (sectionLength < 19.99) continue;
        const [x, y, z] = section.labelPosition.map(Number);
        if (![x, y, z].every(Number.isFinite)) continue;
        angles.push({
          x, y: y + 1.15, z, terrainClearance: true,
          text: Number(section.angleDegrees).toFixed(1) + '°',
          difficulty: section.difficulty
        });
      }
    }
    setAngleLabels(analysisOverlayGroup, angles);
    console.info('[Mound Analysis] Variant centerline analysis:', {
      assetId: asset.id,
      axes: [...activeCurveResults.keys()],
      results: [...activeCurveResults.values()].map(curve => ({
        name: curve.name,
        sourceAxis: curve.sourceAxis,
        lengthMeters: curve.totalLengthMeters,
        averageSlopeAngleDegrees: curve.averageSlopeAngleDegrees,
        sectionCount: curve.sections.length
      }))
    });
    return activeCurveResults;
  }

  function restoreAxisVisibility() {
    for (const [object, visible] of originalAxisVisibility) {
      if (object) object.visible = visible;
    }
    originalAxisVisibility.clear();
  }

  function updateVariantVisibility() {
    const variants = getVariantAssets();
    for (const asset of variants) {
      const active = isOpen && selectedVariantId === asset.id;
      if (asset.root) {
        asset.root.userData.moundAnalysisPreviewSelected = active;
        asset.root.visible = active;
      }
    }
    syncVisibility?.();
  }

  function updateGeometrySummary() {
    if (!summary) return;
    const asset = getVariantAsset(selectedVariantId);
    if (!asset?.root) {
      summary.textContent = 'Подготовка сравнения…';
      return;
    }
    summary.textContent = versions.find(v => v.id === asset.id).label + ' · Показаны углы по участкам 20 м';
  }

  function renderSlopeRows() {
    slopeRows.replaceChildren();
    for (let number = 1; number <= 5; number++) {
      const name = 'H' + number;
      const curve = activeCurveResults.get(name);
      const row = document.createElement('tr');
      const nameCell = document.createElement('th');
      nameCell.scope = 'row';
      nameCell.textContent = name;
      row.append(nameCell);
      for (const version of versions) {
        const cell = document.createElement('td');
        const entry = comparisons.get(version.id)?.get(name);
        cell.textContent = entry ? formatDegrees(entry.averageSlopeAngleDegrees, 2) : '—';
        cell.title = entry ? entry.sourceAxis.replace(/(AA|AB)_/g, version.label + ' · ') + ' · ' + formatMeters(entry.totalLengthMeters) : 'Нет оси';
        cell.classList.toggle('selected', version.id === selectedVariantId);
        row.append(cell);
      }
      const length = document.createElement('td');
      length.textContent = curve ? formatMeters(curve.totalLengthMeters) : '—';
      row.append(length);
      slopeRows.append(row);
    }
  }

  function syncSelectionUI() {
    for (const button of variantButtons) {
      const value = button.dataset.moundVariant;
      const active = versions[value].id === selectedVariantId;
      button.classList.toggle('active', !!active);
      button.setAttribute('aria-pressed', String(!!active));
      const asset = getVariantAsset(versions[value].id);
      const ready = !!asset && !!comparisons.get(asset.id)?.size;
      button.disabled = !ready && !loading;
      button.setAttribute('aria-busy', String(loading && !ready));
      button.textContent = versions[value].label + (loading && !ready ? '…' : '');
      const status = button.querySelector('[data-variant-status]');
      if (status) status.textContent = button.disabled ? 'Нет осей' : 'Доступно';
    }
    if (opacityInput) {
      opacityInput.disabled = !selectedVariantId || selectedVariantId === versions[0].id;
      opacityInput.value = String(Math.round(selectedOpacity * 100));
    }
    if (opacityValue) opacityValue.textContent = Math.round(selectedOpacity * 100) + '%';
    if (focusButton) focusButton.disabled = !getVariantAsset(selectedVariantId);
    updateGeometrySummary();
    renderSlopeRows();
  }

  function focusSelection() {
    const asset = getVariantAsset(selectedVariantId);
    if (asset?.root) focusSceneObject?.(asset.root);
  }

  function selectVariant(value) {
    const id = versions[value].id;
    const asset = getVariantAsset(id);
    if (!asset) return false;
    selectedVariantId = id;
    selectedOpacity = 1;
    updateVariantVisibility();
    if (id !== versions[0].id) applyAnalysisMaterial(asset);
    buildVariantCurveAnalysis(asset);
    showStudy(asset);
    syncSelectionUI();
    if (note) note.textContent = 'Длина указана для выбранной версии. Прочерк означает отсутствие оси.';
    focusSelection();
    return true;
  }

  async function open() {
    if (isOpen) return true;

    // Show immediate feedback before any scene switch or FBX request. Previously the
    // panel appeared only after these awaited operations, making a slow preparation
    // look exactly like a dead toolbar button.
    const session = ++generation;
    const current = () => isOpen && session === generation;
    isOpen = true;
    loading = true;
    requested = 1;
    userSelected = false;
    previousSceneLayer = getSceneLayer?.() ?? null;
    previousCameraPose = {
      position: camera.position.clone(),
      target: controls.target.clone()
    };
    panel.hidden = false;
    toggle.classList.add('active');
    toggle.setAttribute('aria-expanded', 'true');
    selectedVariantId = null;
    selectedOpacity = 1;
    if (note) note.textContent = 'Подготовка режима анализа…';
    syncSelectionUI();

    try {
      if (getSceneMode?.() !== 'overview') {
        await setSceneMode?.('overview');
        if (!current()) return false;
      }
      if (getSceneLayer?.() === 'original') {
        if (note) note.textContent = 'Переключение на очередь 1…';
        await setSceneLayer?.('queue1');
        if (!current()) return false;
      }
      if (isOptimizerOpen?.()) {
        if (note) note.textContent = 'Закрытие оптимизатора…';
        await closeOptimizer?.();
        if (!current()) return false;
      }

      const app = document.getElementById('app');
      if (app?.classList.contains('editor-open')) document.getElementById('closeEditor')?.click();
      const layersPanel = document.getElementById('slopeLayersPanel');
      if (layersPanel) layersPanel.hidden = true;
      document.getElementById('slopeLayersToggle')?.setAttribute('aria-expanded', 'false');
      document.getElementById('weatherPanel')?.setAttribute('hidden', '');
      document.getElementById('weatherToggle')?.setAttribute('aria-expanded', 'false');

      if (note) note.textContent = 'Загрузка геометрии…';
      comparisons.clear();
      async function prepare(id) {
        const index = versions.findIndex(version => version.id === id);
        if (!current() || index < 0) return;
        const results = await measure(versions[index]);
        if (!current()) return;
        comparisons.set(id, results);
        if (results.size && requested === index) selectVariant(index);
        else syncSelectionUI();
        // Prefer Variant 1 on normal loads, but don't wait on a stalled download.
        if (index === 2 && results.size && !selectedVariantId && !userSelected) {
          setTimeout(() => {
            if (!current() || !loading || userSelected || selectedVariantId) return;
            requested = 2;
            selectVariant(2);
          }, 800);
        }
      }
      // A missing or outdated Stage 1 curve must not block either comparison.
      const baseline = prepare(versions[0].id).catch(error => console.warn('[Analysis] Stage 1', error));
      const enabled = await setAnalysisMode?.(true, prepare);
      await baseline;
      if (!current()) return false;
      loading = false;
      const available = [1, 2].filter(i => comparisons.get(versions[i].id)?.size);
      if (enabled === false || !available.length) {
        throw new Error('В моделях вариантов 1 и 2 нет доступных осей.');
      }
      if (!comparisons.get(versions[requested].id)?.size) selectVariant(available[0]);
      syncSelectionUI();
      if (note && available.length === 1) {
        const missing = versions[available[0] === 1 ? 2 : 1].label;
        note.textContent = missing + ' недоступен. Откройте анализ повторно для загрузки.';
      }
      return true;
    } catch (error) {
      if (!current()) return false;
      loading = false;
      // Keep the panel open so the user can actually read the reason for failure.
      selectedVariantId = null;
      disposeAnalysisOverlay();
      try {
        await Promise.resolve(setAnalysisMode?.(false));
      } catch (resetError) {
        console.warn('[Mound Analysis] Could not reset Analysis mode after an error:', resetError);
      }
      if (!current()) return false;
      if (previousSceneLayer && getSceneLayer?.() !== previousSceneLayer) {
        const layerToRestore = previousSceneLayer;
        previousSceneLayer = null;
        await Promise.resolve(setSceneLayer?.(layerToRestore)).catch(restoreError => {
          console.warn('[Mound Analysis] Could not restore the previous scene layer:', restoreError);
        });
      }
      if (!current()) return false;
      if (previousCameraPose) {
        camera.position.copy(previousCameraPose.position);
        controls.target.copy(previousCameraPose.target);
        camera.lookAt(controls.target);
        controls.update();
        camera.updateMatrixWorld(true);
        previousCameraPose = null;
      }
      panel.hidden = false;
      toggle.classList.add('active');
      toggle.setAttribute('aria-expanded', 'true');
      const message = 'Не удалось открыть анализ: ' + (error?.message || String(error));
      if (note) note.textContent = message;
      syncSelectionUI();
      if (summary) summary.textContent = message;
      return false;
    }
  }
  function close() {
    if (!isOpen) return false;
    isOpen = false;
    ++generation;
    loading = false;
    selectedVariantId = null;
    disposeAnalysisOverlay();
    comparisons.clear();
    restoreAxisVisibility();
    restoreAnalysisMaterials();
    setAnalysisMode?.(false);
    updateVariantVisibility();
    panel.hidden = true;
    toggle.classList.remove('active');
    toggle.setAttribute('aria-expanded', 'false');
    if (previousSceneLayer && getSceneLayer?.() !== previousSceneLayer) {
      const layerToRestore = previousSceneLayer;
      Promise.resolve(setSceneLayer?.(layerToRestore)).catch(error => {
        console.warn('[Mound Analysis] Could not restore the previous scene layer:', error);
      });
    }
    previousSceneLayer = null;
    if (previousCameraPose) {
      camera.position.copy(previousCameraPose.position);
      controls.target.copy(previousCameraPose.target);
      camera.lookAt(controls.target);
      controls.update();
      camera.updateMatrixWorld(true);
      previousCameraPose = null;
    }
    syncSelectionUI();
    if (note) note.textContent = 'Режим анализа закрыт. Обычная сцена восстановлена.';
    return true;
  }

  function refresh() {
    const variants = getVariantAssets();
    if (!isOpen) {
      for (const asset of variants) {
        if (asset.root) {
          asset.root.userData.moundAnalysisPreviewSelected = false;
          asset.root.visible = false;
        }
      }
    }
    syncSelectionUI();
    if (toggle) toggle.hidden = !(variants.length || hasAvailableVariants());
  }

  toggle.addEventListener('click', event => {
    event.preventDefault();
    if (isOpen) close();
    else void open();
  });
  closeButton?.addEventListener('click', close);
  focusButton?.addEventListener('click', focusSelection);
  for (const button of variantButtons) {
    button.addEventListener('click', () => {
      if (!isOpen || button.disabled) return;
      userSelected = true;
      requested = Number(button.dataset.moundVariant);
      const version = versions[requested];
      if (comparisons.get(version.id)?.size) selectVariant(requested);
      else if (note) note.textContent = 'Загружается ' + version.label + '…';
    });
  }
  opacityInput?.addEventListener('input', () => {
    selectedOpacity = Math.max(0.15, Math.min(1, Number(opacityInput.value) / 100));
    if (opacityValue) opacityValue.textContent = Math.round(selectedOpacity * 100) + '%';
    const asset = getVariantAsset(selectedVariantId);
    if (asset && asset.id !== versions[0].id) setVariantOpacity(asset, selectedOpacity);
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && isOpen) close();
  });

  if (opacityInput) opacityInput.value = '100';
  if (opacityValue) opacityValue.textContent = '100%';
  refresh();
  return {
    open,
    close,
    refresh,
    getSelectedVariantId: () => selectedVariantId,
    isOpen: () => isOpen,
    getCurveResults: () => [...activeCurveResults.values()]
  };
}
