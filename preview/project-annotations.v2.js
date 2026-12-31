import { integrateEarthworkQuad } from './optimizer-earthwork-volumes.v2.js';

const CONFIG_VERSION=3;
const STORAGE_PREFIX='grade_optimizer_project_annotations_v2:';
const LEGACY_STORAGE_PREFIX='grade_optimizer_project_annotations_v1:';
const ANALYTICS_PREFIX='grade_optimizer_project_analytics_v4:';

export const RESORT_REFERENCE_ANALYTICS=Object.freeze({
  source:'Показатели, переданные заказчиком 16.12.2026; контрольная база до проверки автоматическим расчётом.',
  slopes:{queue1AreaM2:169000,queue2AreaM2:210000,totalAreaM2:379000,note:'Без вершины и baseline.'},
  embankments:{
    items:[
      {id:'q1-central',name:'Центральная насыпь Queue 1',volumeM3:1818900,footprintM2:104000},
      {id:'q2-left',name:'Левая насыпь Queue 2',volumeM3:1056225,footprintM2:39500},
      {id:'q2-right',name:'Правая насыпь Queue 2',volumeM3:762185,footprintM2:27000}
    ],
    totalVolumeM3:3637310,totalFootprintM2:170500,lakeClearingM2:149000
  },
  lifts:[
    {id:'ППКД 1',name:'Центральный левый',planLengthM:587,heightDifferenceM:134.9,lowerElevationM:25.8,upperElevationM:160.7,side:'Правая, против часовой стрелки'},
    {id:'ППКД 2',name:'Центральный правый',planLengthM:614,heightDifferenceM:133.8,lowerElevationM:28.0,upperElevationM:161.8,side:'Правая, против часовой стрелки'},
    {id:'ППКД 3',name:'Дальний левый',planLengthM:645,heightDifferenceM:127.6,lowerElevationM:25.1,upperElevationM:152.7,side:'Правая, против часовой стрелки'},
    {id:'ППКД 4',name:'Дальний правый',planLengthM:697,heightDifferenceM:131.1,lowerElevationM:31.0,upperElevationM:162.1,side:'Левая, по часовой стрелке'}
  ],
  engineeringInputs:[
    'Инженерно-геологические слои и границы слабых прослоев под каждым основанием.',
    'Расчётный и фактический уровни грунтовых вод; сезонные колебания и фильтрационные условия.',
    'Для каждого грунта и материала насыпи: удельный вес γ, угол внутреннего трения φ, сцепление c.',
    'Модуль деформации E, коэффициент Пуассона и параметры консолидации — по заданию геотехника.',
    'Гранулометрический состав, влажность, плотность и критерии уплотнения карьерного материала.',
    'Поперечные профили, контуры подошвы, этапность отсыпки и временные строительные нагрузки.'
  ]
});

const DEFAULT_ANNOTATIONS=[
  {id:'queue1-overview',scope:'queue1',number:'1',title:'Queue 1 · Центральная насыпь',body:'Первая очередь строительства. Здесь собраны собственные аннотации Queue 1 и расчёт объёма относительно Original Terrain.',anchor:[0,0,0],eye:[0,0,0],target:[0,0,0],autoAnchor:true,autoCamera:true,visible:true},
  {id:'queue2-overview',scope:'queue2',number:'1',title:'Queue 2 · Дополнительные насыпи',body:'Вторая очередь строительства. Расчёт учитывает уже существующую насыпь Queue 1, чтобы не задваивать объём в зоне перекрытия.',anchor:[0,0,0],eye:[0,0,0],target:[0,0,0],autoAnchor:true,autoCamera:true,visible:true}
];

export function renumberProjectAnnotations(items){
  const counters=new Map();
  return (Array.isArray(items)?items:[]).map(item=>{
    const scope=item?.scope==='queue2'?'queue2':'queue1';
    const number=(counters.get(scope)||0)+1;counters.set(scope,number);
    return {...item,scope,number:String(number)};
  });
}
export function moveProjectAnnotationToQueue(items,id,targetQueue){
  const source=Array.isArray(items)?items:[];
  if(!['queue1','queue2'].includes(targetQueue))return renumberProjectAnnotations(source);
  const index=source.findIndex(item=>item?.id===id);
  if(index<0)return renumberProjectAnnotations(source);
  const moved={...source[index],scope:targetQueue};
  return renumberProjectAnnotations([...source.filter((_,i)=>i!==index),moved]);
}
const CANONICAL_QUEUE1_ANNOTATION_IDS=['q1-summary-earthworks','q1-summary-slopes','q1-summary-lifts'];

export function reconcileCanonicalQueue1Annotations(currentItems,projectItems){
  const current=Array.isArray(currentItems)?currentItems:[];
  const project=Array.isArray(projectItems)?projectItems:[];
  const canonical=CANONICAL_QUEUE1_ANNOTATION_IDS.map(id=>project.find(item=>item?.id===id)).filter(Boolean);
  if(canonical.length!==CANONICAL_QUEUE1_ANNOTATION_IDS.length)return renumberProjectAnnotations(current);
  const merged=canonical.map(source=>{
    const saved=current.find(item=>item?.id===source.id);
    if(!saved)return {...source,scope:'queue1'};
    return {...source,scope:'queue1',
      anchor:vec3(saved.anchor,source.anchor||[0,0,0]),
      anchorNormal:Array.isArray(saved.anchorNormal)?vec3(saved.anchorNormal,[0,1,0]):source.anchorNormal??null,
      eye:vec3(saved.eye,source.eye||[0,0,0]),
      target:vec3(saved.target,source.target||[0,0,0]),
      autoAnchor:saved.autoAnchor!==false,
      autoCamera:saved.autoCamera!==false,
      visible:saved.visible!==false
    };
  });
  // This Alpine Resort project currently has exactly three annotations,
  // all in Queue 1. Do not retain stale Queue 1 or Queue 2 placeholders.
  return renumberProjectAnnotations(merged);
}

export function hasCanonicalQueue1Annotations(items){
  const source=Array.isArray(items)?items:[];
  return CANONICAL_QUEUE1_ANNOTATION_IDS.every(id=>source.some(item=>item?.id===id));
}
export function getProjectAnnotationsForScope(items,scope){
  if(!['queue1','queue2'].includes(scope))return [];
  const source=Array.isArray(items)?items:[];
  if(hasCanonicalQueue1Annotations(source)){
    return scope==='queue1'
      ?CANONICAL_QUEUE1_ANNOTATION_IDS.map(id=>source.find(item=>item?.id===id)).filter(Boolean)
      :[];
  }
  return source.filter(item=>item?.scope===scope);
}
export function filterProjectAnnotationsForActiveQueue(items,activeQueue){
  return getProjectAnnotationsForScope(items,activeQueue).filter(item=>item?.visible!==false);
}
function clone(v){return JSON.parse(JSON.stringify(v));}
function finite(v,fallback=0){const n=Number(v);return Number.isFinite(n)?n:fallback;}
function vec3(v,f=[0,0,0]){return Array.isArray(v)&&v.length>=3?[finite(v[0]),finite(v[1]),finite(v[2])]:f.slice();}
export function calculateAnnotationMarkerSurfaceOffset(size,surfaceNormal,viewDirection,gap=0.5){
  const n=vec3(surfaceNormal,[0,1,0]),v=vec3(viewDirection,[0,1,0]);
  const nl=Math.hypot(...n),vl=Math.hypot(...v);
  const facing=nl>1e-8&&vl>1e-8?Math.min(1,Math.abs((n[0]*v[0]+n[1]*v[1]+n[2]*v[2])/(nl*vl))):1;
  const halfExtent=Math.max(0,finite(size))*0.5*Math.sqrt(Math.max(0,1-facing*facing));
  return Math.max(0,finite(gap,0.5))+halfExtent;
}
function fmt(v,d=0){return Number.isFinite(Number(v))?Number(v).toLocaleString('ru-RU',{maximumFractionDigits:d,minimumFractionDigits:d}):'—';}
const DEFAULT_ANNOTATION_BY_ID=new Map(DEFAULT_ANNOTATIONS.map(item=>[item.id,item]));
function normalizeAnnotation(item,i){
  const f=DEFAULT_ANNOTATION_BY_ID.get(String(item?.id||''))||DEFAULT_ANNOTATIONS[i]||{};
  const scope=['queue1','queue2'].includes(item?.scope)?item.scope:
    (['queue1','queue2'].includes(item?.queue)?item.queue:(f.scope==='queue2'?'queue2':'queue1'));
  return {id:String(item?.id||f.id||('custom-'+(i+1))),scope,number:String(item?.number||f.number||String(i+1)),
    title:String(item?.title||f.title||'Новая аннотация'),body:String(item?.body??f.body??''),
    anchor:vec3(item?.anchor,f.anchor||[0,0,0]),anchorNormal:Array.isArray(item?.anchorNormal)?vec3(item.anchorNormal,[0,1,0]):null,eye:vec3(item?.eye,f.eye||[0,0,0]),target:vec3(item?.target,f.target||[0,0,0]),
    autoAnchor:item?.autoAnchor!==false,autoCamera:item?.autoCamera!==false,visible:item?.visible!==false};
}
export function normalizeProjectAnnotationConfig(value){
  const hasSavedList=Array.isArray(value?.annotations);
  const savedVersion=Math.max(1,finite(value?.version,1));
  let list=hasSavedList?value.annotations:clone(DEFAULT_ANNOTATIONS);
  if(hasSavedList&&savedVersion<CONFIG_VERSION){
    // Keep old Queue 1 / Queue 2 assignments. Any former Shared note is
    // migrated to Queue 1 so its title, text, marker and camera pose survive.
    list=list.map(item=>({...item,scope:item?.scope==='queue2'||item?.queue==='queue2'?'queue2':'queue1'}));
    const ids=new Set(list.map(item=>String(item?.id||'')));
    for(const item of DEFAULT_ANNOTATIONS){
      if(!ids.has(item.id))list.push(clone(item));
    }
  }
  const activeScope=value?.activeScope==='queue2'?'queue2':'queue1';
  return {version:CONFIG_VERSION,savedAt:String(value?.savedAt||''),activeScope,annotations:list.map(normalizeAnnotation)};
}
function phaseOf(asset){
  const phase=String(asset?.meta?.phase||asset?.root?.userData?.resortAsset?.phase||'').trim().toLowerCase().replace(/[\s-]+/g,'_');
  if(phase)return phase;
  const id=String(asset?.id||asset?.meta?.id||'').toLowerCase();
  if(id.includes('stage1')||id.includes('stage_1'))return 'stage_1';
  if(id.includes('stage2')||id.includes('stage_2'))return 'stage_2';
  return '';
}
function visibleInsideAsset(object,root){for(let n=object;n&&n!==root;n=n.parent)if(n.visible===false)return false;return true;}
function phaseAssets(assets,phase){return (assets||[]).filter(a=>a?.root?.isObject3D&&!a.meta?.templateOnly&&phaseOf(a)===phase);}
function pointWorld(x,y,z,e){return [e[0]*x+e[4]*y+e[8]*z+e[12],e[1]*x+e[5]*y+e[9]*z+e[13],e[2]*x+e[6]*y+e[10]*z+e[14]];}

