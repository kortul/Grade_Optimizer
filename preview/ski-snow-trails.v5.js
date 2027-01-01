import * as THREE from 'three';

const VERTICES_PER_SEGMENT = 24; // two skis × two colour bands × two triangles
const TRACK_SEPARATION_METERS = 0.36;
const TRACK_HALF_WIDTH_METERS = 0.065;
const SAMPLE_HEIGHTS_METERS = [0.012, 0.004, 0.012];

const EDGE_COLOR = new THREE.Color(0xf7fbff);
const GROOVE_COLOR = new THREE.Color(0x8ba7c0);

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
    this._right = new THREE.Vector3();
    this._outgoing = new THREE.Vector3();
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
    if (this._cachedFrame?.equals(this.group.matrixWorld)) return;
    this._cachedFrame = this.group.matrixWorld.clone();
    this._worldToLocal.copy(this.group.matrixWorld).invert();
    for (const sample of this.samples) sample.section = null;
  }

  _appendSample(position, normal, forward, connectFromPrevious) {
    const sample = {
      skid:this.skid||0,
      edge:this.edge||0,
      position: position.clone(),
      normal: normal.clone().normalize(),
      forward: forward.clone().normalize(),
      connectFromPrevious: !!connectFromPrevious
    };
    if (sample.normal.y < 0) sample.normal.negate();

    const previous = this.samples.at(-1);
    sample.distance = previous ? previous.position.distanceTo(position) : 0;
    sample.section = null;
    // Only the last endpoint becomes an interior join when extending a run.
    if (previous && sample.connectFromPrevious) previous.section = null;
    this.samples.push(sample);
    this._trailLengthMeters += sample.distance;

    // Gaps age the trail too, but never produce geometry.
    while (this.samples.length > 1 && (this.samples.length > this.capacity ||
           this._trailLengthMeters > this.maxTrailLengthMeters + 1e-7)) {
      this.samples.shift();
      const first = this.samples[0];
      this._trailLengthMeters -= first.distance;
      first.distance = 0;
      first.connectFromPrevious = false;
      first.section = null;
    }

    // Do not change the interpolation origin here. Several samples can be
    // emitted from one frame, and all of them must interpolate against the
    // same previous-frame endpoint.
    this._connectNext = true;
  }

  _fadeAlpha(ageMeters) {
    const fadeRange = Math.max(0.01, this.maxTrailLengthMeters - this.fadeStartMeters);
    const fade = THREE.MathUtils.clamp((ageMeters - this.fadeStartMeters) / fadeRange, 0, 1);
    return 1 - fade * fade * (3 - 2 * fade);
  }

  // Adjacent quads copy the same six points, even on a banked turn.
  // Blend directions only within a continuous run, never across a jump.
  _section(index) {
    const sample = this.samples[index];
    if (sample.section) return sample.section;
    const { position, normal } = sample;
    const next = this.samples[index + 1];
    const right = this._right.set(0, 0, 0);
    if (sample.connectFromPrevious) {
      right.subVectors(position, this.samples[index - 1].position).normalize();
    }
    if (next?.connectFromPrevious) {
      right.add(this._outgoing.subVectors(next.position, position).normalize());
    }
    if (right.lengthSq() < 1e-8) right.copy(sample.forward);
    right.cross(normal).normalize();
    if (right.lengthSq() < 1e-8) right.set(1, 0, 0);

    const section = new Float32Array(18);
    for (let lane = 0; lane < 2; lane++) {
      const offset = (lane - 0.5) * this.skiSeparationMeters;
      for (let column = 0; column < 3; column++) {
        // Retain the load at imprint time. The outside ski cuts a wider lip.
        const load=Math.max(0,(lane*2-1)*sample.edge);
        const width=this.trackHalfWidthMeters*(.81+1.15*sample.skid+.42*load);
        const lateral=offset+(column-1)*width;
        this._vertexScratch.copy(position).addScaledVector(right, lateral)
          .addScaledVector(normal, SAMPLE_HEIGHTS_METERS[column]+(column===1?0:.013*(sample.skid+load)))
          .applyMatrix4(this._worldToLocal).toArray(section, lane * 9 + column * 3);
      }
    }
    sample.section = section;
    return section;
  }

  _emitVertex(section, point, alpha) {
    const vertex = this._vertexCursor++;
    const offset = point * 3;
    this.positions[vertex * 3] = section[offset];
    this.positions[vertex * 3 + 1] = section[offset + 1];
    this.positions[vertex * 3 + 2] = section[offset + 2];
    const color = point % 3 === 1 ? GROOVE_COLOR : EDGE_COLOR;
    color.toArray(this.colors, vertex * 4);
    this.colors[vertex * 4 + 3] = alpha;
  }

  _writeSegment(start, end, alphaStart, alphaEnd) {
    for (let lane = 0; lane < 2; lane++) {
      for (let column = 0; column < 2; column++) {
        const a = lane * 3 + column;
        this._emitVertex(start, a, alphaStart);
        this._emitVertex(end, a, alphaEnd);
        this._emitVertex(start, a + 1, alphaStart);
        this._emitVertex(start, a + 1, alphaStart);
        this._emitVertex(end, a, alphaEnd);
        this._emitVertex(end, a + 1, alphaEnd);
      }
    }
  }

  _rebuildGeometry() {
    this._prepareCoordinateFrame();
    this._vertexCursor = 0;
    this._connectedSegmentCount = 0;
    this._disconnectedSegmentCount = 0;
    let age = this._trailLengthMeters;
    for (let index = 1; index < this.samples.length; index++) {
      const sample = this.samples[index];
      const startAge = age;
      age -= sample.distance;
      if (sample.distance <= 1e-5) continue;
      if (!sample.connectFromPrevious) {
        this._disconnectedSegmentCount++;
        continue;
      }
      this._writeSegment(this._section(index - 1), this._section(index),
        this._fadeAlpha(startAge), this._fadeAlpha(age));
      this._connectedSegmentCount++;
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
    this.edge=THREE.MathUtils.clamp((skier.skiSteerAngle||0)/.46,-1,1);
    this.skid=skier.snowBraking?1:Math.min(.5,Math.abs(this.edge)*speed/40);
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
