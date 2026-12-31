/**
 * Instanced polygon glyphs for slope-angle labels.
 *
 * The visible text is made from real TextGeometry glyph meshes. One InstancedMesh
 * is used per character, so label count changes do not multiply draw calls.
 * Each glyph instance is billboarded toward the active camera and participates
 * in the normal depth test, allowing terrain and other scene geometry to hide it.
 */

export const SLOPE_ANGLE_GLYPH_CHARACTERS = '0123456789.-—°';

export const SLOPE_ANGLE_LABEL_COLORS = Object.freeze({
  green: 0x009b3a,
  blue: 0x007bff,
  red: 0xff242f,
  black: 0x171717
});

export function getSlopeAngleLabelDistanceScale(distance, maxDistance) {
  const max = Math.max(1, Number(maxDistance) || 1);
  const ratio = Math.max(0, Math.min(1, (Number(distance) || 0) / max));
  // Make labels grow noticeably as the camera approaches while retaining
  // a readable minimum size at the configured maximum distance.
  return 1.25 - 0.5 * ratio;
}

export function getSlopeAngleWorldUnitsPerPixel(camera, distance, viewportHeight) {
  const height = Math.max(1, Number(viewportHeight) || 1);
  const depth = Math.max(0.001, Number(distance) || 0.001);

  if (camera?.isOrthographicCamera || camera?.type === 'OrthographicCamera') {
    const span = Math.abs(Number(camera.top) - Number(camera.bottom));
    const zoom = Math.max(0.001, Number(camera.zoom) || 1);
    return span > 0 ? span / zoom / height : 1 / height;
  }

  const fov = Math.max(1, Math.min(179, Number(camera?.fov) || 50));
  const zoom = Math.max(0.001, Number(camera?.zoom) || 1);
  const effectiveHalfFov = Math.atan(Math.tan(fov * Math.PI / 360) / zoom);
  return 2 * depth * Math.tan(effectiveHalfFov) / height;
}

export function buildSlopeAngleGlyphLayout(text, glyphMetrics) {
  const characters = Array.from(String(text ?? ''));
  if (!characters.length) return null;

  const readMetric = character => glyphMetrics instanceof Map
    ? glyphMetrics.get(character)
    : glyphMetrics?.[character];

  const glyphs = [];
  let cursor = 0;
  let minY = Infinity;
  let maxY = -Infinity;

  for (const character of characters) {
    const metric = readMetric(character);
    const advance = Number(metric?.advance);
    const minX = Number(metric?.minX);
    const glyphMinY = Number(metric?.minY);
    const glyphMaxY = Number(metric?.maxY);

    if (!metric || ![advance, minX, glyphMinY, glyphMaxY].every(Number.isFinite) || advance < 0) {
      return null;
    }

    glyphs.push({
      character,
      offsetX: cursor - minX,
      advance
    });
    cursor += advance;
    minY = Math.min(minY, glyphMinY);
    maxY = Math.max(maxY, glyphMaxY);
  }

  const width = cursor;
  const height = maxY - minY;
  if (!(width > 0) || !(height > 0)) return null;

  for (const glyph of glyphs) glyph.offsetX -= width * 0.5;

  return Object.freeze({
    text: String(text),
    width,
    height,
    baselineY: -(minY + maxY) * 0.5,
    glyphs: Object.freeze(glyphs.map(glyph => Object.freeze(glyph)))
  });
}