function calculateRootGeometry(THREE,asset){
  const root=asset.root;root.updateWorldMatrix(true,true);
  let surfaceAreaM2=0,projectedAreaM2=0,triangleCount=0,vertexCount=0,meshCount=0,minY=Infinity,maxY=-Infinity;
  root.traverse(object=>{
    if(!object.isMesh||!object.geometry?.attributes?.position||!visibleInsideAsset(object,root))return;
    const geometry=object.geometry,p=geometry.attributes.position,index=geometry.index,e=object.matrixWorld.elements,count=index?index.count:p.count;
    if(count<3)return;meshCount++;vertexCount+=p.count;
    for(let i=0;i<p.count;i++){const w=pointWorld(p.getX(i),p.getY(i),p.getZ(i),e);minY=Math.min(minY,w[1]);maxY=Math.max(maxY,w[1]);}
    const at=i=>index?index.getX(i):i;
    for(let i=0;i+2<count;i+=3){
      const a=pointWorld(p.getX(at(i)),p.getY(at(i)),p.getZ(at(i)),e);
      const b=pointWorld(p.getX(at(i+1)),p.getY(at(i+1)),p.getZ(at(i+1)),e);
      const c=pointWorld(p.getX(at(i+2)),p.getY(at(i+2)),p.getZ(at(i+2)),e);
      const abx=b[0]-a[0],aby=b[1]-a[1],abz=b[2]-a[2],acx=c[0]-a[0],acy=c[1]-a[1],acz=c[2]-a[2];
      const nx=aby*acz-abz*acy,ny=abz*acx-abx*acz,nz=abx*acy-aby*acx;
      surfaceAreaM2+=0.5*Math.sqrt(nx*nx+ny*ny+nz*nz);
      projectedAreaM2+=0.5*Math.abs(abx*acz-abz*acx);triangleCount++;
    }
  });
  return {assetId:String(asset.id||asset.name||''),name:String(asset.name||asset.id||''),surfaceAreaM2,projectedAreaM2,triangleCount,vertexCount,meshCount,minY:Number.isFinite(minY)?minY:null,maxY:Number.isFinite(maxY)?maxY:null};
}
export function calculateQueueGeometryMetrics(THREE,assets){
  const result={queue1:null,queue2:null};
  for(const [key,phase] of [['queue1','stage_1'],['queue2','stage_2']]){
    const rows=phaseAssets(assets,phase).map(a=>calculateRootGeometry(THREE,a));
    if(!rows.length)continue;
    const ys=rows.filter(r=>Number.isFinite(r.minY)&&Number.isFinite(r.maxY));
    result[key]={assets:rows,surfaceAreaM2:rows.reduce((s,r)=>s+r.surfaceAreaM2,0),projectedAreaM2:rows.reduce((s,r)=>s+r.projectedAreaM2,0),
      triangleCount:rows.reduce((s,r)=>s+r.triangleCount,0),vertexCount:rows.reduce((s,r)=>s+r.vertexCount,0),meshCount:rows.reduce((s,r)=>s+r.meshCount,0),
      minY:ys.length?Math.min(...ys.map(r=>r.minY)):null,maxY:ys.length?Math.max(...ys.map(r=>r.maxY)):null};
  }
  return result;
}
export async function calculateSampledEarthworkGrid({
  bounds,sampleDesignHeight,sampleOriginalHeight,sampleExistingFillHeight=null,
  targetCellSizeMeters=4,maxCells=160000,yieldEveryCells=1200,
  yieldControl=()=>new Promise(resolve=>setTimeout(resolve,0)),tolerance=0.05
}={}){
  if(!bounds||typeof sampleDesignHeight!=='function'||typeof sampleOriginalHeight!=='function')throw new TypeError('Earthwork grid requires bounds and design / original terrain samplers.');
  const minX=Number(bounds.minX),maxX=Number(bounds.maxX),minZ=Number(bounds.minZ),maxZ=Number(bounds.maxZ);
  if(![minX,maxX,minZ,maxZ].every(Number.isFinite)||maxX<=minX||maxZ<=minZ)throw new TypeError('Earthwork grid bounds are empty or invalid.');
  const width=maxX-minX,depth=maxZ-minZ,maxCount=Math.max(1000,Math.floor(finite(maxCells,160000)));
  let cellSize=Math.max(0.25,finite(targetCellSizeMeters,4),Math.sqrt(width*depth/maxCount));
  let cols=Math.max(1,Math.ceil(width/cellSize)),rows=Math.max(1,Math.ceil(depth/cellSize));
  while(cols*rows>maxCount){cellSize*=1.025;cols=Math.max(1,Math.ceil(width/cellSize));rows=Math.max(1,Math.ceil(depth/cellSize));}
  let cutM3=0,fillM3=0,validCells=0,skippedCells=0,fillCells=0,cutCells=0,processed=0;
  let sampledAreaM2=0,skippedAreaM2=0,fillFootprintAreaM2=0,cutFootprintAreaM2=0;
  const sample=(fn,x,z)=>{const value=fn(x,z);return Number.isFinite(value)?Number(value):null;};
  for(let iz=0;iz<rows;iz++){
    const z0=minZ+iz*cellSize,z1=Math.min(maxZ,z0+cellSize);
    for(let ix=0;ix<cols;ix++){
      const x0=minX+ix*cellSize,x1=Math.min(maxX,x0+cellSize),cellArea=(x1-x0)*(z1-z0);
      const points=[[x0,z0],[x0,z1],[x1,z1],[x1,z0]],vertices=[];let valid=true;
      for(const [x,z] of points){
        const designHeight=sample(sampleDesignHeight,x,z),originalHeight=sample(sampleOriginalHeight,x,z);
        if(designHeight===null||originalHeight===null){valid=false;break;}
        const vertex={x,z,designHeight,originalHeight};
        if(typeof sampleExistingFillHeight==='function'){
          const stageOneHeight=sample(sampleExistingFillHeight,x,z);if(stageOneHeight!==null)vertex.stageOneHeight=stageOneHeight;
        }
        vertices.push(vertex);
      }
      if(valid){
        const value=integrateEarthworkQuad(vertices,{tolerance});
        cutM3+=value.cut;fillM3+=value.fill;validCells++;sampledAreaM2+=cellArea;
        if(value.fill>1e-8){fillCells++;fillFootprintAreaM2+=cellArea;}
        if(value.cut>1e-8){cutCells++;cutFootprintAreaM2+=cellArea;}
      }else{skippedCells++;skippedAreaM2+=cellArea;}
      if(++processed%Math.max(1,Math.floor(finite(yieldEveryCells,1200)))===0)await yieldControl();
    }
  }
  return {
    method:'sampled-xz-grid-piecewise-linear-quad-integration',estimated:true,
    cutM3,fillM3,netFillM3:fillM3-cutM3,sampledAreaM2,skippedAreaM2,
    fillFootprintAreaM2,cutFootprintAreaM2,
    averageFillThicknessM:fillFootprintAreaM2>0?fillM3/fillFootprintAreaM2:null,
    cellSizeMeters:cellSize,columns:cols,rows,validCells,skippedCells,
    coverageRatio:rows*cols>0?validCells/(rows*cols):0,
    toleranceMeters:Math.max(0,finite(tolerance,0.05)),bounds:{minX,maxX,minZ,maxZ}
  };
}

