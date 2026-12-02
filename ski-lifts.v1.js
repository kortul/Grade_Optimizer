import * as THREE from 'three';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';

const DEFAULT_SETTINGS = {
  visible: true, speedKmh: 18, distributionMode: 'spacing',
  spacingMeters: 45, countPerBranch: 24, endOffsetMeters: 15, phaseMeters: 0
};
const clamp = (value, min, max, fallback) => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
};
const cloneJson = value => value == null ? value : JSON.parse(JSON.stringify(value));

function matrixFromMeters(values) {
  if (!Array.isArray(values) || values.length !== 16 || values.some(v => !Number.isFinite(Number(v)))) return new THREE.Matrix4();
  return new THREE.Matrix4().fromArray(values.map(Number));
}
function meshNodes(root) {
  root.updateWorldMatrix(true, true);
  const result = [];
  root.traverse(node => { if (node.isMesh && node.geometry?.attributes?.position) result.push(node); });
  return result;
}
function polylineData(points) {
  const vectors = (points || []).map(point => new THREE.Vector3(Number(point[0]), Number(point[1]), Number(point[2])));
  const cumulative = [0];
  for (let i = 1; i < vectors.length; i++) cumulative.push(cumulative[i - 1] + vectors[i - 1].distanceTo(vectors[i]));
  return { points: vectors, cumulative, length: cumulative[cumulative.length - 1] || 0 };
}
function samplePolyline(data, distance) {
  const points = data.points, cumulative = data.cumulative, count = points.length;
  if (count < 2) return { position: new THREE.Vector3(), tangent: new THREE.Vector3(0, 0, 1) };
  const target = THREE.MathUtils.clamp(distance, 0, data.length);
  let lo = 0, hi = cumulative.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (cumulative[mid] < target) lo = mid; else hi = mid;
  }
  let index = Math.min(lo, count - 2);
  while (index < count - 2 && cumulative[index + 1] - cumulative[index] < 1e-8) index++;
  const span = cumulative[index + 1] - cumulative[index];
  const t = span > 1e-8 ? THREE.MathUtils.clamp((target - cumulative[index]) / span, 0, 1) : 0;
  const position = points[index].clone().lerp(points[index + 1], t);
  const tangent = points[index + 1].clone().sub(points[index]).normalize();
  return { position, tangent };
}
function chairPlacementMatrix(point, tangent, anchors) {
  const attach = new THREE.Vector3(...anchors.attach);
  const front = new THREE.Vector3(...anchors.front);
  const rear = anchors.rear ? new THREE.Vector3(...anchors.rear) : attach.clone();
  const localForward = front.sub(rear); localForward.y = 0;
  if (localForward.lengthSq() < 1e-10) localForward.set(0, 0, 1);
  localForward.normalize();
  const worldForward = tangent.clone(); worldForward.y = 0;
  if (worldForward.lengthSq() < 1e-10) worldForward.set(0, 0, 1);
  worldForward.normalize();
  const up = new THREE.Vector3(0, 1, 0);
  const localRight = new THREE.Vector3().crossVectors(up, localForward).normalize();
  const localUp = new THREE.Vector3().crossVectors(localForward, localRight).normalize();
  const worldRight = new THREE.Vector3().crossVectors(up, worldForward).normalize();
  const worldUp = new THREE.Vector3().crossVectors(worldForward, worldRight).normalize();
  const localBasis = new THREE.Matrix4().makeBasis(localRight, localUp, localForward);
  const worldBasis = new THREE.Matrix4().makeBasis(worldRight, worldUp, worldForward);
  const rotation = worldBasis.multiply(localBasis.invert());
  rotation.setPosition(point.clone().sub(attach.applyMatrix4(rotation)));
  return rotation;
}
function normalizedSettings(input) {
  const value = { ...DEFAULT_SETTINGS, ...(input || {}) };
  value.visible = value.visible !== false;
  value.speedKmh = clamp(value.speedKmh, 0, 60, DEFAULT_SETTINGS.speedKmh);
  value.distributionMode = value.distributionMode === 'count' ? 'count' : 'spacing';
  value.spacingMeters = clamp(value.spacingMeters, 3, 250, DEFAULT_SETTINGS.spacingMeters);
  value.countPerBranch = Math.round(clamp(value.countPerBranch, 1, 500, DEFAULT_SETTINGS.countPerBranch));
  value.endOffsetMeters = clamp(value.endOffsetMeters, 0, 250, DEFAULT_SETTINGS.endOffsetMeters);
  value.phaseMeters = clamp(value.phaseMeters, 0, 250, DEFAULT_SETTINGS.phaseMeters);
  return value;
}
class LiftPolylineCurve extends THREE.Curve {
  constructor(points) { super(); this.data = polylineData(points); }
  getPoint(t, target = new THREE.Vector3()) {
    return target.copy(samplePolyline(this.data, THREE.MathUtils.clamp(t, 0, 1) * this.data.length).position);
  }
  getPointAt(u, target = new THREE.Vector3()) { return this.getPoint(u, target); }
  getTangent(t, target = new THREE.Vector3()) {
    return target.copy(samplePolyline(this.data, THREE.MathUtils.clamp(t, 0, 1) * this.data.length).tangent);
  }
  getTangentAt(u, target = new THREE.Vector3()) { return this.getTangent(u, target); }
}