export class SlopeAngleMeshLabelSystem {
  constructor(THREE, FontLoaderClass, TextGeometryClass, options = {}) {
    if (!THREE || !FontLoaderClass || !TextGeometryClass) {
      throw new TypeError('SlopeAngleMeshLabelSystem requires THREE, FontLoader and TextGeometry.');
    }

    this.THREE = THREE;
    this.FontLoaderClass = FontLoaderClass;
    this.TextGeometryClass = TextGeometryClass;
    this.fontSizePx = Math.max(6, Number(options.fontSizePx) || 16);
    this.extrusionDepth = Math.max(0.0005, Number(options.extrusionDepth) || 0.004);
    this.curveSegments = Math.max(2, Math.floor(Number(options.curveSegments) || 4));

    this.group = new THREE.Group();
    this.group.name = 'SlopeAnalysis_InstancedAngleMeshLabels';
    this.group.visible = false;

    this.parent = null;
    this.font = null;
    this.material = null;
    this.materials = new Map();
    // When supplied, mark these glyphs as post-processing annotations so the
    // camera pipeline outputs their original color without global tone mapping.
    this.annotationMrtNode = options.annotationMrtNode || null;
    this.opacity = 1;
    this.ready = false;
    this.loadPromise = null;
    this.records = [];
    this.layouts = new Map();
    this.glyphs = new Map();
    this.meshes = new Map();
    this.stats = { activeLabels: 0, glyphInstances: 0, glyphTypes: 0, drawCalls: 0 };

    this._matrix = new THREE.Matrix4();
    this._position = new THREE.Vector3();
    this._anchor = new THREE.Vector3();
    this._offset = new THREE.Vector3();
    this._scale = new THREE.Vector3(1, 1, 1);
    this._color = new THREE.Color();
  }

  async load(fontUrl) {
    if (this.loadPromise) return this.loadPromise;

    const loader = new this.FontLoaderClass();
    this.loadPromise = loader.loadAsync(fontUrl).then(font => {
      this.font = font;
      this._buildGlyphGeometries();
      this.ready = true;
      this.setRecords(this.records);
      return this;
    }).catch(error => {
      this.loadPromise = null;
      throw error;
    });

    return this.loadPromise;
  }

  _buildGlyphGeometries() {
    const THREE = this.THREE;
    const fontData = this.font?.data;
    const resolution = Math.max(1, Number(fontData?.resolution) || 1000);
    if (!fontData?.glyphs) throw new Error('Slope angle font has no glyph table.');

    // WebGPU currently renders InstancedMesh.instanceColor as white in this
    // label path on the target Safari/iOS renderer. Use one solid-color material
    // per difficulty bucket instead; each glyph/color pair remains instanced.
    this.material = null;

    for (const character of SLOPE_ANGLE_GLYPH_CHARACTERS) {
      const fontGlyph = fontData.glyphs[character];
      if (!fontGlyph) throw new Error('Slope angle font is missing glyph: ' + character);

      const geometry = new this.TextGeometryClass(character, {
        font: this.font,
        size: 1,
        depth: this.extrusionDepth,
        curveSegments: this.curveSegments,
        bevelEnabled: false
      });
      geometry.computeBoundingBox();

      const bounds = geometry.boundingBox;
      if (!bounds) {
        geometry.dispose();
        throw new Error('Could not compute bounds for slope angle glyph: ' + character);
      }

      this.glyphs.set(character, {
        geometry,
        advance: Number(fontGlyph.ha) / resolution,
        minX: bounds.min.x,
        minY: bounds.min.y,
        maxY: bounds.max.y
      });
    }
  }

  attach(parent) {
    if (!parent || typeof parent.add !== 'function') return false;
    if (this.parent === parent && this.group.parent === parent) return true;
    this.group.parent?.remove(this.group);
    parent.add(this.group);
    this.parent = parent;
    return true;
  }

  detach() {
    this.group.parent?.remove(this.group);
    this.parent = null;
  }

  setVisible(visible) {
    this.group.visible = !!visible;
  }

  setOpacity(value) {
    if (!this.materials.size) return 1;
    const opacity = Math.max(0, Math.min(1, Number(value)));
    const safeOpacity = Number.isFinite(opacity) ? opacity : 1;
    this.opacity = safeOpacity;
    const transparent = safeOpacity < 0.999;
    for (const material of this.materials.values()) {
      if (material.transparent !== transparent ||
          material.blending !== (transparent ? this.THREE.NormalBlending : this.THREE.NoBlending)) {
        material.transparent = transparent;
        material.blending = transparent ? this.THREE.NormalBlending : this.THREE.NoBlending;
        material.needsUpdate = true;
      }
      material.opacity = safeOpacity;
    }
    return safeOpacity;
  }

  clear() {
    for (const mesh of this.meshes.values()) mesh.count = 0;
    this.stats = { activeLabels: 0, glyphInstances: 0, glyphTypes: this.glyphs.size, drawCalls: 0 };
  }

  getLayout(record) {
    return this.layouts.get(record) || null;
  }

