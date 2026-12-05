import * as THREE from 'three';

const VERTICES_PER_SEGMENT = 24; // two skis × two colour bands × two triangles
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
 * Bounded skier grooves made from independent, non-indexed quads.
 *
 * Every interval is its own pair of ski-groove strips. There are no shared
 * ribbon vertices, no mutable index buffer and no degenerate triangles used
 * to hide gaps. A gap (airborne, lift, respawn or teleport) simply has no
 * segment connecting the samples on either side.
 *
 * Physics coordinates are world-space. The mesh remains a child of the scene
 * and each generated vertex is converted to the mesh group's local frame.
 */
export class SkiSnowTrailSystem {
  constructor(scene, {
    sampleSpacingMeters = 0.30,
    maxLengthMeters = 200,
    fadeStartMeters = 155,
    leadMeters = 1.0,
    skiSeparationMeters = TRACK_SEPARATION_METERS,
    trackHalfWidthMeters = TRACK_HALF_WIDTH_METERS
  } = {}) {
    if (!scene?.add) throw new TypeError('SkiSnowTrailSystem requires a THREE.Scene-like object.');

    this.scene = scene;
    this.sampleSpacingMeters = clampNumber(sampleSpacingMeters, 0.30, 0.12, 1.0);
    this.maxLengthMeters = clampNumber(maxLengthMeters, 200, this.sampleSpacingMeters, 2000);
    this.capacity = Math.max(2, Math.floor(this.maxLengthMeters / this.sampleSpacingMeters) + 1);
    this.maxTrailLengthMeters = (this.capacity - 1) * this.sampleSpacingMeters;
    this.maxSegments = this.capacity - 1;
    this.fadeStartMeters = clampNumber(fadeStartMeters, 155, 0, Math.max(0, this.maxTrailLengthMeters - 0.01));
    this.leadMeters = clampNumber(leadMeters, 1.0, 0, 5);
    this.skiSeparationMeters = clampNumber(skiSeparationMeters, TRACK_SEPARATION_METERS, 0.2, 0.8);
    this.trackHalfWidthMeters = clampNumber(trackHalfWidthMeters, TRACK_HALF_WIDTH_METERS, 0.025, 0.12);

    this.samples = [];
    this._hasLastSample = false;
    this._connectNext = false;
    this._lastPosition = new THREE.Vector3();
    this._lastNormal = new THREE.Vector3(0, 1, 0);
    this._currentPosition = new THREE.Vector3();
    this._targetNormal = new THREE.Vector3(0, 1, 0);
    this._samplePosition = new THREE.Vector3();
    this._sampleNormal = new THREE.Vector3(0, 1, 0);
    this._sampleStartPosition = new THREE.Vector3();
    this._sampleStartNormal = new THREE.Vector3(0, 1, 0);
    this._forward = new THREE.Vector3();
    this._travel = new THREE.Vector3();
    this._segmentNormal = new THREE.Vector3(0, 1, 0);
    this._segmentTangent = new THREE.Vector3(0, 0, -1);
    this._rightA = new THREE.Vector3(1, 0, 0);
    this._rightB = new THREE.Vector3(1, 0, 0);
    this._vertexScratch = new THREE.Vector3();
    this._worldToLocal = new THREE.Matrix4();
    this._terrainRef = null;
    this._lastSpawnSignature = '';
    this._wasActive = false;
    this._lastSpeed = 0;
    this._vertexCursor = 0;
    this._connectedSegmentCount = 0;
    this._disconnectedSegmentCount = 0;
    this._trailLengthMeters = 0;

    this._startCrossSection = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    this._endCrossSection = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];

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

    this.positions = new Float32Array(this.maxSegments * VERTICES_PER_SEGMENT * 3);
    this.colors = new Float32Array(this.maxSegments * VERTICES_PER_SEGMENT * 4);
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('color', new THREE.BufferAttribute(this.colors, 4).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setDrawRange(0, 0);

    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = 'Skier_Dynamic_Snow_Grooves';
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.renderOrder = 4;
    this.group.add(this.mesh);
    this.scene.add(this.group);
  }

  _getSpawnSignature(skier) {
    const info = skier?.lastSpawnInfo;
    if (!info || typeof info !== 'object') return '';
    const raw = info.position;
    const position = Array.isArray(raw)
      ? raw.map(value => Number(value).toFixed(2)).join(',')
      : raw && typeof raw === 'object'
        ? [raw.x, raw.y, raw.z].map(value => Number(value).toFixed(2)).join(',')
        : '';
    return [
      String(info.terrainName || ''),
      position,
      String(info.spawnType || ''),
      String(info.slot || '')
    ].join('|');
  }

