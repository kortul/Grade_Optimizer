const ANALYSIS_VARIANT_PREFIX = 'analysis_h_variant_';
const VARIANT_AXIS_NAMES = Object.freeze({
  H2: 'X_H2_Axis',
  H3: 'X_H3_Axis',
  H4: 'X_H4_Axis',
  H5: 'X_H5_Axis',
  H6: 'X_H6_Axis'
});
const ANALYSIS_SURFACE_COLOR = 0xdff8ff;
const ANALYSIS_SURFACE_EMISSIVE = 0x55d8ff;

function formatMeters(value) {
  const number = Number(value);
  return Number.isFinite(number)
    ? number.toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + ' м'
    : '—';
}
function formatDegrees(value) {
  const number = Number(value);
  return Number.isFinite(number)
    ? number.toLocaleString('ru-RU', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '°'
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
    return getVariantAssets().find(asset => String(asset.id) === String(id)) || null;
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

  function buildVariantCurveAnalysis(asset) {
    disposeAnalysisOverlay();
    activeCurveResults = new Map();
    if (!asset?.root) return activeCurveResults;
    const axisObjects = new Map();
    let sharedH45AxisObject = null;
    asset.root.traverse(object => {
      if (!object?.geometry?.attributes?.position) return;
      const name = String(object.name || '').trim();
      for (const [slopeName, axisName] of Object.entries(VARIANT_AXIS_NAMES)) {
        if (name === axisName) axisObjects.set(slopeName, object);
      }
      if (name === 'X_H45_Common_Axis') sharedH45AxisObject = object;
      if (/^X_(?:H[2-6]_Axis|H45_Common_Axis|Access_H[2-6])$/i.test(name)) {
        if (!originalAxisVisibility.has(object)) originalAxisVisibility.set(object, object.visible);
        object.visible = false;
      }
    });

    analysisOverlayGroup = new THREE.Group();
    analysisOverlayGroup.name = 'MoundAnalysis_Variant1_CurveAnalysis';
    analysisOverlayGroup.userData.isMoundAnalysisOverlay = true;
    scene.add(analysisOverlayGroup);

    const axisRows = [];
    for (const [slopeName, axisName] of Object.entries(VARIANT_AXIS_NAMES)) {
      const axisObject = axisObjects.get(slopeName);
      if (!axisObject) continue;
      let points = axisPointsInWorld(axisObject, asset.root);
      let sourceAxis = axisName;
      if ((slopeName === 'H4' || slopeName === 'H5') && sharedH45AxisObject) {
        const sharedPoints = axisPointsInWorld(sharedH45AxisObject, asset.root);
        points = joinAxisPaths(points, sharedPoints);
        sourceAxis = axisName + ' + X_H45_Common_Axis';
      }
      if (points.length < 2) continue;
      const result = analyzeCenterline?.({ id: slopeName.toLowerCase(), name: slopeName, points });
      if (!result || !Array.isArray(result.sections) || !result.sections.length) continue;
      result.sourceAxis = sourceAxis;
      result.points = points;
      activeCurveResults.set(slopeName, result);
      axisRows.push({ name: slopeName, points, result });
    }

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
      summary.textContent = 'Модель варианта 1 не загружена.';
      return;
    }
    asset.root.updateWorldMatrix(true, true);
    const bounds = new THREE.Box3().setFromObject(asset.root);
    const size = bounds.getSize(new THREE.Vector3());
    let meshCount = 0, vertexCount = 0;
    asset.root.traverse(object => {
      if (!object.isMesh || !object.geometry?.attributes?.position) return;
      meshCount++;
      vertexCount += object.geometry.attributes.position.count;
    });
    summary.textContent =
      'Геометрия варианта 1: ' +
      formatMeters(size.x) + ' × ' + formatMeters(size.y) + ' × ' + formatMeters(size.z) +
      ' · ' + meshCount + ' mesh · ' + vertexCount.toLocaleString('ru-RU') + ' вершин.';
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
      const angleCell = document.createElement('td');
      const lengthCell = document.createElement('td');
      if (curve && Number.isFinite(Number(curve.averageSlopeAngleDegrees))) {
        angleCell.textContent = formatDegrees(curve.averageSlopeAngleDegrees);
        lengthCell.textContent = formatMeters(curve.totalLengthMeters);
        angleCell.title = 'Пересчитано из ' + curve.sourceAxis + ' по интервалам 20 м';
      } else if (name === 'H1') {
        angleCell.textContent = 'Нет оси в FBX';
        lengthCell.textContent = '—';
      } else {
        angleCell.textContent = 'Нет кривой';
        lengthCell.textContent = '—';
      }
      row.append(nameCell, angleCell, lengthCell);
      slopeRows.append(row);
    }
  }

  function syncSelectionUI() {
    for (const button of variantButtons) {
      const value = button.dataset.moundVariant;
      const active = value === String(getVariantNumber(getVariantAsset(selectedVariantId)));
      button.classList.toggle('active', !!active);
      button.setAttribute('aria-pressed', String(!!active));
      const asset = getVariantAsset(ANALYSIS_VARIANT_PREFIX + value);
      button.disabled = !asset;
      const status = button.querySelector('[data-variant-status]');
      if (status) status.textContent = asset ? 'Модель загружена' : 'Ожидает FBX';
    }
    if (opacityInput) {
      opacityInput.disabled = !selectedVariantId;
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
    const id = ANALYSIS_VARIANT_PREFIX + String(value);
    const asset = getVariantAsset(id);
    if (!asset) return false;
    selectedVariantId = id;
    selectedOpacity = 1;
    updateVariantVisibility();
    applyAnalysisMaterial(asset);
    buildVariantCurveAnalysis(asset);
    syncSelectionUI();
    if (note) note.textContent = 'Вариант ' + value + ' показан отдельно. Углы пересчитаны по его FBX-осям с шагом 20 м.';
    focusSelection();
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

      if (note) note.textContent = 'Загрузка геометрии варианта 1…';
      const enabled = await setAnalysisMode?.(true);
      if (!isOpen) return false;
      if (enabled === false || !selectVariant(1)) {
        throw new Error('Вариант 1 не удалось загрузить из scene.json. Проверь опубликованный FBX.');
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
    if (asset) setVariantOpacity(asset, selectedOpacity);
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
