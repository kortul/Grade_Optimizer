import * as THREE from 'three';

const VERTICES_PER_SAMPLE = 6;
const INDICES_PER_SEGMENT = 24;
const TRACK_SEPARATION_METERS = 0.36;
const TRACK_HALF_WIDTH_METERS = 0.065;
const SAMPLE_HEIGHTS_METERS = [0.012, 0.004, 0.012];
const SAMPLE_OFFSETS_METERS = [-TRACK_HALF_WIDTH_METERS, 0, TRACK_HALF_WIDTH_METERS];

const EDGE_COLOR = new THREE.Color(0xf7fbff);
const GROOVE_COLOR = new THREE.Color(0xb3c3cc);

function clampNumber(value, fallback, min, max) {
  const numeric = Number(value);
  return THREE.MathUtils.clamp(Number.isFinite(numeric) ? numeric : fallback, min, max);
}

/**
 * Bounded, distance-faded ski grooves.
 *
 * The ribbon is a fixed-size sliding window. It never grows with the length
 * of a skiing session. Old samples are shifted out as the skier moves, and
 * the oldest 45 metres blend smoothly into the surrounding snow colour.
 */
export class SkiSnowTrailSystem {
  constructor(scene, {
    sampleSpacingMeters = 0.30,
    maxLengthMeters = 200,
    fadeStartMeters = 155,
    leadMeters = 1.0,
    maxSegmentDistanceMeters = 6.0,
    skiSeparationMeters = TRACK_SEPARATION_METERS,
    trackHalfWidthMeters = TRACK_HALF_WIDTH_METERS
  } = {}) {
    if (!scene?.add) throw new TypeError('SkiSnowTrailSystem requires a THREE.Scene-like object.');

    this.scene = scene;
    this.sampleSpacingMeters = clampNumber(sampleSpacingMeters, 0.30, 0.12, 1.0);
    this.maxLengthMeters = clampNumber(maxLengthMeters, 200, this.sampleSpacingMeters, 2000);
    this.capacity = Math.max(2, Math.floor(this.maxLengthMeters / this.sampleSpacingMeters) + 1);
    this.maxTrailLengthMeters = (this.capacity - 1) * this.sampleSpacingMeters;
    this.fadeStartMeters = clampNumber(fadeStartMeters, 155, 0, Math.max(0, this.maxTrailLengthMeters - 0.01));
    this.leadMeters = clampNumber(leadMeters, 1.0, 0, 5);
    this.maxSegmentDistanceMeters = clampNumber(maxSegmentDistanceMeters, 6.0, 2.5, 12);
    this.skiSeparationMeters = clampNumber(skiSeparationMeters, TRACK_SEPARATION_METERS, 0.2, 0.8);
    this.trackHalfWidthMeters = clampNumber(trackHalfWidthMeters, TRACK_HALF_WIDTH_METERS, 0.025, 0.12);

    this.sampleCount = 0;
    this._hasLastSample = false;
    this._connectNext = true;
    this.disconnectedSegments = new Set();

    this._lastPosition = new THREE.Vector3();
    this._lastNormal = new THREE.Vector3(0, 1, 0);
    this._currentPosition = new THREE.Vector3();
    this._currentNormal = new THREE.Vector3(0, 1, 0);
    this._forward = new THREE.Vector3();
    this._travel = new THREE.Vector3();
    this._samplePosition = new THREE.Vector3();
    this._sampleNormal = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._tangent = new THREE.Vector3();
    this._vertexPosition = new THREE.Vector3();
    this._localNormal = new THREE.Vector3(0, 1, 0);
    this._worldToLocal = new THREE.Matrix4();
    this._normalWorldToLocal = new THREE.Matrix3();
    this._lastWorldSample = new THREE.Vector3();
    this._lastSpawnSignature = '';

    this.group = new THREE.Group();
    this.group.name = 'GradeOptimizer_Ski_Snow_Trails';
    this.group.visible = true;

    this.material = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      vertexColors: true,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1
    });

    this._allocateGeometry(this.capacity);
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = 'Skier_Dynamic_Snow_Grooves';
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.renderOrder = 4;
    this.group.add(this.mesh);
    this.scene.add(this.group);
  }

  /**
   * Physics and raycast hits are world-space values. BufferGeometry vertices,
   * however, are local to the trail group. Convert every sample through the
   * group's current world matrix so a transformed Origin/scene parent cannot
   * pull the ribbons away from the skier.
   */
  _prepareCoordinateFrame() {
    this.group.updateWorldMatrix(true, false);
    this._worldToLocal.copy(this.group.matrixWorld).invert();
    this._normalWorldToLocal.getNormalMatrix(this.group.matrixWorld).invert();
  }

  _getSpawnSignature(skier) {
    const info = skier?.lastSpawnInfo;
    if (!info || typeof info !== 'object') return '';
    const position = Array.isArray(info.position)
      ? info.position.map(value => Number(value).toFixed(2)).join(',')
      : '';
    return [position, String(info.spawnType || ''), String(info.slot || '')].join('|');
  }

  _buildIndices(capacity) {
    const indices = new Uint32Array(Math.max(0, capacity - 1) * INDICES_PER_SEGMENT);
    let cursor = 0;
    for (let row = 0; row < capacity - 1; row++) {
      for (let lane = 0; lane < 2; lane++) {
        const a = row * VERTICES_PER_SAMPLE + lane * 3;
        const b = (row + 1) * VERTICES_PER_SAMPLE + lane * 3;
        for (let column = 0; column < 2; column++) {
          const a0 = a + column;
          const a1 = a + column + 1;
          const b0 = b + column;
          const b1 = b + column + 1;
          indices[cursor++] = a0;
          indices[cursor++] = b0;
          indices[cursor++] = a1;
          indices[cursor++] = a1;
          indices[cursor++] = b0;
          indices[cursor++] = b1;
        }
      }
    }
    for (const segmentStart of this.disconnectedSegments) {
      const offset = segmentStart * INDICES_PER_SEGMENT;
      const degenerateVertex = (segmentStart + 1) * VERTICES_PER_SAMPLE;
      indices.fill(degenerateVertex, offset, offset + INDICES_PER_SEGMENT);
    }
    return indices;
  }

  _markAttributeRange(attribute, start, count) {
    attribute.clearUpdateRanges?.();
    attribute.addUpdateRange?.(start, count);
    attribute.needsUpdate = true;
  }

  _allocateGeometry(capacity) {
    this.capacity = capacity;
    this.positions = new Float32Array(capacity * VERTICES_PER_SAMPLE * 3);
    this.normals = new Float32Array(capacity * VERTICES_PER_SAMPLE * 3);
    this.colors = new Float32Array(capacity * VERTICES_PER_SAMPLE * 4);

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('normal', new THREE.BufferAttribute(this.normals, 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('color', new THREE.BufferAttribute(this.colors, 4).setUsage(THREE.DynamicDrawUsage));
    this.indices = this._buildIndices(capacity);
    this.geometry.setIndex(new THREE.BufferAttribute(this.indices, 1).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setDrawRange(0, 0);
  }

  _refreshIndexBuffer() {
    this.indices.set(this._buildIndices(this.capacity));
    const indexAttribute = this.geometry.getIndex();
    this._markAttributeRange(indexAttribute, 0, this.indices.length);
  }

  _discardOldestSample() {
    if (this.sampleCount < this.capacity) return false;

    const floatsPerSample = VERTICES_PER_SAMPLE * 3;
    const activeFloatCount = this.sampleCount * floatsPerSample;
    const colorsPerSample = VERTICES_PER_SAMPLE * 4;
    const activeColorCount = this.sampleCount * colorsPerSample;
    this.positions.copyWithin(0, floatsPerSample, activeFloatCount);
    this.normals.copyWithin(0, floatsPerSample, activeFloatCount);
    this.colors.copyWithin(0, colorsPerSample, activeColorCount);
    this.sampleCount--;

    const hadBreaks = this.disconnectedSegments.size > 0;
    if (hadBreaks) {
      const shiftedBreaks = new Set();
      for (const segmentStart of this.disconnectedSegments) {
        if (segmentStart > 0) shiftedBreaks.add(segmentStart - 1);
      }
      this.disconnectedSegments = shiftedBreaks;
      this._refreshIndexBuffer();
    }
    this.geometry.setDrawRange(0, Math.max(0, this.sampleCount - 1) * INDICES_PER_SEGMENT);
    return true;
  }

  _refreshFadeColors() {
    const sampleCount = this.sampleCount;
    if (!sampleCount) return;

    const fadeRange = Math.max(0.01, this.maxTrailLengthMeters - this.fadeStartMeters);
    for (let sampleIndex = 0; sampleIndex < sampleCount; sampleIndex++) {
      const ageMeters = (sampleCount - 1 - sampleIndex) * this.sampleSpacingMeters;
      const fade = THREE.MathUtils.clamp((ageMeters - this.fadeStartMeters) / fadeRange, 0, 1);
      const baseVertex = sampleIndex * VERTICES_PER_SAMPLE;
      for (let lane = 0; lane < 2; lane++) {
        for (let column = 0; column < 3; column++) {
          const vertex = baseVertex + lane * 3 + column;
          const scalar = vertex * 4;
          const source = column === 1 ? GROOVE_COLOR : EDGE_COLOR;
          this.colors[scalar] = source.r;
          this.colors[scalar + 1] = source.g;
          this.colors[scalar + 2] = source.b;
          this.colors[scalar + 3] = 1 - fade;
        }
      }
    }

    this._markAttributeRange(
      this.geometry.getAttribute('color'),
      0,
      sampleCount * VERTICES_PER_SAMPLE * 4
    );
  }

  _writeSample(position, normal, forward) {
    this._prepareCoordinateFrame();
    const shifted = this._discardOldestSample();
    const sampleIndex = this.sampleCount;

    if (sampleIndex > 0 && !this._connectNext) {
      const segmentStart = sampleIndex - 1;
      this.disconnectedSegments.add(segmentStart);
      const indexOffset = segmentStart * INDICES_PER_SEGMENT;
      const degenerateVertex = sampleIndex * VERTICES_PER_SAMPLE;
      this.indices.fill(degenerateVertex, indexOffset, indexOffset + INDICES_PER_SEGMENT);
      const indexAttribute = this.geometry.getIndex();
      indexAttribute.addUpdateRange?.(indexOffset, INDICES_PER_SEGMENT);
      indexAttribute.needsUpdate = true;
    }

    this._currentNormal.copy(normal);
    if (!Number.isFinite(this._currentNormal.lengthSq()) || this._currentNormal.lengthSq() < 1e-8) {
      this._currentNormal.set(0, 1, 0);
    } else {
      this._currentNormal.normalize();
      if (this._currentNormal.y < 0) this._currentNormal.negate();
    }

    this._tangent.copy(forward).projectOnPlane(this._currentNormal);
    if (this._tangent.lengthSq() < 1e-8) this._tangent.set(0, 0, -1).projectOnPlane(this._currentNormal);
    if (this._tangent.lengthSq() < 1e-8) this._tangent.set(1, 0, 0).projectOnPlane(this._currentNormal);
    this._tangent.normalize();
    this._right.crossVectors(this._tangent, this._currentNormal).normalize();
    if (this._right.lengthSq() < 1e-8) this._right.set(1, 0, 0);
    this._localNormal.copy(this._currentNormal)
      .applyMatrix3(this._normalWorldToLocal).normalize();

    const baseVertex = sampleIndex * VERTICES_PER_SAMPLE;
    for (let lane = 0; lane < 2; lane++) {
      const laneSide = lane === 0 ? -1 : 1;
      const laneCenterX = position.x + this._right.x * laneSide * this.skiSeparationMeters * 0.5;
      const laneCenterY = position.y + this._right.y * laneSide * this.skiSeparationMeters * 0.5;
      const laneCenterZ = position.z + this._right.z * laneSide * this.skiSeparationMeters * 0.5;
      for (let column = 0; column < 3; column++) {
        const vertex = baseVertex + lane * 3 + column;
        const scalar = vertex * 3;
        const lateral = SAMPLE_OFFSETS_METERS[column] / TRACK_HALF_WIDTH_METERS * this.trackHalfWidthMeters;
        this._vertexPosition.set(
          laneCenterX + this._right.x * lateral + this._currentNormal.x * SAMPLE_HEIGHTS_METERS[column],
          laneCenterY + this._right.y * lateral + this._currentNormal.y * SAMPLE_HEIGHTS_METERS[column],
          laneCenterZ + this._right.z * lateral + this._currentNormal.z * SAMPLE_HEIGHTS_METERS[column]
        ).applyMatrix4(this._worldToLocal);

        this.positions[scalar] = this._vertexPosition.x;
        this.positions[scalar + 1] = this._vertexPosition.y;
        this.positions[scalar + 2] = this._vertexPosition.z;
        this.normals[scalar] = this._localNormal.x;
        this.normals[scalar + 1] = this._localNormal.y;
        this.normals[scalar + 2] = this._localNormal.z;
      }
    }

    this.sampleCount++;
    this._lastWorldSample.copy(position);
    this._connectNext = true;
    const start = sampleIndex * VERTICES_PER_SAMPLE * 3;
    const usedFloatCount = this.sampleCount * VERTICES_PER_SAMPLE * 3;
    for (const name of ['position', 'normal']) {
      this._markAttributeRange(this.geometry.getAttribute(name), shifted ? 0 : start, shifted ? usedFloatCount : VERTICES_PER_SAMPLE * 3);
    }
    this._refreshFadeColors();
    this.geometry.setDrawRange(0, Math.max(0, this.sampleCount - 1) * INDICES_PER_SEGMENT);
  }

  /**
   * Add samples after the skier physics update. The 1m forward lead makes the
   * newest part of the track reach ahead of the ski contact point rather than
   * visibly trailing behind it. Airborne and lift movement remain disconnected.
   */
  update(skier, { enabled = true } = {}) {
    const spawnSignature = this._getSpawnSignature(skier);
    if (spawnSignature) {
      if (this._lastSpawnSignature && spawnSignature !== this._lastSpawnSignature) {
        this._hasLastSample = false;
        this._connectNext = false;
      }
      this._lastSpawnSignature = spawnSignature;
    }

    const canDraw = enabled &&
      skier?.active &&
      !skier.liftRide &&
      skier.lastGroundContact &&
      skier.airborneWorldY === null &&
      skier.position?.isVector3 &&
      skier.velocity?.isVector3;

    if (!canDraw) {
      if (this._hasLastSample) this._connectNext = false;
      this._hasLastSample = false;
      return;
    }

    if (skier.lastGroundNormal?.isVector3) this._currentNormal.copy(skier.lastGroundNormal);
    else this._currentNormal.set(0, 1, 0);
    if (this._currentNormal.lengthSq() < 1e-8) this._currentNormal.set(0, 1, 0);
    else this._currentNormal.normalize();
    if (this._currentNormal.y < 0) this._currentNormal.negate();

    this._forward.copy(skier.velocity).projectOnPlane(this._currentNormal);
    const speed = this._forward.length();
    if (speed < 0.85) {
      if (this._hasLastSample) this._connectNext = false;
      this._hasLastSample = false;
      return;
    }
    this._forward.multiplyScalar(1 / speed);
    this._currentPosition.copy(skier.position).addScaledVector(this._forward, this.leadMeters);

    if (!this._hasLastSample) {
      this._writeSample(this._currentPosition, this._currentNormal, this._forward);
      this._lastPosition.copy(this._currentPosition);
      this._lastNormal.copy(this._currentNormal);
      this._hasLastSample = true;
      return;
    }

    this._travel.subVectors(this._currentPosition, this._lastPosition);
    const distance = this._travel.length();
    if (distance > this.maxSegmentDistanceMeters) {
      this._connectNext = false;
      this._lastPosition.copy(this._currentPosition);
      this._lastNormal.copy(this._currentNormal);
      this._writeSample(this._currentPosition, this._currentNormal, this._forward);
      return;
    }
    if (distance < this.sampleSpacingMeters) return;

    this._forward.copy(this._travel).projectOnPlane(this._currentNormal);
    if (this._forward.lengthSq() < 1e-8) return;
    this._forward.normalize();

    const intervals = Math.floor(distance / this.sampleSpacingMeters);
    let lastAlpha = 0;
    for (let index = 1; index <= intervals; index++) {
      const alpha = Math.min(1, index * this.sampleSpacingMeters / distance);
      this._samplePosition.lerpVectors(this._lastPosition, this._currentPosition, alpha);
      this._sampleNormal.lerpVectors(this._lastNormal, this._currentNormal, alpha).normalize();
      this._writeSample(this._samplePosition, this._sampleNormal, this._forward);
      lastAlpha = alpha;
    }

    if (lastAlpha > 0) {
      this._lastPosition.copy(this._samplePosition);
      this._lastNormal.copy(this._sampleNormal);
    }
  }

  setVisible(visible) {
    this.group.visible = !!visible;
  }

  clear() {
    this.sampleCount = 0;
    this._hasLastSample = false;
    this._connectNext = true;
    this._lastWorldSample.set(0, 0, 0);
    this._lastSpawnSignature = '';
    this.disconnectedSegments.clear();
    this.positions.fill(0);
    this.normals.fill(0);
    this.colors.fill(0);
    this.indices.set(this._buildIndices(this.capacity));
    for (const name of ['position', 'normal', 'color']) {
      const attribute = this.geometry.getAttribute(name);
      this._markAttributeRange(attribute, 0, attribute.array.length);
    }
    this._markAttributeRange(this.geometry.getIndex(), 0, this.indices.length);
    this.geometry.setDrawRange(0, 0);
  }

  getStats() {
    return {
      sampleCount: this.sampleCount,
      segmentCount: Math.max(0, this.sampleCount - 1),
      capacity: this.capacity,
      maxSamples: this.capacity,
      vertices: this.sampleCount * VERTICES_PER_SAMPLE,
      indices: Math.max(0, this.sampleCount - 1) * INDICES_PER_SEGMENT,
      disconnectedSegments: this.disconnectedSegments.size,
      leadMeters: this.leadMeters,
      maxSegmentDistanceMeters: this.maxSegmentDistanceMeters,
      coordinateSpace: 'world-input-to-group-local',
      lastSampleWorld: this.sampleCount ? this._lastWorldSample.toArray().map(value => Number(value.toFixed(3))) : null,
      fadeStartMeters: this.fadeStartMeters,
      maxLengthMeters: this.maxTrailLengthMeters,
      trailLengthMeters: Math.min(this.maxTrailLengthMeters, Math.max(0, this.sampleCount - 1) * this.sampleSpacingMeters)
    };
  }

  dispose() {
    this.scene.remove(this.group);
    this.geometry.dispose();
    this.material.dispose();
  }
}
