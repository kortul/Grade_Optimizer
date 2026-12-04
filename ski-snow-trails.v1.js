import * as THREE from 'three';

const VERTICES_PER_SAMPLE = 6;
const INDICES_PER_SEGMENT = 24;
const TRACK_SEPARATION_METERS = 0.36;
const TRACK_HALF_WIDTH_METERS = 0.065;
// Keep the full ribbon a few millimetres above the piste to avoid z-fighting;
// the darker centre sits below the bright lips and reads as a pressed groove.
const SAMPLE_HEIGHTS_METERS = [0.012, 0.004, 0.012];
const SAMPLE_OFFSETS_METERS = [-TRACK_HALF_WIDTH_METERS, 0, TRACK_HALF_WIDTH_METERS];

const EDGE_COLOR = new THREE.Color(0xf7fbff);
const GROOVE_COLOR = new THREE.Color(0x536e82);

/**
 * Lightweight, UV-free ski grooves for the WebGPU resort preview.
 *
 * The piste mesh is never modified. Two small world-space ribbons follow the
 * skier's ground-contact path and are written incrementally into one dynamic
 * BufferGeometry. The material is a regular MeshStandardMaterial, so the same
 * geometry can also be rendered by the WebGL compatibility path.
 */
export class SkiSnowTrailSystem {
  constructor(scene, {
    sampleSpacingMeters = 0.30,
    initialCapacity = 1024,
    skiSeparationMeters = TRACK_SEPARATION_METERS,
    trackHalfWidthMeters = TRACK_HALF_WIDTH_METERS
  } = {}) {
    if (!scene?.add) throw new TypeError('SkiSnowTrailSystem requires a THREE.Scene-like object.');

    this.scene = scene;
    this.sampleSpacingMeters = THREE.MathUtils.clamp(Number(sampleSpacingMeters) || 0.30, 0.12, 1.0);
    this.skiSeparationMeters = THREE.MathUtils.clamp(Number(skiSeparationMeters) || TRACK_SEPARATION_METERS, 0.2, 0.8);
    this.trackHalfWidthMeters = THREE.MathUtils.clamp(Number(trackHalfWidthMeters) || TRACK_HALF_WIDTH_METERS, 0.025, 0.12);
    this.capacity = Math.max(16, Math.floor(Number(initialCapacity) || 1024));
    this.sampleCount = 0;
    this._hasLastSample = false;
    this._connectNext = true;
    this.disconnectedSegments = new Set();
    this._lastPosition = new THREE.Vector3();
    this._lastNormal = new THREE.Vector3(0, 1, 0);

    this.group = new THREE.Group();
    this.group.name = 'GradeOptimizer_Ski_Snow_Trails';
    this.group.visible = true;

    this.material = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 1,
      metalness: 0,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.94,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1
    });
    this._allocateGeometry(this.capacity, false);

    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = 'Skier_Dynamic_Snow_Grooves';
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.renderOrder = 4;
    this.group.add(this.mesh);
    this.scene.add(this.group);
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

  _allocateGeometry(capacity, preserve) {
    const previous = this.geometry;
    const previousPositions = this.positions;
    const previousNormals = this.normals;
    const previousColors = this.colors;

    this.capacity = capacity;
    this.positions = new Float32Array(capacity * VERTICES_PER_SAMPLE * 3);
    this.normals = new Float32Array(capacity * VERTICES_PER_SAMPLE * 3);
    this.colors = new Float32Array(capacity * VERTICES_PER_SAMPLE * 3);
    if (preserve && previousPositions) {
      this.positions.set(previousPositions.subarray(0, this.sampleCount * VERTICES_PER_SAMPLE * 3));
      this.normals.set(previousNormals.subarray(0, this.sampleCount * VERTICES_PER_SAMPLE * 3));
      this.colors.set(previousColors.subarray(0, this.sampleCount * VERTICES_PER_SAMPLE * 3));
    }

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('normal', new THREE.BufferAttribute(this.normals, 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('color', new THREE.BufferAttribute(this.colors, 3).setUsage(THREE.DynamicDrawUsage));
    this.indices = this._buildIndices(capacity);
    this.geometry.setIndex(new THREE.BufferAttribute(this.indices, 1).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setDrawRange(0, Math.max(0, this.sampleCount - 1) * INDICES_PER_SEGMENT);

    if (this.mesh) this.mesh.geometry = this.geometry;
    if (previous && previous !== this.geometry) previous.dispose();
  }

  _ensureCapacity(requiredSamples) {
    if (requiredSamples <= this.capacity) return;
    let nextCapacity = this.capacity;
    while (nextCapacity < requiredSamples) nextCapacity *= 2;
    this._allocateGeometry(nextCapacity, true);
  }

  _writeSample(position, normal, forward) {
    const sampleIndex = this.sampleCount;
    this._ensureCapacity(sampleIndex + 1);
    if (sampleIndex > 0 && !this._connectNext) {
      const segmentStart = sampleIndex - 1;
      this.disconnectedSegments.add(segmentStart);
      const indexOffset = segmentStart * INDICES_PER_SEGMENT;
      const degenerateVertex = sampleIndex * VERTICES_PER_SAMPLE;
      this.indices.fill(degenerateVertex, indexOffset, indexOffset + INDICES_PER_SEGMENT);
      const indexAttribute = this.geometry.getIndex();
      indexAttribute.addUpdateRange(indexOffset, INDICES_PER_SEGMENT);
      indexAttribute.needsUpdate = true;
    }

    const normalizedNormal = normal.clone();
    if (!Number.isFinite(normalizedNormal.lengthSq()) || normalizedNormal.lengthSq() < 1e-8) {
      normalizedNormal.set(0, 1, 0);
    } else {
      normalizedNormal.normalize();
      if (normalizedNormal.y < 0) normalizedNormal.negate();
    }

    const tangent = forward.clone().projectOnPlane(normalizedNormal);
    if (tangent.lengthSq() < 1e-8) tangent.set(0, 0, -1).projectOnPlane(normalizedNormal);
    if (tangent.lengthSq() < 1e-8) tangent.set(1, 0, 0).projectOnPlane(normalizedNormal);
    tangent.normalize();
    const right = new THREE.Vector3().crossVectors(tangent, normalizedNormal).normalize();
    if (right.lengthSq() < 1e-8) right.set(1, 0, 0);

    const baseVertex = sampleIndex * VERTICES_PER_SAMPLE;
    for (let lane = 0; lane < 2; lane++) {
      const laneSide = lane === 0 ? -1 : 1;
      const laneCenter = position.clone().addScaledVector(right, laneSide * this.skiSeparationMeters * 0.5);
      for (let column = 0; column < 3; column++) {
        const vertex = baseVertex + lane * 3 + column;
        const scalar = vertex * 3;
        const vertexPosition = laneCenter
          .clone()
          .addScaledVector(right, SAMPLE_OFFSETS_METERS[column] / TRACK_HALF_WIDTH_METERS * this.trackHalfWidthMeters)
          .addScaledVector(normalizedNormal, SAMPLE_HEIGHTS_METERS[column]);

        this.positions[scalar] = vertexPosition.x;
        this.positions[scalar + 1] = vertexPosition.y;
        this.positions[scalar + 2] = vertexPosition.z;
        this.normals[scalar] = normalizedNormal.x;
        this.normals[scalar + 1] = normalizedNormal.y;
        this.normals[scalar + 2] = normalizedNormal.z;

        const color = column === 1 ? GROOVE_COLOR : EDGE_COLOR;
        this.colors[scalar] = color.r;
        this.colors[scalar + 1] = color.g;
        this.colors[scalar + 2] = color.b;
      }
    }

    const start = sampleIndex * VERTICES_PER_SAMPLE * 3;
    for (const name of ['position', 'normal', 'color']) {
      const attribute = this.geometry.getAttribute(name);
      attribute.addUpdateRange(start, VERTICES_PER_SAMPLE * 3);
      attribute.needsUpdate = true;
    }

    this.sampleCount++;
    this._connectNext = true;
    this.geometry.setDrawRange(0, Math.max(0, this.sampleCount - 1) * INDICES_PER_SEGMENT);
  }

  /**
   * Add samples from a SkierController after its physics update for the frame.
   * Long frame-to-frame movement is interpolated, so high speeds do not leave
   * visible gaps in the grooves.
   */
  update(skier, { enabled = true } = {}) {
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

    const normal = skier.lastGroundNormal?.isVector3
      ? skier.lastGroundNormal.clone().normalize()
      : new THREE.Vector3(0, 1, 0);
    if (normal.y < 0) normal.negate();

    const speed = skier.velocity.clone().projectOnPlane(normal).length();
    if (speed < 0.85) {
      if (this._hasLastSample) this._connectNext = false;
      this._hasLastSample = false;
      return;
    }

    const currentPosition = skier.position;
    const velocityForward = skier.velocity.clone().projectOnPlane(normal);
    if (velocityForward.lengthSq() < 1e-8) {
      this._hasLastSample = false;
      return;
    }
    velocityForward.normalize();

    if (!this._hasLastSample) {
      this._writeSample(currentPosition, normal, velocityForward);
      this._lastPosition.copy(currentPosition);
      this._lastNormal.copy(normal);
      this._hasLastSample = true;
      return;
    }

    const travel = new THREE.Vector3().subVectors(currentPosition, this._lastPosition);
    const distance = travel.length();
    // Respawns / teleports should start a new path rather than draw a long chord.
    if (distance > 12) {
      this._connectNext = false;
      this._lastPosition.copy(currentPosition);
      this._lastNormal.copy(normal);
      this._writeSample(currentPosition, normal, velocityForward);
      return;
    }
    if (distance < this.sampleSpacingMeters) return;

    const forward = travel.clone().projectOnPlane(normal);
    if (forward.lengthSq() < 1e-8) return;
    forward.normalize();

    const intervals = Math.floor(distance / this.sampleSpacingMeters);
    let lastAlpha = 0;
    const samplePosition = new THREE.Vector3();
    const sampleNormal = new THREE.Vector3();
    for (let index = 1; index <= intervals; index++) {
      const alpha = Math.min(1, index * this.sampleSpacingMeters / distance);
      samplePosition.lerpVectors(this._lastPosition, currentPosition, alpha);
      sampleNormal.lerpVectors(this._lastNormal, normal, alpha).normalize();
      this._writeSample(samplePosition, sampleNormal, forward);
      lastAlpha = alpha;
    }

    if (lastAlpha > 0) {
      this._lastPosition.copy(samplePosition);
      this._lastNormal.copy(sampleNormal);
    }
  }

  setVisible(visible) {
    this.group.visible = !!visible;
  }

  clear() {
    this.sampleCount = 0;
    this._hasLastSample = false;
    this._connectNext = true;
    this.disconnectedSegments.clear();
    this._allocateGeometry(this.capacity, false);
  }

  getStats() {
    return {
      sampleCount: this.sampleCount,
      segmentCount: Math.max(0, this.sampleCount - 1),
      capacity: this.capacity,
      vertices: this.sampleCount * VERTICES_PER_SAMPLE,
      indices: Math.max(0, this.sampleCount - 1) * INDICES_PER_SEGMENT,
      disconnectedSegments: this.disconnectedSegments.size
    };
  }

  dispose() {
    this.scene.remove(this.group);
    this.geometry.dispose();
    this.material.dispose();
  }
}