  getWorldRadius(record, camera, cameraPosition, maxDistance, viewportHeight, padding = 1.5) {
    const layout = this.layouts.get(record);
    if (!layout) return 12;

    const fixedWorldHeight = Number(record.worldHeightMeters);
    if (Number.isFinite(fixedWorldHeight) && fixedWorldHeight > 0) {
      const fixedScale = fixedWorldHeight / layout.height;
      return Math.max(2.5, Math.hypot(layout.width, layout.height) * fixedScale * 0.5 + padding);
    }
    const distance = Math.hypot(
      Number(record.x) - cameraPosition.x,
      Number(record.y) - cameraPosition.y,
      Number(record.z) - cameraPosition.z
    );
    const distanceScale = getSlopeAngleLabelDistanceScale(distance, maxDistance);
    const worldPerPixel = getSlopeAngleWorldUnitsPerPixel(camera, distance, viewportHeight);
    const worldScale = this.fontSizePx * distanceScale * worldPerPixel / layout.height;
    return Math.max(2.5, Math.hypot(layout.width, layout.height) * worldScale * 0.5 + padding);
  }

  setRecords(records) {
    this.records = Array.isArray(records) ? records : [];
    if (!this.ready) return 0;

    const metrics = new Map();
    for (const [character, glyph] of this.glyphs) {
      metrics.set(character, {
        advance: glyph.advance,
        minX: glyph.minX,
        minY: glyph.minY,
        maxY: glyph.maxY
      });
    }

    const layouts = new Map();
    const capacities = new Map();
    for (const record of this.records) {
      const layout = buildSlopeAngleGlyphLayout(record?.text, metrics);
      if (!layout) continue;
      layouts.set(record, layout);
      const colorHex = this._getRecordColor(record);
      for (const glyph of layout.glyphs) {
        const meshKey = glyph.character + '|' + colorHex.toString(16);
        capacities.set(meshKey, (capacities.get(meshKey) || 0) + 1);
      }
    }

    this.layouts = layouts;
    this._rebuildInstancedMeshes(capacities);
    return layouts.size;
  }

  _getRecordColor(record) {
    const customColor = Number(record?.colorHex);
    if (Number.isFinite(customColor)) return customColor >>> 0;
    return (SLOPE_ANGLE_LABEL_COLORS[String(record?.difficulty || 'black').toLowerCase()]
      ?? SLOPE_ANGLE_LABEL_COLORS.black) >>> 0;
  }

  _getColorMaterial(colorHex) {
    const key = colorHex.toString(16);
    let material = this.materials.get(key);
    if (!material) {
      const transparent = this.opacity < 0.999;
      const MaterialClass = this.annotationMrtNode
        ? this.THREE.MeshBasicNodeMaterial
        : this.THREE.MeshBasicMaterial;
      if (typeof MaterialClass !== 'function') {
        throw new Error('MeshBasicNodeMaterial is required for post-processing-safe slope labels.');
      }
      material = new MaterialClass({
        color: colorHex,
        opacity: this.opacity,
        transparent,
        blending: transparent ? this.THREE.NormalBlending : this.THREE.NoBlending,
        depthTest: true,
        depthWrite: false,
        toneMapped: false,
        side: this.THREE.FrontSide
      });
      if (this.annotationMrtNode) {
        // camera-optics writes ungraded beauty for pixels whose overlayMask is set.
        material.mrtNode = this.annotationMrtNode;
      }
      this.materials.set(key, material);
    }
    return material;
  }

  _rebuildInstancedMeshes(capacities) {
    for (const mesh of this.meshes.values()) {
      this.group.remove(mesh);
      mesh.dispose?.();
    }
    this.meshes.clear();

    for (const [meshKey, rawCapacity] of capacities) {
      const separator = meshKey.lastIndexOf('|');
      const character = meshKey.slice(0, separator);
      const colorHex = Number.parseInt(meshKey.slice(separator + 1), 16);
      const capacity = Math.max(0, Number(rawCapacity) || 0);
      const glyph = this.glyphs.get(character);
      if (!capacity || !glyph || !Number.isFinite(colorHex)) continue;

      const mesh = new this.THREE.InstancedMesh(
        glyph.geometry,
        this._getColorMaterial(colorHex),
        capacity
      );
      mesh.name = 'SlopeAngleGlyph_' + (character === '.' ? 'DecimalPoint' : character === '°' ? 'Degree' : character)
        + '_' + colorHex.toString(16);
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.renderOrder = 1200;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.instanceMatrix.setUsage(this.THREE.DynamicDrawUsage);
      mesh.userData.slopeAngleGlyph = character;
      mesh.userData.slopeAngleColor = colorHex;
      mesh.userData.slopeAngleCapacity = capacity;
      this.group.add(mesh);
      this.meshes.set(meshKey, mesh);
    }

    this.clear();
  }

