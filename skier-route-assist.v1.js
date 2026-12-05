const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));
const horizontalDistance=(a,b)=>Math.hypot(b.x-a.x,b.z-a.z);

function normalizeRoutePoint(raw){
  const x=Number(Array.isArray(raw)?raw[0]:raw?.x);
  const y=Number(Array.isArray(raw)?raw[1]:raw?.y);
  const z=Number(Array.isArray(raw)?raw[2]:raw?.z);
  if(!Number.isFinite(x)||!Number.isFinite(y)||!Number.isFinite(z))return null;
  return {x,y,z};
}

export function buildRouteAssistPath(rawPoints,{reverse=false,sampleSpacingMeters=3,maxPoints=1200}={}){
  if(!Array.isArray(rawPoints)||rawPoints.length<2)return null;
  const source=[];
  for(const raw of rawPoints){
    const point=normalizeRoutePoint(raw);
    if(!point)continue;
    const previous=source[source.length-1];
    if(previous&&horizontalDistance(previous,point)<0.02)continue;
    source.push(point);
  }
  if(source.length<2)return null;
  if(reverse)source.reverse();

  const spacing=clamp(Number(sampleSpacingMeters)||3,0.5,20);
  const limit=Math.max(2,Math.floor(Number(maxPoints)||1200));
  const points=[{...source[0]}];
  let travelled=0,nextSample=spacing;
  for(let i=1;i<source.length&&points.length<limit-1;i++){
    const a=source[i-1],b=source[i];
    const length=horizontalDistance(a,b);
    if(length<1e-6)continue;
    while(travelled+length>=nextSample&&points.length<limit-1){
      const t=clamp((nextSample-travelled)/length,0,1);
      points.push({
        x:a.x+(b.x-a.x)*t,
        y:a.y+(b.y-a.y)*t,
        z:a.z+(b.z-a.z)*t
      });
      nextSample+=spacing;
    }
    travelled+=length;
  }
  const last=source[source.length-1];
  if(horizontalDistance(points[points.length-1],last)>0.05)points.push({...last});
  if(points.length<2)return null;

  const cumulative=[0];
  for(let i=1;i<points.length;i++){
    cumulative.push(cumulative[i-1]+horizontalDistance(points[i-1],points[i]));
  }
  const lengthMeters=cumulative[cumulative.length-1];
  if(!Number.isFinite(lengthMeters)||lengthMeters<8)return null;
  return {points,cumulative,lengthMeters,sampleSpacingMeters:spacing};
}

export function sampleRouteAssistAtDistance(route,distanceMeters){
  if(!route||!Array.isArray(route.points)||route.points.length<2)return null;
  const target=clamp(Number(distanceMeters)||0,0,route.lengthMeters);
  const cumulative=route.cumulative;
  let low=0,high=cumulative.length-1;
  while(low<high){
    const middle=(low+high)>>1;
    if(cumulative[middle]<target)low=middle+1;
    else high=middle;
  }
  const endIndex=Math.max(1,low);
  const startIndex=endIndex-1;
  const a=route.points[startIndex],b=route.points[endIndex];
  const segmentLength=Math.max(1e-9,cumulative[endIndex]-cumulative[startIndex]);
  const t=clamp((target-cumulative[startIndex])/segmentLength,0,1);
  return {
    x:a.x+(b.x-a.x)*t,
    y:a.y+(b.y-a.y)*t,
    z:a.z+(b.z-a.z)*t,
    tangentX:(b.x-a.x)/segmentLength,
    tangentZ:(b.z-a.z)/segmentLength,
    segmentIndex:startIndex,
    distanceAlongMeters:target
  };
}

export function projectRouteAssist(route,position,lastSegmentIndex=-1,{searchWindow=18,reacquireDistanceMeters=65}={}){
  if(!route||!Array.isArray(route.points)||route.points.length<2||!position)return null;
  const points=route.points;
  const segmentCount=points.length-1;
  const px=Number(position.x),pz=Number(position.z);
  if(!Number.isFinite(px)||!Number.isFinite(pz))return null;

  const findInRange=(start,end)=>{
    let best=null,bestDistanceSquared=Infinity;
    for(let i=start;i<=end;i++){
      const a=points[i],b=points[i+1];
      const dx=b.x-a.x,dz=b.z-a.z;
      const lengthSquared=dx*dx+dz*dz;
      if(lengthSquared<1e-8)continue;
      const t=clamp(((px-a.x)*dx+(pz-a.z)*dz)/lengthSquared,0,1);
      const x=a.x+dx*t,z=a.z+dz*t;
      const ox=px-x,oz=pz-z;
      const distanceSquared=ox*ox+oz*oz;
      if(distanceSquared<bestDistanceSquared){
        const length=Math.sqrt(lengthSquared);
        const tangentX=dx/length,tangentZ=dz/length;
        const rightX=-tangentZ,rightZ=tangentX;
        bestDistanceSquared=distanceSquared;
        best={
          segmentIndex:i,t,x,y:a.y+(b.y-a.y)*t,z,
          tangentX,tangentZ,rightX,rightZ,
          signedOffsetMeters:ox*rightX+oz*rightZ,
          distanceMeters:Math.sqrt(distanceSquared),
          distanceAlongMeters:route.cumulative[i]+length*t,
          segmentLengthMeters:length
        };
      }
    }
    return best;
  };

  let best;
  if(Number.isInteger(lastSegmentIndex)&&lastSegmentIndex>=0&&lastSegmentIndex<segmentCount){
    const window=Math.max(4,Math.floor(Number(searchWindow)||18));
    best=findInRange(Math.max(0,lastSegmentIndex-window),Math.min(segmentCount-1,lastSegmentIndex+window));
    if(!best||best.distanceMeters>reacquireDistanceMeters){
      best=findInRange(0,segmentCount-1);
    }
  }else{
    best=findInRange(0,segmentCount-1);
  }
  return best;
}