  _prepareCoordinateFrame() {
    this.group.updateWorldMatrix(true, false);
    this._worldToLocal.copy(this.group.matrixWorld).invert();
  }

  _appendSample(position, normal, forward, connectFromPrevious) {
    const sample = {
      position: position.clone(),
      normal: normal.clone().normalize(),
      forward: forward.clone().normalize(),
      connectFromPrevious: !!connectFromPrevious
    };
    if (sample.normal.y < 0) sample.normal.negate();

    this.samples.push(sample);
    while (this.samples.length > this.capacity) {
      this.samples.shift();
      if (this.samples.length) this.samples[0].connectFromPrevious = false;
    }

    // Include unrendered gaps in trail age so teleporting cannot preserve a
    // fresh-looking 200 m tail behind the new spawn.
    let length = 0;
    for (let index = 1; index < this.samples.length; index++) {
      length += this.samples[index].position.distanceTo(this.samples[index - 1].position);
    }
    while (this.samples.length > 1 && length > this.maxTrailLengthMeters) {
      const firstGap = this.samples[1].position.distanceTo(this.samples[0].position);
      length -= firstGap;
      this.samples.shift();
      this.samples[0].connectFromPrevious = false;
    }

    // Do not change the interpolation origin here. Several samples can be
    // emitted from one frame, and all of them must interpolate against the
    // same previous-frame endpoint.
    this._connectNext = true;
  }

  _fadeAlpha(ageMeters) {
    const fadeRange = Math.max(0.01, this.maxTrailLengthMeters - this.fadeStartMeters);
    const fade = THREE.MathUtils.clamp((ageMeters - this.fadeStartMeters) / fadeRange, 0, 1);
    return 1 - fade;
  }

  _emitVertex(worldPosition, color, alpha) {
    this._vertexScratch.copy(worldPosition).applyMatrix4(this._worldToLocal);
    const positionOffset = this._vertexCursor * 3;
    this.positions[positionOffset] = this._vertexScratch.x;
    this.positions[positionOffset + 1] = this._vertexScratch.y;
    this.positions[positionOffset + 2] = this._vertexScratch.z;

    const colorOffset = this._vertexCursor * 4;
    this.colors[colorOffset] = color.r;
    this.colors[colorOffset + 1] = color.g;
    this.colors[colorOffset + 2] = color.b;
    this.colors[colorOffset + 3] = alpha;
    this._vertexCursor++;
  }

  _emitTriangle(a, b, c, colorA, alphaA, colorB, alphaB, colorC, alphaC) {
    this._emitVertex(a, colorA, alphaA);
    this._emitVertex(b, colorB, alphaB);
    this._emitVertex(c, colorC, alphaC);
  }

  _writeSegment(start, end, alphaStart, alphaEnd) {
    this._segmentNormal.copy(start.normal).add(end.normal);
    if (this._segmentNormal.lengthSq() < 1e-8) this._segmentNormal.set(0, 1, 0);
    else this._segmentNormal.normalize();

    this._segmentTangent.subVectors(end.position, start.position).projectOnPlane(this._segmentNormal);
    if (this._segmentTangent.lengthSq() < 1e-8) {
      this._segmentTangent.copy(end.forward || start.forward).projectOnPlane(this._segmentNormal);
    }
    if (this._segmentTangent.lengthSq() < 1e-8) return false;
    this._segmentTangent.normalize();

    this._rightA.crossVectors(this._segmentTangent, start.normal).normalize();
    this._rightB.crossVectors(this._segmentTangent, end.normal).normalize();
    if (this._rightA.lengthSq() < 1e-8) this._rightA.set(1, 0, 0);
    if (this._rightB.lengthSq() < 1e-8) this._rightB.copy(this._rightA);
    if (this._rightA.dot(this._rightB) < 0) this._rightB.negate();

    for (let lane = 0; lane < 2; lane++) {
      const laneOffset = (lane === 0 ? -1 : 1) * this.skiSeparationMeters * 0.5;
      for (let column = 0; column < 3; column++) {
        const lateral = laneOffset + SAMPLE_OFFSETS_METERS[column] / TRACK_HALF_WIDTH_METERS * this.trackHalfWidthMeters;
        this._startCrossSection[column].copy(start.position)
          .addScaledVector(this._rightA, lateral)
          .addScaledVector(start.normal, SAMPLE_HEIGHTS_METERS[column]);
        this._endCrossSection[column].copy(end.position)
          .addScaledVector(this._rightB, lateral)
          .addScaledVector(end.normal, SAMPLE_HEIGHTS_METERS[column]);
      }

      for (let column = 0; column < 2; column++) {
        const colorA = column === 1 ? GROOVE_COLOR : EDGE_COLOR;
        const colorB = column + 1 === 1 ? GROOVE_COLOR : EDGE_COLOR;
        const a0 = this._startCrossSection[column];
        const a1 = this._startCrossSection[column + 1];
        const b0 = this._endCrossSection[column];
        const b1 = this._endCrossSection[column + 1];

        this._emitTriangle(a0, b0, a1, colorA, alphaStart, colorA, alphaEnd, colorB, alphaStart);
        this._emitTriangle(a1, b0, b1, colorB, alphaStart, colorA, alphaEnd, colorB, alphaEnd);
      }
    }
    return true;
  }

