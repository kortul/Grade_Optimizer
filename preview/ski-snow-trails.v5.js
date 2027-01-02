import {SnowCut} from './snow-cut.mjs';
import * as THREE from 'three';

const TRACK_SEPARATION_METERS = 0.36;
const TRACK_HALF_WIDTH_METERS = 0.065;
// Packed heel, edge cuts and pushed-up loose powder, in half-widths.
const CROSS = [-1.52, -.96, -.61, 0, .61, .96, 1.52];
const TINT = [0xc1cfde,0xffffff,0xbacde0,0x8ea8c3,0xc3d3e2,0xffffff,0xc1cfde].map(hex=>new THREE.Color(hex));
const COLUMNS = CROSS.length, ROW = 2*COLUMNS, INDICES = 12*(COLUMNS-1);

// The renderer clears ranges after upload. Coalesce successive rows so the
// fade zone costs one or two GPU writes, even when it spans the ring split.
function queueRow(attribute,start,count){
  const ranges=attribute.updateRanges,last=ranges.at(-1);
  if(last&&start>=last.start&&start<=last.start+last.count){
    last.count=Math.max(last.count,start+count-last.start);
  }else if(ranges.length>=4){
    attribute.clearUpdateRanges();
    attribute.addUpdateRange(0,attribute.array.length);
  }else attribute.addUpdateRange(start,count);
}

function clampNumber(value, fallback, min, max) {
  const numeric = Number(value);
  return THREE.MathUtils.clamp(Number.isFinite(numeric) ? numeric : fallback, min, max);
}

