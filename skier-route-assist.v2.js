const clamp=(value,min,max)=>Math.max(min,Math.min(max,value));

/**
 * Follow the nearest piste centerline in the complete resort network instead
 * of forcing the skier to remain inside a corridor around only the selected run.
 */
export function computePisteNetworkSteering({
  nearestPiste,
  position,
  velocity,
  mouseSteer=0,
  preferredDirection=null,
  maxDistanceMeters=20,
  lookAheadMeters=null
}={}){
  if(!nearestPiste||!position)return null;
  const pointX=Number(nearestPiste.pointX),pointZ=Number(nearestPiste.pointZ);
  let tangentX=Number(nearestPiste.tangentX),tangentZ=Number(nearestPiste.tangentZ);
  if(!Number.isFinite(pointX)||!Number.isFinite(pointZ)||
     !Number.isFinite(tangentX)||!Number.isFinite(tangentZ))return null;
  const tangentLength=Math.hypot(tangentX,tangentZ);
  if(tangentLength<1e-6)return null;
  tangentX/=tangentLength;tangentZ/=tangentLength;

  const speed=Math.hypot(Number(velocity?.x)||0,Number(velocity?.z)||0);
  const preferredX=Number(preferredDirection?.x),preferredZ=Number(preferredDirection?.z);
  const referenceX=speed>1?(Number(velocity?.x)||0):(Number.isFinite(preferredX)?preferredX:tangentX);
  const referenceZ=speed>1?(Number(velocity?.z)||0):(Number.isFinite(preferredZ)?preferredZ:tangentZ);
  const referenceLength=Math.hypot(referenceX,referenceZ);
  if(referenceLength>1e-6&&tangentX*referenceX+tangentZ*referenceZ<0){
    tangentX=-tangentX;tangentZ=-tangentZ;
  }

  const rightX=-tangentZ,rightZ=tangentX;
  const dx=Number(position.x)-pointX,dz=Number(position.z)-pointZ;
  const offset=dx*rightX+dz*rightZ;
  const distanceMeters=Math.hypot(dx,dz);
  const headingX=speed>1?(Number(velocity.x)||0)/speed:tangentX;
  const headingZ=speed>1?(Number(velocity.z)||0)/speed:tangentZ;
  const lookAhead=lookAheadMeters==null?clamp(9+speed*0.55,9,20):clamp(Number(lookAheadMeters)||12,4,30);
  const targetX=pointX+tangentX*lookAhead;
  const targetZ=pointZ+tangentZ*lookAhead;
  let aimX=targetX-Number(position.x),aimZ=targetZ-Number(position.z);
  const aimLength=Math.hypot(aimX,aimZ);
  if(aimLength>1e-6){aimX/=aimLength;aimZ/=aimLength;}
  else{aimX=tangentX;aimZ=tangentZ;}
  const dot=clamp(headingX*aimX+headingZ*aimZ,-1,1);
  const cross=headingX*aimZ-headingZ*aimX;
  const headingError=Math.atan2(cross,dot);
  const routeHeadingSteer=headingError*1.35-offset*0.032;
  const halfWidth=clamp(Number(maxDistanceMeters)||20,5,50);
  const edgeRatio=clamp((Math.abs(offset)-12)/(halfWidth-12),0,1);
  let pointer=clamp(Number(mouseSteer)||0,-1,1);
  if(offset*pointer>0)pointer*=1-edgeRatio;
  const assistSteer=clamp(routeHeadingSteer,-0.92,0.92);
  const steer=clamp(assistSteer+pointer*0.72,-1,1);
  const lateralSpeed=(Number(velocity?.x)||0)*rightX+(Number(velocity?.z)||0)*rightZ;
  const centeringGain=Math.abs(offset)>12?0.17:0.105;
  let lateralAcceleration=-offset*centeringGain-lateralSpeed*0.58;
  if(Math.abs(offset)>halfWidth-2)lateralAcceleration-=Math.sign(offset)*0.8;
  lateralAcceleration=clamp(lateralAcceleration,-2.8,2.8);
  return {
    steer,lateralAcceleration,lateralSpeed,signedOffsetMeters:offset,
    distanceMeters,label:String(nearestPiste.label||''),edgeRatio,
    rightX,rightZ,tangentX,tangentZ,networkPiste:true
  };
}

/**
 * Keep the skier within maxDistanceMeters of any mapped piste centerline.
 * nearestPiste is a projection returned by the resort-wide spatial index.
 */
export function constrainToNearestPiste(position,nearestPiste,maxDistanceMeters=20){
  const x=Number(position?.x),z=Number(position?.z);
  const pointX=Number(nearestPiste?.pointX),pointZ=Number(nearestPiste?.pointZ);
  if(!Number.isFinite(x)||!Number.isFinite(z)||
     !Number.isFinite(pointX)||!Number.isFinite(pointZ)){
    return {position:{x,z},clamped:false,distanceMeters:Infinity};
  }
  const dx=x-pointX,dz=z-pointZ;
  const distanceMeters=Math.hypot(dx,dz);
  const limit=clamp(Number(maxDistanceMeters)||20,5,50);
  if(distanceMeters<=limit||distanceMeters<1e-8){
    return {position:{x,z},clamped:false,distanceMeters};
  }
  const ratio=limit/distanceMeters;
  return {
    position:{x:pointX+dx*ratio,z:pointZ+dz*ratio},
    clamped:true,distanceMeters
  };
}