function dist3(a,b){return Math.hypot(b[0]-a[0],b[1]-a[1],b[2]-a[2]);}
function pointAt(points,cumulative,d){
  if(d<=0)return points[0].slice();const last=cumulative.length-1;if(d>=cumulative[last])return points[last].slice();
  let lo=0,hi=last;while(lo+1<hi){const mid=(lo+hi)>>1;if(cumulative[mid]<d)lo=mid;else hi=mid;}
  const span=cumulative[hi]-cumulative[lo],t=span>1e-9?(d-cumulative[lo])/span:0;
  return points[lo].map((v,i)=>v+(points[hi][i]-v)*t);
}
function horizontalLength(points,cumulative,start,end){
  if(points.length<2||end<=start)return null;
  const clipped=[pointAt(points,cumulative,start)];
  for(let i=1;i<points.length-1;i++)if(cumulative[i]>start&&cumulative[i]<end)clipped.push(points[i]);
  clipped.push(pointAt(points,cumulative,end));
  let sum=0;for(let i=0;i+1<clipped.length;i++)sum+=Math.hypot(clipped[i+1][0]-clipped[i][0],clipped[i+1][2]-clipped[i][2]);return sum;
}
export function calculateLiftRouteMetrics(route){
  const points=(route?.cable?.pointsMeters||[]).filter(p=>Array.isArray(p)&&p.length>=3&&p.every(v=>Number.isFinite(Number(v)))).map(p=>p.slice(0,3).map(Number));
  const cumulative=[0];for(let i=1;i<points.length;i++)cumulative.push(cumulative[i-1]+dist3(points[i-1],points[i]));
  const branch=(route?.cable?.branchRanges||[]).find(b=>String(b.id||'').toLowerCase()==='lower_to_upper')||(route?.cable?.branchRanges||[])[0]||null;
  const start=finite(branch?.startDistanceMeters,0),end=finite(branch?.endDistanceMeters,0);
  const plan=branch&&points.length>1?horizontalLength(points,cumulative,start,end):null;
  const lower=route?.stations?.lower?.controllerWorldMatrixMeters||route?.stations?.lower?.worldMatrixMeters;
  const upper=route?.stations?.upper?.controllerWorldMatrixMeters||route?.stations?.upper?.worldMatrixMeters;
  const lowerY=Array.isArray(lower)&&lower.length>13?finite(lower[13],NaN):NaN;
  const upperY=Array.isArray(upper)&&upper.length>13?finite(upper[13],NaN):NaN;
  return {id:String(route?.id||''),name:String(route?.name||route?.id||'Подъёмник'),planLengthM:Number.isFinite(plan)?plan:null,
    branchSpatialLengthM:branch&&Number.isFinite(Number(branch.lengthMeters))?Number(branch.lengthMeters):null,
    verticalDifferenceM:Number.isFinite(lowerY)&&Number.isFinite(upperY)?upperY-lowerY:null,
    lowerElevationM:lowerY,upperElevationM:upperY,
    straightPlanLengthM:Array.isArray(lower)&&Array.isArray(upper)?Math.hypot(upper[12]-lower[12],upper[14]-lower[14]):null,
    pointsCount:points.length,chairCount:Number.isFinite(Number(route?.chairCountAtExport))?Number(route.chairCountAtExport):null,sideExported:false};
}
export function calculateLiftMetrics(manifest){
  const items=(manifest?.routes||[]).map(calculateLiftRouteMetrics);
  return {items,totalPlanLengthM:items.length&&items.every(i=>Number.isFinite(i.planLengthM))?items.reduce((s,i)=>s+i.planLengthM,0):null,
    routeCount:items.length,sourceGeneratedAtUtc:String(manifest?.generatedAtUtc||'')};
}
function fingerprint(THREE,assets,lifts,originalTerrainRoot=null){
  let hash=2166136261;
  const feedText=value=>{const text=String(value??'');for(let i=0;i<text.length;i++){hash^=text.charCodeAt(i);hash=Math.imul(hash,16777619);}hash^=255;hash=Math.imul(hash,16777619);};
  const feedBytes=array=>{if(!array?.buffer||!Number.isFinite(array.byteLength)){feedText('no-bytes');return;}const bytes=new Uint8Array(array.buffer,array.byteOffset||0,array.byteLength);for(let i=0;i<bytes.length;i++){hash^=bytes[i];hash=Math.imul(hash,16777619);}};
  const feedNumbers=values=>{if(!Array.isArray(values)&&!ArrayBuffer.isView(values)){feedText('no-numbers');return;}for(const value of values)feedText(Number(value).toPrecision(14));};
  const feedRoot=(root,label)=>{
    if(!root?.isObject3D){feedText(label+':missing');return;}
    root.updateWorldMatrix(true,true);feedText(label);feedNumbers(root.matrixWorld.elements);
    root.traverse(object=>{
      if(!object.isMesh||!object.geometry?.attributes?.position)return;
      const position=object.geometry.attributes.position,index=object.geometry.index;
      feedText(object.name||'mesh');feedText(object.visible?'visible':'hidden');
      feedText(position.count);feedText(position.itemSize);feedBytes(position.array);
      feedText(index?.count||0);if(index)feedBytes(index.array);feedNumbers(object.matrixWorld.elements);
    });
  };
  const relevant=(assets||[]).filter(asset=>asset?.root?.isObject3D&&!asset.meta?.templateOnly&&['stage_1','stage_2'].includes(phaseOf(asset)));
  feedText('project-analytics-content-v3');
  for(const asset of relevant){feedText(asset.id||asset.name||'');feedText(phaseOf(asset));feedText(asset.sourcePath||'');feedRoot(asset.root,'queue-'+phaseOf(asset));}
  feedRoot(originalTerrainRoot,'original-terrain');
  feedText(lifts?.generatedAtUtc||'');
  for(const route of lifts?.routes||[]){
    feedText(route.id||'');feedText(route.name||'');feedText(route.chairCountAtExport??'');
    feedNumbers(route.stations?.lower?.controllerWorldMatrixMeters||[]);feedNumbers(route.stations?.upper?.controllerWorldMatrixMeters||[]);
    for(const branch of route.cable?.branchRanges||[]){feedText(branch.id||'');feedText(branch.startDistanceMeters??'');feedText(branch.endDistanceMeters??'');feedText(branch.lengthMeters??'');}
    const points=route.cable?.pointsMeters||[];feedText(points.length);for(const point of points)feedNumbers(point);
  }
  return (hash>>>0).toString(16);
}
export function calculateGeometryRevisionSignature(THREE,assets,lifts,projectId='',originalTerrainRoot=null){
  let hash=2166136261;
  const feed=value=>{
    const text=String(value??'');
    for(let i=0;i<text.length;i++){hash^=text.charCodeAt(i);hash=Math.imul(hash,16777619);}
    hash^=255;hash=Math.imul(hash,16777619);
  };
  const feedRoot=(root,label)=>{
    if(!root?.isObject3D){feed(label+':missing');return;}
    root.updateWorldMatrix(true,true);feed(label);feed(root.uuid||root.name||'terrain-root');
    root.traverse(object=>{
      if(!object.isMesh||!object.geometry?.attributes?.position)return;
      const geometry=object.geometry,position=geometry.attributes.position,index=geometry.index;
      feed(object.name||'mesh');feed(object.visible?'visible':'hidden');
      feed(geometry.uuid||'');feed(position.version||0);feed(position.count);feed(position.itemSize);feed(position.array?.byteLength||0);
      feed(index?.version||0);feed(index?.count||0);feed(index?.array?.byteLength||0);
      for(const value of object.matrixWorld.elements)feed(Number(value).toPrecision(12));
    });
  };
  const relevant=(assets||[]).filter(asset=>asset?.root?.isObject3D&&!asset.meta?.templateOnly&&
    ['stage_1','stage_2'].includes(phaseOf(asset)));
  feed('project-analytics-revision-v2');feed(projectId);
  for(const asset of relevant){
    const root=asset.root;root.updateWorldMatrix(true,true);
    feed(asset.id||asset.name||'');feed(phaseOf(asset));feed(asset.sourcePath||'');
    feed(asset.meta?.sourceDigest||asset.meta?.sha256||asset.meta?.updatedAt||'');
    feedRoot(root,'queue-'+phaseOf(asset));
  }
  feedRoot(originalTerrainRoot,'original-terrain');
  feed(lifts?.generatedAtUtc||'');
  for(const route of lifts?.routes||[]){
    feed(route.id||'');feed(route.name||'');feed(route.chairCountAtExport??'');
    for(const value of route.stations?.lower?.controllerWorldMatrixMeters||[])feed(Number(value).toPrecision(12));
    for(const value of route.stations?.upper?.controllerWorldMatrixMeters||[])feed(Number(value).toPrecision(12));
    for(const branch of route.cable?.branchRanges||[]){
      feed(branch.id||'');feed(branch.startDistanceMeters??'');feed(branch.endDistanceMeters??'');feed(branch.lengthMeters??'');
    }
    const points=route.cable?.pointsMeters||[];feed(points.length);
    for(const point of points)for(const value of point)feed(Number(value).toPrecision(12));
  }
  return (hash>>>0).toString(16);
}
function getAssetBounds(THREE,assets){
  const box=new THREE.Box3();let found=false;
  for(const asset of assets||[]){if(!asset?.root?.isObject3D||asset.meta?.templateOnly)continue;asset.root.updateWorldMatrix(true,true);const b=new THREE.Box3().setFromObject(asset.root);if(!b.isEmpty()){box.union(b);found=true;}}
  return found?box:null;
}
function autoPositions(THREE,assets,lifts){
  const q1Box=getAssetBounds(THREE,phaseAssets(assets,'stage_1'));
  const q2Box=getAssetBounds(THREE,phaseAssets(assets,'stage_2'));
  const combined=getAssetBounds(THREE,[...phaseAssets(assets,'stage_1'),...phaseAssets(assets,'stage_2')]);
  const combinedCenter=combined?.getCenter(new THREE.Vector3())||new THREE.Vector3();
  const combinedSize=combined?.getSize(new THREE.Vector3())||new THREE.Vector3(500,100,500);
  const q1Center=q1Box?.getCenter(new THREE.Vector3())||combinedCenter.clone();
  const q1Size=q1Box?.getSize(new THREE.Vector3())||combinedSize.clone();
  const q2Center=q2Box?.getCenter(new THREE.Vector3())||combinedCenter.clone();
  const q2Size=q2Box?.getSize(new THREE.Vector3())||combinedSize.clone();
  const slope=q1Center.clone(),earth=q2Center.clone();
  slope.y=q1Box?q1Box.max.y+Math.max(4,q1Size.y*.04):slope.y+8;
  earth.y=q2Box?q2Box.max.y+Math.max(6,q2Size.y*.04):earth.y+12;
  let lift=combinedCenter.clone();const points=[];
  for(const route of lifts?.routes||[])for(const point of route.cable?.pointsMeters||[])if(Array.isArray(point)&&point.length>=3)points.push(point);
  if(points.length){const bounds=new THREE.Box3();for(const point of points)bounds.expandByPoint(new THREE.Vector3(finite(point[0]),finite(point[1]),finite(point[2])));lift=bounds.getCenter(new THREE.Vector3());lift.y=bounds.max.y+4;}
  const make=(anchor,size,multiplier)=>{
    const span=Math.max(100,size.x,size.z);
    return {anchor:anchor.toArray(),target:anchor.toArray(),eye:[anchor.x+span*.72*multiplier,anchor.y+span*.38*multiplier,anchor.z+span*.86*multiplier]};
  };
  return {
    slopes:make(slope,q1Size,1.05),embankments:make(earth,q2Size,.82),
    lifts:make(lift,combinedSize,.95),
    'queue1-overview':make(slope,q1Size,1.05),
    'queue2-overview':make(earth,q2Size,.82)
  };
}
function el(tag,cls,text){const node=document.createElement(tag);if(cls)node.className=cls;if(text!==undefined)node.textContent=String(text);return node;}
function addMetric(root,label,value){const row=el('div','go-pa-metric');row.append(el('span','',label),el('strong','',value));root.appendChild(row);}
function addTable(root,headers,rows){
  const table=el('table','go-pa-table'),thead=el('thead'),head=el('tr');headers.forEach(v=>head.appendChild(el('th','',v)));thead.appendChild(head);table.appendChild(thead);
  const body=el('tbody');rows.forEach(row=>{const tr=el('tr');row.forEach(v=>tr.appendChild(el('td','',v)));body.appendChild(tr);});table.appendChild(body);root.appendChild(table);
}