  _rebuildGeometry() {
    this._prepareCoordinateFrame();
    this._vertexCursor = 0;
    this._connectedSegmentCount = 0;
    this._disconnectedSegmentCount = 0;
    this._trailLengthMeters = 0;

    const segments = [];
    let ageMeters = 0;
    for (let index = this.samples.length - 1; index > 0; index--) {
      const newer = this.samples[index];
      const older = this.samples[index - 1];
      const length = newer.position.distanceTo(older.position);
      if (length > 1e-5) {
        this._trailLengthMeters += length;
        if (newer.connectFromPrevious) {
          segments.push({
            start: older,
            end: newer,
            alphaStart: this._fadeAlpha(ageMeters + length),
            alphaEnd: this._fadeAlpha(ageMeters)
          });
        } else {
          this._disconnectedSegmentCount++;
        }
        ageMeters += length;
      }
    }
    this._trailLengthMeters = Math.min(this.maxTrailLengthMeters, this._trailLengthMeters);

    // Rebuild oldest-to-newest. The GPU sees only a contiguous array of
    // independent triangles, so an omitted connection cannot form a long beam.
    segments.reverse();
    for (const segment of segments) {
      if (segment.alphaStart <= 0 && segment.alphaEnd <= 0) continue;
      if (this._writeSegment(segment.start, segment.end, segment.alphaStart, segment.alphaEnd)) {
        this._connectedSegmentCount++;
      }
    }

    const vertexCount = this._vertexCursor;
    this.geometry.setDrawRange(0, vertexCount);
    const positionAttribute = this.geometry.getAttribute('position');
    const colorAttribute = this.geometry.getAttribute('color');
    positionAttribute.clearUpdateRanges();
    colorAttribute.clearUpdateRanges();
    if (vertexCount) {
      positionAttribute.addUpdateRange(0, vertexCount * 3);
      colorAttribute.addUpdateRange(0, vertexCount * 4);
    }
    positionAttribute.needsUpdate = true;
    colorAttribute.needsUpdate = true;
  }