  update(activeRecords, camera, cameraPosition, cameraQuaternion, maxDistance, viewportHeight) {
    if (!this.ready || !camera || !cameraPosition || !cameraQuaternion || !this.meshes.size) {
      this.clear();
      return this.stats;
    }

    const counts = new Map();
    for (const [meshKey, mesh] of this.meshes) {
      mesh.count = 0;
      counts.set(meshKey, 0);
    }

    const THREE = this.THREE;
    let activeLabels = 0;
    let glyphInstances = 0;

    for (const record of activeRecords || []) {
      const layout = this.layouts.get(record);
      if (!layout) continue;

      const distance = Math.hypot(
        Number(record.x) - cameraPosition.x,
        Number(record.y) - cameraPosition.y,
        Number(record.z) - cameraPosition.z
      );
      const fixedWorldHeight = Number(record.worldHeightMeters);
      const worldScale = Number.isFinite(fixedWorldHeight) && fixedWorldHeight > 0
        ? fixedWorldHeight / layout.height
        : this.fontSizePx * getSlopeAngleLabelDistanceScale(distance, maxDistance) *
          getSlopeAngleWorldUnitsPerPixel(camera, distance, viewportHeight) / layout.height;
      if (!Number.isFinite(worldScale) || worldScale <= 0) continue;

      const colorHex = this._getRecordColor(record);
      this._anchor.set(Number(record.x), Number(record.y), Number(record.z));
      this._scale.setScalar(worldScale);

      for (const glyph of layout.glyphs) {
        const meshKey = glyph.character + '|' + colorHex.toString(16);
        const mesh = this.meshes.get(meshKey);
        if (!mesh) continue;
        const instanceIndex = counts.get(meshKey) || 0;
        if (instanceIndex >= mesh.userData.slopeAngleCapacity) continue;

        this._offset.set(glyph.offsetX, layout.baselineY, 0)
          .applyQuaternion(cameraQuaternion)
          .multiplyScalar(worldScale);
        this._position.copy(this._anchor).add(this._offset);
        // Keep the full billboard above the piste. At long camera distances a
        // pixel-sized glyph occupies more world units, so a fixed 1.15 m anchor
        // alone lets its lower half intersect the terrain.
        if (record.terrainClearance) {
          this._position.y += worldScale * layout.height * 0.5 + 0.12;
        }
        this._matrix.compose(this._position, cameraQuaternion, this._scale);
        mesh.setMatrixAt(instanceIndex, this._matrix);
        counts.set(meshKey, instanceIndex + 1);
        glyphInstances++;
      }
      activeLabels++;
    }

    let glyphTypes = 0;
    for (const [meshKey, mesh] of this.meshes) {
      const count = counts.get(meshKey) || 0;
      mesh.count = count;
      if (count > 0) {
        mesh.instanceMatrix.needsUpdate = true;
        glyphTypes++;
      }
    }

    this.stats = {
      activeLabels,
      glyphInstances,
      glyphTypes,
      drawCalls: glyphTypes
    };
    return this.stats;
  }

  dispose() {
    this.detach();
    for (const mesh of this.meshes.values()) {
      this.group.remove(mesh);
      mesh.dispose?.();
    }
    this.meshes.clear();
    for (const glyph of this.glyphs.values()) glyph.geometry.dispose();
    this.glyphs.clear();
    for (const material of this.materials.values()) material.dispose();
    this.materials.clear();
    this.material = null;
    this.layouts.clear();
    this.records = [];
    this.font = null;
    this.ready = false;
    this.loadPromise = null;
    this.clear();
  }
}