export function computeRouteAssistSteering({
  projection,
  route,
  position,
  velocity,
  mouseSteer=0,
  corridorHalfWidthMeters=20,
  lookAheadMeters=null
}={}){
  if(!projection||!route||!position)return null;
  const halfWidth=clamp(Number(corridorHalfWidthMeters)||20,5,50);
  const speed=Math.hypot(Number(velocity?.x)||0,Number(velocity?.z)||0);
  const lookAhead=lookAheadMeters==null?clamp(9+speed*0.55,9,20):clamp(Number(lookAheadMeters)||12,4,30);
  const target=sampleRouteAssistAtDistance(route,projection.distanceAlongMeters+lookAhead);
  if(!target)return null;

  let headingX=Number(velocity?.x)||0,headingZ=Number(velocity?.z)||0;
  let headingLength=Math.hypot(headingX,headingZ);
  if(headingLength<1.0){
    headingX=projection.tangentX;headingZ=projection.tangentZ;
    headingLength=1;
  }
  headingX/=headingLength;headingZ/=headingLength;
  let targetX=target.x-Number(position.x),targetZ=target.z-Number(position.z);
  let targetLength=Math.hypot(targetX,targetZ);
  if(targetLength<0.25){
    targetX=projection.tangentX;targetZ=projection.tangentZ;targetLength=1;
  }
  targetX/=targetLength;targetZ/=targetLength;
  const dot=clamp(headingX*targetX+headingZ*targetZ,-1,1);
  const cross=headingX*targetZ-headingZ*targetX;
  const headingError=Math.atan2(cross,dot);
  const offset=projection.signedOffsetMeters;
  const routeHeadingSteer=headingError*1.35-offset*0.032;
  const edgeRatio=clamp((Math.abs(offset)-12)/(halfWidth-12),0,1);
  let pointer=clamp(Number(mouseSteer)||0,-1,1);
  if(offset*pointer>0)pointer*=1-edgeRatio;
  const assistSteer=clamp(routeHeadingSteer,-0.92,0.92);
  const steer=clamp(assistSteer+pointer*0.72,-1,1);

  const lateralSpeed=(Number(velocity?.x)||0)*projection.rightX+
    (Number(velocity?.z)||0)*projection.rightZ;
  const centeringGain=Math.abs(offset)>12?0.17:0.105;
  let lateralAcceleration=-offset*centeringGain-lateralSpeed*0.58;
  if(Math.abs(offset)>halfWidth-2){
    lateralAcceleration-=Math.sign(offset)*0.8;
  }
  lateralAcceleration=clamp(lateralAcceleration,-2.8,2.8);

  return {
    steer,lateralAcceleration,lateralSpeed,
    signedOffsetMeters:offset,
    distanceToEndMeters:Math.max(0,route.lengthMeters-projection.distanceAlongMeters),
    target,
    assistSteer,
    edgeRatio,
    atRouteEnd:route.lengthMeters-projection.distanceAlongMeters<1.5
  };
}

export function constrainRouteAssistPosition(route,position,lastSegmentIndex=-1,corridorHalfWidthMeters=20){
  const projection=projectRouteAssist(route,position,lastSegmentIndex);
  if(!projection)return {position:{x:Number(position.x),z:Number(position.z)},projection:null,clamped:false};
  const halfWidth=clamp(Number(corridorHalfWidthMeters)||20,5,50);
  const offset=projection.signedOffsetMeters;
  if(Math.abs(offset)<=halfWidth){
    return {position:{x:Number(position.x),z:Number(position.z)},projection,clamped:false};
  }
  const sign=Math.sign(offset)||1;
  const correction=Math.abs(offset)-halfWidth;
  return {
    position:{
      x:Number(position.x)-projection.rightX*sign*correction,
      z:Number(position.z)-projection.rightZ*sign*correction
    },
    projection,
    clamped:true
  };
}
