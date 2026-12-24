const ANALYSIS_VARIANT_PREFIX = 'analysis_h_variant_';
const H6_MAX_GRADE_VARIANT_1 = 12.54405358032791;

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

function slopeNumber(curve) {
  const name = String(curve?.displayName || curve?.name || curve?.id || '').trim();
  const match = /^H([1-6])$/i.exec(name);
  if (match) return Number(match[1]);
  const idMatch = /^h([1-6])$/i.exec(String(curve?.id || '').trim());
  return idMatch ? Number(idMatch[1]) : null;
}

export function createMoundAnalysisTab({
  THREE,
  camera,
  controls,
  getAssets,
  getAnalysisData,
  syncVisibility,
  focusSceneObject,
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
  let selectedOpacity = Number(opacityInput?.value || 78) / 100;
  const materialCopies = new WeakMap();

  function getVariantAssets() {
    return (getAssets() || []).filter(asset => getVariantNumber(asset) !== null);
  }

  function getVariantAsset(id) {
    return getVariantAssets().find(asset => String(asset.id) === String(id)) || null;
  }

  function setVariantMaterialsOpacity(asset, opacity) {
    if (!asset?.root) return;
    let copies = materialCopies.get(asset.root);
    if (!copies) {
      copies = new Map();
      asset.root.traverse(object => {
        if (!object.isMesh || !object.material) return;
        const sourceMaterials = Array.isArray(object.material) ? object.material : [object.material];
        const clonedMaterials = sourceMaterials.map(source => {
          if (!source) return source;
          let clone = copies.get(source);
          if (!clone) {
            clone = source.clone();
            clone.userData = { ...(clone.userData || {}) };
            clone.userData.moundAnalysisBaseOpacity = Number.isFinite(Number(source.opacity)) ? Number(source.opacity) : 1;
            clone.userData.moundAnalysisBaseTransparent = !!source.transparent;
            clone.userData.moundAnalysisBaseDepthWrite = source.depthWrite !== false;
            copies.set(source, clone);
          }
          return clone;
        });
        object.material = Array.isArray(object.material) ? clonedMaterials : clonedMaterials[0];
      });
      materialCopies.set(asset.root, copies);
    }
    for (const material of copies.values()) {
      const baseOpacity = Number(material.userData.moundAnalysisBaseOpacity ?? 1);
      const baseTransparent = !!material.userData.moundAnalysisBaseTransparent;
      const baseDepthWrite = material.userData.moundAnalysisBaseDepthWrite !== false;
      material.opacity = baseOpacity * opacity;
      material.transparent = baseTransparent || opacity < 0.999;
      material.depthWrite = opacity < 0.999 ? false : baseDepthWrite;
      material.needsUpdate = true;
    }
  }

  function updateVariantVisibility() {
    const variants = getVariantAssets();
    for (const asset of variants) {
      const active = isOpen && selectedVariantId === asset.id;
      if (asset.root) {
        asset.root.userData.moundAnalysisPreviewSelected = active;
        asset.root.visible = active;
      }
      if (active) setVariantMaterialsOpacity(asset, selectedOpacity);
    }
    syncVisibility?.();
  }

  function focusCurrentMound() {
    const curves = getAnalysisData()?.curves;
    const bounds = new THREE.Box3();
    const point = new THREE.Vector3();
    let count = 0;
    for (const curve of Array.isArray(curves) ? curves : []) {
      if (!/^H[1-6]$/i.test(String(curve?.name || curve?.displayName || curve?.id || ''))) continue;
      for (const section of curve.sections || []) {
        const points = section?.points;
        if (!Array.isArray(points) || !points.length) continue;
        const stride = Math.max(1, Math.ceil(points.length / 16));
        for (let index = 0; index < points.length; index += stride) {
          const value = points[index];
          if (!Array.isArray(value) || value.length < 3) continue;
          const x = Number(value[0]), y = Number(value[1]), z = Number(value[2]);
          if (![x, y, z].every(Number.isFinite)) continue;
          bounds.expandByPoint(point.set(x, y, z));
          count++;
        }
        const last = points[points.length - 1];
        if (Array.isArray(last) && last.length >= 3 && last.slice(0, 3).every(value => Number.isFinite(Number(value)))) {
          bounds.expandByPoint(point.set(Number(last[0]), Number(last[1]), Number(last[2])));
          count++;
        }
      }
    }
    if (count && !bounds.isEmpty()) {
      const center = bounds.getCenter(new THREE.Vector3());
      const size = bounds.getSize(new THREE.Vector3());
      const radius = Math.max(size.length() * 0.5, 6);
      const direction = new THREE.Vector3(1, 0.7, 1).normalize();
      const distance = radius / Math.max(0.1, Math.sin(THREE.MathUtils.degToRad(camera.fov * 0.5))) * 1.28;
      camera.position.copy(center).addScaledVector(direction, distance);
      camera.near = 0.5;
      camera.far = Math.max(camera.far || 0, 20000, distance + radius * 20);
      camera.updateProjectionMatrix();
      controls.target.copy(center);
      camera.lookAt(center);
      controls.update();
      camera.updateMatrixWorld(true);
      return true;
    }
    return false;
  }

  function focusSelection() {
    if (selectedVariantId) {
      const asset = getVariantAsset(selectedVariantId);
      if (asset?.root) {
        focusSceneObject?.(asset.root);
        return;
      }
    }
    if (!focusCurrentMound()) {
      const fallback = getVariantAssets()[0];
      if (fallback?.root) focusSceneObject?.(fallback.root);
    }
  }

  function updateGeometrySummary() {
    if (!summary) return;
    if (!selectedVariantId) {
      summary.textContent = 'Текущая опубликованная сцена. Альтернативная геометрия скрыта.';
      return;
    }
    const asset = getVariantAsset(selectedVariantId);
    if (!asset?.root) {
      summary.textContent = 'Модель выбранного варианта ещё не загружена.';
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
      'Геометрия варианта ' + getVariantNumber(asset) + ': ' +
      formatMeters(size.x) + ' × ' + formatMeters(size.y) + ' × ' + formatMeters(size.z) +
      ' · ' + meshCount + ' mesh · ' + vertexCount.toLocaleString('ru-RU') + ' вершин.';
  }

  function renderSlopeRows() {
    const curves = getAnalysisData()?.curves;
    const byNumber = new Map();
    for (const curve of Array.isArray(curves) ? curves : []) {
      const number = slopeNumber(curve);
      if (number) byNumber.set(number, curve);
    }
    slopeRows.replaceChildren();
    for (let number = 1; number <= 6; number++) {
      const curve = byNumber.get(number);
      const row = document.createElement('tr');
      const nameCell = document.createElement('th');
      nameCell.scope = 'row';
      nameCell.textContent = 'H' + number;
      const angleCell = document.createElement('td');
      const lengthCell = document.createElement('td');
      if (curve && Number.isFinite(Number(curve.averageSlopeAngleDegrees))) {
        angleCell.textContent = formatDegrees(curve.averageSlopeAngleDegrees);
        lengthCell.textContent = formatMeters(curve.totalLengthMeters);
        angleCell.title = 'Средний угол по рассчитанной центральной линии';
      } else if (number === 6 && selectedVariantId === ANALYSIS_VARIANT_PREFIX + '1') {
        angleCell.textContent = formatDegrees(H6_MAX_GRADE_VARIANT_1) + ' max';
        lengthCell.textContent = 'Нет расчёта';
        angleCell.title = 'Максимальный уклон из FBX-данных варианта 1; это не средний угол.';
      } else if (number === 6) {
        angleCell.textContent = 'Ось есть в варианте 1';
        lengthCell.textContent = 'Нет расчёта';
      } else {
        angleCell.textContent = 'Нет данных';
        lengthCell.textContent = '—';
      }
      row.append(nameCell, angleCell, lengthCell);
      slopeRows.append(row);
    }
  }

  function syncSelectionUI() {
    for (const button of variantButtons) {
      const value = button.dataset.moundVariant;
      const active = (value === 'current' && !selectedVariantId) ||
        (selectedVariantId && value === selectedVariantId.replace(ANALYSIS_VARIANT_PREFIX, ''));
      button.classList.toggle('active', !!active);
      button.setAttribute('aria-pressed', String(!!active));
      if (value !== 'current') {
        const asset = getVariantAsset(ANALYSIS_VARIANT_PREFIX + value);
        button.disabled = !asset;
        const status = button.querySelector('[data-variant-status]');
        if (status) status.textContent = asset ? 'Модель загружена' : 'Ожидает FBX';
      }
    }
    if (opacityInput) opacityInput.disabled = !selectedVariantId;
    if (focusButton) focusButton.disabled = false;
    updateGeometrySummary();
    renderSlopeRows();
  }

  function selectVariant(value) {
    if (value === 'current') {
      selectedVariantId = null;
    } else {
      const id = ANALYSIS_VARIANT_PREFIX + String(value);
      if (!getVariantAsset(id)) return false;
      selectedVariantId = id;
    }
    updateVariantVisibility();
    syncSelectionUI();
    if (note) {
      note.textContent = selectedVariantId
        ? 'Альтернативная геометрия показана поверх текущей сцены. Изменяй прозрачность, чтобы сравнить поверхности.'
        : 'Показана текущая опубликованная геометрия; альтернативные варианты скрыты.';
    }
    focusSelection();
    return true;
  }

  async function open() {
    if (isOpen) return true;
    previousSceneLayer = getSceneLayer?.() || null;
    if (getSceneMode?.() !== 'overview') await setSceneMode?.('overview');
    if (getSceneLayer?.() === 'original') await setSceneLayer?.('queue1');
    if (isOptimizerOpen?.()) await closeOptimizer?.();

    const app = document.getElementById('app');
    if (app?.classList.contains('editor-open')) document.getElementById('closeEditor')?.click();
    const layersPanel = document.getElementById('slopeLayersPanel');
    if (layersPanel) layersPanel.hidden = true;
    document.getElementById('slopeLayersToggle')?.setAttribute('aria-expanded', 'false');
    document.getElementById('weatherPanel')?.setAttribute('hidden', '');
    document.getElementById('weatherToggle')?.setAttribute('aria-expanded', 'false');

    previousCameraPose = {
      position: camera.position.clone(),
      target: controls.target.clone()
    };
    isOpen = true;
    selectedVariantId = null;
    panel.hidden = false;
    toggle.classList.add('active');
    toggle.setAttribute('aria-expanded', 'true');
    updateVariantVisibility();
    syncSelectionUI();
    if (note) note.textContent = 'Выбери вариант для наложения на текущую сцену.';
    focusCurrentMound();
    return true;
  }

  function close() {
    if (!isOpen) return false;
    isOpen = false;
    selectedVariantId = null;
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
    return true;
  }

  function refresh() {
    const variants = getVariantAssets();
    for (const asset of variants) {
      const active = isOpen && selectedVariantId === asset.id;
      if (asset.root) {
        asset.root.userData.moundAnalysisPreviewSelected = active;
        asset.root.visible = active;
      }
    }
    if (variants.length) updateVariantVisibility();
    else syncSelectionUI();
    if (toggle) toggle.hidden = !getAssets?.();
  }

  toggle.addEventListener('click', () => isOpen ? close() : void open());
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
    if (asset) setVariantMaterialsOpacity(asset, selectedOpacity);
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && isOpen) close();
  });

  if (opacityValue) opacityValue.textContent = Math.round(selectedOpacity * 100) + '%';
  refresh();
  return {
    open,
    close,
    refresh,
    getSelectedVariantId: () => selectedVariantId,
    isOpen: () => isOpen
  };
}