  update(skier, { enabled = true, dt = 1 / 60 } = {}) {
    const active = !!skier?.active;
    const terrain = skier?.terrain || null;
    const spawnSignature = this._getSpawnSignature(skier);

    const newSession = (active && !this._wasActive && this.samples.length > 0);
    const terrainChanged = !!(this._terrainRef && terrain && this._terrainRef !== terrain);
    const spawnChanged = !!(this._lastSpawnSignature && spawnSignature && this._lastSpawnSignature !== spawnSignature);
    if (newSession || terrainChanged || spawnChanged) this.clear();

    if (terrain) this._terrainRef = terrain;
    if (spawnSignature) this._lastSpawnSignature = spawnSignature;
    this._wasActive = active;

    const canDraw = enabled &&
      active &&
      !skier?.liftRide &&
      skier?.lastGroundContact &&
      skier?.airborneWorldY === null &&
      skier.position?.isVector3 &&
      skier.velocity?.isVector3;

    if (!canDraw) {
      this._hasLastSample = false;
      this._connectNext = false;
      this._lastSpeed = 0;
      return;
    }

    this._targetNormal.copy(skier.lastGroundNormal?.isVector3 ? skier.lastGroundNormal : new THREE.Vector3(0, 1, 0));
    if (this._targetNormal.lengthSq() < 1e-8) this._targetNormal.set(0, 1, 0);
    else this._targetNormal.normalize();
    if (this._targetNormal.y < 0) this._targetNormal.negate();

    this._forward.copy(skier.velocity).projectOnPlane(this._targetNormal);
    const speed = this._forward.length();
    if (speed < 0.85) {
      this._hasLastSample = false;
      this._connectNext = false;
      this._lastSpeed = speed;
      return;
    }
    this._forward.multiplyScalar(1 / speed);
    this._currentPosition.copy(skier.position).addScaledVector(this._forward, this.leadMeters);

    if (!this._hasLastSample) {
      this._appendSample(this._currentPosition, this._targetNormal, this._forward, false);
      this._lastPosition.copy(this._currentPosition);
      this._lastNormal.copy(this._targetNormal);
      this._hasLastSample = true;
      this._lastSpeed = speed;
      this._rebuildGeometry();
      return;
    }

    this._travel.subVectors(this._currentPosition, this._lastPosition);
    const distance = this._travel.length();
    const frameSeconds = clampNumber(dt, 1 / 60, 1 / 240, 0.04);
    const maximumExpectedStep = Math.max(
      1.35,
      Math.min(4.0, Math.max(speed, this._lastSpeed) * frameSeconds * 1.5 + 0.45)
    );

    if (distance > maximumExpectedStep) {
      // Do not connect a movement that physics could not have produced this frame.
      this._appendSample(this._currentPosition, this._targetNormal, this._forward, false);
      this._lastPosition.copy(this._currentPosition);
      this._lastNormal.copy(this._targetNormal);
      this._hasLastSample = true;
      this._lastSpeed = speed;
      this._rebuildGeometry();
      return;
    }
    if (distance < this.sampleSpacingMeters) {
      this._lastSpeed = speed;
      return;
    }

    this._forward.copy(this._travel).projectOnPlane(this._targetNormal);
    if (this._forward.lengthSq() < 1e-8) {
      this._hasLastSample = false;
      this._connectNext = false;
      this._lastSpeed = speed;
      return;
    }
    this._forward.normalize();

    const intervals = Math.floor(distance / this.sampleSpacingMeters);
    this._sampleStartPosition.copy(this._lastPosition);
    this._sampleStartNormal.copy(this._lastNormal);
    let lastAlpha = 0;
    for (let index = 1; index <= intervals; index++) {
      const alpha = Math.min(1, index * this.sampleSpacingMeters / distance);
      this._samplePosition.lerpVectors(this._sampleStartPosition, this._currentPosition, alpha);
      this._sampleNormal.lerpVectors(this._sampleStartNormal, this._targetNormal, alpha);
      if (this._sampleNormal.lengthSq() < 1e-8) this._sampleNormal.copy(this._targetNormal);
      else this._sampleNormal.normalize();
      this._appendSample(this._samplePosition, this._sampleNormal, this._forward, this._connectNext);
      lastAlpha = alpha;
    }

    if (lastAlpha > 0) {
      this._lastPosition.copy(this._samplePosition);
      this._lastNormal.copy(this._sampleNormal);
      this._hasLastSample = true;
      this._rebuildGeometry();
    }
    this._lastSpeed = speed;
  }

  setVisible(visible) {
    this.group.visible = !!visible;
  }

  clear() {
    this.samples.length = 0;
    this._hasLastSample = false;
    this._connectNext = false;
    this._lastPosition.set(0, 0, 0);
    this._lastNormal.set(0, 1, 0);
    this._terrainRef = null;
    this._lastSpawnSignature = '';
    this._lastSpeed = 0;
    this._vertexCursor = 0;
    this._connectedSegmentCount = 0;
    this._disconnectedSegmentCount = 0;
    this._trailLengthMeters = 0;
    this.positions.fill(0);
    this.colors.fill(0);
    this.geometry.setDrawRange(0, 0);
    const positionAttribute = this.geometry.getAttribute('position');
    const colorAttribute = this.geometry.getAttribute('color');
    positionAttribute.clearUpdateRanges();
    colorAttribute.clearUpdateRanges();
    positionAttribute.addUpdateRange(0, this.positions.length);
    colorAttribute.addUpdateRange(0, this.colors.length);
    positionAttribute.needsUpdate = true;
    colorAttribute.needsUpdate = true;
  }

  getStats() {
    return {
      sampleCount: this.samples.length,
      segmentCount: this._connectedSegmentCount,
      disconnectedSegments: this._disconnectedSegmentCount,
      capacity: this.capacity,
      maxSamples: this.capacity,
      vertices: this._vertexCursor,
      indices: 0,
      leadMeters: this.leadMeters,
      maxTrailLengthMeters: this.maxTrailLengthMeters,
      fadeStartMeters: this.fadeStartMeters,
      coordinateSpace: 'world-input-to-scene-local',
      lastSampleWorld: this.samples.length
        ? this.samples[this.samples.length - 1].position.toArray().map(value => Number(value.toFixed(3)))
        : null,
      trailLengthMeters: this._trailLengthMeters
    };
  }

  dispose() {
    this.scene.remove(this.group);
    this.geometry.dispose();
    this.material.dispose();
  }
}
