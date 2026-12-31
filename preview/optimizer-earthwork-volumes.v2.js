export const EARTHWORK_EXISTING_FILL_TOLERANCE_METERS = 0.05;

function isFiniteNumber(value) {
  return value!==null&&value!==undefined&&Number.isFinite(Number(value));
}
function interpolateVertex(a,b,t) {
  return {x:a.x+(b.x-a.x)*t,z:a.z+(b.z-a.z)*t,
    delta:a.delta+(b.delta-a.delta)*t,mask:a.mask+(b.mask-a.mask)*t};
}
function clipPolygon(vertices,field,threshold,keepBelow) {
  if(!Array.isArray(vertices)||!vertices.length)return [];
  const output=[];
  const inside=value=>keepBelow?value<=threshold+1e-12:value>=threshold-1e-12;
  for(let index=0;index<vertices.length;index++){
    const current=vertices[index],previous=vertices[(index+vertices.length-1)%vertices.length];
    const currentInside=inside(current[field]),previousInside=inside(previous[field]);
    if(currentInside!==previousInside){
      const denominator=current[field]-previous[field];
      const t=Math.abs(denominator)>1e-12?Math.max(0,Math.min(1,(threshold-previous[field])/denominator)):0;
      output.push(interpolateVertex(previous,current,t));
    }
    if(currentInside)output.push(current);
  }
  return output;
}
function polygonVolume(vertices) {
  if(!Array.isArray(vertices)||vertices.length<3)return 0;
  const origin=vertices[0];let volume=0;
  for(let index=1;index<vertices.length-1;index++){
    const a=vertices[index],b=vertices[index+1];
    const area=Math.abs((a.x-origin.x)*(b.z-origin.z)-(a.z-origin.z)*(b.x-origin.x))*0.5;
    volume+=area*(origin.delta+a.delta+b.delta)/3;
  }
  return volume;
}

/** Integrate a piecewise-linear terrain triangle, clipping Stage 1 fill and
 * splitting at the cut/fill zero contour before integrating either quantity. */
export function integrateTriangleEarthwork(
  vertices,{tolerance=EARTHWORK_EXISTING_FILL_TOLERANCE_METERS}={}
) {
  if(!Array.isArray(vertices)||vertices.length!==3)return {cut:0,fill:0};
  const normalized=[];
  const safeTolerance=Number.isFinite(Number(tolerance))?Math.max(0,Number(tolerance)):EARTHWORK_EXISTING_FILL_TOLERANCE_METERS;
  for(const vertex of vertices){
    if(!vertex||!isFiniteNumber(vertex.x)||!isFiniteNumber(vertex.z)||
       !isFiniteNumber(vertex.designHeight)||!isFiniteNumber(vertex.originalHeight))return {cut:0,fill:0};
    const original=Number(vertex.originalHeight);
    const stage=isFiniteNumber(vertex.stageOneHeight)?Number(vertex.stageOneHeight):null;
    normalized.push({x:Number(vertex.x),z:Number(vertex.z),delta:Number(vertex.designHeight)-original,
      mask:stage===null?-1:stage-original-safeTolerance});
  }
  const active=clipPolygon(normalized,'mask',0,true);
  if(active.length<3)return {cut:0,fill:0};
  const cutPolygon=clipPolygon(active,'delta',0,true);
  const fillPolygon=clipPolygon(active,'delta',0,false);
  return {cut:Math.max(0,-polygonVolume(cutPolygon)),fill:Math.max(0,polygonVolume(fillPolygon))};
}

/** Integrate a ray strip, clipping at an existing-fill transition and at
 * any cut/fill zero crossing rather than netting opposite signs. */
export function integrateMaskedSegmentEarthwork(
  start,end,length,width=1,{tolerance=EARTHWORK_EXISTING_FILL_TOLERANCE_METERS}={}
) {
  const L=Number(length),W=Number(width);
  if(!start||!end||!Number.isFinite(L)||!Number.isFinite(W)||L<=0||W<=0||
     !isFiniteNumber(start.designHeight)||!isFiniteNumber(end.designHeight)||
     !isFiniteNumber(start.originalHeight)||!isFiniteNumber(end.originalHeight))return {cut:0,fill:0};
  const d0=Number(start.designHeight)-Number(start.originalHeight);
  const d1=Number(end.designHeight)-Number(end.originalHeight);
  const tol=Number.isFinite(Number(tolerance))?Math.max(0,Number(tolerance)):EARTHWORK_EXISTING_FILL_TOLERANCE_METERS;
  const mask=sample=>!isFiniteNumber(sample.stageOneHeight)?-1:
    Number(sample.stageOneHeight)-Number(sample.originalHeight)-tol;
  const m0=mask(start),m1=mask(end),active0=m0<=0,active1=m1<=0;
  if(!active0&&!active1)return {cut:0,fill:0};
  let t0=0,t1=1;
  if(active0!==active1){
    const crossing=Math.max(0,Math.min(1,m0/(m0-m1)));
    if(active0)t1=crossing;else t0=crossing;
  }
  const at0=d0+(d1-d0)*t0,at1=d0+(d1-d0)*t1;
  const scale=L*(t1-t0)*W;
  if(scale<=0)return {cut:0,fill:0};
  if(at0<=0&&at1<=0)return {cut:0.5*(-at0-at1)*scale,fill:0};
  if(at0>=0&&at1>=0)return {cut:0,fill:0.5*(at0+at1)*scale};
  const zeroT=t0+(0-d0)/(d1-d0);
  const firstScale=L*Math.abs(zeroT-t0)*W*0.5,secondScale=L*Math.abs(t1-zeroT)*W*0.5;
  return at0<0
    ?{cut:Math.abs(at0)*firstScale,fill:Math.abs(at1)*secondScale}
    :{cut:Math.abs(at1)*secondScale,fill:Math.abs(at0)*firstScale};
}


/** Integrate a quadrilateral using the same a-c diagonal as the rendered mesh.
 * The four vertices are ordered around the perimeter: a, b, c, d. */
export function integrateEarthworkQuad(vertices, options={}) {
  if(!Array.isArray(vertices)||vertices.length!==4)return {cut:0,fill:0};
  const first=integrateTriangleEarthwork([vertices[0],vertices[1],vertices[2]],options);
  const second=integrateTriangleEarthwork([vertices[0],vertices[2],vertices[3]],options);
  return {cut:first.cut+second.cut,fill:first.fill+second.fill};
}