function placementsForRoute(route, settings) {
  const placements = [];
  for (const branch of (route.cable?.branchRanges || [])) {
    const start = Number(branch.startDistanceMeters), end = Number(branch.endDistanceMeters);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) continue;
    const first = start + settings.endOffsetMeters + settings.phaseMeters;
    const last = end - settings.endOffsetMeters;
    if (last < first - 1e-6) continue;
    if (settings.distributionMode === 'count') {
      const count = settings.countPerBranch;
      if (count === 1) placements.push(0.5 * (first + last));
      else {
        const step = (last - first) / (count - 1);
        for (let i = 0; i < count; i++) placements.push(first + i * step);
      }
    } else {
      for (let distance = first, guard = 0; distance <= last + 1e-6 && guard < 500; distance += settings.spacingMeters, guard++) placements.push(distance);
    }
  }
  return placements;
}

export class SkiLiftSystem {
  constructor({ scene, onChange = null } = {}) {
    this.scene = scene; this.onChange = onChange; this.manifest = null;
    this.settings = normalizedSettings(null); this.assetRoots = new Map();
    this.root = new THREE.Group(); this.root.name = 'GradeOptimizer_SkiLifts'; this.scene?.add(this.root);
    this.routeRecords = []; this.chairBatches = []; this.panel = null; this.panelStatus = null;
    this.loadWarnings = [];
    this._createPanel();
  }
  clear() {
    this.root.traverse(node => {
      if (!node.userData?.skiLiftOwned) return;
      node.geometry?.dispose?.();
      const materials = Array.isArray(node.material) ? node.material : [node.material];
      materials.forEach(material => material?.dispose?.());
    });
    this.root.clear(); this.routeRecords = []; this.chairBatches = [];
    this.assetRoots.clear(); this.manifest = null; this.loadWarnings = [];
    if (this.panel) this.panel.hidden = true;
  }
  load(manifest, { assets = [] } = {}) {
    this.clear();
    if (!manifest || !Array.isArray(manifest.routes) || !manifest.routes.length) return;
    this.manifest = cloneJson(manifest);
    this.settings = normalizedSettings(manifest.settings);
    this.assetRoots = new Map((assets || []).map(asset => [String(asset.id), asset.root]).filter(item => item[1]));
    this.root.visible = this.settings.visible;
    const templates = manifest.templates || {};
    const stationRoot = this.assetRoots.get(templates.station?.assetId || 'lift_station') || null;
    const supportRoot = this.assetRoots.get(templates.support?.assetId || 'lift_support') || null;
    const chairRoot = this.assetRoots.get(templates.chair?.assetId || 'lift_chair') || null;

    for (const route of manifest.routes) {
      if (!Array.isArray(route.cable?.pointsMeters) || route.cable.pointsMeters.length < 2) continue;
      const record = {
        data: route, visible: route.visible !== false, cableData: polylineData(route.cable.pointsMeters),
        branchPlacements: [], chairPhase: 0, group: new THREE.Group(),
        cableMesh: null, cableLineWidthPixels: 0, stationPlacements: 0,
        supportPlacements: 0, supportBatches: []
      };
      record.group.name = 'Lift_' + (route.name || route.id || route.pairId);
      record.group.visible = record.visible; this.root.add(record.group); this.routeRecords.push(record);
      this._buildCable(record);
      if (stationRoot) this._buildStations(record, stationRoot, templates.station);
      if (supportRoot) this._buildSupports(record, supportRoot, templates.support);
      if (chairRoot) this._buildChairs(record, chairRoot, templates.chair);
    }
    this._renderPanel();
    if (this.panel) this.panel.hidden = false;
    this._setStatus(this._statusText());
  }
  _buildCable(record) {
    const pts = record.cableData.points;
    if (pts.length < 2) return;
    const curve = new LiftPolylineCurve(pts);
    // A world-space tube becomes sub-pixel in the resort overview. Line2 keeps
    // the cable at a stable screen width while retaining correct depth testing.
    const geometry = new LineGeometry();
    const positions = [];
    for (const point of pts) positions.push(point.x, point.y, point.z);
    geometry.setPositions(positions);
    const lineWidthPixels = 3;
    const material = new LineMaterial({
      color: 0x87939a,
      linewidth: lineWidthPixels,
      worldUnits: false,
      alphaToCoverage: true,
      depthTest: true,
      depthWrite: false
    });
    material.resolution.set(1, 1);
    const mesh = new Line2(geometry, material);
    mesh.computeLineDistances();
    mesh.name = 'Lift_Cable_' + (record.data.name || record.data.id);
    mesh.frustumCulled = false;
    mesh.userData.skiLiftOwned = true;
    mesh.userData.lineWidthPixels = lineWidthPixels;
    mesh.onBeforeRender = renderer => {
      material.resolution.copy(renderer.getSize(new THREE.Vector2()));
    };
    record.cableMesh = mesh;
    record.cableLineWidthPixels = lineWidthPixels;
    record.group.add(mesh);
  }
  _findTemplateRoot(sourceRoot, template) {
    const wanted = String(template?.rootNodeName || '').split(':').pop().trim();
    if (!wanted) return null;
    let match = null;
    sourceRoot.traverse(node => {
      if (match) return;
      const name = String(node.name || '').split(':').pop();
      if (name === wanted) match = node;
    });
    return match;
  }
  _buildStations(record, sourceRoot, template) {
    sourceRoot.updateWorldMatrix(true, true);
    const sourceTemplateRoot = this._findTemplateRoot(sourceRoot, template);
    if (!sourceTemplateRoot) {
      this.loadWarnings.push('Не найден узел Station template: ' + String(template?.rootNodeName || '(имя не экспортировано)'));
      return;
    }
    sourceTemplateRoot.updateWorldMatrix(true, false);
    const inverseSourceTemplate = sourceTemplateRoot.matrixWorld.clone().invert();
    const unitScale = clamp(template?.assetUnitScaleToMeters, 0.000001, 1000, 0.01);
    const localUnitsToMeters = new THREE.Matrix4().makeScale(unitScale, unitScale, unitScale);
    for (const side of ['lower', 'upper']) {
      const item = record.data.stations?.[side];
      if (!item?.worldMatrixMeters) continue;
      const clone = sourceRoot.clone(true);
      clone.name = 'Lift_' + side.toUpperCase() + '_Station';
      clone.traverse(node => {
        node.visible = true;
        if (node.isMesh) { node.castShadow = true; node.receiveShadow = true; }
      });
      // The exported FBX keeps the Maya hierarchy. Match its actual imported template
      // root, convert the template's local scene units to metres, then apply the
      // per-station world matrix. This preserves the Station root's scale and pivot.
      const placement = matrixFromMeters(item.worldMatrixMeters)
        .multiply(localUnitsToMeters)
        .multiply(inverseSourceTemplate);
      const wrapper = new THREE.Group();
      wrapper.name = 'Lift_' + side.toUpperCase() + '_Placement';
      wrapper.matrixAutoUpdate = false; wrapper.matrix.copy(placement); wrapper.add(clone);
      record.group.add(wrapper);
      record.stationPlacements++;
      const templateHouseScaleX = Number(template?.houseScaleX ?? 1) || 1;
      clone.traverse(node => {
        if (String(node.name || '').split(':').pop().toLowerCase() === 'house') {
          const sign = item.houseMirrored ? -Math.sign(templateHouseScaleX) : Math.sign(templateHouseScaleX);
          node.scale.x = sign * Math.abs(node.scale.x || 1);
          node.updateMatrix();
        }
      });
    }
  }
  _buildInstancedTemplate(record, sourceRoot, template, placements, label) {
    if (!placements.length) return [];
    sourceRoot.updateWorldMatrix(true, true);
    const inverseTemplate = matrixFromMeters(template?.transform?.worldMatrixMeters).invert();
    // Placement transforms target the support base, not the FBX geometry origin.
    // Convert the exported root-local base anchor (metres) back to the template
    // origin before applying each Maya world placement.
    const baseAnchor = template?.anchors?.base?.localPositionMeters;
    const hasBaseAnchor = Array.isArray(baseAnchor) && baseAnchor.length === 3 &&
      baseAnchor.every(value => Number.isFinite(Number(value)));
    const anchorToOrigin = new THREE.Matrix4();
    if (hasBaseAnchor) {
      anchorToOrigin.makeTranslation(
        -Number(baseAnchor[0]), -Number(baseAnchor[1]), -Number(baseAnchor[2])
      );
    } else {
      this.loadWarnings.push(
        label + ' template has no valid base anchor; placements use the template origin.'
      );
    }
    const result = [];
    const templates = meshNodes(sourceRoot);
    if (!templates.length) {
      this.loadWarnings.push(label + ' template contains no mesh geometry.');
      return result;
    }
    for (const sourceMesh of templates) {
      const batch = new THREE.InstancedMesh(sourceMesh.geometry, sourceMesh.material, placements.length);
      batch.name = 'Lift_' + label; batch.castShadow = true; batch.receiveShadow = true;
      const meshWorldAtTemplate = sourceMesh.matrixWorld.clone();
      for (let i = 0; i < placements.length; i++) {
        batch.setMatrixAt(
          i,
          placements[i].clone()
            .multiply(anchorToOrigin)
            .multiply(inverseTemplate)
            .multiply(meshWorldAtTemplate)
        );
      }
      batch.instanceMatrix.needsUpdate = true; record.group.add(batch); result.push(batch);
    }
    return result;
  }
  _buildSupports(record, sourceRoot, template) {
    const data = record.data.supports || {}, placements = [];
    for (const item of [...(data.regular || []), ...(data.stationLead || [])]) {
      if (item.transform?.worldMatrixMeters) placements.push(matrixFromMeters(item.transform.worldMatrixMeters));
    }
    record.supportPlacements = placements.length;
    record.supportBatches = this._buildInstancedTemplate(record, sourceRoot, template, placements, 'Support');
  }
  _buildChairs(record, sourceRoot, template) {
    const anchors = template?.anchors || {};
    const attach = anchors.attach?.localPositionMeters, front = anchors.front?.localPositionMeters, rear = anchors.rear?.localPositionMeters;
    if (!Array.isArray(attach) || !Array.isArray(front)) return;
    record.chairAnchors = { attach, front, rear: Array.isArray(rear) ? rear : null };
    record.branchPlacements = placementsForRoute(record.data, this.settings);
    record.chairBatches = [];
    sourceRoot.updateWorldMatrix(true, true);
    const inverseTemplate = matrixFromMeters(template?.transform?.worldMatrixMeters).invert();
    for (const sourceMesh of meshNodes(sourceRoot)) {
      const batch = new THREE.InstancedMesh(sourceMesh.geometry, sourceMesh.material, 1000);
      batch.name = 'Lift_Chairs_' + (record.data.name || record.data.id);
      batch.castShadow = true; batch.receiveShadow = true;
      batch.count = record.branchPlacements.length;
      record.chairBatches.push({ mesh: batch, inverseTemplate, sourceMeshWorld: sourceMesh.matrixWorld.clone() });
      record.group.add(batch);
    }
    this._updateRouteChairs(record, 0);
    this.chairBatches.push(record);
  }
  _updateRouteChairs(record, travelDistance) {
    if (!record.chairBatches?.length || !record.chairAnchors) return;
    const length = record.cableData.length;
    if (length <= 0) return;
    const positions = record.branchPlacements || [];
    for (const batchRecord of record.chairBatches) {
      const batch = batchRecord.mesh, count = Math.min(positions.length, batch.count);
      const matrix = new THREE.Matrix4();
      for (let i = 0; i < count; i++) {
        const distance = ((positions[i] + travelDistance) % length + length) % length;
        const sample = samplePolyline(record.cableData, distance);
        matrix.copy(chairPlacementMatrix(sample.position, sample.tangent, record.chairAnchors))
          .multiply(batchRecord.inverseTemplate).multiply(batchRecord.sourceMeshWorld);
        batch.setMatrixAt(i, matrix);
      }
      batch.count = count; batch.instanceMatrix.needsUpdate = true;
    }
  }
  _rebuildAllChairs() {
    for (const record of this.routeRecords) {
      if (!record.chairBatches?.length) continue;
      record.branchPlacements = placementsForRoute(record.data, this.settings);
      if (record.branchPlacements.length > 1000) throw new Error('На одном подъёмнике допустимо не более 500 кресел на каждую ветвь.');
      record.chairBatches.forEach(item => { item.mesh.count = record.branchPlacements.length; });
      this._updateRouteChairs(record, record.chairPhase);
    }
  }
  update(dt) {
    if (!this.routeRecords.length || !this.root.visible) return;
    const speed = this.settings.speedKmh / 3.6;
    if (speed <= 0 || !(dt > 0)) return;
    for (const record of this.chairBatches) {
      record.chairPhase = (record.chairPhase + speed * Math.min(dt, 0.1)) % Math.max(record.cableData.length, 1e-6);
      this._updateRouteChairs(record, record.chairPhase);
    }
  }
  setSettings(patch, { persist = true } = {}) {
    const rebuildKeys = ['distributionMode', 'spacingMeters', 'countPerBranch', 'endOffsetMeters', 'phaseMeters'];
    const shouldRebuild = rebuildKeys.some(key => Object.prototype.hasOwnProperty.call(patch, key));
    this.settings = normalizedSettings({ ...this.settings, ...patch });
    this.root.visible = this.settings.visible;
    if (shouldRebuild) this._rebuildAllChairs();
    this._syncPanelValues();
    this._setStatus(this._statusText());
    if (persist) this._notifyChange();
  }
  setRouteVisible(routeId, visible) {
    const record = this.routeRecords.find(item => String(item.data.id) === String(routeId));
    if (!record) return;
    record.visible = !!visible; record.group.visible = record.visible; record.data.visible = record.visible;
    this._notifyChange();
  }
  toManifest() {
    if (!this.manifest) return null;
    const result = cloneJson(this.manifest); result.settings = { ...this.settings };
    for (const route of result.routes || []) {
      const live = this.routeRecords.find(item => String(item.data.id) === String(route.id));
      if (live) route.visible = live.visible;
    }
    return result;
  }
  diagnostics() {
    return {
      routeCount: this.routeRecords.length, settings: { ...this.settings },
      warnings: [...this.loadWarnings],
      routes: this.routeRecords.map(record => ({
        id: record.data.id, name: record.data.name, visible: record.visible,
        cableVisible: !!record.cableMesh,
        cablePointCount: record.cableData.points.length,
        cableLineWidthPixels: record.cableLineWidthPixels,
        cableLengthMeters: record.cableData.length,
        stationPlacements: record.stationPlacements,
        supportPlacements: record.supportPlacements,
        supportBatches: record.supportBatches?.length || 0,
        chairCount: record.branchPlacements.length,
        chairBatches: record.chairBatches?.length || 0
      }))
    };
  }
  _notifyChange() { if (typeof this.onChange === 'function') this.onChange(this.toManifest()); }
  _statusText() {
    const missing = ['lift_station', 'lift_support', 'lift_chair'].filter(id => !this.assetRoots.has(id));
    const totalChairs = this.routeRecords.reduce((sum, route) => sum + (route.branchPlacements?.length || 0), 0);
    const summary = missing.length
      ? this.routeRecords.length + ' маршрута · ' + totalChairs + ' кресел. Не найдены шаблоны: ' + missing.join(', ') + '.'
      : this.routeRecords.length + ' маршрута · ' + totalChairs + ' кресел · модели и анимация загружены.';
    return this.loadWarnings.length ? summary + ' ' + this.loadWarnings.join(' ') : summary;
  }
  _createPanel() {
    // Keep the runtime testable in Node without requiring a browser DOM.
    if (typeof document === 'undefined') return;
    if (document.getElementById('skiLiftPanel')) {
      this.panel = document.getElementById('skiLiftPanel'); this.panelStatus = this.panel.querySelector('[data-role="status"]'); return;
    }
    const style = document.createElement('style');
    style.id = 'skiLiftPanelStyles';
    style.textContent = `
      #skiLiftPanel{position:fixed;right:18px;top:90px;z-index:30;width:290px;max-height:calc(100vh - 120px);overflow:auto;background:rgba(14,24,32,.94);color:#edf4f8;border:1px solid rgba(167,198,216,.25);border-radius:12px;box-shadow:0 12px 34px rgba(0,0,0,.3);backdrop-filter:blur(14px);font:12px/1.45 Inter,system-ui,sans-serif;padding:13px}
      #skiLiftPanel[hidden]{display:none}#skiLiftPanel .lift-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:10px}
      #skiLiftPanel .lift-title{font-size:12px;font-weight:800;letter-spacing:.12em;color:#d6e7f2}
      #skiLiftPanel .lift-chip{font-size:9px;color:#89a9bd;letter-spacing:.1em}
      #skiLiftPanel .lift-row{display:grid;grid-template-columns:1fr 92px;gap:8px;align-items:center;margin:8px 0}
      #skiLiftPanel label{color:#aebfca;font-size:11px}
      #skiLiftPanel input[type=number],#skiLiftPanel select{width:100%;box-sizing:border-box;background:#172a37;color:#f2f7fa;border:1px solid #38505f;border-radius:6px;padding:6px 7px;font:inherit;outline:none}
      #skiLiftPanel input[type=range]{width:100%;accent-color:#78b8dc}
      #skiLiftPanel .lift-speed{display:grid;grid-template-columns:1fr 58px;gap:8px;align-items:center}
      #skiLiftPanel .lift-speed strong{font-size:13px;text-align:right;color:#fff}
      #skiLiftPanel .lift-section{border-top:1px solid rgba(160,190,210,.15);padding-top:9px;margin-top:9px}
      #skiLiftPanel .lift-section-title{font-size:9px;color:#7fa5bc;letter-spacing:.12em;font-weight:800;margin-bottom:6px}
      #skiLiftPanel .lift-routes{display:grid;gap:6px}
      #skiLiftPanel .lift-routes label{display:flex;align-items:center;gap:7px;color:#d3e1e9}
      #skiLiftPanel input[type=checkbox]{accent-color:#78b8dc}
      #skiLiftPanel .lift-foot{font-size:10px;color:#8ea6b5;margin-top:9px;line-height:1.4}
      @media(max-width:700px){#skiLiftPanel{right:8px;top:auto;bottom:82px;width:min(275px,calc(100vw - 32px));max-height:48vh}}
    `;
    document.head.appendChild(style);
    this.panel = document.createElement('aside'); this.panel.id = 'skiLiftPanel'; this.panel.hidden = true;
    this.panel.innerHTML = `
      <div class="lift-head"><span class="lift-title">SKI LIFTS</span><span class="lift-chip">RESORT SYSTEM</span></div>
      <div class="lift-row"><label for="liftVisible">Показать подъёмники</label><input id="liftVisible" type="checkbox" checked aria-label="Показать подъёмники"></div>
      <div class="lift-section">
        <div class="lift-section-title">СКОРОСТЬ КРЕСЕЛ</div>
        <div class="lift-speed"><input id="liftSpeed" type="range" min="0" max="60" step="0.5" value="18"><strong id="liftSpeedValue">18 км/ч</strong></div>
      </div>
      <div class="lift-section">
        <div class="lift-section-title">РАСПРЕДЕЛЕНИЕ КРЕСЕЛ</div>
        <div class="lift-row"><label for="liftDistributionMode">Способ</label><select id="liftDistributionMode"><option value="spacing">По интервалу</option><option value="count">По количеству</option></select></div>
        <div class="lift-row" data-mode="spacing"><label for="liftSpacing">Интервал между креслами, м</label><input id="liftSpacing" type="number" min="3" max="250" step="1" value="45"></div>
        <div class="lift-row" data-mode="count"><label for="liftCountPerBranch">Кресел на ветвь</label><input id="liftCountPerBranch" type="number" min="1" max="500" step="1" value="24"></div>
        <div class="lift-row"><label for="liftEndOffset">Отступ от станций, м</label><input id="liftEndOffset" type="number" min="0" max="250" step="1" value="15"></div>
        <div class="lift-row"><label for="liftPhase">Начальный сдвиг, м</label><input id="liftPhase" type="number" min="0" max="250" step="1" value="0"></div>
      </div>
      <div class="lift-section">
        <div class="lift-section-title">МАРШРУТЫ</div>
        <div class="lift-routes" data-role="routes"></div>
      </div>
      <div class="lift-foot" data-role="status"></div>
    `;
    document.body.appendChild(this.panel); this.panelStatus = this.panel.querySelector('[data-role="status"]');
    this.panel.querySelector('#liftVisible').addEventListener('change', event => this.setSettings({ visible: event.target.checked }));
    this.panel.querySelector('#liftSpeed').addEventListener('input', event => this.setSettings({ speedKmh: Number(event.target.value) }, { persist: false }));
    this.panel.querySelector('#liftSpeed').addEventListener('change', () => this._notifyChange());
    this.panel.querySelector('#liftDistributionMode').addEventListener('change', event => this.setSettings({ distributionMode: event.target.value }));
    for (const [id, key] of [['liftSpacing','spacingMeters'],['liftCountPerBranch','countPerBranch'],['liftEndOffset','endOffsetMeters'],['liftPhase','phaseMeters']]) {
      const input = this.panel.querySelector('#' + id);
      input.addEventListener('change', () => this.setSettings({ [key]: Number(input.value) }));
    }
  }
  _renderPanel() {
    if (!this.panel) return;
    const routes = this.panel.querySelector('[data-role="routes"]'); routes.replaceChildren();
    for (const record of this.routeRecords) {
      const label = document.createElement('label'), checkbox = document.createElement('input'), name = document.createElement('span');
      checkbox.type = 'checkbox'; checkbox.checked = record.visible;
      checkbox.addEventListener('change', () => this.setRouteVisible(record.data.id, checkbox.checked));
      name.textContent = record.data.name || ('Подъёмник ' + record.data.pairId);
      label.append(checkbox, name); routes.appendChild(label);
    }
    this._syncPanelValues();
  }
  _syncPanelValues() {
    if (!this.panel) return;
    const set = (id, value) => { const input = this.panel.querySelector('#' + id); if (input && document.activeElement !== input) input.value = String(value); };
    set('liftVisible', this.settings.visible); set('liftSpeed', this.settings.speedKmh);
    set('liftDistributionMode', this.settings.distributionMode); set('liftSpacing', this.settings.spacingMeters);
    set('liftCountPerBranch', this.settings.countPerBranch); set('liftEndOffset', this.settings.endOffsetMeters); set('liftPhase', this.settings.phaseMeters);
    this.panel.querySelectorAll('[data-mode]').forEach(row => { row.hidden = row.dataset.mode !== this.settings.distributionMode; });
    this.panel.querySelector('#liftSpeedValue').textContent = this.settings.speedKmh + ' км/ч';
  }
  _setStatus(message) { if (this.panelStatus) this.panelStatus.textContent = message || ''; }
}
