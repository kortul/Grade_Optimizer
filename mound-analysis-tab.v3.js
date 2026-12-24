import { readAnalysisLines } from './analysis-fbx-lines.v1.js';
const ANALYSIS_VARIANT_PREFIX = 'analysis_h_variant_';
const versions = [
  { id: 'slopes_stage1', label: 'Исходный' },
  { id: ANALYSIS_VARIANT_PREFIX + '1', label: 'X' },
  { id: ANALYSIS_VARIANT_PREFIX + '2', label: 'AA' }
];
const ANALYSIS_SURFACE_COLOR = 0xdff8ff;
const ANALYSIS_SURFACE_EMISSIVE = 0x55d8ff;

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
          clone = source.clone();
          clone.userData = { ...(clone.userData || {}) };
          clone.userData.moundAnalysisBaseOpacity = Number.isFinite(Number(source.opacity)) ? Number(source.opacity) : 1;
          clone.userData.moundAnalysisBaseTransparent = !!source.transparent;
          clone.userData.moundAnalysisBaseDepthWrite = source.depthWrite !== false;
          if (clone.color?.setHex) clone.color.setHex(ANALYSIS_SURFACE_COLOR);
          if (clone.emissive?.setHex) {
            clone.emissive.setHex(ANALYSIS_SURFACE_EMISSIVE);
            clone.emissiveIntensity = Math.max(Number(clone.emissiveIntensity) || 0, 0.22);
          }
          if ('roughness' in clone) clone.roughness = Math.min(Number(clone.roughness) || 0.7, 0.72);
          if ('metalness' in clone) clone.metalness = Math.min(Number(clone.metalness) || 0, 0.08);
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
    if (!analysisOverlayGroup) return;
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
      if (!name.startsWith(version.label + '_')) return;
      if (!/^(X|AA)_(H[2-6]_Axis|H45_Common_Axis|Access_H[2-6])$/.test(name)) return;
      axes.set(name, object);
      if (!originalAxisVisibility.has(object)) originalAxisVisibility.set(object, object.visible);
      object.visible = false;
    });
    for (let i = 1; i <= 6; i++) {
      const name = 'H' + i;
      const id = name.toLowerCase();
      let sourceAxis = version.label + '_' + name + '_Axis';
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
          const common = version.label + '_H45_Common_Axis';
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

  function buildVariantCurveAnalysis(asset) {
    disposeAnalysisOverlay();
    activeCurveResults = comparisons.get(asset.id) || new Map();
    analysisOverlayGroup = new THREE.Group();
    analysisOverlayGroup.name = 'MoundAnalysis_' + asset.id;
    analysisOverlayGroup.userData.isMoundAnalysisOverlay = true;
    scene.add(analysisOverlayGroup);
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
        createCurveLabel(
          formatDegrees(section.angleDegrees),
          'mound-analysis-axis-angle',
          section.labelPosition
        );
      }
    }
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
    for (let number = 1; number <= 6; number++) {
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
        cell.title = entry ? entry.sourceAxis + ' · ' + formatMeters(entry.totalLengthMeters) : 'Нет оси';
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
      button.disabled = !asset || !comparisons.get(asset.id)?.size;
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
    const firstSelection = !selectedVariantId;
    selectedVariantId = id;
    selectedOpacity = 1;
    updateVariantVisibility();
    if (id !== versions[0].id) applyAnalysisMaterial(asset);
    buildVariantCurveAnalysis(asset);
    syncSelectionUI();
    if (note) note.textContent = 'Длина указана для выбранной версии. Прочерк означает отсутствие оси.';
    if (firstSelection) focusSelection();
    return true;
  }

  async function open() {
    if (isOpen) return true;

    // Show immediate feedback before any scene switch or FBX request. Previously the
    // panel appeared only after these awaited operations, making a slow preparation
    // look exactly like a dead toolbar button.
    isOpen = true;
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
        if (!isOpen) return false;
      }
      if (getSceneLayer?.() === 'original') {
        if (note) note.textContent = 'Переключение на очередь 1…';
        await setSceneLayer?.('queue1');
        if (!isOpen) return false;
      }
      if (isOptimizerOpen?.()) {
        if (note) note.textContent = 'Закрытие оптимизатора…';
        await closeOptimizer?.();
        if (!isOpen) return false;
      }

      const app = document.getElementById('app');
      if (app?.classList.contains('editor-open')) document.getElementById('closeEditor')?.click();
      const layersPanel = document.getElementById('slopeLayersPanel');
      if (layersPanel) layersPanel.hidden = true;
      document.getElementById('slopeLayersToggle')?.setAttribute('aria-expanded', 'false');
      document.getElementById('weatherPanel')?.setAttribute('hidden', '');
      document.getElementById('weatherToggle')?.setAttribute('aria-expanded', 'false');

      if (note) note.textContent = 'Загрузка геометрии…';
      const enabled = await setAnalysisMode?.(true);
      if (!isOpen) return false;
      comparisons.clear();
      for (const version of versions) {
        const results = await measure(version);
        if (!isOpen) return false;
        comparisons.set(version.id, results);
      }
      if (enabled === false || !comparisons.get(versions[1].id).size || !selectVariant(1)) {
        throw new Error('Нет доступных осей X в FBX.');
      }
      return true;
    } catch (error) {
      // Keep the panel open so the user can actually read the reason for failure.
      selectedVariantId = null;
      try {
        await Promise.resolve(setAnalysisMode?.(false));
      } catch (resetError) {
        console.warn('[Mound Analysis] Could not reset Analysis mode after an error:', resetError);
      }
      if (previousSceneLayer && getSceneLayer?.() !== previousSceneLayer) {
        const layerToRestore = previousSceneLayer;
        previousSceneLayer = null;
        await Promise.resolve(setSceneLayer?.(layerToRestore)).catch(restoreError => {
          console.warn('[Mound Analysis] Could not restore the previous scene layer:', restoreError);
        });
      }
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
      if (note) note.textContent = 'Не удалось открыть анализ: ' + (error?.message || String(error));
      syncSelectionUI();
      return false;
    }
  }
  function close() {
    if (!isOpen) return false;
    isOpen = false;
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
      if (!button.disabled) selectVariant(button.dataset.moundVariant);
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
