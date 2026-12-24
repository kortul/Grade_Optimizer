import {isSkierRouteCurveAllowedForQueue} from './skier-route-queue.v3.js?v=1';
const PISTE_TRACK_CELL_SIZE=20;
function extractPisteIdentity(curve){
  const sources=[curve?.name,curve?.id,curve?.sourcePath].filter(Boolean).map(value=>String(value).toUpperCase());
  for(const source of sources){
    const match=source.match(/(?:^|[^A-Z0-9])([ABCGUTH])\s*[-_\s]?\s*0*(\d{1,2})(?=$|[^A-Z0-9])/);
    if(match)return {label:match[1]+String(Number(match[2])),group:match[1]};
    const standaloneC=source.match(/(?:^|[^A-Z0-9])C(?=$|[^A-Z0-9])/);
    if(standaloneC)return {label:'C',group:'C'};
  }
  return null;
}

function buildPisteIndex(curves,coords){
  const cellSize=PISTE_TRACK_CELL_SIZE;
  const cells=new Map();
  let curveCount=0,segmentCount=0;
  const addSegment=segment=>{
    const minX=Math.min(segment.ax,segment.bx),maxX=Math.max(segment.ax,segment.bx);
    const minZ=Math.min(segment.az,segment.bz),maxZ=Math.max(segment.az,segment.bz);
    const ix0=Math.floor(minX/cellSize),ix1=Math.floor(maxX/cellSize);
    const iz0=Math.floor(minZ/cellSize),iz1=Math.floor(maxZ/cellSize);
    for(let iz=iz0;iz<=iz1;iz++){
      for(let ix=ix0;ix<=ix1;ix++){
        const key=ix+','+iz;
        let bucket=cells.get(key);
        if(!bucket){bucket=[];cells.set(key,bucket);}
        bucket.push(segment);
      }
    }
    segmentCount++;
  };
  // The exported centerlines are densely sampled; keep a 2m polyline for
  // nearest-piste guidance instead of indexing tens of thousands of tiny
  // segments per slope. This keeps the per-frame resort-wide query inexpensive.
  const sampleSpacingMeters=2;
  let offset=0;
  for(const curve of (Array.isArray(curves)?curves:[])){
    const start=offset;
    if(coords)offset+=curve.points*3;
    // Skier mode is Queue 1 only: exclude Queue 2 duplicates before building
    // the resort-wide nearest-piste index used by tracking and physics assist.
    if(!isSkierRouteCurveAllowedForQueue(curve,'queue1'))continue;
    const identity=extractPisteIdentity(curve);
    const points=coords?{length:curve.points}:curve.points||[];
    if(!identity||points.length<2)continue;
    let previousRaw=null,sampleAnchor=null,untilNextSample=sampleSpacingMeters,validSegments=0;
    for(let n=0;n<points.length;n++){
      const raw=coords?[coords[start+n*3],0,coords[start+n*3+2]]:points[n];
      if(!Array.isArray(raw)||raw.length<3)continue;
      const point={x:Number(raw[0]),z:Number(raw[2])};
      if(!Number.isFinite(point.x)||!Number.isFinite(point.z))continue;
      if(!previousRaw){
        previousRaw=point;sampleAnchor=point;continue;
      }
      const dx=point.x-previousRaw.x,dz=point.z-previousRaw.z;
      const length=Math.hypot(dx,dz);
      if(length<1e-6){previousRaw=point;continue;}
      let travelled=0;
      while(travelled+untilNextSample<=length+1e-8){
        travelled+=untilNextSample;
        const t=Math.max(0,Math.min(1,travelled/length));
        const sample={x:previousRaw.x+dx*t,z:previousRaw.z+dz*t};
        const segmentLength=Math.hypot(sample.x-sampleAnchor.x,sample.z-sampleAnchor.z);
        if(segmentLength>0.02){
          addSegment({
            label:identity.label,group:identity.group,
            ax:sampleAnchor.x,az:sampleAnchor.z,bx:sample.x,bz:sample.z
          });
          validSegments++;
          sampleAnchor=sample;
        }
        untilNextSample=sampleSpacingMeters;
      }
      untilNextSample-=Math.max(0,length-travelled);
      previousRaw=point;
    }
    if(sampleAnchor&&previousRaw&&Math.hypot(previousRaw.x-sampleAnchor.x,previousRaw.z-sampleAnchor.z)>0.02){
      addSegment({
        label:identity.label,group:identity.group,
        ax:sampleAnchor.x,az:sampleAnchor.z,bx:previousRaw.x,bz:previousRaw.z
      });
      validSegments++;
    }
    if(validSegments)curveCount++;
  }
  return {cellSize,cells,curveCount,segmentCount};
}
export {buildPisteIndex,extractPisteIdentity};
