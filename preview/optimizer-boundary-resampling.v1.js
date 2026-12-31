function normalizePoint(point,index){
  if(!Array.isArray(point)||point.length<3||!point.slice(0,3).every(Number.isFinite)){
    throw new TypeError('Invalid XYZ point at index '+index+'.');
  }
  return point.slice(0,3).map(Number);
}
function normalizeCount(count){
  const value=Math.floor(Number(count));
  return Number.isFinite(value)?Math.max(2,value):2;
}

/** Resample a path at uniform progress in the horizontal XZ plane.
 * Elevation is interpolated at the matching horizontal station. */
export function resampleByHorizontalLength(points,count){
  if(!Array.isArray(points)||points.length<2)return Array.isArray(points)?points.map((p,i)=>normalizePoint(p,i)):[];
  const source=points.map(normalizePoint);
  const targetCount=normalizeCount(count);
  const segments=[];let total=0;
  for(let i=1;i<source.length;i++){
    const a=source[i-1],b=source[i];
    const length=Math.hypot(b[0]-a[0],b[2]-a[2]);
    segments.push(length);total+=length;
  }
  if(total<=1e-9)return resampleByStationIndex(source,targetCount);
  const output=[];let accumulated=0,segmentIndex=0;
  for(let k=0;k<targetCount;k++){
    const target=total*k/(targetCount-1);
    while(segmentIndex<segments.length-1&&accumulated+segments[segmentIndex]<target-1e-10){
      accumulated+=segments[segmentIndex];segmentIndex++;
    }
    const a=source[segmentIndex],b=source[segmentIndex+1],length=segments[segmentIndex];
    const t=length>1e-9?Math.max(0,Math.min(1,(target-accumulated)/length)):0;
    output.push(a.map((value,axis)=>value+(b[axis]-value)*t));
  }
  return output;
}

/** Resample a station-aligned boundary by its shared source-station index.
 * Do not use the boundary's own arc length: its distance varies with terrain
 * and would move it out of correspondence with the centreline and opposite edge. */
export function resampleByStationIndex(points,count){
  if(!Array.isArray(points)||points.length<2)return Array.isArray(points)?points.map((p,i)=>normalizePoint(p,i)):[];
  const source=points.map(normalizePoint),targetCount=normalizeCount(count);
  if(targetCount===source.length)return source;
  const output=[];
  for(let k=0;k<targetCount;k++){
    const position=k*(source.length-1)/(targetCount-1);
    const index=Math.min(source.length-2,Math.floor(position));
    const t=position-index,a=source[index],b=source[index+1];
    output.push(a.map((value,axis)=>value+(b[axis]-value)*t));
  }
  return output;
}