export function createProjectAnnotationSystem({THREE,scene,camera,controls,renderer,view,getAssets=()=>[],getLifts=()=>null,getClientSlug=()=>'',getMode=()=> 'overview',isOptimizationOpen=()=>false,isAnalysisMode=()=>false,getActiveQueue=()=> 'queue1',setActiveQueue=async()=>true,getOriginalTerrainRoot=()=>null,getEarthworkContext=async()=>null,onChange=()=>{}}={}){
  if(!THREE||!scene||!camera||!controls||!renderer||!view)throw new Error('ProjectAnnotationSystem: missing Three.js scene dependencies.');
  const annotationsRoot=new THREE.Group();annotationsRoot.name='GradeOptimizerProjectAnnotations';scene.add(annotationsRoot);
  const raycaster=new THREE.Raycaster(),ndc=new THREE.Vector2(),sprites=new Map();
  let config=normalizeProjectAnnotationConfig(null),activeScope='queue1',stats=null,analyticsState='idle',tween=null,selectedId='queue1-overview',card=null,cardTitle=null,cardBody=null,cardMetrics=null,editorRoot=null,lastRenderedQueue=null;
  let placingPoint=false,draggingMarkerId=null,dragPointerId=null,draggingRowId=null;
  let lastGeometryRevisionSignature=null,lastGeometryContentFingerprint=null;
  const projectKey=()=>String(getClientSlug()||'default').trim()||'default';
  const style=el('style');
  style.textContent="#goProjectAnnotationCard{position:absolute;z-index:18;top:82px;right:18px;width:min(410px,calc(100% - 36px));max-height:calc(100% - 110px);overflow:auto;padding:16px 17px;border:1px solid rgba(164,205,230,.25);border-radius:13px;background:rgba(13,23,33,.95);color:#eaf3f9;box-shadow:0 16px 42px rgba(0,0,0,.38);backdrop-filter:blur(16px);pointer-events:auto;font:12px/1.5 system-ui,sans-serif}\n#goProjectAnnotationCard[hidden]{display:none}\n#goProjectAnnotationCard .go-pa-card-head{display:flex;justify-content:space-between;gap:12px;margin-bottom:8px}\n#goProjectAnnotationCard h3{margin:0;color:#f5fbff;font-size:17px;font-weight:800}\n#goProjectAnnotationCard .go-pa-kicker{display:block;color:#8fb6cd;font-size:9px;font-weight:850;letter-spacing:1.1px}\n#goProjectAnnotationCard .go-pa-close{width:30px;height:30px;border:1px solid rgba(190,220,238,.18);border-radius:7px;background:#243545;color:#eaf4fb;font-size:19px;cursor:pointer}\n#goProjectAnnotationCard .go-pa-body{margin:0 0 12px;color:#c5d6e2;white-space:normal}\n#goProjectAnnotationCard .go-pa-body p{margin:0 0 7px}\n#goProjectAnnotationCard .go-pa-body ul,#goProjectAnnotationCard .go-pa-body ol{margin:4px 0 8px;padding-left:22px}\n#goProjectAnnotationCard .go-pa-body a{color:#8fdbca;text-decoration:underline}\n#goProjectAnnotationCard .go-pa-body code{padding:1px 4px;border-radius:4px;background:rgba(255,255,255,.1)}\n#goProjectAnnotationCard .go-pa-metrics{border-top:1px solid rgba(167,199,219,.15);padding-top:9px}\n.go-pa-metric{display:flex;justify-content:space-between;gap:12px;padding:5px 0;border-bottom:1px solid rgba(167,199,219,.08)}\n.go-pa-metric span{color:#a9bfce}.go-pa-metric strong{color:#f4f8fb;text-align:right;font-variant-numeric:tabular-nums}\n.go-pa-table{width:100%;margin:8px 0;border-collapse:collapse;font-size:10px;font-variant-numeric:tabular-nums}\n.go-pa-table th,.go-pa-table td{padding:6px 5px;text-align:left;border-bottom:1px solid rgba(165,195,214,.12);vertical-align:top}\n.go-pa-table th{color:#90b3c9}.go-pa-table td{color:#d8e6ee}\n.go-pa-note{margin-top:9px;padding:8px 9px;border-left:2px solid #d5aa62;background:rgba(213,170,98,.08);color:#d7c6a9;font-size:10px;line-height:1.45}\n#projectAnnotationEditor{color:#d5e2eb}\n#projectAnnotationEditor .go-pa-editor-head{display:flex;justify-content:space-between;align-items:center;gap:10px;margin:2px 0 6px}\n#projectAnnotationEditor .go-pa-editor-title{font-size:12px;font-weight:850;letter-spacing:.9px;color:#e9f3f8}\n#projectAnnotationEditor .go-pa-editor-subtitle{margin:0 0 12px;color:#91a8b8;font-size:10px;line-height:1.45}\n#projectAnnotationEditor .go-pa-scope-tabs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px;margin:0 0 10px}\n#projectAnnotationEditor .go-pa-scope-tabs button{min-height:34px;padding:7px 5px;background:#243645;color:#abc1cf;font-size:9px;letter-spacing:.3px}\n#projectAnnotationEditor .go-pa-scope-tabs button.is-active{border-color:#79b9e0;background:#244c67;color:#f3f9fd;box-shadow:inset 0 0 0 1px rgba(121,185,224,.18)}\n#projectAnnotationEditor .go-pa-list{display:grid;gap:6px;margin:0 0 10px}\n#projectAnnotationEditor .go-pa-row{display:grid;grid-template-columns:24px 32px minmax(0,1fr) 34px;align-items:center;gap:7px;min-height:48px;padding:5px 7px;border:1px solid rgba(155,191,213,.13);border-radius:9px;background:rgba(255,255,255,.035);cursor:grab;transition:border-color .15s,background .15s}\n#projectAnnotationEditor .go-pa-row:active{cursor:grabbing}\n#projectAnnotationEditor .go-pa-row.is-selected{border-color:rgba(111,203,164,.58);background:rgba(42,126,91,.16);box-shadow:inset 0 0 0 1px rgba(111,203,164,.12)}\n#projectAnnotationEditor .go-pa-row.is-drag-over{border-color:#8fe0c0;background:rgba(52,139,105,.2)}\n#projectAnnotationEditor .go-pa-drag{color:#7f99aa;text-align:center;font-size:16px;letter-spacing:-3px;user-select:none}\n#projectAnnotationEditor .go-pa-index{display:grid;place-items:center;width:29px;height:29px;border:1px solid rgba(143,224,192,.55);border-radius:50%;background:#195b49;color:#fff;font-weight:850;font-size:12px;font-variant-numeric:tabular-nums}\n#projectAnnotationEditor .go-pa-row-title{overflow:hidden;min-width:0;color:#edf5f9;font-size:11px;font-weight:700;text-overflow:ellipsis;white-space:nowrap}\n#projectAnnotationEditor .go-pa-row-meta{display:block;margin-top:2px;color:#8ea5b4;font-size:9px;font-weight:500}\n#projectAnnotationEditor .go-pa-icon-button{display:grid;place-items:center;width:31px;height:31px;margin:0;padding:0;border:1px solid rgba(145,192,218,.2);border-radius:7px;background:rgba(44,66,82,.72);color:#d9edf7;cursor:pointer}\n#projectAnnotationEditor .go-pa-icon-button:hover{border-color:#8fe0c0;background:rgba(48,106,87,.7)}\n#projectAnnotationEditor .go-pa-icon-button svg{width:17px;height:17px;display:block}\n#projectAnnotationEditor .go-pa-edit{padding:11px;margin:10px 0;border:1px solid rgba(155,191,213,.13);border-radius:10px;background:rgba(255,255,255,.025)}\n#projectAnnotationEditor .go-pa-edit-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px}\n#projectAnnotationEditor .go-pa-edit-head strong{font-size:10px;letter-spacing:.7px;color:#a8c9dd}\n#projectAnnotationEditor .go-pa-position{color:#8fa7b8;font-size:9px;font-variant-numeric:tabular-nums}\n#projectAnnotationEditor label{display:block;margin:7px 0 3px;color:#abc0ce;font-size:10px}\n#projectAnnotationEditor input,#projectAnnotationEditor textarea,#projectAnnotationEditor select{box-sizing:border-box;width:100%;min-width:0;padding:8px 9px;border:1px solid #435666;border-radius:7px;background:#14212c;color:#edf5fa;font:11px system-ui,sans-serif}\n#projectAnnotationEditor textarea{min-height:76px;resize:vertical;line-height:1.45}\n#projectAnnotationEditor .go-pa-coords{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px}\n#projectAnnotationEditor .go-pa-actions{display:flex;flex-wrap:wrap;gap:7px;margin-top:9px}\n#projectAnnotationEditor button{min-height:34px;padding:7px 10px;border:1px solid rgba(145,192,218,.17);border-radius:7px;background:#285c4b;color:#effaf4;font-size:10px;font-weight:800;cursor:pointer}\n#projectAnnotationEditor button.secondary{background:#293b4a;color:#d9e8f0}\n#projectAnnotationEditor button.danger{background:#633c3c}\n#projectAnnotationEditor button:disabled{opacity:.4;cursor:not-allowed}\n#projectAnnotationEditor .go-pa-place.is-active{border-color:#9ee9c7;background:#276e53;color:#fff;box-shadow:0 0 0 2px rgba(143,224,192,.12)}\n#projectAnnotationEditor .go-pa-help{color:#8fa4b3;font-size:10px;line-height:1.45}\n#projectAnnotationEditor .go-pa-status{margin-top:8px;padding:8px 9px;border:1px solid rgba(86,145,179,.13);border-radius:7px;background:rgba(86,145,179,.07);color:#a9cfe5;font-size:10px;line-height:1.45}\n#projectAnnotationEditor .go-pa-check{display:flex;align-items:center;gap:7px}\n#projectAnnotationEditor .go-pa-check input{width:auto}\n#projectAnnotationEditor .go-pa-advanced,#projectAnnotationEditor .go-pa-analytics{margin-top:8px;padding:8px 10px;border:1px solid rgba(155,191,213,.12);border-radius:8px;background:rgba(255,255,255,.018)}\n#projectAnnotationEditor .go-pa-advanced summary,#projectAnnotationEditor .go-pa-analytics summary{color:#9bb4c4;font-size:10px;font-weight:750;cursor:pointer;letter-spacing:.3px}\n#projectAnnotationEditor .go-pa-stats{margin-top:8px;padding:8px;border-radius:7px;background:rgba(11,19,27,.28)}\n#projectAnnotationEditor .go-pa-empty{padding:12px;border:1px dashed rgba(155,191,213,.2);border-radius:9px;color:#91a8b8;font-size:10px;line-height:1.45;text-align:center}\n@media(max-width:700px){#goProjectAnnotationCard{top:68px;right:9px;width:min(370px,calc(100% - 18px));padding:12px;max-height:55%}#projectAnnotationEditor .go-pa-row{grid-template-columns:20px 30px minmax(0,1fr) 32px;gap:5px}}";;
  document.head.appendChild(style);
  const layer=el('div');layer.id='goProjectAnnotationCardLayer';layer.style.cssText='position:absolute;inset:0;pointer-events:none;z-index:17;';view.appendChild(layer);
  card=el('section');card.id='goProjectAnnotationCard';card.hidden=true;
  const head=el('div','go-pa-card-head'),titleWrap=el('div');titleWrap.append(el('span','go-pa-kicker','PROJECT NOTE'));
  cardTitle=el('h3');titleWrap.appendChild(cardTitle);const close=el('button','go-pa-close','×');close.type='button';close.addEventListener('click',()=>card.hidden=true);
  head.append(titleWrap,close);cardBody=el('div','go-pa-body');cardMetrics=el('div','go-pa-metrics');card.append(head,cardBody,cardMetrics);layer.appendChild(card);

  function persist(notify=true){
    config.version=CONFIG_VERSION;config.activeScope=activeScope;config.savedAt=new Date().toISOString();
    try{localStorage.setItem('preview219:' + STORAGE_PREFIX+projectKey(),JSON.stringify(config));}catch(error){console.warn('[Grade Optimizer] Could not store annotation settings:',error);}
    if(notify){try{onChange(config);}catch(error){console.warn('[Grade Optimizer] Annotation change callback failed:',error);}}
  }
  function restore(value){
    const remote=normalizeProjectAnnotationConfig(value);let local=null;
    try{
      let raw=localStorage.getItem('preview219:' + STORAGE_PREFIX+projectKey());
      if(!raw)raw=localStorage.getItem('preview219:' + LEGACY_STORAGE_PREFIX+projectKey());
      if(raw)local=normalizeProjectAnnotationConfig(JSON.parse(raw));
    }catch{}
    config=local&&(Date.parse(local.savedAt)||0)>(Date.parse(remote.savedAt)||0)?local:remote;
    const canonicalQueue1=remote.annotations.filter(item=>CANONICAL_QUEUE1_ANNOTATION_IDS.includes(item.id));
    if(canonicalQueue1.length===CANONICAL_QUEUE1_ANNOTATION_IDS.length){
      config.annotations=reconcileCanonicalQueue1Annotations(config.annotations,remote.annotations);
      // The project manifest owns the three Queue 1 notes; keep local marker
      // placement and camera poses for matching IDs, but discard stale Shared rows.
      try{localStorage.setItem('preview219:' + STORAGE_PREFIX+projectKey(),JSON.stringify(config));}catch{}
    }
    activeScope=config.activeScope||'queue1';config.activeScope=activeScope;
    renumberAnnotations();
    const scoped=config.annotations.filter(item=>item.scope===activeScope);
    if(!scoped.some(item=>item.id===selectedId))selectedId=scoped[0]?.id||config.annotations[0]?.id||null;
  }
  const getAnnotation=id=>config.annotations.find(a=>a.id===id)||config.annotations.find(a=>a.scope===activeScope)||config.annotations[0]||null;
  function destroySprites(){for(const sprite of sprites.values()){annotationsRoot.remove(sprite);sprite.material?.map?.dispose();sprite.material?.dispose();}sprites.clear();}
  function makeSprite(annotation){
    const canvas=document.createElement('canvas');canvas.width=128;canvas.height=128;const ctx=canvas.getContext('2d');
    ctx.clearRect(0,0,128,128);ctx.shadowColor='rgba(0,0,0,.65)';ctx.shadowBlur=15;ctx.beginPath();ctx.arc(64,64,49,0,Math.PI*2);ctx.fillStyle='rgba(9,24,34,.97)';ctx.fill();
    const palette=annotation.scope==='queue1'?{stroke:'#9bd2ff',fill:'#245d83'}:annotation.scope==='queue2'?{stroke:'#ffc27c',fill:'#87501c'}:{stroke:'#8fe0c0',fill:'#1c7960'};ctx.shadowBlur=0;ctx.lineWidth=7;ctx.strokeStyle=palette.stroke;ctx.stroke();ctx.beginPath();ctx.arc(64,64,39,0,Math.PI*2);ctx.fillStyle=palette.fill;ctx.fill();
    const markerText=String(annotation.number||'?').slice(0,4);
    ctx.fillStyle='#fff';ctx.font='800 '+(markerText.length>2?34:52)+'px system-ui,sans-serif';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(markerText,64,66);
    const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;texture.generateMipmaps=false;texture.minFilter=THREE.LinearFilter;
    const sprite=new THREE.Sprite(new THREE.SpriteMaterial({map:texture,transparent:true,depthTest:true,depthWrite:false,toneMapped:false}));
    sprite.name='ProjectAnnotation_'+annotation.id;sprite.renderOrder=9999;sprite.scale.set(24,24,1);sprite.userData.projectAnnotationId=annotation.id;annotationsRoot.add(sprite);sprites.set(annotation.id,sprite);
  }
  function syncSprites(){
    destroySprites();
    const activeQueue=getActiveQueue();
    for(const a of filterProjectAnnotationsForActiveQueue(config.annotations,activeQueue)){
      makeSprite(a);const sprite=sprites.get(a.id);sprite.position.fromArray(a.anchor);if(!a.anchorNormal)sprite.position.y+=0.9;
    }
    lastRenderedQueue=activeQueue;
  }
  function updateAutoPositions(){
    const defaults=autoPositions(THREE,getAssets()||[],getLifts()||null);
    for(const a of config.annotations){const d=defaults[a.id];if(!d)continue;if(a.autoAnchor)a.anchor=d.anchor.slice();if(a.autoCamera){a.target=d.target.slice();a.eye=d.eye.slice();}}
    syncSprites();
  }
  function renderInlineMarkdown(parent,text){
    const pattern=/(\x2a\x2a[^*]+\x2a\x2a|\x60[^\x60]+\x60|\x2a[^*]+\x2a|\[[^\]]+\]\(https?:\/\/[^)]+\))/g;
    const tokens=String(text||'').split(pattern);
    const backtick=String.fromCharCode(96);
    for(const token of tokens){
      if(!token)continue;
      let node=null;
      if(token.startsWith('**')&&token.endsWith('**')){node=document.createElement('strong');node.textContent=token.slice(2,-2);}
      else if(token.startsWith(backtick)&&token.endsWith(backtick)){node=document.createElement('code');node.textContent=token.slice(1,-1);}
      else if(token.startsWith('*')&&token.endsWith('*')){node=document.createElement('em');node.textContent=token.slice(1,-1);}
      else if(token.startsWith('[')){
        const match=token.match(/^\[([^\]]+)\]\((https?:\/\/[^)]+)\)$/);
        if(match){node=document.createElement('a');node.textContent=match[1];node.href=match[2];node.target='_blank';node.rel='noopener noreferrer';}
      }
      parent.appendChild(node||document.createTextNode(token));
    }
  }
  function renderAnnotationBody(text){
    cardBody.replaceChildren();
    let list=null;
    for(const line of String(text||'').split(/\r?\n/)){
      if(!line.trim()){list=null;continue;}
      const heading=line.match(/^#{1,3}\s+(.+)$/);
      const bullet=line.match(/^\s*[-*]\s+(.+)$/);
      const ordered=line.match(/^\s*\d+[.)]\s+(.+)$/);
      if(heading){list=null;const h=document.createElement('h4');renderInlineMarkdown(h,heading[1]);cardBody.appendChild(h);continue;}
      if(bullet||ordered){
        const type=bullet?'ul':'ol';
        if(!list||list.tagName.toLowerCase()!==type){list=document.createElement(type);cardBody.appendChild(list);}
        const item=document.createElement('li');renderInlineMarkdown(item,(bullet||ordered)[1]);list.appendChild(item);continue;
      }
      list=null;const paragraph=document.createElement('p');renderInlineMarkdown(paragraph,line);cardBody.appendChild(paragraph);
    }
  }
  function addMetricToCard(label,value){addMetric(cardMetrics,label,value);}
  function addEarthworkMetrics(parent,queueKey,label,referenceVolume,referenceFootprint){
    addMetric(parent,label+' — контрольный объём',fmt(referenceVolume)+' м³');
    addMetric(parent,label+' — контрольная площадь',fmt(referenceFootprint)+' м²');
    const value=stats?.earthwork?.[queueKey];
    if(value){
      addMetric(parent,label+' — оценка отсыпки',fmt(value.fillM3,0)+' м³');
      addMetric(parent,label+' — оценка срезки',fmt(value.cutM3,0)+' м³');
      addMetric(parent,label+' — площадь ячеек с отсыпкой',fmt(value.fillFootprintAreaM2,0)+' м²');
      addMetric(parent,label+' — средняя толщина по ячейкам',Number.isFinite(value.averageFillThicknessM)?fmt(value.averageFillThicknessM,2)+' м':'—');
      addMetric(parent,label+' — шаг расчётной сетки',fmt(value.cellSizeMeters,2)+' м');
      addMetric(parent,label+' — покрытие расчётом',fmt((value.coverageRatio||0)*100,1)+'%');
      addMetric(parent,label+' — ячейки учтены / пропущены',fmt(value.validCells)+' / '+fmt(value.skippedCells));
    }else{
      addMetric(parent,label+' — расчёт по геометрии','нет данных / недоступен');
    }
  }
  function updateCardMetrics(a){
    cardMetrics.replaceChildren();const r=RESORT_REFERENCE_ANALYTICS;
    if(['q1-summary-earthworks','q1-summary-slopes','q1-summary-lifts'].includes(a.id))return;
    if(a.id==='slopes'){
      addMetricToCard('Queue 1 — контрольная площадь',fmt(r.slopes.queue1AreaM2)+' м²');addMetricToCard('Queue 2 — контрольная площадь',fmt(r.slopes.queue2AreaM2)+' м²');addMetricToCard('Всего склонов',fmt(r.slopes.totalAreaM2)+' м²');
      if(stats?.geometry){for(const [k,l] of [['queue1','Queue 1 — поверхность треугольников'],['queue2','Queue 2 — поверхность треугольников']])if(stats.geometry[k])addMetricToCard(l,fmt(stats.geometry[k].surfaceAreaM2,1)+' м²');}
      else addMetricToCard('Автоматическая площадь модели','ожидает геометрию');
      cardMetrics.appendChild(el('div','go-pa-note','Контрольные площади исключают вершину и baseline. Автоматическая площадь — точная сумма площадей треугольников импортированной сетки; это отдельный показатель.'));
    }else if(a.id==='embankments'){
      r.embankments.items.forEach(item=>addMetricToCard(item.name,fmt(item.volumeM3)+' м³ · '+fmt(item.footprintM2)+' м²'));
      addMetricToCard('Объём всех насыпей — контрольный',fmt(r.embankments.totalVolumeM3)+' м³');
      addMetricToCard('Площадь оснований — контрольная',fmt(r.embankments.totalFootprintM2)+' м²');
      addEarthworkMetrics(cardMetrics,'queue1','Queue 1',1818900,104000);
      addEarthworkMetrics(cardMetrics,'queue2','Queue 2',1818410,66500);
      cardMetrics.appendChild(el('div','go-pa-note','Автоматические значения — численная оценка интегрированием между смоделированной поверхностью очереди и Original Terrain по XZ-сетке. Для Queue 2 уже отсыпаемая область Queue 1 исключается. Левая/правая части Queue 2 пока показаны только как контрольные значения: для автоматического разделения нужна проектная линия-разделитель.'));
    }else if(a.id==='queue1-overview'){
      addEarthworkMetrics(cardMetrics,'queue1','Queue 1 · центральная насыпь',1818900,104000);
      if(stats?.geometry?.queue1)addMetricToCard('Площадь поверхности геометрии',fmt(stats.geometry.queue1.surfaceAreaM2,1)+' м²');
      cardMetrics.appendChild(el('div','go-pa-note','Оценка рассчитывается по верхней геометрии Queue 1 относительно Original Terrain. Это предварительный геометрический объём, а не геотехническое заключение или исполнительная кубатура.'));
    }else if(a.id==='queue2-overview'){
      addEarthworkMetrics(cardMetrics,'queue2','Queue 2 · суммарно',1818410,66500);
      addMetricToCard('Левая часть — контроль',fmt(1056225)+' м³ · '+fmt(39500)+' м²');
      addMetricToCard('Правая часть — контроль',fmt(762185)+' м³ · '+fmt(27000)+' м²');
      if(stats?.geometry?.queue2)addMetricToCard('Площадь поверхности геометрии',fmt(stats.geometry.queue2.surfaceAreaM2,1)+' м²');
      cardMetrics.appendChild(el('div','go-pa-note','Оценка Queue 2 учитывает уже существующий материал Queue 1, чтобы не задвоить объём. Автоматическое разделение Queue 2 на левую и правую насыпи не выполняется без точной линии раздела.'));
    }else if(a.id==='lifts'){
      addTable(cardMetrics,['ППКД','Длина в плане','Δ высот','Отметки н./в.','Сторона подъёма'],r.lifts.map(i=>[
        i.id+' · '+i.name,fmt(i.planLengthM)+' м',fmt(i.heightDifferenceM,1)+' м',
        fmt(i.lowerElevationM,1)+' / '+fmt(i.upperElevationM,1)+' м',i.side
      ]));
      addMetricToCard('Суммарная длина в плане',fmt(r.lifts.reduce((s,i)=>s+i.planLengthM,0))+' м');
      if(stats?.lifts?.items?.length){
        cardMetrics.appendChild(el('div','go-pa-note','ТЕКУЩИЙ ЭКСПОРТ LIFT BUILDER'));
        addTable(cardMetrics,['Route из JSON','Длина в плане','Δ высот','Нижняя / верхняя','Кресла'],stats.lifts.items.map(i=>[
          i.name,Number.isFinite(i.planLengthM)?fmt(i.planLengthM,1)+' м':'—',
          Number.isFinite(i.verticalDifferenceM)?fmt(i.verticalDifferenceM,1)+' м':'—',
          Number.isFinite(i.lowerElevationM)&&Number.isFinite(i.upperElevationM)?fmt(i.lowerElevationM,1)+' / '+fmt(i.upperElevationM,1)+' м':'—',
          Number.isFinite(i.chairCount)?fmt(i.chairCount):'—'
        ]));
        addMetricToCard('Сумма длин ветвей lower → upper',Number.isFinite(stats.lifts.totalPlanLengthM)?fmt(stats.lifts.totalPlanLengthM,1)+' м':'—');
        if(stats.lifts.sourceGeneratedAtUtc)addMetricToCard('Дата экспорта Lift Builder',stats.lifts.sourceGeneratedAtUtc.slice(0,10));
      }
      cardMetrics.appendChild(el('div','go-pa-note','Сторона вращения не экспортируется в текущий JSON — она показана только в контрольной сводке. Автоматическая длина рассчитывается по горизонтальной проекции ветви lower_to_upper кабельной полилинии.'));
    }else if(stats?.geometry){
      for(const [k,l] of [['queue1','Queue 1 — площадь поверхности'],['queue2','Queue 2 — площадь поверхности']])if(stats.geometry[k])addMetricToCard(l,fmt(stats.geometry[k].surfaceAreaM2,1)+' м²');
    }
  }
  function focusAnnotation(a){
    if(getMode()!=='overview')return false;
    const eye=new THREE.Vector3(...vec3(a.eye)),target=new THREE.Vector3(...vec3(a.target));
    if(eye.distanceTo(target)<1)return false;
    tween={fromPosition:camera.position.clone(),toPosition:eye,fromTarget:controls.target.clone(),toTarget:target,elapsed:0,duration:1.15};return true;
  }
  function openAnnotation(id,{focus=true}={}){
    const a=getAnnotation(id);if(!a)return;
    try{const current=buildStatsFingerprint();if(!stats||stats.fingerprint!==current)refreshAnalytics({force:false});}catch{}
    selectedId=a.id;activeScope=a.scope==='queue2'?'queue2':'queue1';config.activeScope=activeScope;cardTitle.textContent=a.title;renderAnnotationBody(a.body);updateCardMetrics(a);card.hidden=false;if(focus)focusAnnotation(a);renderEditor();
  }
  function statusText(){
    if(analyticsState==='running')return 'Считаю площади и объёмы по поверхностям очередей…';
    if(analyticsState==='ready')return stats?.cached?'Расчёты загружены из кэша геометрии.':'Площади и предварительная кубатура рассчитаны по текущей геометрии.';
    if(analyticsState==='error')return 'Ошибка расчёта. См. консоль браузера.';
    return 'Ожидание геометрии, Original Terrain и данных подъёмников.';
  }
  function renderSummary(root){
    root.replaceChildren();
    const addQueueSummary=(queueKey,label,refVolume,refArea)=>{
      addMetric(root,label+' — контрольный объём',fmt(refVolume)+' м³');
      addMetric(root,label+' — контрольная площадь основания',fmt(refArea)+' м²');
      const v=stats?.earthwork?.[queueKey];
      if(v){
        addMetric(root,label+' — расчётная отсыпка',fmt(v.fillM3,0)+' м³');
        addMetric(root,label+' — расчётная срезка',fmt(v.cutM3,0)+' м³');
        addMetric(root,label+' — площадь сеточных ячеек с отсыпкой',fmt(v.fillFootprintAreaM2,0)+' м²');
        addMetric(root,label+' — средняя толщина на заполненных ячейках',Number.isFinite(v.averageFillThicknessM)?fmt(v.averageFillThicknessM,2)+' м':'—');
        addMetric(root,label+' — шаг / учтено ячеек',fmt(v.cellSizeMeters,2)+' м / '+fmt(v.validCells));
      }else addMetric(root,label+' — расчёт по модели','ожидает исходные поверхности');
      if(stats?.geometry?.[queueKey])addMetric(root,label+' — площадь сетки склонов',fmt(stats.geometry[queueKey].surfaceAreaM2,1)+' м²');
    };
    if(activeScope==='queue1'){
      addQueueSummary('queue1','Queue 1 · центральная насыпь',1818900,104000);
      root.appendChild(el('div','go-pa-note','Автоматическая величина — оценка по регулярной XZ-сетке между модельной поверхностью Queue 1 и Original Terrain. В расчёте сохраняются и срезка, и отсыпка. Границы сетки задаются габаритами импортированной геометрии; непокрытые или невалидные ячейки пропускаются.'));
    }else if(activeScope==='queue2'){
      addQueueSummary('queue2','Queue 2 · суммарно',1818410,66500);
      addMetric(root,'Левая насыпь — контроль',fmt(1056225)+' м³ · '+fmt(39500)+' м²');
      addMetric(root,'Правая насыпь — контроль',fmt(762185)+' м³ · '+fmt(27000)+' м²');
      root.appendChild(el('div','go-pa-note','Queue 2 рассчитывается относительно Original Terrain, но области, где Queue 1 уже выше естественного грунта более чем на 5 см, исключаются. Автоматической левой/правой разбивки пока нет: в модели отсутствует согласованная граница между этими насыпями.'));
    }
    const engineering=el('details','go-pa-advanced');engineering.appendChild(el('summary','','ВХОДНЫЕ ДАННЫЕ ДЛЯ ГЕОТЕХНИКА'));RESORT_REFERENCE_ANALYTICS.engineeringInputs.forEach(item=>engineering.appendChild(el('div','go-pa-help','• '+item)));root.appendChild(engineering);
  }
  function refreshUi(){
    const s=document.getElementById('projectAnnotationStatus');if(s)s.textContent=statusText();
    const box=document.getElementById('projectAnnotationStats');if(box)renderSummary(box);
    if(card&&!card.hidden){const a=getAnnotation(selectedId);if(a)updateCardMetrics(a);}
  }
  function coordField(label,path,value){
    const wrap=el('div');wrap.appendChild(el('label','',label));const input=el('input');input.type='number';input.step='0.1';input.value=String(finite(value));input.dataset.annotationField=path;wrap.appendChild(input);return wrap;
  }
  function renumberAnnotations(){
    config.annotations=hasCanonicalQueue1Annotations(config.annotations)
      ?reconcileCanonicalQueue1Annotations(config.annotations,config.annotations)
      :renumberProjectAnnotations(config.annotations);
  }
  function editorIsActive(){
    const app=document.getElementById('app'),panel=document.getElementById('sceneLookPanel-annotations');
    return !!(app?.classList.contains('editor-open')&&panel&&!panel.hidden);
  }
  function setPlacementMode(enabled){
    placingPoint=!!enabled;renderer.domElement.style.cursor=placingPoint?'crosshair':'';
    const hint=document.getElementById('projectAnnotationPlacementHint');
    if(hint)hint.textContent=placingPoint?'Щёлкни по поверхности модели, чтобы поставить выбранную аннотацию.':'Перетаскивай маркер в сцене, чтобы изменить его положение.';
    const button=editorRoot?.querySelector('[data-annotation-action="place"]');
    if(button){button.classList.toggle('is-active',placingPoint);button.textContent=placingPoint?'ОТМЕНА':'УКАЗАТЬ ТОЧКУ В СЦЕНЕ';}
  }
  function updateEditorPositionText(){
    const a=getAnnotation(selectedId),node=editorRoot?.querySelector('[data-role="annotation-position"]');if(!a||!node)return;
    node.textContent='X '+fmt(a.anchor[0],1)+' · Y '+fmt(a.anchor[1],1)+' · Z '+fmt(a.anchor[2],1);
  }
  function cameraButton(id){
    const button=el('button','go-pa-icon-button');button.type='button';
    button.title='Сохранить текущие положение камеры и фокус';button.setAttribute('aria-label','Сохранить текущий вид для '+(getAnnotation(id)?.title||'аннотации'));
    button.dataset.annotationAction='capture';button.dataset.annotationId=id;
    button.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7h4l2-2h6l2 2h4v12H3z"/><circle cx="12" cy="13" r="4"/><circle cx="12" cy="13" r="1.2"/></svg>';
    return button;
  }
  function renderEditor(){
    if(!editorRoot)return;
    const canonicalOnly=hasCanonicalQueue1Annotations(config.annotations);
    const scopedAnnotations=getProjectAnnotationsForScope(config.annotations,activeScope);
    const a=scopedAnnotations.find(item=>item.id===selectedId)||scopedAnnotations[0]||null;
    selectedId=a?.id||null;editorRoot.replaceChildren();
    const scopeLabel=activeScope==='queue2'?'QUEUE 2':'QUEUE 1';
    const head=el('div','go-pa-editor-head');
    head.append(el('strong','go-pa-editor-title','ANNOTATIONS · '+scopeLabel),el('span','editor-chip',scopedAnnotations.length+' HOTSPOTS'));
    editorRoot.appendChild(head);
    editorRoot.appendChild(el('p','go-pa-editor-subtitle',canonicalOnly?'В этом проекте ровно три фиксированные аннотации, все находятся в Queue 1.':'Нажми QUEUE 1 или QUEUE 2, чтобы открыть список нужной очереди. Чтобы перенести маркер, выбери его и измени поле «Группа» ниже.'));
    const tabs=el('div','go-pa-scope-tabs');
    const scopes=canonicalOnly?[['queue1','QUEUE 1']]:[['queue1','QUEUE 1'],['queue2','QUEUE 2']];
    for(const [scope,label] of scopes){
      const button=el('button','go-pa-scope-tab'+(scope===activeScope?' is-active':''),label);
      button.type='button';button.dataset.annotationAction='scope';button.dataset.annotationScope=scope;tabs.appendChild(button);
    }
    editorRoot.appendChild(tabs);
    const list=el('div','go-pa-list');
    if(!scopedAnnotations.length)list.appendChild(el('div','go-pa-empty',canonicalOnly?'Все три аннотации находятся в Queue 1.':'В этой группе пока нет аннотаций. Нажми «Добавить», затем укажи место на 3D-сцене.'));
    for(const item of scopedAnnotations){
      const row=el('div','go-pa-row'+(item.id===selectedId?' is-selected':''));row.draggable=!canonicalOnly;row.dataset.annotationRow=item.id;
      row.append(el('span','go-pa-drag','⠿'),el('span','go-pa-index',item.number));
      const label=el('div','go-pa-row-copy');label.appendChild(el('div','go-pa-row-title',item.title||'Без названия'));
      label.appendChild(el('small','go-pa-row-meta',item.visible?'Видима в сцене':'Скрыта в сцене'));
      row.append(label,cameraButton(item.id));list.appendChild(row);
    }
    editorRoot.appendChild(list);
    if(!canonicalOnly){
      const actions=el('div','go-pa-actions'),add=el('button','','＋ ДОБАВИТЬ АННОТАЦИЮ');
      add.type='button';add.dataset.annotationAction='add';actions.appendChild(add);editorRoot.appendChild(actions);
    }else{
      editorRoot.appendChild(el('p','go-pa-help','В этом проекте закреплены ровно три аннотации Queue 1.'));
    }
    if(a){
      const edit=el('div','go-pa-edit'),editHead=el('div','go-pa-edit-head');
      editHead.append(el('strong','','РЕДАКТИРОВАТЬ · №'+a.number),el('span','go-pa-position',''));
      editHead.lastChild.dataset.role='annotation-position';edit.appendChild(editHead);
      if(!canonicalOnly){
        edit.appendChild(el('label','','Группа'));
        const group=el('select');group.dataset.annotationField='scope';
        for(const [value,label] of [['queue1','Queue 1'],['queue2','Queue 2']]){
          const option=el('option');option.value=value;option.textContent=label;option.selected=a.scope===value;group.appendChild(option);
        }
        edit.appendChild(group);
      }
      edit.appendChild(el('label','','Заголовок'));
      const title=el('input');title.type='text';title.maxLength=100;title.value=a.title;title.dataset.annotationField='title';edit.appendChild(title);
      edit.appendChild(el('label','','Текст аннотации'));
      const body=el('textarea');body.value=a.body;body.rows=4;body.dataset.annotationField='body';edit.appendChild(body);
      const flags=el('div','go-pa-actions'),visibleLabel=el('label','go-pa-check'),visible=el('input');
      visible.type='checkbox';visible.checked=a.visible;visible.dataset.annotationField='visible';
      visibleLabel.append(visible,el('span','','Показывать точку'));flags.appendChild(visibleLabel);edit.appendChild(flags);
      const actions2=el('div','go-pa-actions');
      const place=el('button','secondary go-pa-place',placingPoint?'ОТМЕНА':'УКАЗАТЬ ТОЧКУ В СЦЕНЕ');place.type='button';place.dataset.annotationAction='place';
      const remove=el('button','danger','УДАЛИТЬ');remove.type='button';remove.dataset.annotationAction='remove';remove.disabled=canonicalOnly||scopedAnnotations.length<=1;
      actions2.append(place,remove);edit.appendChild(actions2);
      const hint=el('div','go-pa-status','Перетаскивай маркер в 3D-сцене, чтобы изменить его положение.');
      hint.id='projectAnnotationPlacementHint';edit.appendChild(hint);editorRoot.appendChild(edit);
      const advanced=el('details','go-pa-advanced');
      advanced.appendChild(el('summary','','ADVANCED · XYZ / AUTO PLACEMENT / CAMERA VALUES'));
      const anchor=el('div');anchor.appendChild(el('label','','Положение маркера · World XYZ'));const ag=el('div','go-pa-coords');
      ['X','Y','Z'].forEach((axis,i)=>ag.appendChild(coordField(axis,'anchor.'+i,a.anchor[i])));anchor.appendChild(ag);
      const eye=el('div');eye.appendChild(el('label','','Camera Eye · XYZ'));const eg=el('div','go-pa-coords');
      ['X','Y','Z'].forEach((axis,i)=>eg.appendChild(coordField(axis,'eye.'+i,a.eye[i])));eye.appendChild(eg);
      const target=el('div');target.appendChild(el('label','','Camera Target · XYZ'));const tg=el('div','go-pa-coords');
      ['X','Y','Z'].forEach((axis,i)=>tg.appendChild(coordField(axis,'target.'+i,a.target[i])));target.appendChild(tg);
      advanced.append(anchor,eye,target);
      for(const [key,label] of [['autoAnchor','Автоматическое размещение маркера'],['autoCamera','Автоматический ракурс']]){
        const line=el('label','go-pa-check'),input=el('input');input.type='checkbox';input.checked=!!a[key];input.dataset.annotationField=key;
        line.append(input,el('span','',label));advanced.appendChild(line);
      }
      const focus=el('button','secondary','ПОКАЗАТЬ СОХРАНЁННЫЙ РАКУРС');focus.type='button';focus.dataset.annotationAction='focus';
      const advActions=el('div','go-pa-actions');advActions.appendChild(focus);advanced.appendChild(advActions);editorRoot.appendChild(advanced);
    }
    const analytics=el('details','go-pa-analytics');
    analytics.appendChild(el('summary','','ANALYTICS · '+scopeLabel+' · РАСЧЁТЫ'));
    const metrics=el('div','go-pa-stats');metrics.id='projectAnnotationStats';analytics.appendChild(metrics);
    const recalc=el('button','secondary','ОБНОВИТЬ РАСЧЁТЫ');recalc.type='button';recalc.dataset.annotationAction='recalculate';
    const analyticsActions=el('div','go-pa-actions');analyticsActions.appendChild(recalc);analytics.appendChild(analyticsActions);
    editorRoot.appendChild(analytics);renderSummary(metrics);
    const status=el('div','go-pa-status',placingPoint?'Щёлкни по поверхности модели, чтобы поставить выбранную аннотацию.':statusText());
    status.id='projectAnnotationStatus';editorRoot.appendChild(status);setPlacementMode(placingPoint);
  }
  function editorInput(event){
    const path=event.target?.dataset?.annotationField;if(path!=='title'&&path!=='body')return;
    const a=getAnnotation(selectedId);if(!a)return;a[path]=event.target.value;
    if(path==='title'){
      const row=editorRoot.querySelector('[data-annotation-row="'+CSS.escape(a.id)+'"] .go-pa-row-title');if(row)row.textContent=a.title||'Без названия';
      const h=editorRoot.querySelector('.go-pa-edit-head strong');if(h)h.textContent='РЕДАКТИРОВАТЬ · №'+a.number;
      if(!card.hidden)cardTitle.textContent=a.title;
    }
    if(path==='body'&&!card.hidden)renderAnnotationBody(a.body);persist(false);
  }
  async function editorChange(event){
    const target=event.target,path=target.dataset?.annotationField;if(!path)return;
    const a=getAnnotation(selectedId);if(!a)return;
    if(path==='scope'){
      const nextScope=target.value;
      if(!['queue1','queue2'].includes(nextScope)){renderEditor();return;}
      if(nextScope===a.scope)return;
      try{
        if(getActiveQueue()!==nextScope){
          const switched=await setActiveQueue(nextScope);
          if(switched===false){renderEditor();return;}
        }
      }catch(error){
        console.warn('[Grade Optimizer] Could not move annotation to another queue:',error);
        renderEditor();return;
      }
      config.annotations=moveProjectAnnotationToQueue(config.annotations,a.id,nextScope);
      activeScope=nextScope;config.activeScope=nextScope;selectedId=a.id;
      card.hidden=true;setPlacementMode(false);renumberAnnotations();syncSprites();persist();renderEditor();return;
    }
    if(path==='title'||path==='body')a[path]=target.value;
    else if(path==='autoAnchor'||path==='autoCamera'||path==='visible')a[path]=!!target.checked;
    else{
      const [key,indexText]=path.split('.'),index=Number(indexText),value=Number(target.value);if(!Number.isFinite(value))return;
      a[key][index]=value;if(key==='anchor')a.autoAnchor=false;if(key==='eye'||key==='target')a.autoCamera=false;
    }
    if((path==='autoAnchor'||path==='autoCamera')&&target.checked)updateAutoPositions();
    if(path==='title'||path==='body'){if(!card.hidden){cardTitle.textContent=a.title;renderAnnotationBody(a.body);}}
    syncSprites();persist();updateEditorPositionText();
  }
  async function editorClick(event){
    const button=event.target.closest('[data-annotation-action]');
    if(button){
      const action=button.dataset.annotationAction,id=button.dataset.annotationId||selectedId,a=getAnnotation(id);
      if(action==='scope'){
        const scope=button.dataset.annotationScope;if(!['queue1','queue2'].includes(scope))return;
        if((scope==='queue1'||scope==='queue2')&&getActiveQueue()!==scope){
          try{const switched=await setActiveQueue(scope);if(switched===false){renderEditor();return;}}
          catch(error){console.warn('[Grade Optimizer] Could not switch annotation queue:',error);renderEditor();return;}
        }
        activeScope=scope;config.activeScope=scope;selectedId=config.annotations.find(item=>item.scope===scope)?.id||null;
        card.hidden=true;setPlacementMode(false);syncSprites();persist();renderEditor();return;
      }
      if(action==='capture'&&a){
        a.eye=camera.position.toArray();a.target=controls.target.toArray();a.autoCamera=false;persist();
        const row=editorRoot.querySelector('[data-annotation-row="'+CSS.escape(a.id)+'"]');
        if(row){const meta=row.querySelector('.go-pa-row-meta');if(meta)meta.textContent=(a.visible?'Видима':'Скрыта')+' · ракурс сохранён';}return;
      }
      if(action==='focus'&&a){openAnnotation(a.id,{focus:true});return;}
      if(action==='place'&&a){setPlacementMode(!placingPoint);return;}
      if(action==='add'){
        if(hasCanonicalQueue1Annotations(config.annotations))return;
        const id='custom-'+Date.now().toString(36),target=controls.target.toArray(),count=config.annotations.filter(item=>item.scope===activeScope).length;
        config.annotations.push({id,scope:activeScope,number:String(count+1),title:'Новая аннотация',body:'Добавьте описание точки проекта.',anchor:target.slice(),eye:camera.position.toArray(),target:target.slice(),autoAnchor:false,autoCamera:false,visible:true});
        renumberAnnotations();selectedId=id;card.hidden=true;syncSprites();persist();setPlacementMode(true);renderEditor();return;
      }
      if(action==='remove'&&a){
        if(hasCanonicalQueue1Annotations(config.annotations))return;
        const scoped=config.annotations.filter(item=>item.scope===activeScope);if(scoped.length<=1)return;
        config.annotations=config.annotations.filter(item=>item.id!==a.id);renumberAnnotations();
        selectedId=config.annotations.find(item=>item.scope===activeScope)?.id||null;
        card.hidden=true;setPlacementMode(false);syncSprites();persist();renderEditor();return;
      }
      if(action==='recalculate'){refreshAnalytics({force:true});return;}
    }
    const row=event.target.closest('[data-annotation-row]');
    if(row){
      const id=row.dataset.annotationRow,item=config.annotations.find(entry=>entry.id===id);if(!item)return;
      activeScope=item.scope==='queue2'?'queue2':'queue1';config.activeScope=activeScope;selectedId=id;card.hidden=true;setPlacementMode(false);renderEditor();
    }
  }
  function editorDragStart(event){
    const row=event.target.closest('[data-annotation-row]');if(!row)return;draggingRowId=row.dataset.annotationRow;
    try{event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',draggingRowId);}catch{}
  }
  function editorDragOver(event){
    const row=event.target.closest('[data-annotation-row]');if(!row||!draggingRowId)return;
    event.preventDefault();row.classList.add('is-drag-over');try{event.dataTransfer.dropEffect='move';}catch{}
  }
  function editorDragLeave(event){
    const row=event.target.closest('[data-annotation-row]');if(row&&!row.contains(event.relatedTarget))row.classList.remove('is-drag-over');
  }
  function editorDrop(event){
    if(hasCanonicalQueue1Annotations(config.annotations)){draggingRowId=null;return;}
    const row=event.target.closest('[data-annotation-row]');if(!row||!draggingRowId)return;
    event.preventDefault();const toId=row.dataset.annotationRow,scoped=config.annotations.filter(item=>item.scope===activeScope);
    const from=scoped.findIndex(item=>item.id===draggingRowId),to=scoped.findIndex(item=>item.id===toId);
    if(from>=0&&to>=0&&from!==to){
      const [item]=scoped.splice(from,1);scoped.splice(to,0,item);let nextIndex=0;
      config.annotations=config.annotations.map(entry=>entry.scope===activeScope?scoped[nextIndex++]:entry);
      renumberAnnotations();selectedId=draggingRowId;syncSprites();persist();renderEditor();
    }
    draggingRowId=null;
  }
  function editorDragEnd(){draggingRowId=null;editorRoot?.querySelectorAll('.is-drag-over').forEach(row=>row.classList.remove('is-drag-over'));}
  function mountEditor(){
    const host=document.getElementById('projectAnnotationEditor');if(!host)return;editorRoot=host;
    editorRoot.addEventListener('click',editorClick);editorRoot.addEventListener('change',editorChange);editorRoot.addEventListener('input',editorInput);
    editorRoot.addEventListener('dragstart',editorDragStart);editorRoot.addEventListener('dragover',editorDragOver);
    editorRoot.addEventListener('dragleave',editorDragLeave);editorRoot.addEventListener('drop',editorDrop);
    editorRoot.addEventListener('dragend',editorDragEnd);renderEditor();
  }
  function pointerRay(event){
    const rect=renderer.domElement.getBoundingClientRect();if(!rect.width||!rect.height)return false;
    ndc.set(((event.clientX-rect.left)/rect.width)*2-1,-((event.clientY-rect.top)/rect.height)*2+1);
    raycaster.setFromCamera(ndc,camera);return true;
  }
  function sceneSurfaceHit(event){
    if(!pointerRay(event))return null;
    const roots=(scene.children||[]).filter(object=>object!==annotationsRoot&&object.visible!==false);
    const hits=raycaster.intersectObjects(roots,true);
    return hits.find(hit=>hit.object?.isMesh&&hit.object.visible!==false)||null;
  }
  function setSurfaceAnchor(a,hit){
    a.anchor=hit.point.toArray();
    const normal=hit.face?.normal?new THREE.Vector3().copy(hit.face.normal):new THREE.Vector3(0,1,0);
    if(hit.object?.matrixWorld)normal.applyMatrix3(new THREE.Matrix3().getNormalMatrix(hit.object.matrixWorld));
    if(normal.lengthSq()<1e-8)normal.set(0,1,0);
    normal.normalize();
    const towardCamera=camera.position.clone().sub(hit.point);
    if(towardCamera.lengthSq()>1e-8&&normal.dot(towardCamera)<0)normal.negate();
    a.anchorNormal=normal.toArray();a.autoAnchor=false;
  }
  function commitAnchor(a,hit){
    setSurfaceAnchor(a,hit);const sprite=sprites.get(a.id);
    if(sprite)sprite.position.copy(hit.point).addScaledVector(new THREE.Vector3().fromArray(a.anchorNormal),0.5);
    updateEditorPositionText();persist();
  }
  function markerPointerDown(event){
    if(event.button!==0||getMode()!=='overview'||!annotationsRoot.visible)return;
    if(editorIsActive()&&placingPoint){
      const hit=sceneSurfaceHit(event);if(!hit)return;const a=getAnnotation(selectedId);if(!a)return;
      event.preventDefault();event.stopPropagation();event.stopImmediatePropagation();commitAnchor(a,hit.point);
      setPlacementMode(false);card.hidden=true;renderEditor();return;
    }
    if(!pointerRay(event))return;const hits=raycaster.intersectObjects([...sprites.values()],false);if(!hits.length)return;
    const id=hits[0].object.userData.projectAnnotationId;if(!id)return;
    event.preventDefault();event.stopPropagation();event.stopImmediatePropagation();
    if(editorIsActive()){
      selectedId=id;openAnnotation(id,{focus:false});draggingMarkerId=id;dragPointerId=event.pointerId;
      try{renderer.domElement.setPointerCapture(event.pointerId);}catch{}return;
    }
    openAnnotation(id,{focus:true});
  }
  function markerPointerMove(event){
    if(!draggingMarkerId||event.pointerId!==dragPointerId)return;
    event.preventDefault();event.stopPropagation();event.stopImmediatePropagation();
    const hit=sceneSurfaceHit(event);if(!hit)return;const a=getAnnotation(draggingMarkerId);if(!a)return;
    setSurfaceAnchor(a,hit);updateEditorPositionText();
  }
  function markerPointerUp(event){
    if(!draggingMarkerId||event.pointerId!==dragPointerId)return;
    event.preventDefault();event.stopPropagation();event.stopImmediatePropagation();
    draggingMarkerId=null;dragPointerId=null;persist();renderEditor();
  }

  function buildStatsFingerprint(){
    const assets=getAssets()||[],lifts=getLifts()||null;
    const revision=calculateGeometryRevisionSignature(THREE,assets,lifts,projectKey(),getOriginalTerrainRoot());
    if(revision===lastGeometryRevisionSignature&&lastGeometryContentFingerprint)return lastGeometryContentFingerprint;
    lastGeometryRevisionSignature=revision;
    lastGeometryContentFingerprint=fingerprint(THREE,assets,lifts,getOriginalTerrainRoot());
    return lastGeometryContentFingerprint;
  }
  function refreshAnalytics({force=false}={}){
    const assets=getAssets()||[],lifts=getLifts()||null;
    if(!assets.some(a=>a?.root?.isObject3D)){analyticsState='idle';refreshUi();return Promise.resolve(null);}
    let key;try{key=buildStatsFingerprint();}catch(error){analyticsState='error';console.error('[Grade Optimizer] Analytics fingerprint failed:',error);refreshUi();return Promise.resolve(null);}
    const cacheKey=ANALYTICS_PREFIX+projectKey();
    if(!force&&stats?.fingerprint===key){analyticsState='ready';refreshUi();return Promise.resolve(stats);}
    if(!force){try{const cached=JSON.parse(localStorage.getItem('preview219:' + cacheKey)||'null');if(cached?.fingerprint===key&&cached.stats){stats={...cached.stats,cached:true,fingerprint:key};analyticsState='ready';refreshUi();return Promise.resolve(stats);}}catch{}}
    if(!stats||stats.fingerprint!==key)updateAutoPositions();
    analyticsState='running';refreshUi();
    return new Promise(resolve=>requestAnimationFrame(async()=>{
      try{
        const earthwork={};let earthworkError='';
        try{
          const contexts=await getEarthworkContext();
          for(const queueKey of ['queue1','queue2']){
            const context=contexts?.[queueKey];if(!context)continue;
            earthwork[queueKey]=await calculateSampledEarthworkGrid({...context,
              targetCellSizeMeters:context.targetCellSizeMeters||4,maxCells:context.maxCells||160000,
              yieldEveryCells:context.yieldEveryCells||1200
            });
          }
        }catch(error){earthworkError=error?.message||String(error);console.warn('[Grade Optimizer] Sampled embankment-volume estimate unavailable:',error);}
        stats={fingerprint:key,geometry:calculateQueueGeometryMetrics(THREE,assets),lifts:calculateLiftMetrics(lifts),
          earthwork,earthworkError,calculatedAt:new Date().toISOString(),cached:false,
          method:'Предварительная кубатура — регулярная XZ-сетка с маской существующей Queue 1 для Queue 2.'};
        analyticsState='ready';
        try{localStorage.setItem('preview219:' + cacheKey,JSON.stringify({fingerprint:key,stats}));}catch(error){console.warn('[Grade Optimizer] Analytics cache storage failed:',error);}
        refreshUi();resolve(stats);
      }catch(error){analyticsState='error';console.error('[Grade Optimizer] Project analytics failed:',error);refreshUi();resolve(null);}
    }));
  }


  restore(null);mountEditor();updateAutoPositions();syncSprites();renderer.domElement.addEventListener('pointerdown',markerPointerDown,true);renderer.domElement.addEventListener('pointermove',markerPointerMove,true);renderer.domElement.addEventListener('pointerup',markerPointerUp,true);renderer.domElement.addEventListener('pointercancel',markerPointerUp,true);
  return {
    setProjectConfig(value){
      stats=null;analyticsState='idle';lastGeometryRevisionSignature=null;lastGeometryContentFingerprint=null;
      card.hidden=true;setPlacementMode(false);restore(value);
      const activeQueue=getActiveQueue();
      const nextScope=activeQueue==='queue2'?'queue2':activeQueue==='queue1'?'queue1':activeScope;
      if(nextScope!==activeScope){
        activeScope=nextScope;config.activeScope=activeScope;
        selectedId=config.annotations.find(item=>item.scope===activeScope)?.id||null;
      }
      updateAutoPositions();syncSprites();renderEditor();
    },
    exportConfig(){return clone(config);},
    update(dt=0){
      const activeQueue=getActiveQueue();
      if(activeQueue!==lastRenderedQueue){
        syncSprites();
        const nextScope=activeQueue==='queue2'?'queue2':activeQueue==='queue1'?'queue1':activeScope;
        if(nextScope!==activeScope){
          activeScope=nextScope;config.activeScope=activeScope;
          selectedId=config.annotations.find(item=>item.scope===activeScope)?.id||null;
          if(editorRoot)renderEditor();
          persist();
        }
        const opened=config.annotations.find(item=>item.id===selectedId);
        if(card&&!card.hidden&&!filterProjectAnnotationsForActiveQueue(opened?[opened]:[],activeQueue).length)card.hidden=true;
      }
      const overview=getMode()==='overview'&&!isOptimizationOpen()&&!isAnalysisMode();annotationsRoot.visible=overview;
      if(!overview&&card&&!card.hidden)card.hidden=true;
      if(tween){tween.elapsed+=Math.max(0,finite(dt));const raw=Math.min(1,tween.elapsed/tween.duration),t=raw*raw*(3-2*raw);
        camera.position.lerpVectors(tween.fromPosition,tween.toPosition,t);controls.target.lerpVectors(tween.fromTarget,tween.toTarget,t);camera.lookAt(controls.target);camera.updateMatrixWorld(true);if(raw>=1)tween=null;}
      const viewportHeight=Math.max(1,renderer.domElement.clientHeight||720);
      for(const sprite of sprites.values()){
        const a=getAnnotation(sprite.userData.projectAnnotationId);if(!a)continue;
        const anchor=new THREE.Vector3().fromArray(a.anchor);
        const distance=camera.position.distanceTo(anchor),size=2*distance*Math.tan(camera.fov*Math.PI/360)*44/viewportHeight;
        sprite.scale.set(size,size,1);
        if(Array.isArray(a.anchorNormal)){
          const normal=new THREE.Vector3().fromArray(a.anchorNormal);
          if(normal.lengthSq()<1e-8)normal.set(0,1,0);normal.normalize();
          const viewDirection=camera.position.clone().sub(anchor);
          if(viewDirection.lengthSq()<1e-8)viewDirection.set(0,1,0);else viewDirection.normalize();
          if(normal.dot(viewDirection)<0)normal.negate();
          const offset=calculateAnnotationMarkerSurfaceOffset(size,normal.toArray(),viewDirection.toArray(),0.5);
          sprite.position.copy(anchor).addScaledVector(normal,offset);
        }
      }
    },
    openAnnotation,
    onTabActivated(){refreshAnalytics({force:false});renderEditor();},
    refreshAnalytics,
    refreshAutoPositions(){updateAutoPositions();persist();renderEditor();},
    diagnostics(){return {annotationCount:config.annotations.length,selectedId,analyticsState,fingerprint:stats?.fingerprint||null,cached:!!stats?.cached,geometry:stats?.geometry||null,liftRouteCount:stats?.lifts?.routeCount||0};}
  };
}
