import {classifySlopeDifficulty,classifySlopeDifficultyFromGradePercent,classifySlopeRouteDifficulty} from './slope-difficulty.v1.js';
const SLOPE_ANALYSIS_INTERVAL_METERS=20;
function slopePointAtDistance(points,cumulative,distance){
  if(distance<=0)return {point:points[0].slice(),segment:0,fraction:0};
  const total=cumulative[cumulative.length-1];
  if(distance>=total)return {point:points[points.length-1].slice(),segment:points.length-2,fraction:1};
  let low=0,high=cumulative.length;
  while(low<high){
    const middle=(low+high)>>1;
    if(cumulative[middle]<=distance)low=middle+1;
    else high=middle;
  }
  const segment=Math.max(0,Math.min(points.length-2,low-1));
  const length=cumulative[segment+1]-cumulative[segment];
  const fraction=length<=1e-12?0:(distance-cumulative[segment])/length;
  const a=points[segment],b=points[segment+1];
  return {
    point:[
      a[0]+(b[0]-a[0])*fraction,
      a[1]+(b[1]-a[1])*fraction,
      a[2]+(b[2]-a[2])*fraction
    ],
    segment,
    fraction
  };
}

function slopeHorizontalDistance(points,startSample,endSample){
  const startSegment=startSample.segment,endSegment=endSample.segment;
  if(endSegment<startSegment)return 0;
  const horizontal=(a,b)=>Math.hypot(b[0]-a[0],b[2]-a[2]);
  if(startSegment===endSegment){
    return horizontal(points[startSegment],points[startSegment+1])*
      Math.max(0,endSample.fraction-startSample.fraction);
  }
  let total=horizontal(startSample.point,points[startSegment+1]);
  for(let index=startSegment+1;index<endSegment;index++){
    total+=horizontal(points[index],points[index+1]);
  }
  total+=horizontal(points[endSegment],endSample.point);
  return total;
}

function slopeSectionPolyline(points,cumulative,startDistance,endDistance,startSample,endSample){
  const sectionPoints=[startSample.point];
  for(let index=startSample.segment+1;index<=endSample.segment;index++){
    if(index<points.length-1&&cumulative[index]<endDistance-1e-9){
      sectionPoints.push(points[index]);
    }
  }
  const last=sectionPoints[sectionPoints.length-1];
  if(!last||Math.hypot(
    last[0]-endSample.point[0],
    last[1]-endSample.point[1],
    last[2]-endSample.point[2]
  )>1e-9)sectionPoints.push(endSample.point);
  return sectionPoints;
}

function classifySlopeAnalysisAngle(angle){
  return classifySlopeDifficulty(angle);
}

// Convert the weighted mean grade percentage back to degrees, then apply
// exactly the same inclusive thresholds as each local angle label.
function classifySlopeAnalysisAverageSlope(slopePercent){
  return classifySlopeDifficultyFromGradePercent(slopePercent);
}

// Keep the route composition rule, now sharing the canonical category scale.
function classifySlopeAnalysisRoute(shares,averageDifficulty='green'){
  return classifySlopeRouteDifficulty(shares,averageDifficulty);
}

function analyzeSlopeCenterline(curve,validated=false){
  const points=validated?curve.points:(Array.isArray(curve?.points)?curve.points:[])
    .filter(point=>Array.isArray(point)&&point.length>=3&&point.slice(0,3).every(value=>Number.isFinite(Number(value))))
    .map(point=>[Number(point[0]),Number(point[1]),Number(point[2])]);
  if(points.length<2)return null;

  const cumulative=[0];
  for(let index=1;index<points.length;index++){
    const a=points[index-1],b=points[index];
    cumulative.push(cumulative[index-1]+Math.hypot(b[0]-a[0],b[1]-a[1],b[2]-a[2]));
  }
  const totalLength=cumulative[cumulative.length-1];
  if(totalLength<=1e-12)return null;

  const lengths={green:0,blue:0,red:0,black:0};
  const sections=[];
  let weightedSlopePercentTotal=0;
  let hasUnboundedSlope=false;
  for(let sectionStart=0;sectionStart<totalLength-1e-8;){
    const sectionEnd=Math.min(totalLength,sectionStart+SLOPE_ANALYSIS_INTERVAL_METERS);
    const startSample=slopePointAtDistance(points,cumulative,sectionStart);
    const endSample=slopePointAtDistance(points,cumulative,sectionEnd);
    const horizontal=slopeHorizontalDistance(points,startSample,endSample);
    const vertical=Math.abs(endSample.point[1]-startSample.point[1]);
    const angle=horizontal<=1e-8?(vertical>1e-8?90:0):Math.atan2(vertical,horizontal)*180/Math.PI;
    const slopePercent=horizontal<=1e-8
      ?(vertical>1e-8?Infinity:0)
      :(vertical/horizontal)*100;
    const difficulty=classifySlopeAnalysisAngle(angle);
    const sectionLength=sectionEnd-sectionStart;
    if(Number.isFinite(slopePercent))weightedSlopePercentTotal+=slopePercent*sectionLength;
    else hasUnboundedSlope=true;
    lengths[difficulty]+=sectionLength;
    const midpoint=slopePointAtDistance(points,cumulative,(sectionStart+sectionEnd)*0.5);
    sections.push({
      startMeters:sectionStart,
      endMeters:sectionEnd,
      angleDegrees:angle,
      slopePercent,
      difficulty,
      labelPosition:midpoint.point,
      points:slopeSectionPolyline(points,cumulative,sectionStart,sectionEnd,startSample,endSample)
    });
    sectionStart=sectionEnd;
  }

  const shares={};
  for(const category of ['green','blue','red','black']){
    shares[category]=lengths[category]/totalLength*100;
  }
  const categories=['green','blue','red','black'];
  const dominantDifficulty=categories.reduce((best,category)=>{
    if(shares[category]>shares[best]+1e-12)return category;
    if(Math.abs(shares[category]-shares[best])<=1e-12&&categories.indexOf(category)>categories.indexOf(best))return category;
    return best;
  },'green');
  const averageSlopePercent=hasUnboundedSlope
    ?Infinity
    :weightedSlopePercentTotal/totalLength;
  const averageSlopeAngleDegrees=Number.isFinite(averageSlopePercent)
    ?Math.atan(averageSlopePercent/100)*180/Math.PI
    :90;
  const averageDifficulty=classifySlopeAnalysisAverageSlope(averageSlopePercent);
  const routeDifficulty=classifySlopeAnalysisRoute(shares,averageDifficulty);
  return {
    id:String(curve.id||curve.name||'slope'),
    name:String(curve.name||curve.id||'Slope'),
    sourceDigest:String(curve.sourceDigest||''),
    routeDifficulty,
    dominantDifficulty,
    averageDifficulty,
    averageSlopePercent,
    averageSlopeAngleDegrees,
    difficultyShares:shares,
    totalLengthMeters:totalLength,
    intervalMeters:SLOPE_ANALYSIS_INTERVAL_METERS,
    namePosition:(()=>{const midpoint=slopePointAtDistance(points,cumulative,totalLength*0.5).point;return [midpoint[0]+20.0,midpoint[1],midpoint[2]];})(),
    sections
  };
}

export {analyzeSlopeCenterline,classifySlopeAnalysisAngle,classifySlopeAnalysisAverageSlope,classifySlopeAnalysisRoute};