// Each sampled cross section owns a fixed ring slot. Only the leading join
// and new sections need position and normal writes. The index stream skips
// breaks in contact, including jumps, lifts and teleports.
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
    this._normalToLocal = new THREE.Matrix3();
    this._slot = 0;
    this.cut = new SnowCut();
    this._relief = new Float32Array(COLUMNS);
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

    this.material = new THREE.MeshLambertMaterial({
      color: 0xffffff,
      vertexColors: true,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 1,
      forceSinglePass: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1
    });

    this.positions = new Float32Array(this.capacity * ROW * 3);
    this.colors = new Float32Array(this.capacity * ROW * 4);
    this.normals = new Float32Array(this.positions.length);
    const Index = this.capacity*ROW>65535 ? Uint32Array : Uint16Array;
    this.indices = new Index(this.maxSegments * INDICES);
    this.geometry = new THREE.BufferGeometry();
    for(const [name,data,size] of [['position',this.positions,3],['normal',this.normals,3],['color',this.colors,4]]){
      this.geometry.setAttribute(name,new THREE.BufferAttribute(data,size).setUsage(THREE.DynamicDrawUsage));
    }
    this.geometry.setIndex(new THREE.BufferAttribute(this.indices,1).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setDrawRange(0, 0);

    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = 'Skier_Dynamic_Snow_Grooves';
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = true;
    this.mesh.raycast = ()=>{};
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
    this._normalToLocal.setFromMatrix4(this.group.matrixWorld).transpose();
    this._worldToLocal.copy(this.group.matrixWorld).invert();
    for (const sample of this.samples) sample.section = null;
  }

  _appendSample(position, normal, forward, connectFromPrevious) {
    const sample = {
      slot: this._slot++ % this.capacity,
      kind:this.kind,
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
    sample.odometer=(previous?.odometer||0)+sample.distance;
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

  // Project the same cross section onto both adjacent strips.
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

    const start=sample.slot*ROW;
    const heights=this._relief;
    const loose=sample.kind==='powder';
    sample.cut=sample.kind&&sample.relief>=0 ? [] : null;
    for(let lane=0;lane<2;lane++){
      const sign=2*lane-1;
      const load=Math.max(0,-sign*sample.edge);
      const pressure=.65*sample.skid+.35*load;
      const offset=sign*.5*this.skiSeparationMeters;
      // Preserve the inner channel even during a hard stop. Loose powder
      // piles higher on the outside of the turn, where the edge is loaded.
      const noise=Math.sin(position.x*39+position.z*19+lane*11);
      const width=this.trackHalfWidthMeters*(1.08+1.28*sample.skid+.36*load+(loose ? .4 : 0));
      const reach=Math.min(width,this.skiSeparationMeters*.32);
      const ridge=(.048+.074*pressure+(loose ? .034 : 0))*(1+.18*noise);
      heights[0]=heights[6]=.006+.004*pressure;
      heights[1]=ridge*(lane===0?1:.66);
      heights[5]=ridge*(lane===1?1:.66);
      heights[2]=heights[4]=.026+.004*pressure;
      heights[3]=.018;
      if(sample.cut){
        const depth=(loose ? .083+.066*pressure : .028+.034*pressure)*sample.relief;
        heights[2]=heights[4]=.012-depth*.22;
        heights[3]=.018*(1-sample.relief)-depth;
        sample.cut.push({x:position.x+right.x*offset,z:position.z+right.z*offset,
          y:position.y+right.y*offset,radius:reach*.81*sample.relief});
      }
      for(let j=0;j<COLUMNS;j++){
        const vertex=start+lane*COLUMNS+j;
        const outward=CROSS[j]*sign>0;
        const span=outward?width:reach;
        this._vertexScratch.copy(position).addScaledVector(right,offset+CROSS[j]*span)
          .addScaledVector(normal,heights[j]).applyMatrix4(this._worldToLocal)
          .toArray(this.positions,vertex*3);
        const lo=Math.max(0,j-1),hi=Math.min(COLUMNS-1,j+1);
        const tilt=(heights[lo]-heights[hi])/((CROSS[hi]-CROSS[lo])*span);
        this._vertexScratch.copy(normal).addScaledVector(right,tilt)
          .applyMatrix3(this._normalToLocal).normalize().toArray(this.normals,vertex*3);
        const tint=TINT[j], shade=1+.1*noise-.15*pressure;
        this.colors[vertex*4]=tint.r*shade;
        this.colors[vertex*4+1]=tint.g*shade;
        this.colors[vertex*4+2]=tint.b*shade;
      }
    }
    sample.section=this.positions.subarray(start*3,(start+ROW)*3);
    sample.alpha=-1;
    return sample.section;
  }

  _rebuildGeometry(){
    this._prepareCoordinateFrame();
    const {position,normal,color}=this.geometry.attributes;
    const index=this.geometry.index;
    let age=this._trailLengthMeters,cursor=0;
    this._connectedSegmentCount=this._disconnectedSegmentCount=0;
    let dirty=false,fade=false;
    for(let i=0;i<this.samples.length;i++){
      const sample=this.samples[i],base=sample.slot*ROW;
      age-=sample.distance;
      // Transition back to the distant non-cut ribbon outside the local tile.
      const relief=sample.kind&&sample.connectFromPrevious&&this.samples[i+1]?.connectFromPrevious
        ?THREE.MathUtils.clamp((6.4-age)*1.25,0,1):0;
      if(relief!==sample.relief){sample.section=null;sample.relief=relief}
      if(!sample.section){
        this._section(i);
        queueRow(position,base*3,ROW*3);
        queueRow(normal,base*3,ROW*3);
        dirty=true;
      }
      const alpha=this._fadeAlpha(age);
      if(sample.alpha!==alpha){
        for(let j=0;j<ROW;j++){
          const col=j%COLUMNS;
          this.colors[(base+j)*4+3]=col===0||col===COLUMNS-1 ? 0 : alpha;
        }
        sample.alpha=alpha;
        queueRow(color,base*4,ROW*4);
        fade=true;
      }
      if(!i||sample.distance<=1e-5)continue;
      if(!sample.connectFromPrevious){
        this._disconnectedSegmentCount++;
        continue;
      }
      const prev=this.samples[i-1].slot*ROW;
      for(let j=0;j<ROW;j++){
        if(j%COLUMNS===COLUMNS-1)continue;
        const a=prev+j,b=base+j;
        this.indices[cursor++]=a;
        this.indices[cursor++]=a+1;
        this.indices[cursor++]=b;
        this.indices[cursor++]=b;
        this.indices[cursor++]=a+1;
        this.indices[cursor++]=b+1;
      }
      this._connectedSegmentCount++;
    }
    this._vertexCursor=this._connectedSegmentCount ? ROW*this.samples.length : 0;
    this.geometry.setDrawRange(0,cursor);
    this.cut.rebuild(this.samples);
    if(cursor){
      index.clearUpdateRanges();
      index.addUpdateRange(0,cursor);
      index.needsUpdate=true;
    }
    if(dirty)position.needsUpdate=normal.needsUpdate=true;
    if(fade)color.needsUpdate=true;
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
    this.kind=skier.nextGroundSample?.hit?.snowKind||null;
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
    this.cut.reset();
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
      indices: this.geometry.drawRange.count,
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
    this.cut.dispose();
    this.geometry.dispose();
    this.material.dispose();
  }
}
