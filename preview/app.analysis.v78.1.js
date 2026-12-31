import * as THREE from 'three/webgpu';
import { observeNativeInit, gpuFailure, initialSlopeNames } from './startup-reliability.v1.js';
import { mrt, vec4 } from 'three/tsl';
import { calculateSolarPosition, kelvinToLinearRgb, geographicSunToSceneDirection } from './solar-position.v1.js?v=1';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { FontLoader } from 'three/addons/loaders/FontLoader.js';
import { TextGeometry } from 'three/addons/geometries/TextGeometry.js';
import { SlopeAngleMeshLabelSystem, getSlopeAngleWorldUnitsPerPixel, getSlopeAngleLabelDistanceScale } from './slope-angle-mesh-labels.v1.js?v=8';
import { findSlopeOptimizationCenterlineForQueue, optimizerWorkingGroundHeight, boundaryKey } from './optimizer-queue2.v2.js';
import { getSkierRouteCurveQueue, isSkierRouteCurveAllowedForQueue } from './skier-route-queue.v3.js?v=1';
import { Line2 } from 'three/addons/lines/webgpu/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { resampleSlopeAnalysisLinePositions, SLOPE_ANALYSIS_LINE_SAMPLE_SPACING_METERS } from './slope-line-lod.v1.js?v=1';
import { SkierController } from './skier-controller.v123.js?v=130';
import { SkiSnowTrailSystem } from './ski-snow-trails.v5.js?v=2';
import { DroneController } from './drone-controller.v79.js?v=79';
import { WeatherSystem } from './weather-system.webgpu.v8.js?v=4';
import { compactStageOneMaterialGroups } from './stage-one-material-groups.v1.js';
import { classifyStageOneSurfaceKind, hasStageOneSurfaceMaterialPair, shareStageOneMaterialsByKind, enforceStageOneAngledBlackMaterial } from './stage-one-materials.v1.js?v=3';
import { applyStageOneSnowCorduroy } from './stage-one-snow-materials.v1.js?v=3';
import { prioritizeStageOneAngledOverlappingSlopes, enforceStageOneSurfaceRenderPriority } from './stage-one-surface-priority.v2.js?v=1';
import { selectStageOneEmbankmentShadowGroups, extractStageOneEmbankmentShadowGeometry } from './stage-one-shadow-proxies.v2.js';
import { mergeImportedMaterialsByName } from './editor-shared-materials.v1.js';
import { resolveRendererPixelRatio, resolveMaxResolutionPixelRatio, calculateRollingFps, resolveRendererFrameStats } from './render-performance.v1.js';
import { CameraOptics } from './camera-optics.webgpu.v7.js?v=1';
import { buildSlopeAngleSpatialIndex, forEachSlopeAngleSpatialCandidate } from './slope-label-index.v1.js';
import { isSlopeLabelTerrainOccluded } from './slope-label-occlusion.v2.js?v=1';
import {
  classifySlopeDifficulty,
  classifySlopeDifficultyFromGradePercent,
  classifySlopeRouteDifficulty,
  SLOPE_DIFFICULTY_ROUTE_UPGRADE_LIMIT_PERCENT,
  SLOPE_DIFFICULTY_THRESHOLDS_DEGREES
} from './slope-difficulty.v1.js';
import { buildTerrainHeightLookup, sampleTerrainHeight } from './safety-fences.v1.js?v=9';
import { sampleTerrainHeightsGpu } from './terrain-height-compute.webgpu.v1.js';
import { buildStageOneSlopeSurfaceLookup, sampleStageOneSurfaceHeight, findCenterlineSafetyFencePlacements, selectPisteSafetyFenceCurves, buildSafetyFenceGroup, dedupeSafetyFencePlacements } from './safety-fences.v9.js?v=12';
import { activeEarthworkFraction, findFirstExistingFillStation, resolveExistingFillScanDirection, normalizeStageOneHeightForEarthwork, sampleStageOneLookupHeight, STAGE_ONE_WEB_RENDER_LIFT_METERS } from './optimizer-existing-fill-mask.v1.js';
import { evaluateSoilBalanceCandidate, getMinimumRetainedEarthwork, isEarthworkCandidateEligible } from './optimizer-soil-balance.v1.js';
import { integrateEarthworkQuad } from './optimizer-earthwork-volumes.v2.js';
import { splitTriangleByScalarBands } from './optimizer-zone-geometry.v1.js';
import { resampleByHorizontalLength, resampleByStationIndex } from './optimizer-boundary-resampling.v1.js';
import { ResortMultiplayer } from './multiplayer.v22.js?v=2';
import { SkiLiftSystem } from './ski-lifts.webgpu.v15.js?v=1';
import { buildLiftTreeExclusionLookup, isTreePointInLiftClearance, isStageTwoForestAsset } from './forest-clearance.v1.js?v=2';
import { MULTIPLAYER_SERVER_URL } from './multiplayer-config.v1.js';
import { createProjectAnnotationSystem } from './project-annotations.v2.js?v=2';
import { createMoundAnalysisTab } from './mound-analysis-tab.v5.js?v=6';

let saved=null;
try{ saved=JSON.parse(localStorage.getItem('preview219:' + 'ssgo_default_preset')||'null'); }catch(e){}
const SLOPE_ANALYSIS_LAYER_SETTINGS_KEY='go_slope_analysis_layer_settings_v3';
let savedSlopeLayerSettings=null;
try{
  savedSlopeLayerSettings=JSON.parse(localStorage.getItem('preview219:' + SLOPE_ANALYSIS_LAYER_SETTINGS_KEY)||'null');
  if(!savedSlopeLayerSettings){
    const previousSettings=JSON.parse(localStorage.getItem('preview219:' + 'go_slope_analysis_layer_settings_v2')||'null');
    if(previousSettings&&typeof previousSettings==='object'){
      // Queue 2 was an empty placeholder in v2, so its saved false value was
      // the old default rather than a meaningful visibility preference.
      savedSlopeLayerSettings={...previousSettings,queues:{...(previousSettings.queues||{}),queue2:true}};
    }else{
      const legacySettings=JSON.parse(localStorage.getItem('preview219:' + 'go_slope_analysis_layer_settings_v1')||'null');
      if(legacySettings&&typeof legacySettings==='object'){
        savedSlopeLayerSettings={...legacySettings,opacity:{...(legacySettings.opacity||{}),names:0.65},queues:{...(legacySettings.queues||{}),queue2:true}};
      }
    }
  }
}catch(e){}
const clampSlopeOpacity=(value,fallback=1)=>{
  const number=Number(value);
  return Number.isFinite(number)?Math.max(0,Math.min(1,number)):fallback;
};
const clampSlopeDistance=(value,fallback=790)=>{
  const number=Number(value);
  return Number.isFinite(number)?Math.max(0,Math.min(1500,number)):fallback;
};
const DEFAULT_FOREST_EDGE_DENSITY=100;
const FOREST_MIN_ELEVATION_METERS=15;
const FOREST_BACKGROUND_TREE_TARGET=100;
const FOREST_BACKGROUND_TREE_MIN_SPACING=19;
const FOREST_EDGE_TREE_TARGET_PER_100_PERCENT=1100;
const FOREST_EDGE_MIN_DISTANCE_METERS=4;
const FOREST_EDGE_MAX_DISTANCE_METERS=85;
const TREE_VISIBILITY_STORAGE_KEY='grade_optimizer_webgpu_trees_visible_v1';
const SAFETY_FENCE_VISIBILITY_STORAGE_KEY='grade_optimizer_webgpu_safety_fences_visible_v1';
const SKI_LIFTS_VISIBILITY_STORAGE_KEY='grade_optimizer_webgpu_ski_lifts_visible_v1';
const PARKING_CURVES_VISIBILITY_STORAGE_KEY='grade_optimizer_webgpu_parking_curves_visible_v1';
const CADASTRAL_BOUNDARY_VISIBILITY_STORAGE_KEY='grade_optimizer_webgpu_cadastral_boundary_visible_v1';
const QUEUE_GEOMETRY_OPACITY_STORAGE_KEY='grade_optimizer_webgpu_queue_geometry_opacity_v1';
let initialQueueGeometryOpacity={queue1:1,queue2:1};
try{
  const storedQueueOpacity=JSON.parse(localStorage.getItem('preview219:' + QUEUE_GEOMETRY_OPACITY_STORAGE_KEY)||'null');
  if(storedQueueOpacity&&typeof storedQueueOpacity==='object'){
    initialQueueGeometryOpacity={
      queue1:clampSlopeOpacity(storedQueueOpacity.queue1,1),
      queue2:clampSlopeOpacity(storedQueueOpacity.queue2,1)
    };
  }
}catch(e){}
const QUEUE1_DEMO_TREES_OFF=new URLSearchParams(window.location.search).get('demo')==='queue1';
const STRAIGHT_SLOPES_DEMO_MODE=new URLSearchParams(window.location.search).get('demo')==='straight-slopes';
const MULTIPLAYER_DISABLED_DEMO_MODE=true;
const DEMO_TREES_DISABLED=QUEUE1_DEMO_TREES_OFF||STRAIGHT_SLOPES_DEMO_MODE;
let initialTreesVisible=true;
let initialSkiLiftsVisible=true;
let initialParkingCurvesVisible=true;
let initialCadastralBoundaryVisible=true;
// Safety fences stay off on a fresh install; users can enable them explicitly.
let initialSafetyFencesVisible=false;
let safetyFenceAutoStartAllowed=false;
try{const storedTreesVisible=localStorage.getItem('preview219:' + TREE_VISIBILITY_STORAGE_KEY);if(storedTreesVisible!==null)initialTreesVisible=storedTreesVisible!=='false';}catch{}
try{const storedFences=localStorage.getItem('preview219:' + SAFETY_FENCE_VISIBILITY_STORAGE_KEY);if(storedFences!==null)initialSafetyFencesVisible=storedFences!=='false';}catch{}
// Always start with the published ski-lift layer enabled. The in-app toggle can still hide it for the current session.
try{const storedParkingCurves=localStorage.getItem('preview219:' + PARKING_CURVES_VISIBILITY_STORAGE_KEY);if(storedParkingCurves!==null)initialParkingCurvesVisible=storedParkingCurves!=='false';}catch{}
try{const storedCadastralBoundary=localStorage.getItem('preview219:' + CADASTRAL_BOUNDARY_VISIBILITY_STORAGE_KEY);if(storedCadastralBoundary!==null)initialCadastralBoundaryVisible=storedCadastralBoundary!=='false';}catch{}
if(DEMO_TREES_DISABLED)initialTreesVisible=false;
// This showcase is geometry-only: never restore or build safety fences here,
// even when the user's normal workspace has the fence layer enabled in localStorage.
if(STRAIGHT_SLOPES_DEMO_MODE)initialSafetyFencesVisible=false;
function normalizeForestEdgeDensity(value){
  const number=Number(value);
  return Number.isFinite(number)?Math.round(Math.max(0,Math.min(400,number))):DEFAULT_FOREST_EDGE_DENSITY;
}
function forestElevationDensity(y,maxElevation){
  const range=Math.max(1,maxElevation-FOREST_MIN_ELEVATION_METERS);
  const normalized=THREE.MathUtils.clamp((y-FOREST_MIN_ELEVATION_METERS)/range,0,1);
  const ramp=THREE.MathUtils.clamp((normalized-0.05)/0.50,0,1);
  const eased=ramp*ramp*(3-2*ramp);
  return 0.12+0.88*eased;
}

const state = {
  sceneLayer:'queue1',
  slope:(saved&&saved.slope)||'A1',
  ang:(saved&&saved.slope_angle)||35,
  prof:saved?.profile_level!==undefined&&saved?.profile_level!==null&&Number.isFinite(Number(saved.profile_level))?Number(saved.profile_level):1,
  cut:saved?.max_cut_depth!==undefined&&saved?.max_cut_depth!==null&&Number.isFinite(Number(saved.max_cut_depth))?Number(saved.max_cut_depth):8,
  off:-0.75, cross:0.264, optimize:true,
usable:90, earthwork_w:0.03, max_fill:0, off_range:3, cross_max:3, labelOpacity:0.2, stageOneGeometryOpacity:0, stageTwoGeometryOpacity:0,
  queueGeometryOpacity:{queue1:initialQueueGeometryOpacity.queue1,queue2:initialQueueGeometryOpacity.queue2},
  terrainVisible:true, terrainOpacity:0.1, designVisible:true, gridVisible:true,
  labelsVisible:true, terrainLabelsVisible:true, terrainSlopesVisible:false,
  root:null, terrain:null, terrainMats:[], curves:null, canonicalTerrainLoaded:false, canonicalTerrainError:'',
  designGroup:null, labelsGroup:null, terrainLabelsGroup:null,
  homePos:null, homeTarget:null, savedOverviewCameras:{}, mode:'overview', moundAnalysisMode:false, moundAnalysisAssets:[], moundAnalysisAssetBuffers:new Map(), moundAnalysisTransitionId:0, dayTime:13, autoTime:false, optimizeMode:false, optimizerSunRotation:0,
  forestGroup:null, billboardMesh:null, billboardMeshes:[], billboardTrees:[],
  importedAssets:[], baseTerrain:null, baseTerrainMats:[], activeTerrainAssetId:null,
  treeAreas:[],treeAreaGroup:null,
  forestEdgeDensity:DEFAULT_FOREST_EDGE_DENSITY,forestEdgeSpriteCount:0,treesVisible:initialTreesVisible,fpsVisible:false,
  safetyFencesVisible:initialSafetyFencesVisible,safetyFenceGroup:null,safetyFenceCount:0,safetyFenceBuildRevision:0,safetyFenceFootprint:null,safetyFenceAssets:[],safetyFenceAnalysisFootprint:null,safetyFenceAssetStats:[],safetyFenceStatus:'Ожидаю анализ видимых склонов.',safetyFenceTerrainLookup:null,safetyFenceTerrainLookupRoot:null,safetyFenceCacheKey:'',safetyFenceBuilding:false,
  skierSpawns:{},selectedSkierSpawnSlot:'1',skierSpawnGroup:null,
  slopeAnalysisData:null,slopeCurvesData:null,slopeAnalysisGroup:null,
  parkingCurvesData:null,parkingCurvesGroup:null,parkingCurvesVisible:initialParkingCurvesVisible,
  cadastralBoundaryData:null,cadastralBoundaryGroup:null,cadastralBoundaryVisible:initialCadastralBoundaryVisible,
  slopeOptimizationData:null,
  skiLiftsData:null,
  skiLiftsLayerVisible:initialSkiLiftsVisible,
  slopeBoundaryPreviewGroup:null,
  slopeAnalysisLineMaterials:[],
  slopeAnalysisQueues:{
    queue1:savedSlopeLayerSettings?.queues?.queue1!==false,
    queue2:savedSlopeLayerSettings?.queues?.queue2!==false
  },
  slopeAnalysisAngleMaxDistanceMeters:clampSlopeDistance(savedSlopeLayerSettings?.angleDistanceMeters,790),
  slopeAnalysisLayers:{
    angles:savedSlopeLayerSettings?.visible?.angles!==false,
    difficulty:savedSlopeLayerSettings?.visible?.difficulty!==false,
    names:savedSlopeLayerSettings?.visible?.names!==false
  },
  slopeAnalysisOpacity:{
    angles:clampSlopeOpacity(savedSlopeLayerSettings?.opacity?.angles,1),
    difficulty:clampSlopeOpacity(savedSlopeLayerSettings?.opacity?.difficulty,1),
    names:clampSlopeOpacity(savedSlopeLayerSettings?.opacity?.names,0.65)
  }
};

// Temporary presentation overrides used only by the Mound H analysis panel.
const moundAnalysisVisibilityOverrides=new Map();
const moundAnalysisMaterialSnapshots=new WeakMap();

if(STRAIGHT_SLOPES_DEMO_MODE){
  state.labelsVisible=true;
  state.terrainLabelsVisible=true;
  state.labelOpacity=0.95;
}

function showModeSwitchFeedback(message){
  let notice=document.getElementById('modeSwitchFeedback');
  if(!notice){
    notice=document.createElement('div');
    notice.id='modeSwitchFeedback';
    notice.setAttribute('role','status');
    notice.style.cssText='position:absolute;z-index:30;top:76px;left:50%;transform:translateX(-50%);max-width:min(620px,calc(100% - 28px));padding:10px 14px;border:1px solid rgba(255,190,120,.4);border-radius:10px;background:rgba(48,28,19,.94);color:#ffe1c7;font:12px/1.45 system-ui,sans-serif;box-shadow:0 8px 26px rgba(0,0,0,.35);pointer-events:none';
    (document.getElementById('view')||document.body).appendChild(notice);
  }
  notice.textContent=message;
  notice.hidden=false;
  notice.style.display='block';
}
function clearModeSwitchFeedback(){
  const notice=document.getElementById('modeSwitchFeedback');
  if(notice){notice.hidden=true;notice.style.display='none';}
}

const SKIER_ZONE_ANNOUNCEMENTS={
  '1':{group:'A',number:'01',title:'ЗОНА КАТАНИЯ СКЛОНОВ А',accent:'#caff35'},
  '2':{group:'B',number:'02',title:'ЗОНА КАТАНИЯ СКЛОНОВ B',accent:'#51dcff'},
  '3':{group:'H',number:'03',title:'ЗОНА КАТАНИЯ СКЛОНОВ H',accent:'#ffb34d'},
  '4':{group:'G',number:'04',title:'ЗОНА КАТАНИЯ СКЛОНОВ G',accent:'#e88aff'}
};
const PISTE_ZONE_BY_GROUP={
  A:SKIER_ZONE_ANNOUNCEMENTS['1'],
  B:SKIER_ZONE_ANNOUNCEMENTS['2'],
  H:SKIER_ZONE_ANNOUNCEMENTS['3'],
  G:SKIER_ZONE_ANNOUNCEMENTS['4']
};
const PISTE_TRACK_CELL_SIZE=20;
const PISTE_TRACK_MAX_DISTANCE=32;
let pisteCenterlineSpatialIndex={cellSize:PISTE_TRACK_CELL_SIZE,cells:new Map(),curveCount:0,segmentCount:0};
let trackedPisteName=null;
let pendingPisteName=null;
let pendingPisteNameSamples=0;
let lastPisteTrackPollAt=0;
let rideAnnouncementElement=null;
let rideAnnouncementTimer=null;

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

function rebuildPisteCenterlineSpatialIndex(curves){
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
  for(const curve of (Array.isArray(curves)?curves:[])){
    // Skier mode is Queue 1 only: exclude Queue 2 duplicates before building
    // the resort-wide nearest-piste index used by tracking and physics assist.
    if(!isSkierRouteCurveAllowedForQueue(curve,'queue1'))continue;
    const identity=extractPisteIdentity(curve);
    const points=Array.isArray(curve?.points)?curve.points:[];
    if(!identity||points.length<2)continue;
    let previousRaw=null,sampleAnchor=null,untilNextSample=sampleSpacingMeters,validSegments=0;
    for(const raw of points){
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
  pisteCenterlineSpatialIndex={cellSize,cells,curveCount,segmentCount};
  trackedPisteName=null;
  pendingPisteName=null;
  pendingPisteNameSamples=0;
  lastPisteTrackPollAt=0;
}

function findNearestPiste(position,maxDistance=PISTE_TRACK_MAX_DISTANCE){
  const index=pisteCenterlineSpatialIndex;
  if(!position||!index?.cells?.size)return null;
  const x=Number(position.x),z=Number(position.z);
  if(!Number.isFinite(x)||!Number.isFinite(z))return null;
  const cellSize=index.cellSize;
  const cellX=Math.floor(x/cellSize),cellZ=Math.floor(z/cellSize);
  const reach=Math.ceil(maxDistance/cellSize)+1;
  const seen=new Set();
  let best=null,bestDistanceSquared=maxDistance*maxDistance;
  for(let iz=cellZ-reach;iz<=cellZ+reach;iz++){
    for(let ix=cellX-reach;ix<=cellX+reach;ix++){
      const bucket=index.cells.get(ix+','+iz);
      if(!bucket)continue;
      for(const segment of bucket){
        if(seen.has(segment))continue;
        seen.add(segment);
        const dx=segment.bx-segment.ax,dz=segment.bz-segment.az;
        const lengthSquared=dx*dx+dz*dz;
        const t=lengthSquared>1e-9
          ?Math.max(0,Math.min(1,((x-segment.ax)*dx+(z-segment.az)*dz)/lengthSquared))
          :0;
        const px=segment.ax+dx*t,pz=segment.az+dz*t;
        const distanceSquared=(x-px)*(x-px)+(z-pz)*(z-pz);
        if(distanceSquared<bestDistanceSquared){
          bestDistanceSquared=distanceSquared;
          const segmentLength=Math.sqrt(lengthSquared)||1;
          best={
            label:segment.label,group:segment.group,distance:Math.sqrt(distanceSquared),
            pointX:px,pointZ:pz,tangentX:dx/segmentLength,tangentZ:dz/segmentLength
          };
        }
      }
    }
  }
  return best;
}

function ensureRideAnnouncement(){
  if(rideAnnouncementElement)return rideAnnouncementElement;
  const style=document.createElement('style');
  style.id='grade-optimizer-ride-announcement-style';
  style.textContent=[
    "#rideAnnouncement{--ride-accent:#caff35;position:absolute;z-index:28;top:clamp(88px,14vh,152px);left:50%;width:min(920px,calc(100% - 32px));pointer-events:none;opacity:0;visibility:hidden;transform:translate(-50%,-13px);transition:opacity .42s ease,transform .52s cubic-bezier(.18,.78,.22,1),visibility .42s;filter:drop-shadow(0 12px 28px rgba(0,0,0,.38))}",
    "#rideAnnouncement.is-visible{opacity:1;visibility:visible;transform:translate(-50%,0)}",
    "#rideAnnouncement .ride-announcement-frame{position:relative;display:flex;align-items:stretch;gap:15px;overflow:hidden;padding:15px 25px 14px 19px;border-left:5px solid var(--ride-accent);border-top:1px solid rgba(225,239,249,.25);border-bottom:1px solid rgba(225,239,249,.13);background:linear-gradient(100deg,rgba(8,16,23,.94),rgba(12,23,31,.88) 68%,rgba(12,23,31,.62));clip-path:polygon(0 0,calc(100% - 19px) 0,100% 100%,0 100%);backdrop-filter:blur(12px)}",
    "#rideAnnouncement .ride-announcement-frame:after{content:'';position:absolute;right:0;top:0;width:26%;height:100%;opacity:.12;background:repeating-linear-gradient(125deg,transparent 0 12px,var(--ride-accent) 12px 15px,transparent 15px 28px);mask-image:linear-gradient(90deg,transparent,black)}",
    "#rideAnnouncement .ride-announcement-number{position:relative;z-index:1;display:flex;align-items:center;justify-content:center;align-self:center;min-width:55px;padding:7px 10px;background:var(--ride-accent);color:#0b1318;font:950 20px/1 ui-sans-serif,system-ui,sans-serif;letter-spacing:-1px;transform:skewX(-10deg);font-variant-numeric:tabular-nums}",
    "#rideAnnouncement .ride-announcement-copy{position:relative;z-index:1;min-width:0;flex:1}",
    "#rideAnnouncement .ride-announcement-eyebrow{display:flex;align-items:center;gap:9px;margin-bottom:5px;color:var(--ride-accent);font:850 9px/1.2 ui-sans-serif,system-ui,sans-serif;letter-spacing:2.1px;text-transform:uppercase}",
    "#rideAnnouncement .ride-announcement-eyebrow:after{content:'';display:block;width:40px;height:2px;background:var(--ride-accent);opacity:.7;transform:skewX(-25deg)}",
    "#rideAnnouncement .ride-announcement-title{overflow-wrap:anywhere;color:#f5f8fb;font:italic 950 clamp(18px,2.35vw,32px)/1.08 ui-sans-serif,system-ui,sans-serif;letter-spacing:-.045em;text-transform:uppercase;text-shadow:0 2px 15px rgba(0,0,0,.35)}",
    "#rideAnnouncement[data-kind='piste'] .ride-announcement-title{font-size:clamp(30px,4.2vw,52px);font-style:italic;letter-spacing:-.055em}",
    "#rideAnnouncement .ride-announcement-detail{margin-top:6px;color:rgba(205,221,232,.76);font:750 9px/1.3 ui-sans-serif,system-ui,sans-serif;letter-spacing:1.35px;text-transform:uppercase}",
    "@media(max-width:620px){#rideAnnouncement{top:112px;width:calc(100% - 20px)}#rideAnnouncement .ride-announcement-frame{gap:10px;padding:12px 15px 11px 12px}#rideAnnouncement .ride-announcement-number{min-width:42px;font-size:16px}#rideAnnouncement .ride-announcement-eyebrow{font-size:8px;letter-spacing:1.4px}#rideAnnouncement .ride-announcement-title{font-size:clamp(16px,4.1vw,23px)}#rideAnnouncement[data-kind='piste'] .ride-announcement-title{font-size:34px;font-style:italic}#rideAnnouncement .ride-announcement-detail{font-size:8px}}",
    "@media(prefers-reduced-motion:reduce){#rideAnnouncement{transition:none}}"
  ].join("\n");
  document.head.appendChild(style);
  const root=document.createElement('div');
  root.id='rideAnnouncement';
  root.setAttribute('role','status');
  root.setAttribute('aria-live','polite');
  root.dataset.kind='zone';
  root.innerHTML='<div class="ride-announcement-frame"><div class="ride-announcement-number" data-ride-number>01</div><div class="ride-announcement-copy"><div class="ride-announcement-eyebrow" data-ride-eyebrow>ЗОНА КАТАНИЯ / 01</div><div class="ride-announcement-title" data-ride-title></div><div class="ride-announcement-detail" data-ride-detail></div></div></div>';
  (document.getElementById('view')||document.body).appendChild(root);
  rideAnnouncementElement=root;
  return root;
}

function showRideAnnouncement({kind='zone',number='№',eyebrow='ЗОНА КАТАНИЯ',title='',detail='ГОРНОЛЫЖНЫЙ КУРОРТ',accent='#caff35',duration=2450}={}){
  const root=ensureRideAnnouncement();
  if(rideAnnouncementTimer){clearTimeout(rideAnnouncementTimer);rideAnnouncementTimer=null;}
  root.dataset.kind=kind;
  root.style.setProperty('--ride-accent',accent);
  root.querySelector('[data-ride-number]').textContent=number;
  root.querySelector('[data-ride-eyebrow]').textContent=eyebrow;
  root.querySelector('[data-ride-title]').textContent=title;
  root.querySelector('[data-ride-detail]').textContent=detail;
  root.classList.remove('is-visible');
  void root.offsetWidth;
  root.classList.add('is-visible');
  rideAnnouncementTimer=setTimeout(()=>{
    root.classList.remove('is-visible');
    rideAnnouncementTimer=null;
  },Math.max(900,duration));
}

function announceZoneForSpawnSlot(slot){
  const zone=SKIER_ZONE_ANNOUNCEMENTS[String(slot)];
  if(!zone)return false;
  const nearest=findNearestPiste(skierController.position,52);
  trackedPisteName=nearest&&nearest.distance<=PISTE_TRACK_MAX_DISTANCE?nearest.label:null;
  pendingPisteName=null;pendingPisteNameSamples=0;
  showRideAnnouncement({
    kind:'zone',number:zone.number,eyebrow:'ЗОНА КАТАНИЯ / '+zone.number,
    title:zone.title,detail:'ТОЧКА СТАРТА '+String(slot)+'  /  ГОРНОЛЫЖНЫЙ КУРОРТ',
    accent:zone.accent,duration:2750
  });
  return true;
}

function announceCurrentSkierZone(){
  const nearest=findNearestPiste(skierController.position,70);
  trackedPisteName=nearest&&nearest.distance<=PISTE_TRACK_MAX_DISTANCE?nearest.label:null;
  pendingPisteName=null;pendingPisteNameSamples=0;
  if(!nearest)return false;
  const zone=PISTE_ZONE_BY_GROUP[nearest.group];
  if(zone){
    showRideAnnouncement({
      kind:'zone',number:zone.number,eyebrow:'ЗОНА КАТАНИЯ / '+zone.number,
      title:zone.title,detail:'СТАРТ НА ТРАССЕ '+nearest.label+'  /  ГОРНОЛЫЖНЫЙ КУРОРТ',
      accent:zone.accent,duration:2750
    });
    return true;
  }
  showRideAnnouncement({
    kind:'piste',number:'№',eyebrow:'СТАРТ НА ТРАССЕ',
    title:nearest.label,detail:'ГОРНОЛЫЖНЫЙ КУРОРТ',accent:'#caff35',duration:2200
  });
  return true;
}

function resetPisteTitleTracker(){
  trackedPisteName=null;
  pendingPisteName=null;
  pendingPisteNameSamples=0;
  lastPisteTrackPollAt=0;
  if(rideAnnouncementTimer){clearTimeout(rideAnnouncementTimer);rideAnnouncementTimer=null;}
  rideAnnouncementElement?.classList.remove('is-visible');
}

function updatePisteTitleTracker(){
  if(state.mode!=='skier'||!skierController.active||!pisteCenterlineSpatialIndex.segmentCount)return;
  const now=performance.now();
  if(now-lastPisteTrackPollAt<180)return;
  lastPisteTrackPollAt=now;
  const nearest=findNearestPiste(skierController.position,PISTE_TRACK_MAX_DISTANCE);
  if(!nearest){
    pendingPisteName=null;pendingPisteNameSamples=0;
    return;
  }
  if(nearest.label===trackedPisteName){
    pendingPisteName=null;pendingPisteNameSamples=0;
    return;
  }
  if(nearest.label===pendingPisteName)pendingPisteNameSamples++;
  else{pendingPisteName=nearest.label;pendingPisteNameSamples=1;}
  if(pendingPisteNameSamples<3)return;
  trackedPisteName=nearest.label;
  pendingPisteName=null;pendingPisteNameSamples=0;
  const zone=PISTE_ZONE_BY_GROUP[nearest.group];
  showRideAnnouncement({
    kind:'piste',number:'№',eyebrow:'ВЪЕЗД НА ТРАССУ',
    title:nearest.label,
    detail:zone?zone.title:'ЗОНА КАТАНИЯ СКЛОНОВ '+nearest.group,
    accent:zone?.accent||'#caff35',duration:2050
  });
}
let treeLightingMaterials = [];
let forestEmissiveIntensity = 0.275;
const CLIENT_REPO_OWNER='kortul',CLIENT_REPO_NAME='Grade_Optimizer';
// The primary admin workspace opens automatically. ?project= selects another project;
// ?client= remains supported for previously shared viewer links.
const WORKSPACE_QUERY=new URLSearchParams(window.location.search);
const QUEUE1_DEMO_MODE=WORKSPACE_QUERY.get('demo')==='queue1';
const REQUESTED_PROJECT_ID=WORKSPACE_QUERY.get('project')||WORKSPACE_QUERY.get('client')||'';
const FORCE_REMOTE_PROJECT=WORKSPACE_QUERY.get('remote')==='1';
// Diagnostic only: append &shadows=off to isolate shadow-map artifacts on the large source terrain.
const DISABLE_SHADOW_MAP_FOR_DIAGNOSTICS=WORKSPACE_QUERY.get('shadows')==='off';
const RESTORE_LOCAL_PROJECT_DRAFT=!REQUESTED_PROJECT_ID;
const CLIENT_ID_FROM_URL=REQUESTED_PROJECT_ID||'alpine-resort';
let currentClientSlug=CLIENT_ID_FROM_URL;
let clientWorkspaceReady=false;
let clientProjectDirty=false;
let projectAutosaveTimer=null;
let projectAutosavePromise=null;
let projectAutosavePending=false;
let projectChangeRevision=0;
let projectBackupBaseUpdatedAt='';
let projectDeployedManifestUpdatedAt='';
let projectLastBrowserBackupAt='';
let savedProjectFolderHandle=null;
let projectFolderHandle=null;
let projectFolderPermissionState='missing';
let projectFolderSyncError='';
const projectFolderWrittenModels=new Map();
const projectFolderWrittenSidecars=new Map();


const view = document.getElementById('view');
const fpsHudElement = document.getElementById('fpsHud');
const showFpsToggleButton = document.getElementById('showFpsToggle');
const MAX_RENDER_WIDTH = 1920;
const MAX_RENDER_HEIGHT = 1080;
let graphics205;
function resolveViewportPixelRatio(width=view.clientWidth,height=view.clientHeight,performanceProfileActive=false){
  return Math.min(graphics205?.cap()??Infinity,resolveMaxResolutionPixelRatio(
    window.devicePixelRatio||1,
    width,
    height,
    {maxWidth:MAX_RENDER_WIDTH,maxHeight:MAX_RENDER_HEIGHT,performanceProfileActive,performancePixelRatio:0.72}
  ));
}
// This isolated preview requires a real WebGPU backend. It never silently
// accepts WebGPURenderer's WebGL fallback as a successful WebGPU test.
function withStartupTimeout(promise,timeoutMs,description){
  const duration=Math.max(0,Number(timeoutMs)||0);
  let timeoutId=0;
  let startedAt=0;
  let remainingMs=duration;
  let settled=false;
  let rejectTimeout=null;
  const timeout=new Promise((_,reject)=>{
    rejectTimeout=()=>reject(Object.assign(new Error(
      description+' — ожидание превысило '+Math.round(duration/1000)+' с активного времени вкладки.'
    ),{name:'TimeoutError'}));
  });
  const startTimer=()=>{
    if(settled||timeoutId||document.hidden)return;
    if(remainingMs<=0){rejectTimeout?.();return;}
    startedAt=performance.now();
    timeoutId=window.setTimeout(()=>{
      timeoutId=0;
      remainingMs=0;
      rejectTimeout?.();
    },remainingMs);
  };
  const onVisibilityChange=()=>{
    if(document.hidden){
      if(timeoutId){
        window.clearTimeout(timeoutId);
        timeoutId=0;
        remainingMs=Math.max(0,remainingMs-(performance.now()-startedAt));
      }
      return;
    }
    startTimer();
  };
  document.addEventListener('visibilitychange',onVisibilityChange);
  startTimer();
  return Promise.race([Promise.resolve(promise),timeout])
    .finally(()=>{
      settled=true;
      if(timeoutId)window.clearTimeout(timeoutId);
      document.removeEventListener('visibilitychange',onVisibilityChange);
    });
}

// Navigation-relative elapsed milliseconds, including time spent in hidden tabs.
const startupReport={secure:window.isSecureContext,api:!!navigator.gpu,backend:'pending',
  marks:{},slopeAttempts:[],status:'initializing'};
const markStartup=name=>{startupReport.marks[name]=Math.round(performance.now());};
window.__GRADE_OPTIMIZER_STARTUP_DIAGNOSTICS__=()=>JSON.parse(JSON.stringify(startupReport));
markStartup('rendererStart');
const renderer = new THREE.WebGPURenderer({
  antialias:true,
  powerPreference:'high-performance'
});
const webgpuPreviewStatus=document.getElementById('webgpuPreviewStatus');
const webgpuPreviewError=document.getElementById('webgpuPreviewError');
const startupSceneLoading=document.getElementById('sceneLoading');
if(startupSceneLoading){
  const title=startupSceneLoading.querySelector('.load-title');
  const sub=startupSceneLoading.querySelector('.load-sub');
  if(title)title.textContent='Подготавливаем склоны';
  if(sub)sub.textContent='Инициализация WebGPU и проверка GPU';
}
try{
  observeNativeInit(renderer,startupReport);
  await withStartupTimeout(renderer.init(),30000,'WebGPU не завершил инициализацию');
  startupReport.backend=renderer.backend?.isWebGPUBackend?'webgpu':renderer.backend?.isWebGLBackend?'webgl2':'unknown';
  if(renderer.backend?.isWebGPUBackend!==true){
    throw new Error('WebGPU backend не активировался. Renderer выбрал резервный backend.');
  }
  markStartup('rendererReady');
  startupReport.status='loading';
  if(webgpuPreviewStatus){
    webgpuPreviewStatus.textContent='WEBGPU ACTIVE · THREE.JS r187';
    webgpuPreviewStatus.dataset.state='active';
  }
}catch(error){
  const [code,hint]=gpuFailure(startupReport,error);
  Object.assign(startupReport,{status:'failed',code,error:String(error?.message||error)});
  markStartup('failed');
  console.error('[Grade Optimizer WebGPU]',code,startupReport);
  if(webgpuPreviewStatus){
    webgpuPreviewStatus.textContent='WEBGPU НЕ ЗАПУЩЕН';
    webgpuPreviewStatus.dataset.state='error';
  }
  if(webgpuPreviewError){
    webgpuPreviewError.style.display='block';
    webgpuPreviewError.textContent=hint+' ['+code+']\n'+(startupReport.nativeError||startupReport.error)+'\nWebGL fallback отключён.';
  }
  throw error;
}
const originalOnDeviceLost=renderer.onDeviceLost.bind(renderer);
renderer.onDeviceLost=info=>{
  startupReport.deviceLost={at:Math.round(performance.now()),reason:info?.reason,message:info?.message};
  originalOnDeviceLost(info);
  if(webgpuPreviewStatus){
    webgpuPreviewStatus.textContent='WEBGPU DEVICE LOST';
    webgpuPreviewStatus.dataset.state='error';
  }
  if(webgpuPreviewError){
    webgpuPreviewError.style.display='block';
    webgpuPreviewError.textContent='GPU device lost: '+(info?.message||info?.reason||'unknown reason')+'\\nПерезагрузите страницу после проверки браузера и GPU-драйвера. WebGL fallback отключён.';
  }
};
renderer.setPixelRatio(resolveViewportPixelRatio(view.clientWidth,view.clientHeight));
renderer.setSize(view.clientWidth, view.clientHeight);
renderer.info.autoReset = false;

// Optional, short-lived diagnostics for the actual WebGPU draw submissions.
// The capture is off by default and wraps the same Info.update() used by r187.
const rendererObjectDrawDiagnostics={
  enabled:false,framesRemaining:0,framesCaptured:0,
  frameContributors:new Map(),aggregateContributors:new Map(),
  latestFrame:null
};
const originalRendererInfoUpdate=renderer.info.update.bind(renderer.info);
renderer.info.update=function(object,count,instanceCount){
  if(rendererObjectDrawDiagnostics.enabled&&object){
    const key=String(object.uuid||object.id||object.name||'unnamed');
    let item=rendererObjectDrawDiagnostics.frameContributors.get(key);
    if(!item){
      let sceneRoot=object;
      while(sceneRoot.parent&&sceneRoot.parent!==scene)sceneRoot=sceneRoot.parent;
      const materials=Array.isArray(object.material)
        ?object.material
        :(object.material?[object.material]:[]);
      item={
        key,
        name:object.name||object.type||'unnamed',
        type:object.type||'Object3D',
        sceneRoot:sceneRoot.name||sceneRoot.type||'unnamed',
        geometry:object.geometry?.name||object.geometry?.type||null,
        geometryGroups:object.geometry?.groups?.length||0,
        materialNames:materials.map(material=>material?.name||material?.type||'unnamed'),
        isInstanced:!!object.isInstancedMesh,
        drawCalls:0,triangles:0,instances:0,submittedCount:0
      };
      rendererObjectDrawDiagnostics.frameContributors.set(key,item);
    }
    const safeCount=Math.max(0,Number(count)||0);
    const safeInstances=Math.max(0,Number(instanceCount)||0);
    item.drawCalls++;
    item.instances+=safeInstances;
    item.submittedCount+=safeCount;
    if(object.isMesh||object.isSprite)item.triangles+=safeCount/3*safeInstances;
  }
  return originalRendererInfoUpdate(object,count,instanceCount);
};
function getRendererObjectDrawDiagnostics(){
  const capture=rendererObjectDrawDiagnostics;
  const frame=capture.latestFrame;
  const averageContributors=[...capture.aggregateContributors.values()]
    .map(item=>({
      ...item,
      averageDrawCallsPerFrame:capture.framesCaptured?item.drawCalls/capture.framesCaptured:0,
      averageTrianglesPerFrame:capture.framesCaptured?item.triangles/capture.framesCaptured:0,
      averageInstancesPerFrame:capture.framesCaptured?item.instances/capture.framesCaptured:0
    }))
    .sort((a,b)=>b.averageTrianglesPerFrame-a.averageTrianglesPerFrame)
    .slice(0,30);
  return {
    enabled:capture.enabled,
    framesRemaining:capture.framesRemaining,
    framesCaptured:capture.framesCaptured,
    latestFrame:frame,
    topContributors:averageContributors
  };
}
function getRendererMaxAnisotropy(){
  try{
    const value=typeof renderer.getMaxAnisotropy==='function'
      ?renderer.getMaxAnisotropy()
      :renderer.backend?.capabilities?.getMaxAnisotropy?.();
    return Number.isFinite(value)?Math.max(1,value):1;
  }catch(error){
    console.warn('[Grade Optimizer WebGPU] Could not query anisotropy; using 1x filtering.',error);
    return 1;
  }
}
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.12;
const BASE_TONE_MAPPING_EXPOSURE = 1.12;
renderer.shadowMap.enabled = !DISABLE_SHADOW_MAP_FOR_DIAGNOSTICS;
if(DISABLE_SHADOW_MAP_FOR_DIAGNOSTICS)console.info('[Grade Optimizer WebGPU] Shadow diagnostic enabled: shadow map disabled by ?shadows=off.');
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
view.appendChild(renderer.domElement);

const labelRenderer = new CSS2DRenderer();
labelRenderer.setSize(view.clientWidth, view.clientHeight);
labelRenderer.domElement.style.position='absolute';
labelRenderer.domElement.style.top='0';
labelRenderer.domElement.style.left='0';
labelRenderer.domElement.style.pointerEvents='none';
labelRenderer.domElement.className='slope-label-renderer';
labelRenderer.domElement.style.zIndex='4';
view.appendChild(labelRenderer.domElement);

const scene = new THREE.Scene();
scene.background = null;
scene.fog = null; // No distance haze: keep the alpine scene crisp.

// A shared MRT annotation channel keeps all drawing overlays out of CameraOptics.
const CAMERA_ANNOTATION_MRT=mrt({overlayMask:vec4(1,1,1,1)});
function createCameraAnnotationMaterial(MaterialClass,parameters={}){
  const material=new MaterialClass({...parameters,toneMapped:false});
  material.mrtNode=CAMERA_ANNOTATION_MRT;
  material.needsUpdate=true;
  return material;
}

const slopeAngleMeshLabelSystem = new SlopeAngleMeshLabelSystem(
  THREE,
  FontLoader,
  TextGeometry,
  {
    fontSizePx:15,
    extrusionDepth:0.004,
    curveSegments:4,
    // These glyphs bypass global camera tone mapping/color grading. The
    // scene pass exports overlayMask and camera-optics selects its ungraded
    // annotationOutput for these exact pixels.
    annotationMrtNode:CAMERA_ANNOTATION_MRT
  }
);
slopeAngleMeshLabelSystem.load(
  new URL('./assets/fonts/helvetiker_bold.typeface.json?v=1',import.meta.url).href
).then(()=>{
  slopeAngleMeshLabelSystem.setRecords(slopeAnalysisAngleLabelRecords);
  slopeAngleMeshLabelSystem.setOpacity(state.slopeAnalysisOpacity.angles);
  if(state.slopeAnalysisGroup)slopeAngleMeshLabelSystem.attach(state.slopeAnalysisGroup);
  console.info('[Grade Optimizer] Instanced polygon slope-angle labels ready:',{
    labels:slopeAnalysisAngleLabelRecords.length,
    glyphTypes:slopeAngleMeshLabelSystem.glyphs.size
  });
  updateSlopeAnalysisAngleLabelVisibility(true);
}).catch(error=>{
  console.error('[Grade Optimizer] Could not load polygon slope-angle font:',error);
});

// The separate cross-section optimizer also has 3D grade readouts. Keep them
// polygonal as well, but retain their original fixed world-space label size.
const optimizerAngleMeshLabelSystem = new SlopeAngleMeshLabelSystem(
  THREE,
  FontLoader,
  TextGeometry,
  { fontSizePx:11.5, extrusionDepth:0.004, curveSegments:4, annotationMrtNode:CAMERA_ANNOTATION_MRT }
);
let optimizerAngleLabelRecords = [];
const optimizerAngleMeshLabelQuaternion = new THREE.Quaternion();
const optimizerAngleMeshLabelCameraPosition = new THREE.Vector3();
let optimizerAngleMeshLabelHasQuaternion = false;
optimizerAngleMeshLabelSystem.load(new URL('./assets/fonts/helvetiker_bold.typeface.json?v=1',import.meta.url).href).then(()=>{
  optimizerAngleMeshLabelSystem.setRecords(optimizerAngleLabelRecords);
  optimizerAngleMeshLabelSystem.setOpacity(state.labelOpacity);
  if(state.labelsGroup)optimizerAngleMeshLabelSystem.attach(state.labelsGroup);
  console.info('[Grade Optimizer] Optimizer polygon angle labels ready:',{
    labels:optimizerAngleLabelRecords.length,
    glyphTypes:optimizerAngleMeshLabelSystem.glyphs.size
  });
}).catch(error=>{
  console.error('[Grade Optimizer] Could not load optimizer polygon angle font:',error);
});

const skiLiftSystem = new SkiLiftSystem({
  scene,
  Line2Class:Line2,
  Line2NodeMaterialClass:THREE.Line2NodeMaterial,
  annotationMrtNode:CAMERA_ANNOTATION_MRT,
  onChange: manifest => {
    state.skiLiftsData = manifest;
    if (typeof skierController !== 'undefined') {
      skierController.setStaticObstacleBoxes(getSkierStaticObstacleBoxes());
    }
    if (currentClientSlug && clientWorkspaceReady) markClientProjectDirty('настройки подъёмников');
  }
});
skiLiftSystem.setDisplayEnabled(state.skiLiftsLayerVisible);

// ---------------------------------------------------------------------------
// Maya slope-analysis overlays. Geometry is serialized as points in metres.
// Route lines use WebGPU geometry, angle labels use instanced polygon glyph meshes,
// and only the comparatively few route-name labels remain CSS2D elements.
// ---------------------------------------------------------------------------
const SLOPE_ANALYSIS_PALETTE = Object.freeze({
  // High-contrast French / Alpine piste convention: green, blue, red, black.
  green: 0x009b3a,
  blue: 0x007bff,
  red: 0xff242f,
  black: 0x171717
});
const SLOPE_ANALYSIS_CSS_COLORS = Object.freeze({
  green: '#009B3A',
  blue: '#007BFF',
  red: '#FF242F',
  black: '#171717'
});
const SLOPE_ANALYSIS_LABEL_CSS_COLORS = SLOPE_ANALYSIS_CSS_COLORS;

let slopeAnalysisAngleLabelsHiddenForRideMode=false;
function resetSlopeAnalysisAngleLabelState(){
  slopeAnalysisAngleLabelsHiddenForRideMode=false;
  slopeAnalysisActiveAngleLabels.clear();
  slopeAngleMeshLabelSystem.clear();
  slopeAnalysisAngleLabelRecords=[];
  slopeAnalysisAngleLabelIndex=buildSlopeAngleSpatialIndex([],SLOPE_ANGLE_LABEL_CELL_METERS);
  slopeAnalysisAngleLabelViewCache={x:NaN,y:NaN,z:NaN,updatedAt:0,key:'',quaternion:null};
  slopeAnalysisLabelOcclusionLastUpdatedAt=0;
  slopeAnalysisLabelOcclusionCameraPosition={x:NaN,y:NaN,z:NaN};
  slopeAnalysisLabelOcclusionNeedsRefresh=true;
  slopeAnalysisLabelOcclusionDiagnostics={checked:0,occluded:0,lookupAvailable:false,updatedAt:0};
}
function disposeSlopeAnalysisOverlays(){
  resetSlopeAnalysisAngleLabelState();
  slopeAngleMeshLabelSystem.detach();
  if(!state.slopeAnalysisGroup){state.slopeAnalysisLineMaterials=[];return;}
  state.slopeAnalysisGroup.traverse(object=>{
    if(object.geometry)object.geometry.dispose();
    if(object.material){
      const materials=Array.isArray(object.material)?object.material:[object.material];
      materials.forEach(material=>material.dispose());
    }
    if(object.isCSS2DObject&&object.element?.parentNode)object.element.parentNode.removeChild(object.element);
  });
  state.slopeAnalysisGroup.parent?.remove(state.slopeAnalysisGroup);
  state.slopeAnalysisGroup=null;
  state.slopeAnalysisLineMaterials=[];
}

function createSlopeAnalysisLabel(text, difficulty, kind){
  const element=document.createElement('div');
  element.className='slope-analysis-label slope-analysis-'+kind+' slope-difficulty-'+
    (SLOPE_ANALYSIS_LABEL_CSS_COLORS[difficulty]?difficulty:'black');
  element.textContent=String(text??'');
  element.setAttribute('aria-label',String(text??''));
  const baseLabelColor=SLOPE_ANALYSIS_LABEL_CSS_COLORS[difficulty]||SLOPE_ANALYSIS_LABEL_CSS_COLORS.black;
  const labelColor=kind==='angle'&&difficulty==='blue'?'#205FAE':baseLabelColor;
  element.style.setProperty('--slope-analysis-color',labelColor);
  if(kind==='angle')element.style.setProperty('color',labelColor,'important');
  return new CSS2DObject(element);
}

function persistSlopeAnalysisLayerSettings(){
  try{
    localStorage.setItem('preview219:' + SLOPE_ANALYSIS_LAYER_SETTINGS_KEY,JSON.stringify({
      visible:state.slopeAnalysisLayers,
      opacity:state.slopeAnalysisOpacity,
      queues:state.slopeAnalysisQueues,
      angleDistanceMeters:state.slopeAnalysisAngleMaxDistanceMeters
    }));
  }catch(error){console.warn('[Grade Optimizer] Could not save slope layer settings:',error);}
}

function applySlopeAnalysisLayerVisibility(){
  slopeAngleMeshLabelSystem.setOpacity(state.slopeAnalysisOpacity.angles);
  const overview=state.mode==='overview';
  const rideMode=state.mode==='skier'||state.mode==='drone';
  const root=state.slopeAnalysisGroup;
  const queue1Visible=state.slopeAnalysisQueues.queue1!==false;
  const queue2Visible=state.slopeAnalysisQueues.queue2===true;
  const queueView=!state.moundAnalysisMode&&(state.sceneLayer==='queue1'||state.sceneLayer==='queue2');
  const queue1Active=state.sceneLayer==='queue1'&&queue1Visible;
  const queue2Active=state.sceneLayer==='queue2'&&queue2Visible;
  const sharedActive=queueView&&((state.sceneLayer==='queue1'&&queue1Visible)||(state.sceneLayer==='queue2'&&queue2Visible));
  const queueConfigs=[
    {id:'queue1',name:'SlopeAnalysis_Queue_1',active:queue1Active},
    {id:'queue2',name:'SlopeAnalysis_Queue_2',active:queue2Active},
    {id:'shared',name:'SlopeAnalysis_Shared',active:sharedActive}
  ];
  if(root){
    root.visible=queueView&&(overview||rideMode)&&!state.optimizeMode;
    for(const queue of queueConfigs){
      const queueGroup=root.getObjectByName(queue.name);
      if(!queueGroup)continue;
      queueGroup.visible=queue.active&&(overview||rideMode)&&!state.optimizeMode;
      const layerGroups={
        angles:queueGroup.getObjectByName('SlopeAnalysis_'+queue.id+'_Angles'),
        difficulty:queueGroup.getObjectByName('SlopeAnalysis_'+queue.id+'_Difficulty'),
        names:queueGroup.getObjectByName('SlopeAnalysis_'+queue.id+'_Names')
      };
      Object.entries(layerGroups).forEach(([key,group])=>{
        if(!group)return;
        const enabled=key==='angles'?state.slopeAnalysisLayers.angles!==false:
          key==='difficulty'?state.slopeAnalysisLayers.difficulty!==false:
          state.slopeAnalysisLayers.names!==false;
        const layerVisible=!state.moundAnalysisMode&&queue.active&&(overview||rideMode)&&enabled&&
          (key==='difficulty'||overview)&&!state.optimizeMode;
        group.visible=layerVisible;
        // In Overview only, lift the complete difficulty centerline layer by 10 cm
        // to keep it visually separated from the terrain surface. Reset in ride modes.
        if(key==='difficulty')group.position.y=overview?0.10:0;
        if(key==='angles'||key==='names'){
          group.traverse(object=>{
            if(object.isCSS2DObject&&object.element){
              object.visible=layerVisible;
              object.element.style.opacity=String(state.slopeAnalysisOpacity[key]);
              object.element.style.display=layerVisible?'':'none';
              object.element.style.visibility=layerVisible?'visible':'hidden';
            }
          });
        }
      });
    }
  }
  state.slopeAnalysisLineMaterials.forEach(material=>{
    material.opacity=state.slopeAnalysisOpacity.difficulty;
  });

  // Overview, Skier and Drone share the current-queue centreline visibility;
  // CSS2D angle/name labels remain Overview-only.
  const toggle=document.getElementById('slopeLayersToggle');
  if(toggle)toggle.hidden=false;
  ['angles','difficulty','names'].forEach(key=>{
    const checkbox=document.getElementById('slopeLayer_'+key);
    if(checkbox)checkbox.checked=state.slopeAnalysisLayers[key]!==false;
    const slider=document.getElementById('slopeLayerOpacity_'+key);
    const value=document.getElementById('slopeLayerOpacityValue_'+key);
    const percent=Math.round(state.slopeAnalysisOpacity[key]*100);
    if(slider&&document.activeElement!==slider)slider.value=String(percent);
    if(value)value.textContent=percent+'%';
    const queueCheckbox=document.getElementById('layerQueue1_'+key);
    if(queueCheckbox)queueCheckbox.checked=state.slopeAnalysisLayers[key]!==false;
  });
  const queue1VisibilityCheckbox=document.getElementById('layerQueue1Visible');
  if(queue1VisibilityCheckbox)queue1VisibilityCheckbox.checked=queue1Visible;
  const queue2VisibilityCheckbox=document.getElementById('layerQueue2Visible');
  if(queue2VisibilityCheckbox)queue2VisibilityCheckbox.checked=queue2Visible;
  const distanceSlider=document.getElementById('slopeLayerAngleDistance');
  const distanceValue=document.getElementById('slopeLayerAngleDistanceValue');
  const distance=Math.round(state.slopeAnalysisAngleMaxDistanceMeters);
  if(distanceSlider){
    distanceSlider.min='0';
    distanceSlider.max='1500';
    distanceSlider.step='10';
    if(document.activeElement!==distanceSlider)distanceSlider.value=String(distance);
  }
  if(distanceValue)distanceValue.textContent=distance+' м';
}

// ---------------------------------------------------------------------------
// Browser-side slope analysis. Maya exports only dense NURBS centerline points
// in project metres. This port mirrors CurvePathAnalyzer.analyze() from the
// supplied Terrain Analysis Pro script and caches each curve by sourceDigest.
// ---------------------------------------------------------------------------
const SLOPE_ANALYSIS_INTERVAL_METERS = 20.0;

const SLOPE_ANALYSIS_LINE_WIDTH_PX = 3.75; // single clean colored stroke, half the previous core width
// Every local section and the whole-route weighted mean use the same degree thresholds.
const SLOPE_ANALYSIS_CACHE_VERSION = 'curve-analysis-v5';
const SLOPE_ANALYSIS_ANGLE_LIMITS = SLOPE_DIFFICULTY_THRESHOLDS_DEGREES;
const SLOPE_ANALYSIS_ROUTE_UPGRADE_LIMIT_PERCENT = SLOPE_DIFFICULTY_ROUTE_UPGRADE_LIMIT_PERCENT;
const SLOPE_ANGLE_LABEL_CELL_METERS = 200;
const SLOPE_ANALYSIS_LABEL_OCCLUSION_INTERVAL_MS=160;
const SLOPE_ANALYSIS_LABEL_OCCLUSION_OPTIONS=Object.freeze({
  sampleSpacingMeters:10,maxSamples:64,startInsetMeters:1,endInsetMeters:1,
  clearanceMeters:0.25,minHorizontalDistanceMeters:1.5
});
let slopeAnalysisLabelOcclusionLastUpdatedAt=0;
let slopeAnalysisLabelOcclusionDiagnostics={checked:0,occluded:0,lookupAvailable:false,updatedAt:0};
let slopeAnalysisLabelOcclusionCameraPosition={x:NaN,y:NaN,z:NaN};
let slopeAnalysisLabelOcclusionNeedsRefresh=true;
let slopeAnalysisAngleLabelRecords = [];
let slopeAnalysisAngleLabelIndex = buildSlopeAngleSpatialIndex([],SLOPE_ANGLE_LABEL_CELL_METERS);
const slopeAnalysisActiveAngleLabels = new Set();
let slopeAnalysisAngleLabelViewCache = {x:NaN,y:NaN,z:NaN,updatedAt:0,key:'',quaternion:null};
const slopeAnalysisMemoryCache = new Map();
let slopeAnalysisCacheDbPromise = null;

function openSlopeAnalysisCacheDb(){
  if(!('indexedDB' in window))return Promise.resolve(null);
  if(slopeAnalysisCacheDbPromise)return slopeAnalysisCacheDbPromise;
  slopeAnalysisCacheDbPromise=new Promise((resolve,reject)=>{
    const request=indexedDB.open('preview219:' + 'grade-optimizer-slope-analysis',1);
    request.onupgradeneeded=()=>{
      const db=request.result;
      if(!db.objectStoreNames.contains('curves'))db.createObjectStore('curves',{keyPath:'key'});
    };
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error||new Error('Не удалось открыть кэш анализа склонов'));
  }).catch(error=>{
    console.warn('[Grade Optimizer] Slope analysis IndexedDB unavailable:',error);
    return null;
  });
  return slopeAnalysisCacheDbPromise;
}

function slopeCurveCacheKey(curve){
  const config=[
    SLOPE_ANALYSIS_CACHE_VERSION,
    SLOPE_ANALYSIS_INTERVAL_METERS,
    SLOPE_ANALYSIS_ANGLE_LIMITS.green,
    SLOPE_ANALYSIS_ANGLE_LIMITS.blue,
    SLOPE_ANALYSIS_ANGLE_LIMITS.red,
    SLOPE_ANALYSIS_ROUTE_UPGRADE_LIMIT_PERCENT
  ].join('|');
  if(curve?.sourceDigest)return config+'|'+String(curve.sourceDigest);
  const source=JSON.stringify(curve?.points||[]);
  let hash=2166136261;
  for(let index=0;index<source.length;index++){
    hash^=source.charCodeAt(index);
    hash=Math.imul(hash,16777619);
  }
  return config+'|fallback-'+(hash>>>0).toString(16);
}

async function getCachedSlopeCurveAnalysis(key){
  if(slopeAnalysisMemoryCache.has(key))return slopeAnalysisMemoryCache.get(key);
  const db=await openSlopeAnalysisCacheDb();
  if(!db)return null;
  return new Promise(resolve=>{
    try{
      const request=db.transaction('curves','readonly').objectStore('curves').get(key);
      request.onsuccess=()=>{
        const value=request.result?.analysis||null;
        if(value)slopeAnalysisMemoryCache.set(key,value);
        resolve(value);
      };
      request.onerror=()=>resolve(null);
    }catch(error){resolve(null);}
  });
}

async function cacheSlopeCurveAnalysis(key,analysis){
  slopeAnalysisMemoryCache.set(key,analysis);
  const db=await openSlopeAnalysisCacheDb();
  if(!db)return;
  await new Promise(resolve=>{
    try{
      const transaction=db.transaction('curves','readwrite');
      transaction.objectStore('curves').put({key,analysis,savedAt:Date.now()});
      transaction.oncomplete=()=>resolve();
      transaction.onerror=()=>resolve();
      transaction.onabort=()=>resolve();
    }catch(error){resolve();}
  });
}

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

function analyzeSlopeCenterline(curve){
  const points=(Array.isArray(curve?.points)?curve.points:[])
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

// Reclassify precomputed analysis payloads too, so the updated route-painting
// rules apply even when the manifest does not include raw centerline curves.
function reclassifyPrecomputedSlopeCurve(curve){
  const rawSections=Array.isArray(curve?.sections)?curve.sections:[];
  const lengths={green:0,blue:0,red:0,black:0};
  let weightedSlopePercentTotal=0;
  let hasUnboundedSlope=false;
  const sections=rawSections.map(section=>{
    const angle=Number(section?.angleDegrees);
    const startMeters=Number(section?.startMeters);
    const endMeters=Number(section?.endMeters);
    const sectionLength=Number.isFinite(startMeters)&&Number.isFinite(endMeters)
      ?Math.max(0,endMeters-startMeters)
      :0;
    if(!Number.isFinite(angle)||sectionLength<=0)return section;
    const difficulty=classifySlopeAnalysisAngle(angle);
    const slopePercent=Math.tan(angle*Math.PI/180)*100;
    lengths[difficulty]+=sectionLength;
    if(Number.isFinite(slopePercent))weightedSlopePercentTotal+=slopePercent*sectionLength;
    else hasUnboundedSlope=true;
    return {...section,slopePercent,difficulty};
  });
  const totalLength=Object.values(lengths).reduce((sum,value)=>sum+value,0);
  if(totalLength<=1e-8)return curve;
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
  const averageSlopePercent=hasUnboundedSlope?Infinity:weightedSlopePercentTotal/totalLength;
  const averageDifficulty=classifySlopeAnalysisAverageSlope(averageSlopePercent);
  return {
    ...curve,
    sections,
    totalLengthMeters:curve.totalLengthMeters??totalLength,
    difficultyShares:shares,
    dominantDifficulty,
    averageDifficulty,
    averageSlopePercent,
    averageSlopeAngleDegrees:Number.isFinite(averageSlopePercent)
      ?Math.atan(averageSlopePercent/100)*180/Math.PI
      :90,
    routeDifficulty:classifySlopeAnalysisRoute(shares,averageDifficulty)
  };
}

// buildSlopeAnalysisFromManifest recomputes all sections from raw centerlines.
// Fetch the large precomputed fallback only for scenes without centerlines.
function needsSlopeAnalysisFile(manifest){
  const curves=manifest?.slopeCurves?.curves;
  return !Array.isArray(curves)||curves.length===0;
}
async function loadClientManifestDataFiles(manifest,slug){
  const files=manifest?.dataFiles;
  if(!files||typeof files!=='object')return manifest;
  const specs=STRAIGHT_SLOPES_DEMO_MODE
    ?[['slopeCurves','центральные линии склонов']]
    :[
      ['slopeCurves','центральные линии склонов'],
      ['slopeAnalysis','предрассчитанный анализ склонов'],
      ['skiLifts','подъёмники'],
      ['cadastralBoundary','кадастровая граница']
    ];
  for(const [key,label] of specs){
    if(key==='slopeAnalysis'&&!needsSlopeAnalysisFile(manifest))continue;
    const relative=files[key];
    if(manifest[key]!=null||!relative)continue;
    if(typeof relative!=='string'||!/^data\/[A-Za-z0-9_.-]+\.json$/i.test(relative)){
      throw new Error('Недопустимый путь sidecar-файла для '+label+': '+String(relative));
    }
    const payload=await loadJSON('./clients/'+slug+'/'+relative+bust());
    if(!payload||typeof payload!=='object')throw new Error('Пустой или некорректный файл '+relative);
    manifest[key]=payload;
  }
  return manifest;
}

let deferredParkingCurveLoadSequence=0;
async function loadDeferredParkingCurves(manifest,slug,sequence){
  try{
    let payload=manifest?.parkingCurves??null;
    const relative=manifest?.dataFiles?.parkingCurves;
    if(payload==null){
      if(!relative)return;
      if(typeof relative!=='string'||!/^data\/[A-Za-z0-9_.-]+\.json$/i.test(relative)){
        throw new Error('Недопустимый путь sidecar-файла parkingCurves: '+String(relative));
      }
      payload=await withStartupTimeout(
        loadJSON('./clients/'+slug+'/'+relative+bust()),
        60000,
        'Контуры парковок не загрузились'
      );
    }
    if(sequence!==deferredParkingCurveLoadSequence||currentClientSlug!==slug)return;
    if(!payload||!Array.isArray(payload.curves)){
      throw new Error('Файл парковочных контуров не содержит массива curves.');
    }
    renderParkingCurveOverlays(payload);
    console.info('[Grade Optimizer] Deferred parking curves loaded:',{
      curveCount:payload.curves.length,
      source:payload.source||relative||'scene.json'
    });
  }catch(error){
    if(sequence!==deferredParkingCurveLoadSequence||currentClientSlug!==slug)return;
    console.warn('[Grade Optimizer] Optional parking contours were not loaded:',error);
    dbg('Парковочные контуры не загрузились; основная сцена продолжает работать: '+(error?.message||String(error)));
  }
}
function scheduleDeferredParkingCurvesLoad(manifest,slug,sequence){
  const start=()=>{
    if(sequence!==deferredParkingCurveLoadSequence||currentClientSlug!==slug)return;
    void loadDeferredParkingCurves(manifest,slug,sequence);
  };
  if(typeof window.requestIdleCallback==='function'){
    window.requestIdleCallback(start,{timeout:5000});
  }else{
    window.setTimeout(start,1500);
  }
}

async function buildSlopeAnalysisFromManifest(manifest){
  state.slopeAnalysisData=manifest?.slopeAnalysis||null;
  const payload=manifest?.slopeCurves;
  const manifestOptimization=manifest?.slopeOptimization||null;
  let optimizationData=manifestOptimization;
  if(currentClientSlug&&!STRAIGHT_SLOPES_DEMO_MODE){
    try{
      const sidecar=await loadJSON('./clients/'+currentClientSlug+'/slope-optimization.json'+bust());
      const validRecords=Array.isArray(sidecar?.slopes)&&sidecar.slopes.every(item=>
        item&&Array.isArray(item.left?.points)&&item.left.points.length>=2&&
        Array.isArray(item.right?.points)&&item.right.points.length>=2
      );
      if(sidecar?.clientId===currentClientSlug&&validRecords){
        // The published sidecar is authoritative for precomputed A/B, even if
        // an older scene.json already contains unrelated optimizer records.
        const merged=new Map();
        const keyFor=boundaryKey;
        for(const item of (Array.isArray(manifestOptimization?.slopes)?manifestOptimization.slopes:[])){
          const key=keyFor(item);if(key)merged.set(key,item);
        }
        for(const item of sidecar.slopes){
          const key=keyFor(item);if(key)merged.set(key,item);
        }
        optimizationData={...(manifestOptimization||{}),...sidecar,slopes:[...merged.values()]};
      }else dbg('Статические границы склонов пропущены: неверный clientId или неполные данные.');
    }catch(error){
      if(error?.status!==404)console.warn('Static slope boundary sidecar could not be loaded:',error);
    }
  }
  state.slopeOptimizationData=optimizationData;
  const rawCurves=Array.isArray(payload?.curves)?payload.curves:[];
  if(STRAIGHT_SLOPES_DEMO_MODE){
    // This showcase only needs centerlines to match pre-exported boundaries.
    // Skip full piste analysis, label generation and spatial indexing.
    state.slopeCurvesData=payload||null;
    return;
  }
  rebuildPisteCenterlineSpatialIndex(rawCurves);
  if(!rawCurves.length){
    state.slopeCurvesData=null;
    const fallback=manifest?.slopeAnalysis||null;
    const reclassifiedCurves=Array.isArray(fallback?.curves)
      ?fallback.curves.map(reclassifyPrecomputedSlopeCurve)
      :null;
    renderSlopeAnalysisOverlays(
      fallback&&reclassifiedCurves
        ?{...fallback,curves:reclassifiedCurves,source:'browser-reclassified-fallback'}
        :fallback
    );
    return;
  }
  state.slopeCurvesData=payload;
  const analyses=await Promise.all(rawCurves.map(async curve=>{
    const key=slopeCurveCacheKey(curve);
    let analysis=await getCachedSlopeCurveAnalysis(key);
    if(!analysis){
      analysis=analyzeSlopeCenterline(curve);
      if(analysis)await cacheSlopeCurveAnalysis(key,analysis);
    }
    if(!analysis)return null;
    // Names, IDs and queue assignment are source metadata, not part of the
    // geometry cache key. Restore them after both fresh analysis and cache hits.
    return {
      ...analysis,
      id:String(curve.id||analysis.id),
      name:slopeCurveDisplayName(curve),
      queue:['queue1','queue2','shared'].includes(String(curve.queue||'queue1').trim().toLowerCase())?String(curve.queue||'queue1').trim().toLowerCase():'queue1'
    };
  }));
  const curves=analyses.filter(Boolean);
  renderSlopeAnalysisOverlays({
    schemaVersion:'1.0',
    source:'browser-analysis',
    intervalMeters:SLOPE_ANALYSIS_INTERVAL_METERS,
    curves
  });
}

function disposeParkingCurveOverlays(){
  const root=state.parkingCurvesGroup;
  if(!root){state.parkingCurvesGroup=null;return;}
  root.traverse(object=>{
    if(object.geometry)object.geometry.dispose();
    if(object.material){
      const materials=Array.isArray(object.material)?object.material:[object.material];
      materials.forEach(material=>material.dispose());
    }
  });
  root.parent?.remove(root);
  state.parkingCurvesGroup=null;
}
function syncParkingCurvesLayerVisibility(){
  const root=state.parkingCurvesGroup;
  if(root){
    root.visible=state.parkingCurvesVisible&&(state.sceneLayer==='queue1'||state.sceneLayer==='queue2')&&state.mode==='overview'&&!state.optimizeMode;
    if(state.moundAnalysisMode)root.visible=false;
  }
  const input=document.getElementById('layerParkingCurvesVisible');
  if(input){
    input.checked=!!state.parkingCurvesVisible;
    input.disabled=!Array.isArray(state.parkingCurvesData?.curves)||!state.parkingCurvesData.curves.length;
  }
  syncCadastralBoundaryLayerVisibility();
}
function applyParkingCurvesVisibility(visible){
  state.parkingCurvesVisible=!!visible;
  syncParkingCurvesLayerVisibility();
  try{
    localStorage.setItem('preview219:' + PARKING_CURVES_VISIBILITY_STORAGE_KEY,String(state.parkingCurvesVisible));
  }catch(error){console.warn('Не удалось сохранить видимость парковок:',error);}
}
function renderParkingCurveOverlays(data){
  disposeParkingCurveOverlays();
  state.parkingCurvesData=data&&Array.isArray(data.curves)?data:null;
  const curves=(state.parkingCurvesData?.curves||[]).filter(curve=>
    curve&&Array.isArray(curve.points)&&curve.points.length>=2
  );
  if(!curves.length){
    syncParkingCurvesLayerVisibility();
    return;
  }

  // GPU line primitives are effectively one pixel wide. Build a single
  // world-space ribbon mesh so CAD contours remain visible in wide Overview shots.
  const positions=[];
  const indices=[];
  const parkingHalfWidthMeters=0.25;
  const verticalOffsetMeters=0.20;
  let renderedCurves=0,renderedPoints=0,renderedSegments=0;

  for(const curve of curves){
    const points=curve.points.filter(point=>
      Array.isArray(point)&&point.length>=3&&
      [Number(point[0]),Number(point[1]),Number(point[2])].every(Number.isFinite)
    );
    if(points.length<2)continue;

    let curveSegments=0;
    for(let index=1;index<points.length;index++){
      const a=points[index-1],b=points[index];
      const ax=Number(a[0]),ay=Number(a[1]),az=Number(a[2]);
      const bx=Number(b[0]),by=Number(b[1]),bz=Number(b[2]);
      const dx=bx-ax,dz=bz-az;
      const horizontalLength=Math.hypot(dx,dz);
      if(!Number.isFinite(horizontalLength)||horizontalLength<1e-5)continue;

      const sideX=(-dz/horizontalLength)*parkingHalfWidthMeters;
      const sideZ=(dx/horizontalLength)*parkingHalfWidthMeters;
      const base=positions.length/3;
      positions.push(
        ax+sideX,ay+verticalOffsetMeters,az+sideZ,
        ax-sideX,ay+verticalOffsetMeters,az-sideZ,
        bx+sideX,by+verticalOffsetMeters,bz+sideZ,
        bx-sideX,by+verticalOffsetMeters,bz-sideZ
      );
      indices.push(
        base,base+1,base+2,
        base+2,base+1,base+3
      );
      curveSegments++;
      renderedSegments++;
    }

    if(curve.closed===true&&points.length>=3){
      const first=points[0],last=points[points.length-1];
      const dx=Number(first[0])-Number(last[0]);
      const dz=Number(first[2])-Number(last[2]);
      const horizontalLength=Math.hypot(dx,dz);
      if(horizontalLength>1e-5){
        const sideX=(-dz/horizontalLength)*parkingHalfWidthMeters;
        const sideZ=(dx/horizontalLength)*parkingHalfWidthMeters;
        const base=positions.length/3;
        positions.push(
          Number(last[0])+sideX,Number(last[1])+verticalOffsetMeters,Number(last[2])+sideZ,
          Number(last[0])-sideX,Number(last[1])+verticalOffsetMeters,Number(last[2])-sideZ,
          Number(first[0])+sideX,Number(first[1])+verticalOffsetMeters,Number(first[2])+sideZ,
          Number(first[0])-sideX,Number(first[1])+verticalOffsetMeters,Number(first[2])-sideZ
        );
        indices.push(base,base+1,base+2,base+2,base+1,base+3);
        curveSegments++;
        renderedSegments++;
      }
    }

    if(curveSegments>0){
      renderedCurves++;
      renderedPoints+=points.length;
    }
  }

  if(positions.length<12||indices.length<6){
    syncParkingCurvesLayerVisibility();
    return;
  }

  const root=new THREE.Group();
  root.name='GradeOptimizer_ParkingCurves';
  root.userData.isParkingCurveOverlay=true;
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();

  const material=createCameraAnnotationMaterial(THREE.MeshBasicNodeMaterial,{
    color:0xf2a63b,
    transparent:true,
    opacity:0.98,
    side:THREE.DoubleSide,
    depthTest:true,
    depthWrite:false,
    toneMapped:false
  });
  const mesh=new THREE.Mesh(geometry,material);
  mesh.name='ParkingContours_CAD_Ribbons';
  mesh.frustumCulled=false;
  mesh.renderOrder=1001;
  mesh.userData.curveCount=renderedCurves;
  mesh.userData.pointCount=renderedPoints;
  mesh.userData.segmentCount=renderedSegments;
  mesh.userData.widthMeters=parkingHalfWidthMeters*2;
  root.add(mesh);

  state.parkingCurvesGroup=root;
  scene.add(root);
  syncParkingCurvesLayerVisibility();
  console.info('[Grade Optimizer] CAD parking contours loaded:',{
    curveCount:renderedCurves,
    pointCount:renderedPoints,
    segmentCount:renderedSegments,
    widthMeters:parkingHalfWidthMeters*2,
    visible:root.visible,
    source:state.parkingCurvesData?.source||'unknown'
  });
}

function disposeCadastralBoundaryOverlay(){
  const root=state.cadastralBoundaryGroup;
  if(!root){state.cadastralBoundaryGroup=null;return;}
  root.traverse(object=>{
    if(object.geometry)object.geometry.dispose();
    if(object.material){
      const materials=Array.isArray(object.material)?object.material:[object.material];
      materials.forEach(material=>material.dispose());
    }
  });
  root.parent?.remove(root);
  state.cadastralBoundaryGroup=null;
}
function syncCadastralBoundaryLayerVisibility(){
  const root=state.cadastralBoundaryGroup;
  if(root){
    root.visible=state.cadastralBoundaryVisible&&state.mode==='overview'&&!state.optimizeMode;
  }
  const input=document.getElementById('layerCadastralBoundaryVisible');
  if(input){
    input.checked=!!state.cadastralBoundaryVisible;
    input.disabled=!Array.isArray(state.cadastralBoundaryData?.curves)||!state.cadastralBoundaryData.curves.length;
  }
}
function applyCadastralBoundaryVisibility(visible){
  state.cadastralBoundaryVisible=!!visible;
  syncCadastralBoundaryLayerVisibility();
  try{
    localStorage.setItem('preview219:' + CADASTRAL_BOUNDARY_VISIBILITY_STORAGE_KEY,String(state.cadastralBoundaryVisible));
  }catch(error){console.warn('Не удалось сохранить видимость кадастровой границы:',error);}
}
function renderCadastralBoundaryOverlay(data){
  disposeCadastralBoundaryOverlay();
  state.cadastralBoundaryData=data&&Array.isArray(data.curves)?data:null;
  const curves=(state.cadastralBoundaryData?.curves||[]).filter(curve=>
    curve&&Array.isArray(curve.points)&&curve.points.length>=2
  );
  if(!curves.length){
    syncCadastralBoundaryLayerVisibility();
    return;
  }

  // GPU line primitives are effectively one pixel wide. Build a single
  // world-space ribbon mesh so CAD contours remain visible in wide Overview shots.
  const positions=[];
  const indices=[];
  const cadastralHalfWidthMeters=0.60;
  const verticalOffsetMeters=0.65;
  let renderedCurves=0,renderedPoints=0,renderedSegments=0;

  for(const curve of curves){
    const points=curve.points.filter(point=>
      Array.isArray(point)&&point.length>=3&&
      [Number(point[0]),Number(point[1]),Number(point[2])].every(Number.isFinite)
    );
    if(points.length<2)continue;

    let curveSegments=0;
    for(let index=1;index<points.length;index++){
      const a=points[index-1],b=points[index];
      const ax=Number(a[0]),ay=Number(a[1]),az=Number(a[2]);
      const bx=Number(b[0]),by=Number(b[1]),bz=Number(b[2]);
      const dx=bx-ax,dz=bz-az;
      const horizontalLength=Math.hypot(dx,dz);
      if(!Number.isFinite(horizontalLength)||horizontalLength<1e-5)continue;

      const sideX=(-dz/horizontalLength)*cadastralHalfWidthMeters;
      const sideZ=(dx/horizontalLength)*cadastralHalfWidthMeters;
      const base=positions.length/3;
      positions.push(
        ax+sideX,ay+verticalOffsetMeters,az+sideZ,
        ax-sideX,ay+verticalOffsetMeters,az-sideZ,
        bx+sideX,by+verticalOffsetMeters,bz+sideZ,
        bx-sideX,by+verticalOffsetMeters,bz-sideZ
      );
      indices.push(
        base,base+1,base+2,
        base+2,base+1,base+3
      );
      curveSegments++;
      renderedSegments++;
    }

    if(curve.closed===true&&points.length>=3){
      const first=points[0],last=points[points.length-1];
      const dx=Number(first[0])-Number(last[0]);
      const dz=Number(first[2])-Number(last[2]);
      const horizontalLength=Math.hypot(dx,dz);
      if(horizontalLength>1e-5){
        const sideX=(-dz/horizontalLength)*cadastralHalfWidthMeters;
        const sideZ=(dx/horizontalLength)*cadastralHalfWidthMeters;
        const base=positions.length/3;
        positions.push(
          Number(last[0])+sideX,Number(last[1])+verticalOffsetMeters,Number(last[2])+sideZ,
          Number(last[0])-sideX,Number(last[1])+verticalOffsetMeters,Number(last[2])-sideZ,
          Number(first[0])+sideX,Number(first[1])+verticalOffsetMeters,Number(first[2])+sideZ,
          Number(first[0])-sideX,Number(first[1])+verticalOffsetMeters,Number(first[2])-sideZ
        );
        indices.push(base,base+1,base+2,base+2,base+1,base+3);
        curveSegments++;
        renderedSegments++;
      }
    }

    if(curveSegments>0){
      renderedCurves++;
      renderedPoints+=points.length;
    }
  }

  if(positions.length<12||indices.length<6){
    syncCadastralBoundaryLayerVisibility();
    return;
  }

  const root=new THREE.Group();
  root.name='GradeOptimizer_CadastralBoundary';
  root.userData.isCadastralBoundaryOverlay=true;
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geometry.setIndex(indices);
  geometry.computeBoundingSphere();

  const material=new THREE.MeshBasicNodeMaterial({
    color:0xff0000,
    transparent:false,
    opacity:1,
    side:THREE.DoubleSide,
    depthTest:true,
    depthWrite:false,
    fog:false,
    toneMapped:false
  });
  material.mrtNode=CAMERA_ANNOTATION_MRT;
  material.needsUpdate=true;
  const mesh=new THREE.Mesh(geometry,material);
  mesh.name='CadastralBoundary_CAD_Ribbon';
  mesh.frustumCulled=false;
  mesh.renderOrder=1001;
  mesh.userData.curveCount=renderedCurves;
  mesh.userData.pointCount=renderedPoints;
  mesh.userData.segmentCount=renderedSegments;
  mesh.userData.widthMeters=cadastralHalfWidthMeters*2;
  root.add(mesh);

  state.cadastralBoundaryGroup=root;
  scene.add(root);
  syncCadastralBoundaryLayerVisibility();
  console.info('[Grade Optimizer] CAD cadastral boundary loaded:',{
    curveCount:renderedCurves,
    pointCount:renderedPoints,
    segmentCount:renderedSegments,
    widthMeters:cadastralHalfWidthMeters*2,
    visible:root.visible,
    source:state.cadastralBoundaryData?.source||'unknown'
  });
}


function slopeCurveDisplayName(curve){
  const raw=String(curve?.displayName||curve?.name||curve?.id||'Slope').trim();
  const display=raw.replace(/^S2_/i,'').trim();
  return display||raw||'Slope';
}

function renderSlopeAnalysisOverlays(data){
  disposeSlopeAnalysisOverlays();
  state.slopeAnalysisData=data&&Array.isArray(data.curves)?data:null;
  const validCurves=(state.slopeAnalysisData?.curves||[]).filter(curve=>
    curve&&Array.isArray(curve.sections)&&curve.sections.length
  ).map(curve=>({...curve,name:slopeCurveDisplayName(curve)}));
  if(!validCurves.length){
    applySlopeAnalysisLayerVisibility();
    return;
  }

  const root=new THREE.Group();
  root.name='GradeOptimizer_SlopeAnalysis';
  root.userData.isSlopeAnalysisOverlay=true;
  const createQueueLayerGroups=queue=>{
    const group=new THREE.Group();
    group.name=queue==='shared'?'SlopeAnalysis_Shared':'SlopeAnalysis_Queue_'+(queue==='queue2'?'2':'1');
    const angles=new THREE.Group();angles.name='SlopeAnalysis_'+queue+'_Angles';
    const difficulty=new THREE.Group();difficulty.name='SlopeAnalysis_'+queue+'_Difficulty';
    const names=new THREE.Group();names.name='SlopeAnalysis_'+queue+'_Names';
    group.add(angles,difficulty,names);
    return {group,angles,difficulty,names};
  };
  const queue1Groups=createQueueLayerGroups('queue1');
  const queue2Groups=createQueueLayerGroups('queue2');
  const sharedGroups=createQueueLayerGroups('shared');
  root.add(queue1Groups.group,queue2Groups.group,sharedGroups.group);

  for(const curve of validCurves){
    const rawQueue=String(curve.queue||'queue1').trim().toLowerCase();
    const queue=['queue1','queue2','shared'].includes(rawQueue)?rawQueue:'queue1';
    const targetGroups=queue==='queue2'?queue2Groups:(queue==='shared'?sharedGroups:queue1Groups);
    const sections=curve.sections.filter(section=>
      section&&Array.isArray(section.points)&&section.points.length>=2
    );
    const curvePositions=[];
    const routeDifficulty=String(curve.routeDifficulty||curve.dominantDifficulty||'black').toLowerCase();
    const routeColor=new THREE.Color(SLOPE_ANALYSIS_PALETTE[routeDifficulty]??SLOPE_ANALYSIS_PALETTE.black);
    for(const section of sections){
      const difficulty=String(section.difficulty||curve.routeDifficulty||'black').toLowerCase();
      const points=section.points;
      for(const point of points){
        if(!Array.isArray(point)||point.length<3)continue;
        // Small positive lift keeps the centerline clear of the terrain while depth testing stays enabled.
        curvePositions.push(Number(point[0]),Number(point[1])+0.45,Number(point[2]));

      }

      // Angle labels are placed only at the midpoint of complete 20 m sections.
      // The final short remainder stays colour-coded but does not create an irregular label gap.
      const sectionLength=Number(section.endMeters)-Number(section.startMeters);
      const isFullInterval=Math.abs(sectionLength-SLOPE_ANALYSIS_INTERVAL_METERS)<=1e-5;
      const isShortCurve=Number(curve.totalLengthMeters)<SLOPE_ANALYSIS_INTERVAL_METERS;
      const labelPosition=section.labelPosition;
      if((isFullInterval||isShortCurve)&&Array.isArray(labelPosition)&&labelPosition.length>=3&&Number.isFinite(Number(section.angleDegrees))){
        const x=Number(labelPosition[0]);
        const y=Number(labelPosition[1])+1.15;
        const z=Number(labelPosition[2]);
        if([x,y,z].every(Number.isFinite)){
          slopeAnalysisAngleLabelRecords.push({x,y,z,text:Number(section.angleDegrees).toFixed(1)+'°',difficulty,queue,terrainClearance:true});
        }
      }
    }

    // The exported NURBS samples are centimetres apart. A 0.5 m world-space
    // resample keeps the route silhouette while avoiding hundreds of thousands
    // of unnecessary screen-space Line2 segments in every ride frame.
    const linePositions=resampleSlopeAnalysisLinePositions(
      curvePositions,SLOPE_ANALYSIS_LINE_SAMPLE_SPACING_METERS
    );

    // One saturated, clean centerline stroke. Keep depth testing so the terrain occludes it.
    if(linePositions.length>=6){
      const routeColorHex=SLOPE_ANALYSIS_PALETTE[routeDifficulty]??SLOPE_ANALYSIS_PALETTE.black;
      const geometry=new LineGeometry();
      geometry.setPositions(linePositions);
      const material=new THREE.Line2NodeMaterial({
        color:routeColorHex,
        vertexColors:false,
        linewidth:SLOPE_ANALYSIS_LINE_WIDTH_PX,
        worldUnits:false,
        transparent:false,
        alphaToCoverage:false,
        depthTest:true,
        depthWrite:false,
        // These piste overlays are graphic annotations: scene lighting and
        // atmospheric fog must never wash out their classification colors.
        lights:false,
        fog:false,
        toneMapped:false
      });
      material.mrtNode=CAMERA_ANNOTATION_MRT;
      material.needsUpdate=true;
      state.slopeAnalysisLineMaterials.push(material);
      const lines=new Line2(geometry,material);
      lines.computeLineDistances();
      lines.name='SlopeAnalysis_ColoredCenterline_'+String(curve.id||curve.name||'slope');
      lines.userData.slopeAnalysisOriginalPointCount=curvePositions.length/3;
      lines.userData.slopeAnalysisRenderedPointCount=linePositions.length/3;
      lines.userData.slopeAnalysisSampleSpacingMeters=SLOPE_ANALYSIS_LINE_SAMPLE_SPACING_METERS;
      lines.userData.slopeAnalysisStrokeWidthPx=SLOPE_ANALYSIS_LINE_WIDTH_PX;
      lines.userData.slopeAnalysisDifficulty=routeDifficulty;
      lines.userData.slopeAnalysisDepthTest=true;
      lines.frustumCulled=false;
      lines.renderOrder=999;
      targetGroups.difficulty.add(lines);
    }

    const namePosition=curve.namePosition;
    if(Array.isArray(namePosition)&&namePosition.length>=3){
      const nameText=String(curve.name||curve.id||'Slope')+'\n'+
        Math.round(Math.max(0,Number(curve.totalLengthMeters)||0))+' m';
      const label=createSlopeAnalysisLabel(
        nameText,
        curve.routeDifficulty||curve.dominantDifficulty||'black',
        'name'
      );
      label.position.set(
        Number(namePosition[0]),
        Number(namePosition[1])+3.0,
        Number(namePosition[2])
      );
      targetGroups.names.add(label);
    }
  }

  state.slopeAnalysisGroup=root;
  slopeAnalysisAngleLabelIndex=buildSlopeAngleSpatialIndex(
    slopeAnalysisAngleLabelRecords,SLOPE_ANGLE_LABEL_CELL_METERS
  );
  slopeAngleMeshLabelSystem.attach(root);
  slopeAngleMeshLabelSystem.setRecords(slopeAnalysisAngleLabelRecords);
  scene.add(root);
  applySlopeAnalysisLayerVisibility();
  updateSlopeAnalysisAngleLabelVisibility(true);
}

const slopeAnalysisCameraPosition=new THREE.Vector3();
const slopeAnalysisCameraQuaternion=new THREE.Quaternion();
const slopeAnalysisProjectionViewMatrix=new THREE.Matrix4();
const slopeAnalysisLabelFrustum=new THREE.Frustum();
const slopeAnalysisLabelSphere=new THREE.Sphere(new THREE.Vector3(),3);
const SLOPE_ANGLE_LABEL_ENTER_FRUSTUM_RADIUS_METERS=2.5;
const SLOPE_ANGLE_LABEL_KEEP_FRUSTUM_RADIUS_METERS=12;
const SLOPE_NAME_LABEL_KEEP_FRUSTUM_RADIUS_METERS=16;
const slopeAnalysisNameLabelWorldPosition=new THREE.Vector3();
function slopeAnalysisLabelIntersectsCamera(record,radius){
  slopeAnalysisLabelSphere.center.set(record.x,record.y,record.z);
  slopeAnalysisLabelSphere.radius=radius;
  return slopeAnalysisLabelFrustum.intersectsSphere(slopeAnalysisLabelSphere);
}
const slopeAnalysisQueueSurfaceLookupCache=new Map();
const slopeAnalysisQueueSurfaceLookupPromises=new Map();
let slopeAnalysisLabelOcclusionLookupWarmupPromise=null;
let slopeAnalysisLabelOcclusionLookupRetryAfter=0;

function slopeAnalysisSurfaceWorldSignature(root){
  if(!root)return '';
  root.updateWorldMatrix(true,false);
  return (root.matrixWorld?.elements||[]).map(value=>Number(value).toFixed(5)).join(',');
}
function getVisibleSlopeAnalysisSurfaceAssets(){
  const byRoot=new Map();
  const add=asset=>{
    if(asset?.root?.visible&&asset.meta?.templateOnly!==true)byRoot.set(asset.root,asset);
  };
  add(getOptimizerStageOneAsset());
  for(const asset of state.importedAssets||[]){
    const phase=String(asset?.meta?.phase||asset?.root?.userData?.resortAsset?.phase||'')
      .trim().toLowerCase().replace(/[\s-]+/g,'_');
    if(phase==='stage_1'||phase==='stage_2')add(asset);
  }
  return [...byRoot.values()];
}
function getCurrentSlopeAnalysisSurfaceLookup(root){
  if(!root)return null;
  const signature=slopeAnalysisSurfaceWorldSignature(root);
  if(root===slopeOptimizerStageOneSurfaceLookupRoot&&
     slopeOptimizerStageOneSurfaceLookup&&
     signature===slopeOptimizerStageOneSurfaceLookupSignature){
    return slopeOptimizerStageOneSurfaceLookup;
  }
  const cached=slopeAnalysisQueueSurfaceLookupCache.get(root);
  return cached?.signature===signature?cached.lookup:null;
}
async function buildGenericSlopeAnalysisHeightLookup(root){
  if(!root)return null;
  const heightLookup=await buildTerrainHeightLookup(THREE,root,{
    cellSize:4,yieldEveryVertices:6000,yieldEveryTriangles:3000
  });
  if(!heightLookup?.triangleCount)return null;
  return {
    byKind:{},
    genericHeightLookup:heightLookup,
    stats:{triangleCount:heightLookup.triangleCount,meshCount:heightLookup.meshCount,fallback:'generic-height-field'}
  };
}
function ensureSlopeAnalysisAssetSurfaceLookup(asset){
  const root=asset?.root;
  if(!root)return Promise.resolve(null);
  const stageOneAsset=getOptimizerStageOneAsset();
  if(root===stageOneAsset?.root){
    return ensureSlopeOptimizerStageOneSurfaceLookup().then(async lookup=>{
      if(lookup?.stats?.triangleCount)return lookup;
      const genericLookup=await buildGenericSlopeAnalysisHeightLookup(root);
      if(genericLookup){
        slopeAnalysisQueueSurfaceLookupCache.set(root,{
          signature:slopeAnalysisSurfaceWorldSignature(root),
          lookup:genericLookup
        });
      }
      return genericLookup;
    });
  }
  const signature=slopeAnalysisSurfaceWorldSignature(root);
  const cached=slopeAnalysisQueueSurfaceLookupCache.get(root);
  if(cached?.signature===signature)return Promise.resolve(cached.lookup);
  const pending=slopeAnalysisQueueSurfaceLookupPromises.get(root);
  if(pending?.signature===signature)return pending.promise;
  const promise=buildStageOneSlopeSurfaceLookup(THREE,root,{
    cellSize:3.0,yieldEveryTriangles:4000
  }).then(async lookup=>{
    if(asset.root!==root||!state.importedAssets.includes(asset))return null;
    if(!lookup?.stats?.triangleCount){
      const genericLookup=await buildGenericSlopeAnalysisHeightLookup(root);
      if(genericLookup)lookup=genericLookup;
    }
    if(!lookup)return null;
    slopeAnalysisQueueSurfaceLookupCache.set(root,{
      signature:slopeAnalysisSurfaceWorldSignature(root),
      lookup
    });
    console.info('[Grade Optimizer] Queue surface index ready for slope-label occlusion:',{
      asset:asset.name||asset.id||root.name||'unnamed',
      phase:asset.meta?.phase||'unknown',
      ...lookup?.stats
    });
    return lookup;
  }).catch(error=>{
    console.warn('[Grade Optimizer] Queue surface index for slope-label occlusion failed:',error);
    return null;
  }).finally(()=>{
    const current=slopeAnalysisQueueSurfaceLookupPromises.get(root);
    if(current?.promise===promise)slopeAnalysisQueueSurfaceLookupPromises.delete(root);
  });
  slopeAnalysisQueueSurfaceLookupPromises.set(root,{signature,promise});
  return promise;
}
function getSlopeAnalysisAngleOcclusionState(){
  const samplers=[];
  const pendingAssets=[];
  const visibleSurfaceAssets=getVisibleSlopeAnalysisSurfaceAssets();
  for(const asset of visibleSurfaceAssets){
    const lookup=getCurrentSlopeAnalysisSurfaceLookup(asset.root);
    if(!lookup){
      pendingAssets.push(asset);
      continue;
    }
    const surfaces=lookup.byKind||{};
    for(const kind of ['slopes','angled']){
      const surface=surfaces[kind];
      if(surface?.cells)samplers.push((x,z)=>sampleStageOneSurfaceHeight(surface,x,z));
    }
    if(lookup.genericHeightLookup?.cells){
      samplers.push((x,z)=>sampleTerrainHeight(lookup.genericHeightLookup,x,z));
    }
  }

  const terrainRoot=state.terrain||state.baseTerrain;
  let pendingTerrainRoot=null;
  if(terrainRoot?.visible){
    if(state.safetyFenceTerrainLookup&&state.safetyFenceTerrainLookupRoot===terrainRoot){
      const terrainLookup=state.safetyFenceTerrainLookup;
      samplers.push((x,z)=>sampleTerrainHeight(terrainLookup,x,z));
    }else{
      pendingTerrainRoot=terrainRoot;
    }
  }
  if(pendingAssets.length||pendingTerrainRoot){
    return {sampleHeightAt:null,pending:true,pendingAssets,pendingTerrainRoot};
  }
  if(!samplers.length)return {sampleHeightAt:null,pending:false,pendingAssets:[],pendingTerrainRoot:null};
  return {
    sampleHeightAt:(x,z)=>{
      let highest=null;
      for(const sample of samplers){
        const height=sample(x,z);
        if(Number.isFinite(height)&&(highest===null||height>highest))highest=height;
      }
      return highest;
    },
    pending:false,pendingAssets:[],pendingTerrainRoot:null
  };
}
function ensureSlopeAnalysisAngleOcclusionLookups(occlusionState){
  if(slopeAnalysisLabelOcclusionLookupWarmupPromise)return;
  const now=performance.now();
  if(now<slopeAnalysisLabelOcclusionLookupRetryAfter)return;
  const tasks=[];
  for(const asset of occlusionState?.pendingAssets||[]){
    tasks.push(ensureSlopeAnalysisAssetSurfaceLookup(asset));
  }
  if(occlusionState?.pendingTerrainRoot){
    tasks.push(ensureTerrainHeightLookup(occlusionState.pendingTerrainRoot));
  }
  if(!tasks.length)return;
  slopeAnalysisLabelOcclusionLookupRetryAfter=now+10000;
  const warmupPromise=Promise.allSettled(tasks).finally(()=>{
    if(slopeAnalysisLabelOcclusionLookupWarmupPromise===warmupPromise){
      slopeAnalysisLabelOcclusionLookupWarmupPromise=null;
    }
    slopeAnalysisLabelOcclusionLastUpdatedAt=0;
    updateSlopeAnalysisAngleLabelVisibility(true);
  });
  slopeAnalysisLabelOcclusionLookupWarmupPromise=warmupPromise;
}

function updateSlopeAnalysisAngleLabelVisibility(force=false){
  const root=state.slopeAnalysisGroup;
  if(!root)return;
  const shouldUpdate=state.mode==='overview'&&!state.optimizeMode;
  if(!shouldUpdate){
    if(!slopeAnalysisAngleLabelsHiddenForRideMode){
      slopeAnalysisActiveAngleLabels.clear();
      slopeAngleMeshLabelSystem.setVisible(false);
      slopeAngleMeshLabelSystem.clear();
      slopeAnalysisAngleLabelsHiddenForRideMode=true;
    }
    return;
  }
  if(slopeAnalysisAngleLabelsHiddenForRideMode){
    slopeAnalysisAngleLabelsHiddenForRideMode=false;
    slopeAnalysisAngleLabelViewCache.updatedAt=0;
  }
  const activeQueues=new Set();
  if(state.sceneLayer==='queue1'&&state.slopeAnalysisQueues.queue1!==false){
    activeQueues.add('queue1');
    activeQueues.add('shared');
  }else if(state.sceneLayer==='queue2'&&state.slopeAnalysisQueues.queue2===true){
    activeQueues.add('queue2');
    activeQueues.add('shared');
  }
  const angleGroups=[...activeQueues].map(queue=>root.getObjectByName('SlopeAnalysis_'+queue+'_Angles')).filter(Boolean);
  const namesGroups=[...activeQueues].map(queue=>root.getObjectByName('SlopeAnalysis_'+queue+'_Names')).filter(Boolean);
  const maxDistance=Math.max(0,Math.min(1500,Number(state.slopeAnalysisAngleMaxDistanceMeters)||0));
  const anglesEnabled=angleGroups.length>0&&state.mode==='overview'&&
    !state.moundAnalysisMode&&state.slopeAnalysisLayers.angles!==false&&maxDistance>0&&!state.optimizeMode;
  const namesEnabled=namesGroups.some(group=>group.visible)&&state.mode==='overview'&&
    state.slopeAnalysisLayers.names!==false&&!state.optimizeMode;
  const configKey=[anglesEnabled?1:0,namesEnabled?1:0,maxDistance].join('|');

  camera.updateWorldMatrix(true,false);
  camera.getWorldPosition(slopeAnalysisCameraPosition);
  camera.getWorldQuaternion(slopeAnalysisCameraQuaternion);
  const cameraX=slopeAnalysisCameraPosition.x,cameraY=slopeAnalysisCameraPosition.y,cameraZ=slopeAnalysisCameraPosition.z;
  const dx=cameraX-slopeAnalysisAngleLabelViewCache.x,dy=cameraY-slopeAnalysisAngleLabelViewCache.y,dz=cameraZ-slopeAnalysisAngleLabelViewCache.z;
  const movedSquared=dx*dx+dy*dy+dz*dz,now=performance.now();
  const rotationChanged=!slopeAnalysisAngleLabelViewCache.quaternion||
    slopeAnalysisCameraQuaternion.angleTo(slopeAnalysisAngleLabelViewCache.quaternion)>0.012;
  const occlusionCameraDx=cameraX-slopeAnalysisLabelOcclusionCameraPosition.x;
  const occlusionCameraDy=cameraY-slopeAnalysisLabelOcclusionCameraPosition.y;
  const occlusionCameraDz=cameraZ-slopeAnalysisLabelOcclusionCameraPosition.z;
  const occlusionCameraMovedSquared=occlusionCameraDx*occlusionCameraDx+
    occlusionCameraDy*occlusionCameraDy+occlusionCameraDz*occlusionCameraDz;
  // The mesh matrices do not need periodic uploads while the camera is static.
  // Keep the 160 ms timer only for the remaining sparse CSS route-name labels.
  const nameOcclusionRefreshDue=namesEnabled&&
    now-slopeAnalysisLabelOcclusionLastUpdatedAt>=SLOPE_ANALYSIS_LABEL_OCCLUSION_INTERVAL_MS&&
    occlusionCameraMovedSquared>=0.25;
  if(!force&&!slopeAnalysisLabelOcclusionNeedsRefresh&&!rotationChanged&&
    configKey===slopeAnalysisAngleLabelViewCache.key&&movedSquared<2.25&&!nameOcclusionRefreshDue)return;

  slopeAnalysisProjectionViewMatrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
  slopeAnalysisLabelFrustum.setFromProjectionMatrix(slopeAnalysisProjectionViewMatrix);
  slopeAnalysisAngleLabelViewCache={
    x:cameraX,y:cameraY,z:cameraZ,updatedAt:now,key:configKey,
    quaternion:slopeAnalysisCameraQuaternion.clone()
  };

  // Angle meshes now use the GPU depth buffer. The CPU height sampler remains
  // only for the small number of route-name CSS labels.
  const occlusionDue=namesEnabled&&(force||slopeAnalysisLabelOcclusionNeedsRefresh||nameOcclusionRefreshDue);
  if(occlusionDue)slopeAnalysisLabelOcclusionNeedsRefresh=false;
  else if(!namesEnabled)slopeAnalysisLabelOcclusionNeedsRefresh=false;
  const occlusionState=occlusionDue?getSlopeAnalysisAngleOcclusionState():null;
  if(occlusionState?.pending)ensureSlopeAnalysisAngleOcclusionLookups(occlusionState);
  const sampleOcclusionHeight=occlusionState?.sampleHeightAt||null;
  let occlusionChecked=0,occlusionCount=0;
  const updateNameTerrainOcclusion=(element,position)=>{
    if(!occlusionDue||!element)return;
    const occluded=sampleOcclusionHeight
      ?isSlopeLabelTerrainOccluded(
        {x:cameraX,y:cameraY,z:cameraZ},
        position,
        sampleOcclusionHeight,
        SLOPE_ANALYSIS_LABEL_OCCLUSION_OPTIONS
      )
      :!!occlusionState?.pending;
    const visibility=occluded?'hidden':'visible';
    if(element.style.visibility!==visibility)element.style.visibility=visibility;
    occlusionChecked++;
    if(occluded)occlusionCount++;
  };

  if(!anglesEnabled){
    slopeAnalysisActiveAngleLabels.clear();
    slopeAngleMeshLabelSystem.setVisible(false);
    slopeAngleMeshLabelSystem.clear();
  }else{
    slopeAngleMeshLabelSystem.setVisible(true);
    const maxDistanceSquared=maxDistance*maxDistance;
    const keepDistance=maxDistance*1.06,keepDistanceSquared=keepDistance*keepDistance;
    for(const record of [...slopeAnalysisActiveAngleLabels]){
      const x=record.x-cameraX,y=record.y-cameraY,z=record.z-cameraZ;
      const distanceSquared=x*x+y*y+z*z;
      const frustumRadius=slopeAngleMeshLabelSystem.getWorldRadius(
        record,camera,slopeAnalysisCameraPosition,maxDistance,view.clientHeight,4
      );
      if(!activeQueues.has(record.queue||'queue1')||distanceSquared>keepDistanceSquared||
        !slopeAnalysisLabelIntersectsCamera(record,frustumRadius)){
        slopeAnalysisActiveAngleLabels.delete(record);
      }
    }
    forEachSlopeAngleSpatialCandidate(slopeAnalysisAngleLabelIndex,cameraX,cameraZ,maxDistance,record=>{
      if(slopeAnalysisActiveAngleLabels.has(record)||!activeQueues.has(record.queue||'queue1'))return;
      const x=record.x-cameraX,y=record.y-cameraY,z=record.z-cameraZ;
      const distanceSquared=x*x+y*y+z*z;
      if(distanceSquared>maxDistanceSquared)return;
      const frustumRadius=slopeAngleMeshLabelSystem.getWorldRadius(
        record,camera,slopeAnalysisCameraPosition,maxDistance,view.clientHeight,1.5
      );
      if(!slopeAnalysisLabelIntersectsCamera(record,frustumRadius))return;
      slopeAnalysisActiveAngleLabels.add(record);
    });

    slopeAngleMeshLabelSystem.update(
      [...slopeAnalysisActiveAngleLabels],
      camera,
      slopeAnalysisCameraPosition,
      slopeAnalysisCameraQuaternion,
      maxDistance,
      view.clientHeight
    );
  }

  // Route names remain CSS2D because they are sparse and include multiline
  // metadata. Angle labels no longer enter this DOM renderer or CPU occlusion.
  if(namesEnabled&&occlusionDue){
    for(const namesGroup of namesGroups){
      namesGroup.updateWorldMatrix(true,true);
      for(const label of namesGroup.children){
        if(!label.isCSS2DObject||!label.element||!label.visible||label.element.style.display==='none')continue;
        slopeAnalysisNameLabelWorldPosition.setFromMatrixPosition(label.matrixWorld);
        if(!slopeAnalysisLabelIntersectsCamera(
          slopeAnalysisNameLabelWorldPosition,SLOPE_NAME_LABEL_KEEP_FRUSTUM_RADIUS_METERS
        ))continue;
        updateNameTerrainOcclusion(label.element,slopeAnalysisNameLabelWorldPosition);
      }
    }
  }

  if(occlusionDue){
    slopeAnalysisLabelOcclusionLastUpdatedAt=now;
    slopeAnalysisLabelOcclusionCameraPosition={x:cameraX,y:cameraY,z:cameraZ};
    slopeAnalysisLabelOcclusionDiagnostics={
      checked:occlusionChecked,occluded:occlusionCount,
      lookupAvailable:!!sampleOcclusionHeight,updatedAt:now
    };
  }
}
function updateOptimizerAngleMeshLabels(){
  const enabled=state.mode==='overview'&&state.optimizeMode&&!!state.labelsGroup?.visible&&
    Number(state.labelOpacity)>0&&optimizerAngleLabelRecords.length>0;
  optimizerAngleMeshLabelSystem.setVisible(enabled);
  if(!enabled||!optimizerAngleMeshLabelSystem.ready)return;
  optimizerAngleMeshLabelSystem.setOpacity(state.labelOpacity);
  camera.updateWorldMatrix(true,false);
  camera.getWorldQuaternion(optimizerAngleMeshLabelQuaternion);
  if(optimizerAngleMeshLabelHasQuaternion&&
    optimizerAngleMeshLabelQuaternion.angleTo(optimizerAngleMeshLabelSystem._lastCameraQuaternion||optimizerAngleMeshLabelQuaternion)<0.002)return;
  camera.getWorldPosition(optimizerAngleMeshLabelCameraPosition);
  optimizerAngleMeshLabelSystem.update(
    optimizerAngleLabelRecords,
    camera,
    optimizerAngleMeshLabelCameraPosition,
    optimizerAngleMeshLabelQuaternion,
    Infinity,
    view.clientHeight
  );
  optimizerAngleMeshLabelSystem._lastCameraQuaternion=
    optimizerAngleMeshLabelSystem._lastCameraQuaternion||new THREE.Quaternion();
  optimizerAngleMeshLabelSystem._lastCameraQuaternion.copy(optimizerAngleMeshLabelQuaternion);
  optimizerAngleMeshLabelHasQuaternion=true;
}

function syncSlopeLayersPanelPosition(){
  const panel=document.getElementById('slopeLayersPanel');
  const toolbar=document.getElementById('sceneBar');
  const viewElement=document.getElementById('view');
  const toggle=document.getElementById('slopeLayersToggle');
  if(!panel||panel.hidden||!toolbar||!viewElement)return;
  const viewRect=viewElement.getBoundingClientRect();
  const toolbarRect=toolbar.getBoundingClientRect();
  const toggleRect=toggle?.getBoundingClientRect();
  if(viewRect.width<2||viewRect.height<2)return;
  const panelWidth=Math.min(300,Math.max(0,viewRect.width-24));
  const preferredLeft=toggleRect?toggleRect.left-viewRect.left:12;
  const maximumLeft=Math.max(12,viewRect.width-panelWidth-12);
  const left=Math.max(12,Math.min(preferredLeft,maximumLeft));
  const top=Math.max(12,toolbarRect.bottom-viewRect.top+10);
  panel.style.left=Math.round(left)+'px';
  panel.style.top=Math.round(top)+'px';
  panel.style.maxHeight=Math.max(120,Math.round(viewRect.height-top-12))+'px';
  panel.style.overflowY='auto';
}

function setSlopeLayersPanelOpen(open){
  const panel=document.getElementById('slopeLayersPanel');
  const toggle=document.getElementById('slopeLayersToggle');
  if(!panel||!toggle)return;
  const visible=!!open;
  panel.hidden=!visible;
  appRoot.classList.toggle('slope-layers-open',visible);
  syncSlopeAnalysisLabelRendererVisibility();
  toggle.classList.toggle('active',visible);
  toggle.setAttribute('aria-expanded',String(visible));
  if(visible){
    syncSlopeLayersPanelPosition();
    applySlopeAnalysisLayerVisibility();
  }
}

const slopeLayersToolbar=document.getElementById('sceneBar');
const slopeLayersTimePanel=document.getElementById('dayCycle');
const slopeLayersPositionObserver=typeof ResizeObserver==='undefined'
  ?null:new ResizeObserver(syncSlopeLayersPanelPosition);
if(slopeLayersPositionObserver){
  if(slopeLayersToolbar)slopeLayersPositionObserver.observe(slopeLayersToolbar);
  if(slopeLayersTimePanel)slopeLayersPositionObserver.observe(slopeLayersTimePanel);
}
window.addEventListener('resize',syncSlopeLayersPanelPosition,{passive:true});

function bindSlopeAnalysisLayerControls(){
  const toggle=document.getElementById('slopeLayersToggle');
  const panel=document.getElementById('slopeLayersPanel');
  const distanceControl=document.getElementById('slopeLayerAngleDistance');
  if(distanceControl){distanceControl.min='0';distanceControl.max='1500';distanceControl.step='10';}
  toggle?.addEventListener('click',()=>setSlopeLayersPanelOpen(
    !appRoot.classList.contains('slope-layers-open')
  ));
  document.getElementById('slopeLayersClose')?.addEventListener('click',()=>setSlopeLayersPanelOpen(false));
  if(panel&&!panel.dataset.slopeControlsBound){
    panel.dataset.slopeControlsBound='true';
    panel.addEventListener('change',event=>{
      const target=event.target;
      if(target?.id==='layerSkiLiftsVisible'&&target.type==='checkbox'){
        state.skiLiftsLayerVisible=!!target.checked;
        try{localStorage.setItem('preview219:' + SKI_LIFTS_VISIBILITY_STORAGE_KEY,String(state.skiLiftsLayerVisible));}
        catch(error){console.warn('Не удалось сохранить видимость подъёмников:',error);}
        syncSkiLiftLayerVisibility();
        return;
      }
      if(target?.id==='layerParkingCurvesVisible'&&target.type==='checkbox'){
        applyParkingCurvesVisibility(!!target.checked);
        return;
      }
      if(target?.id==='layerCadastralBoundaryVisible'&&target.type==='checkbox'){
        applyCadastralBoundaryVisibility(!!target.checked);
        return;
      }
      const match=/^slopeLayer_(angles|difficulty|names)$/.exec(target?.id||'');
      if(!match||target.type!=='checkbox')return;
      state.slopeAnalysisLayers[match[1]]=!!target.checked;
      persistSlopeAnalysisLayerSettings();
      applySlopeAnalysisLayerVisibility();
    });
    panel.addEventListener('input',event=>{
      const target=event.target;
      if(target?.id==='slopeLayerAngleDistance'&&target.type==='range'){
        target.min='0';
        target.max='1500';
        target.step='10';
        state.slopeAnalysisAngleMaxDistanceMeters=clampSlopeDistance(target.value,790);
        target.value=String(state.slopeAnalysisAngleMaxDistanceMeters);
        const value=document.getElementById('slopeLayerAngleDistanceValue');
        if(value)value.textContent=Math.round(state.slopeAnalysisAngleMaxDistanceMeters)+' м';
        persistSlopeAnalysisLayerSettings();
        updateSlopeAnalysisAngleLabelVisibility();
        return;
      }
      const match=/^slopeLayerOpacity_(angles|difficulty|names)$/.exec(target?.id||'');
      if(!match||target.type!=='range')return;
      const key=match[1];
      state.slopeAnalysisOpacity[key]=Math.max(0,Math.min(1,Number(target.value)/100));
      const value=document.getElementById('slopeLayerOpacityValue_'+key);
      if(value)value.textContent=Math.round(state.slopeAnalysisOpacity[key]*100)+'%';
      persistSlopeAnalysisLayerSettings();
      applySlopeAnalysisLayerVisibility();
    });
  }
  const queueEditor=document.getElementById('sceneLookPanel-layers');
  if(queueEditor&&!queueEditor.dataset.queueControlsBound){
    queueEditor.dataset.queueControlsBound='true';
    queueEditor.addEventListener('change',event=>{
      const target=event.target;
      if(target?.id==='layerQueue1Visible'){
        state.slopeAnalysisQueues.queue1=!!target.checked;
      }else if(target?.id==='layerQueue2Visible'){
        state.slopeAnalysisQueues.queue2=!!target.checked;
      }else{
        const match=/^layerQueue1_(angles|difficulty|names)$/.exec(target?.id||'');
        if(!match||target.type!=='checkbox')return;
        state.slopeAnalysisLayers[match[1]]=!!target.checked;
      }
      persistSlopeAnalysisLayerSettings();
      applySlopeAnalysisLayerVisibility();
    });
  }
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&appRoot.classList.contains('slope-layers-open'))setSlopeLayersPanelOpen(false);
  });
  applySlopeAnalysisLayerVisibility();
}

const camera = new THREE.PerspectiveCamera(55, view.clientWidth/view.clientHeight, 0.5, 20000);
const controls = new OrbitControls(camera, renderer.domElement);
const projectAnnotationSystem=createProjectAnnotationSystem({
  THREE,scene,camera,controls,renderer,view,
  getAssets:()=>state.importedAssets,
  getLifts:()=>state.skiLiftsData,
  getClientSlug:()=>currentClientSlug,
  getMode:()=>state.mode,
  isOptimizationOpen:()=>state.optimizeMode,
  isAnalysisMode:()=>state.moundAnalysisMode,
  getActiveQueue:()=>state.sceneLayer,
  setActiveQueue:queue=>setGlobalSceneLayer(queue,{preserveEditor:true}),
  getOriginalTerrainRoot:()=>state.baseTerrain?.isObject3D?state.baseTerrain:state.terrain,
  getEarthworkContext:async()=>{
    const originalRoot=state.baseTerrain?.isObject3D?state.baseTerrain:state.terrain;
    if(!originalRoot?.isObject3D)throw new Error('Original Terrain ещё не загружен.');
    const originalLookup=await buildTerrainHeightLookup(THREE,originalRoot,{cellSize:8,yieldEveryVertices:14000,yieldEveryTriangles:8000,includeHiddenRoot:true});
    if(!originalLookup?.triangleCount)throw new Error('Не удалось построить индекс Original Terrain.');
    const assetsForPhase=phase=>state.importedAssets.filter(asset=>{
      if(!asset?.root?.isObject3D||asset.meta?.templateOnly)return false;
      const current=String(asset.meta?.phase||asset.root.userData?.resortAsset?.phase||'').toLowerCase().replace(/[\s-]+/g,'_');
      return current===phase;
    });
    const buildQueue=async phase=>{
      const queueAssets=assetsForPhase(phase),lookups=[],bounds=new THREE.Box3();let hasBounds=false;
      for(const asset of queueAssets){
        asset.root.updateWorldMatrix(true,true);const assetBounds=new THREE.Box3().setFromObject(asset.root);
        if(!assetBounds.isEmpty()){bounds.union(assetBounds);hasBounds=true;}
        const lookup=await buildTerrainHeightLookup(THREE,asset.root,{cellSize:4,yieldEveryVertices:12000,yieldEveryTriangles:7000,includeHiddenRoot:true});
        if(lookup?.triangleCount)lookups.push(lookup);
      }
      if(!lookups.length||!hasBounds)return null;
      const sample=(x,z)=>{let highest=null;for(const lookup of lookups){const y=sampleTerrainHeight(lookup,x,z);if(Number.isFinite(y)&&(highest===null||y>highest))highest=y;}return highest;};
      return {bounds:{minX:bounds.min.x,maxX:bounds.max.x,minZ:bounds.min.z,maxZ:bounds.max.z},sample};
    };
    const [queue1,queue2]=await Promise.all([buildQueue('stage_1'),buildQueue('stage_2')]);
    const sampleOriginalHeight=(x,z)=>sampleTerrainHeight(originalLookup,x,z);
    const sampleQueueOneHeight=(x,z)=>normalizeStageOneHeightForEarthwork(queue1?.sample(x,z));
    const contexts={};
    if(queue1)contexts.queue1={bounds:queue1.bounds,sampleDesignHeight:sampleQueueOneHeight,sampleOriginalHeight,targetCellSizeMeters:4,maxCells:160000,tolerance:0.05};
    if(queue1&&queue2)contexts.queue2={bounds:queue2.bounds,sampleDesignHeight:queue2.sample,sampleOriginalHeight,sampleExistingFillHeight:sampleQueueOneHeight,targetCellSizeMeters:4,maxCells:160000,tolerance:0.05};
    return contexts;
  },
  onChange:()=>{if(currentClientSlug&&clientWorkspaceReady)markClientProjectDirty('настройки 3D-аннотаций');}
});
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.screenSpacePanning = true;
controls.enableZoom = false;
controls.rotateSpeed = 0.8;
controls.minDistance = 30;
controls.maxDistance = 4000;
controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };

// Separate batches keep the regular piste layer intact when switching comparisons.
const moundAngles=new SlopeAngleMeshLabelSystem(THREE,FontLoader,TextGeometry,{
  fontSizePx:12, annotationMrtNode:CAMERA_ANNOTATION_MRT
});
// Back the colored digits with a light surface, including blue-on-blue runs.
// Use the glyph renderer's scale and clearance so both share the same depth test.
const moundPlateMaterial=new THREE.MeshBasicNodeMaterial({
  color:0xf7fbff,depthTest:true,depthWrite:false,toneMapped:false,fog:false
});
moundPlateMaterial.mrtNode=CAMERA_ANNOTATION_MRT;
const moundPlateGeometry=new THREE.PlaneGeometry(1,1);
let moundPlates=null;
const plateTransform=new THREE.Object3D();
const plateScreen=new THREE.Vector3();
function updateMoundAngles(){
  if(!moundPlates||!moundAngles.ready)return;
  const width=view.clientWidth,height=view.clientHeight;
  const maxDistance=state.slopeAnalysisAngleMaxDistanceMeters;
  const visible=[],bounds=[];
  camera.updateMatrixWorld();
  plateTransform.quaternion.copy(camera.quaternion);
  for(const record of moundAngles.records){
    const layout=moundAngles.getLayout(record);
    if(!layout)continue;
    plateTransform.position.set(record.x,record.y,record.z);
    const distance=plateTransform.position.distanceTo(camera.position);
    const pixels=moundAngles.fontSizePx*getSlopeAngleLabelDistanceScale(distance,maxDistance);
    const units=getSlopeAngleWorldUnitsPerPixel(camera,distance,height);
    const w=pixels*layout.width/layout.height+6,h=pixels+5;
    plateTransform.position.y+=pixels*units*0.5+0.12;
    plateScreen.copy(plateTransform.position).project(camera);
    if(Math.abs(plateScreen.z)>1||Math.abs(plateScreen.x)>1||Math.abs(plateScreen.y)>1)continue;
    const x=plateScreen.x*width/2,y=plateScreen.y*height/2;
    if(bounds.some(b=>Math.abs(x-b.x)<(w+b.w)/2+2&&Math.abs(y-b.y)<(h+b.h)/2+2))continue;
    bounds.push({x,y,w,h});
    plateTransform.scale.set(w*units,h*units,1);
    plateTransform.updateMatrix();
    moundPlates.setMatrixAt(visible.length,plateTransform.matrix);
    visible.push(record);
  }
  moundPlates.count=visible.length;
  moundPlates.instanceMatrix.needsUpdate=true;
  moundAngles.update(visible,camera,camera.position,camera.quaternion,maxDistance,height);
}
import {mount} from './analysis-workspace/workspace.mjs';
import {sceneAdapter} from './analysis-workspace/scene.mjs';
import {comparisonRenderer} from './analysis-workspace/comparison-renderer.mjs';
const visualComparison=comparisonRenderer(THREE,GLTFLoader,renderer,scene,camera,state);
const analysisWorkspace=mount(sceneAdapter(THREE,scene,camera,controls,renderer.domElement,(Type,options)=>visualComparison.active()?new Type({...options,toneMapped:false}):createCameraAnnotationMaterial(Type,options),Line2,LineGeometry,()=>state.baseTerrain),{
  comparison:visualComparison,
  project:()=>currentClientSlug,
  mounds:()=>moundAnalysisTab,
  render:()=>cameraOptics.render(0,weatherSystem.sunGlow,controls.target),
  current:()=>state.sceneLayer,
  layer:layer=>setGlobalSceneLayer(layer,{preserveEditor:true}),
  async overview(){
    if(state.optimizeMode)await setOptimizerOpen(false);
    if(state.mode!=='overview')await setSceneMode('overview');
  }
});
const moundAnalysisTab=createMoundAnalysisTab({
  setAngleLabels(parent,records){
    moundPlates?.removeFromParent();
    moundPlates?.dispose();
    moundPlates=null;
    moundAngles.detach();
    moundAngles.setRecords(records);
    if(!parent)return;
    moundPlates=new THREE.InstancedMesh(moundPlateGeometry,moundPlateMaterial,records.length);
    moundPlates.count=0;
    moundPlates.frustumCulled=false;
    moundPlates.renderOrder=1199;
    parent.add(moundPlates);
    moundAngles.attach(parent);
    moundAngles.setVisible(true);
    moundAngles.load(new URL('./assets/fonts/helvetiker_bold.typeface.json?v=1',import.meta.url).href)
      .catch(error=>console.error('[Analysis] Angle font failed',error));
  },
  analysisMask:CAMERA_ANNOTATION_MRT,
  THREE,CSS2DObject,scene,camera,controls,
  getAssets:()=>state.importedAssets,
  hasAvailableVariants:()=>clientWorkspaceReady&&state.moundAnalysisAssets.length>0,
  syncVisibility:()=>syncGlobalSceneLayerVisibility(),
  focusSceneObject,
  getOriginalCurves:()=>state.slopeCurvesData?.curves||[],
  analyzeCenterline:curve=>analyzeSlopeCenterline(curve),
  setAnalysisMode:setMoundAnalysisMode,
  setSceneMode,
  getSceneMode:()=>state.mode,
  setSceneLayer:layer=>setGlobalSceneLayer(layer,{preserveEditor:true}),
  getSceneLayer:()=>state.sceneLayer,
  isOptimizerOpen:()=>state.optimizeMode,
  closeOptimizer:()=>setOptimizerOpen(false)
});

const hemisphere = new THREE.HemisphereLight(0xbfd4ff, 0x3a3a2f, 0.9);
scene.add(hemisphere);
const sun = new THREE.DirectionalLight(0xfff3df, 3.0);
sun.position.set(300, 600, 200);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.near = 1; sun.shadow.camera.far = 3000;
sun.shadow.camera.left = -1200; sun.shadow.camera.right = 1200;
sun.shadow.camera.top = 1200; sun.shadow.camera.bottom = -1200;
sun.shadow.bias = -0.00004;
// Stage1 snow surfaces sit very close to the base terrain; avoid peter-panning.
sun.shadow.normalBias = 0.018;
sun.shadow.radius = 1.15;
sun.shadow.autoUpdate = true;
scene.add(sun);
scene.add(sun.target);

// Procedural sky uses bounded volumetric density shaders with a lightweight fallback.
// Shader cost is deliberately capped so weather cannot stall terrain initialization.
const weatherSystem = new WeatherSystem({
  THREE, scene, camera, hemisphere, sun,
});
const cameraOptics = new CameraOptics({
  renderer, scene, camera,
  width: view.clientWidth, height: view.clientHeight
});
const opticsFocusPoint = new THREE.Vector3();
const opticsFocusDirection = new THREE.Vector3();

const lightingCenter = new THREE.Vector3();
const RESORT_SOLAR=Object.freeze({
 latitude:60.52372,longitude:29.80154,timezoneOffsetHours:3,
 year:2026,dayOfMonth:15,northOffsetDegrees:254,
 sunTemperatureKelvin:5600,sunIlluminanceLux:100000
});
// Three.js DirectionalLight / HemisphereLight intensities are renderer-relative,
// not SI lux. Keep 100,000 lux as the resort reference and map it to 1.0 scene unit.
const RENDERER_SUN_REFERENCE_LUX=100000;
const SOLAR_CALENDAR_STORAGE_KEY='grade_optimizer_solar_calendar_v1';
let solarMonth=3;
try{
 const savedMonth=Number(localStorage.getItem('preview219:' + SOLAR_CALENDAR_STORAGE_KEY));
 if(Number.isInteger(savedMonth)&&savedMonth>=1&&savedMonth<=12)solarMonth=savedMonth;
}catch(error){console.warn('Не удалось восстановить месяц солнечного расчёта:',error);}
let sunAzimuthOffset = 254;
let sunEnabled = true;
let ambientFillScale = 1;
const moonLight = new THREE.DirectionalLight(0x9aafd7,0);
scene.add(moonLight);
scene.add(moonLight.target);
const daylightColors = {
  nightTop:new THREE.Color(0x01030a),nightHorizon:new THREE.Color(0x070b16),nightBottom:new THREE.Color(0x03050c),
  dayTop:new THREE.Color(0x287bd1),dayHorizon:new THREE.Color(0x60b0f0),dayBottom:new THREE.Color(0x609fd5),
  warmTop:new THREE.Color(0x9a6486),warmHorizon:new THREE.Color(0xff956d),warmBottom:new THREE.Color(0x795b79),
  nightGround:new THREE.Color(0x080d17),dayGround:new THREE.Color(0x4c594f),
  nightHemisphere:new THREE.Color(0x172238),dayHemisphere:new THREE.Color(0xd4e9ff),
  warmSun:new THREE.Color(0xffad70),daySun:new THREE.Color(0xfff2d9)
};
function getEffectiveSunIntensityLux(){return RESORT_SOLAR.sunIlluminanceLux;}
function syncEffectiveSunIntensityControls(){
 const value=getEffectiveSunIntensityLux();
 const display=value.toLocaleString('ru-RU')+' lux';
 const title='Освещённость прямого солнца: 100 000 lux. Фотометрическое значение не меняется между режимами.';
 for(const id of ['weatherSunIntensity','sceneSunIntensity']){
  const input=document.getElementById(id);
  if(input){input.value=String(value);input.disabled=true;input.title=title;input.setAttribute('aria-label',title);}
  const readout=document.getElementById(id+'Value');
  if(readout)readout.textContent=display;
 }
}
const smooth01 = (a,b,x) => { const t=THREE.MathUtils.clamp((x-a)/(b-a),0,1); return t*t*(3-2*t); };
function updateDaylight(hours = state.dayTime) {
 const optimizerPresentation=state.optimizeMode;
 const northOffset=Number.isFinite(Number(sunAzimuthOffset))?Number(sunAzimuthOffset):RESORT_SOLAR.northOffsetDegrees;
 const optimizerNorthAdjustment=optimizerPresentation?(Number(state.optimizerSunRotation)||0):0;
 const solar=calculateSolarPosition({
  year:RESORT_SOLAR.year,month:solarMonth,day:RESORT_SOLAR.dayOfMonth,
  hour:THREE.MathUtils.clamp(Number(hours)||0,0,24),
  latitude:RESORT_SOLAR.latitude,longitude:RESORT_SOLAR.longitude,
  timeZoneOffsetHours:RESORT_SOLAR.timezoneOffsetHours
 });
 const sunDir=geographicSunToSceneDirection(THREE,solar.azimuthDegrees,solar.elevationDegrees,northOffset+optimizerNorthAdjustment);
 const elevationDegrees=solar.elevationDegrees;
 const daylight=smooth01(-6,8,elevationDegrees);
 const sunHorizonFade=smooth01(-0.75,0.75,elevationDegrees);
 // Keep sunset/sunrise warmth localized around the horizon; full night stays blue-black.
 const warm=Math.exp(-Math.pow((elevationDegrees-1.5)/5.5,2));
 const nightStrength=1-smooth01(-6,1.5,elevationDegrees);
 const twilight=THREE.MathUtils.clamp(
  smooth01(-12,-1,elevationDegrees)*(1-daylight)+(1-smooth01(-2,5,elevationDegrees))*warm*0.34,0,1
 );
 const top=daylightColors.nightTop.clone().lerp(daylightColors.dayTop,daylight).lerp(daylightColors.warmTop,warm*0.56);
 const horizon=daylightColors.nightHorizon.clone().lerp(daylightColors.dayHorizon,daylight).lerp(daylightColors.warmHorizon,warm*0.92);
 const bottom=daylightColors.nightBottom.clone().lerp(daylightColors.dayBottom,daylight).lerp(daylightColors.warmBottom,warm*0.56);
 const sunColor=new THREE.Color().setRGB(...kelvinToLinearRgb(RESORT_SOLAR.sunTemperatureKelvin));
 const weatherLighting=weatherSystem.getLighting();
 const effectiveSunEnabled=optimizerPresentation?true:sunEnabled;
 const effectiveSunIntensityScale=(RESORT_SOLAR.sunIlluminanceLux/RENDERER_SUN_REFERENCE_LUX)*
   (optimizerPresentation?2.5:1);
 // Keep the 2.5% dimmed sky only in slope optimization. Overview / Skier / Drone
 // must retain the full geographic sky and natural twilight colours.
 const optimizerSkyDarkening=optimizerPresentation?0.025:1;
 const effectiveSkyTwilight=optimizerPresentation?twilight*0.12:twilight;
 weatherSystem.drawSky({
  top:top.clone().multiplyScalar(optimizerSkyDarkening),
  horizon:horizon.clone().multiplyScalar(optimizerSkyDarkening),
  bottom:bottom.clone().multiplyScalar(optimizerSkyDarkening),
  sunColor,sunDirection:sunDir,sunStrength:daylight,
  sunPower:effectiveSunEnabled?1:0,
  sunVisible:effectiveSunEnabled&&sunHorizonFade>0.001,
  twilight:effectiveSkyTwilight,atmosphereStrength:optimizerPresentation?0:1
 });
 sun.color.copy(sunColor);
 sun.position.copy(lightingCenter).addScaledVector(sunDir,1400);
 sun.target.position.copy(lightingCenter);
 // Keep physical lux as the display/reference value; use normalized scene units
 // for the actual DirectionalLight so renderer exposure does not crush the frame.
 sun.intensity=effectiveSunEnabled?daylight*effectiveSunIntensityScale*weatherLighting.direct:0;
 sun.visible=effectiveSunEnabled&&sunHorizonFade>0.001;
 sun.castShadow=effectiveSunEnabled&&effectiveSunIntensityScale>0&&daylight>0.08;
 const moonDirection=sunDir.clone().negate();
 moonLight.position.copy(lightingCenter).addScaledVector(moonDirection,1400);
 moonLight.target.position.copy(lightingCenter);
 moonLight.intensity=nightStrength*0.34*ambientFillScale;
 moonLight.visible=nightStrength>0.02;
 hemisphere.color.copy(daylightColors.nightHemisphere).lerp(daylightColors.dayHemisphere,daylight);
 hemisphere.groundColor.copy(daylightColors.nightGround).lerp(daylightColors.dayGround,daylight);
 // Scale daylight fill alongside the photometric sun; keep moonlit night sub-lux.
 // HemisphereLight intensity is also relative (not lux); retain the calibrated
 // daylight fill used before the 100,000-lux display reference was added.
 hemisphere.intensity=(0.10+daylight*0.72)*weatherLighting.ambient*ambientFillScale;
}
function formatClock(hours) {
  const total = Math.round(hours*60);
  return String(Math.floor(total/60)).padStart(2,'0')+':'+String(total%60).padStart(2,'0');
}
const timeSlider = document.getElementById('timeOfDay');
const timeValue = document.getElementById('timeValue');
const autoDayButton = document.getElementById('autoDay');
const dayCyclePanel=document.getElementById('dayCycle');
const sunMonthInput=document.getElementById('sunMonth');
const timeToggleButton=document.getElementById('timeToggle');
timeToggleButton.addEventListener('click',()=>{
  const expanded=dayCyclePanel.classList.toggle('expanded');
  timeToggleButton.setAttribute('aria-expanded',String(expanded));
  timeToggleButton.title=expanded?'Свернуть управление временем':'Показать управление временем';
  syncSlopeLayersPanelPosition();
});
function syncSolarCalendarControls(){
 const shortMonths=['ЯНВ','ФЕВ','МАР','АПР','МАЙ','ИЮН','ИЮЛ','АВГ','СЕН','ОКТ','НОЯ','ДЕК'];
 if(sunMonthInput)sunMonthInput.value=String(solarMonth);
 const dateValue=document.getElementById('sunDateValue');
 if(dateValue)dateValue.textContent=RESORT_SOLAR.dayOfMonth+' '+shortMonths[solarMonth-1]+' '+RESORT_SOLAR.year;
 const northValue=document.getElementById('weatherNorthOffsetValue');
 if(northValue)northValue.textContent=Math.round(sunAzimuthOffset)+'°';
 const dateInfo=document.getElementById('weatherSolarDateValue');
 if(dateInfo)dateInfo.textContent=RESORT_SOLAR.dayOfMonth+' '+shortMonths[solarMonth-1]+' '+RESORT_SOLAR.year;
}
function setSolarMonth(month,{persist=true}={}){
 const next=Number(month);
 if(!Number.isInteger(next)||next<1||next>12)return;
 solarMonth=next;
 if(sunMonthInput)sunMonthInput.value=String(solarMonth);
 if(persist){
  try{localStorage.setItem('preview219:' + SOLAR_CALENDAR_STORAGE_KEY,String(solarMonth));}
  catch(error){console.warn('Не удалось сохранить месяц солнечного расчёта:',error);}
 }
 syncSolarCalendarControls();
 updateDaylight(state.dayTime);
}
sunMonthInput?.addEventListener('change',()=>setSolarMonth(sunMonthInput.value));
function setTimeOfDay(value) {
  state.dayTime = THREE.MathUtils.clamp(value, 0, 24);
  timeSlider.value = String(state.dayTime);
  timeValue.textContent = formatClock(state.dayTime);
  const compactTimeValue=document.getElementById('timeCompactValue');if(compactTimeValue)compactTimeValue.textContent=formatClock(state.dayTime);
  updateDaylight(state.dayTime);
}
timeSlider.addEventListener('input', e => {
  state.autoTime = false;
  autoDayButton.classList.remove('active');
  autoDayButton.textContent = '▶';
  setTimeOfDay(parseFloat(e.target.value));
});
autoDayButton.addEventListener('click', () => {
  state.autoTime = !state.autoTime;
  autoDayButton.classList.toggle('active', state.autoTime);
  autoDayButton.textContent = state.autoTime ? 'Ⅱ' : '▶';
});
setTimeOfDay(state.dayTime);
syncSolarCalendarControls();
syncEffectiveSunIntensityControls();
if(showFpsToggleButton&&fpsHudElement){
  const syncFpsToggle=()=>{
    const label=state.fpsVisible?'Скрыть FPS':'Показать FPS';
    showFpsToggleButton.classList.toggle('active',state.fpsVisible);
    showFpsToggleButton.setAttribute('aria-pressed',String(state.fpsVisible));
    showFpsToggleButton.setAttribute('aria-label',label+' — клавиша P');
    showFpsToggleButton.title=label+' (P)';
    fpsHudElement.hidden=!state.fpsVisible;
  };
  const toggleFpsVisibility=()=>{
    state.fpsVisible=!state.fpsVisible;
    if(state.fpsVisible)fpsHudElement.textContent='FPS: …';
    syncFpsToggle();
  };
  showFpsToggleButton.addEventListener('click',toggleFpsVisibility);
  document.addEventListener('keydown',event=>{
    if(event.code!=='KeyP'||event.repeat||event.altKey||event.ctrlKey||event.metaKey||event.isComposing)return;
    const target=event.target;
    const isEditingText=!!(target?.isContentEditable||/^(INPUT|TEXTAREA|SELECT)$/.test(target?.tagName||''));
    if(isEditingText)return;
    event.preventDefault();
    toggleFpsVisibility();
  },true);
  syncFpsToggle();
}

// Weather controls are deliberately stored separately from client scene.json.
// Environment preferences belong to this browser, not to imported client assets.
const WEATHER_STORAGE_KEY = 'grade_optimizer_weather_v4';
const LEGACY_WEATHER_STORAGE_KEYS = ['grade_optimizer_weather_v3','grade_optimizer_weather_v2','grade_optimizer_weather_v1'];
const weatherPanel = document.getElementById('weatherPanel');
const weatherToggle = document.getElementById('weatherToggle');
const weatherClose = document.getElementById('weatherClose');
const weatherCloudsInput = document.getElementById('weatherClouds');
const weatherSnowInput = document.getElementById('weatherSnow');
const weatherWindInput = document.getElementById('weatherWind');
const weatherSunIntensityInput = document.getElementById('weatherSunIntensity');
const weatherSunIntensityValue = document.getElementById('weatherSunIntensityValue');
const weatherVolumetricsInput = document.getElementById('weatherVolumetrics');
const treesLayerVisibilityInput=document.getElementById('layerTreesVisible');
const safetyFencesLayerVisibilityInput=document.getElementById('layerSafetyFencesVisible');
const weatherSafetyFenceCount = document.getElementById('weatherSafetyFenceCount');
const weatherCloudsValue = document.getElementById('weatherCloudsValue');
const weatherSnowValue = document.getElementById('weatherSnowValue');
const weatherWindValue = document.getElementById('weatherWindValue');
const weatherStatus = document.getElementById('weatherStatus');
const weatherPresetButtons = [...document.querySelectorAll('[data-weather-preset]')];

function syncTreesVisibility(){
  const visible=!state.moundAnalysisMode&&!DEMO_TREES_DISABLED&&state.treesVisible&&!state.optimizeMode;
  if(state.forestGroup)state.forestGroup.visible=visible;
  if(treesLayerVisibilityInput){
    treesLayerVisibilityInput.checked=DEMO_TREES_DISABLED?false:!!state.treesVisible;
    treesLayerVisibilityInput.disabled=DEMO_TREES_DISABLED;
  }
}
function applyTreesVisibility(visible){
  // Demo pages exclude the forest without changing the main app's saved preference.
  state.treesVisible=DEMO_TREES_DISABLED?false:!!visible;
  syncTreesVisibility();
  if(treesLayerVisibilityInput)treesLayerVisibilityInput.checked=!!state.treesVisible;
  if(!DEMO_TREES_DISABLED){
    try{localStorage.setItem('preview219:' + TREE_VISIBILITY_STORAGE_KEY,String(state.treesVisible));}
    catch(error){console.warn('Не удалось сохранить видимость деревьев:',error);}
  }
}
function getSafetyFenceCenterlineRecords(){
  const curves=state.slopeCurvesData?.curves;
  const valid=Array.isArray(curves)
    ?curves.filter(curve=>curve&&Array.isArray(curve.points)&&curve.points.length>=2)
    :[];
  // The client manifest contains every named A/B/C/G/U/T/H piste centerline;
  // deliberately do not filter by the currently selected display slope.
  return selectPisteSafetyFenceCurves(valid);
}
function getSafetyFenceStageOneAsset(){
  return state.importedAssets.find(asset=>isPreferredStageOneSkierSlopeAsset(asset))||null;
}
function syncSafetyFenceControls(){
  const curves=getSafetyFenceCenterlineRecords();
  const names=curves.map(curve=>String(curve.name||curve.id||'A/B/C/G/U/T/H'));
  const stageOne=getSafetyFenceStageOneAsset();
  const hasSources=curves.length>0&&!!stageOne;
  const preview=names.join(', ')||'A/B/C/G/U/T/H не найдена';
  if(safetyFencesLayerVisibilityInput){
    const hasGeometry=!!state.safetyFenceGroup;
    safetyFencesLayerVisibilityInput.checked=!!state.safetyFencesVisible;
    safetyFencesLayerVisibilityInput.disabled=state.safetyFenceBuilding||(!hasGeometry&&!hasSources);
    safetyFencesLayerVisibilityInput.title='Показывать ограждения '+(state.safetyFencesVisible?'включены':'выключены')+
      '. Охват: '+(names.join(', ')||'трассы A/B/C/G/U/T/H');
  }
  if(weatherSafetyFenceCount){
    weatherSafetyFenceCount.title=names.join('\n');
    weatherSafetyFenceCount.textContent=state.safetyFenceBuilding
      ?'Проверяю Stage 1 и расставляю секции только на A/B/C/G/U/T/H…'
      :(state.safetyFenceCount
        ?state.safetyFenceCount.toLocaleString('ru-RU')+' секций · A/B/C/G/U/T/H'
        :(hasSources
          ?'A/B/C/G/U/T/H найдена. Stage 1: '+(stageOne.meta?.name||stageOne.name||stageOne.id)+'. '+(state.safetyFenceStatus||'Сетки ещё не построены.')
          :'A/B/C/G/U/T/H: '+preview+'. Stage 1: '+(stageOne?(stageOne.meta?.name||stageOne.name||stageOne.id):'не найден')+'.'));
  }
}
function shouldRenderSafetyFences(){
  const designedQueue=state.sceneLayer==='queue1'||state.sceneLayer==='queue2';
  return designedQueue&&!state.optimizeMode&&state.safetyFencesVisible&&['overview','skier','drone'].includes(state.mode);
}
function syncSafetyFenceModeVisibility(){
  if(state.safetyFenceGroup)state.safetyFenceGroup.visible=shouldRenderSafetyFences()&&!state.moundAnalysisMode;
}
function applySafetyFencesVisibility(enabled){
  state.safetyFencesVisible=!!enabled;
  syncSafetyFenceModeVisibility();
  if(!state.safetyFencesVisible&&state.safetyFenceBuilding){
    state.safetyFenceBuildRevision++;
    state.safetyFenceBuilding=false;
  }
  if(state.safetyFencesVisible&&!state.safetyFenceGroup&&safetyFenceAutoStartAllowed){
    schedulePisteSafetyFenceBuild();
  }
  syncSafetyFenceControls();
  try{localStorage.setItem('preview219:' + SAFETY_FENCE_VISIBILITY_STORAGE_KEY,String(state.safetyFencesVisible));}
  catch(error){console.warn('Не удалось сохранить включение сеток безопасности:',error);}
}
const stageGeometryOpacityOverrides=new Map();
function isStageGeometryOpacityContextEnabled(){
  return state.optimizeMode||(
    state.mode==='overview'&&(state.sceneLayer==='queue1'||state.sceneLayer==='queue2')
  );
}
function getStageGeometryOpacity(phase){
  let value=1;
  if(state.optimizeMode){
    value=phase==='stage_1'?state.stageOneGeometryOpacity:
      phase==='stage_2'?state.stageTwoGeometryOpacity:1;
  }else if(state.mode==='overview'&&(state.sceneLayer==='queue1'||state.sceneLayer==='queue2')){
    const activePhase=state.sceneLayer==='queue1'?'stage_1':'stage_2';
    if(phase===activePhase)value=state.queueGeometryOpacity?.[state.sceneLayer]??1;
  }
  return THREE.MathUtils.clamp(Number(value)||0,0,1);
}
function syncStageGeometryOpacityOverrides(){
  if(!isStageGeometryOpacityContextEnabled()){
    restoreStageGeometryOpacityOverrides();
    return;
  }
  // Shared authored materials need per-phase clones so one queue's opacity
  // cannot overwrite the other queue's display setting.
  const clonedMaterialsByPhase=new Map();
  const getPhaseMaterialMap=phase=>{
    let materials=clonedMaterialsByPhase.get(phase);
    if(!materials){materials=new Map();clonedMaterialsByPhase.set(phase,materials);}
    return materials;
  };
  for(const record of stageGeometryOpacityOverrides.values()){
    const materials=getPhaseMaterialMap(record.phase);
    const originals=Array.isArray(record.originalMaterial)?record.originalMaterial:[record.originalMaterial];
    const clones=Array.isArray(record.opacityMaterial)?record.opacityMaterial:[record.opacityMaterial];
    originals.forEach((material,index)=>{if(material&&clones[index])materials.set(material,clones[index]);});
  }
  const activeMeshes=new Set();
  const detachedMaterials=new Set();
  const cloneMaterial=(material,phase)=>{
    const materials=getPhaseMaterialMap(phase);
    if(!materials.has(material))materials.set(material,material.clone());
    return materials.get(material);
  };
  (state.importedAssets||[]).forEach(asset=>{
    const phase=String(asset?.meta?.phase||asset?.root?.userData?.resortAsset?.phase||'')
      .toLowerCase().replace(/[\s-]+/g,'_');
    const opacity=getStageGeometryOpacity(phase);
    if((phase!=='stage_1'&&phase!=='stage_2')||opacity>=0.999999||!asset?.root?.traverse)return;
    asset.root.traverse(object=>{
      if(!(object.isMesh||object.isLine||object.isPoints)||!object.geometry||!object.material)return;
      activeMeshes.add(object);
      let record=stageGeometryOpacityOverrides.get(object);
      if(record&&(record.phase!==phase||
        (object.material!==record.opacityMaterial&&object.material!==record.originalMaterial))){
        if(object.material===record.opacityMaterial)object.material=record.originalMaterial;
        const oldMaterials=Array.isArray(record.opacityMaterial)?record.opacityMaterial:[record.opacityMaterial];
        oldMaterials.forEach(material=>{if(material)detachedMaterials.add(material);});
        stageGeometryOpacityOverrides.delete(object);
        record=null;
      }
      if(!record){
        const originalMaterial=object.material;
        const opacityMaterial=Array.isArray(originalMaterial)
          ?originalMaterial.map(material=>cloneMaterial(material,phase))
          :cloneMaterial(originalMaterial,phase);
        record={phase,originalMaterial,opacityMaterial};
        stageGeometryOpacityOverrides.set(object,record);
      }
      object.material=record.opacityMaterial;
    });
  });
  for(const [object,record] of stageGeometryOpacityOverrides){
    if(activeMeshes.has(object))continue;
    if(object.material===record.opacityMaterial)object.material=record.originalMaterial;
    const oldMaterials=Array.isArray(record.opacityMaterial)?record.opacityMaterial:[record.opacityMaterial];
    oldMaterials.forEach(material=>{if(material)detachedMaterials.add(material);});
    stageGeometryOpacityOverrides.delete(object);
  }
  const retainedMaterials=new Set();
  for(const record of stageGeometryOpacityOverrides.values()){
    const materials=Array.isArray(record.opacityMaterial)?record.opacityMaterial:[record.opacityMaterial];
    materials.forEach(material=>{if(material)retainedMaterials.add(material);});
  }
  const disposed=new Set();
  detachedMaterials.forEach(material=>{
    if(!retainedMaterials.has(material)&&!disposed.has(material)){
      disposed.add(material);
      material.dispose?.();
    }
  });
  for(const record of stageGeometryOpacityOverrides.values()){
    const opacity=getStageGeometryOpacity(record.phase);
    const originals=Array.isArray(record.originalMaterial)?record.originalMaterial:[record.originalMaterial];
    const overrides=Array.isArray(record.opacityMaterial)?record.opacityMaterial:[record.opacityMaterial];
    overrides.forEach((material,index)=>{
      const original=originals[index];
      if(!material||!original)return;
      material.opacity=(Number.isFinite(original.opacity)?original.opacity:1)*opacity;
      material.transparent=opacity<0.999999||!!original.transparent;
      material.depthWrite=opacity<0.999999?false:original.depthWrite;
      material.needsUpdate=true;
    });
  }
}
function restoreStageGeometryOpacityOverrides(){
  const disposed=new Set();
  for(const [object,record] of stageGeometryOpacityOverrides){
    if(object.material===record.opacityMaterial)object.material=record.originalMaterial;
    const materials=Array.isArray(record.opacityMaterial)?record.opacityMaterial:[record.opacityMaterial];
    materials.forEach(material=>{if(material&&!disposed.has(material)){disposed.add(material);material.dispose?.();}});
  }
  stageGeometryOpacityOverrides.clear();
}
const stageOneShadowCasterOverrides=new Map();
function isStageOneShadowAsset(asset){
  const root=asset?.root;
  if(!root?.traverse)return false;
  if(root.userData?.gradeOptimizerShadowParticipation)return true;
  const id=String(asset.id||asset.meta?.id||root.userData?.resortAssetId||'').toLowerCase();
  if(/^slopes[_ -]*stage[_ -]*1(?:_|$)/i.test(id))return true;
  const sourceName=[
    asset.sourcePath,asset.meta?.sourceFile,asset.name,asset.meta?.name,root.name
  ].filter(Boolean).join(' ');
  return isMayaStageOneFbx(root,sourceName);
}
function syncStageOneShadowCasterOverrides(){
  const activeMeshes=new Set();
  let changed=false;
  if(state.optimizeMode){
    (state.importedAssets||[]).forEach(asset=>{
      if(!isStageOneShadowAsset(asset))return;
      asset.root.traverse(object=>{
        if(!object.isMesh)return;
        activeMeshes.add(object);
        let record=stageOneShadowCasterOverrides.get(object);
        if(!record){
          record={castShadow:object.castShadow===true};
          stageOneShadowCasterOverrides.set(object,record);
        }else if(object.castShadow===true){
          // Preserve an explicit reconfiguration made while the optimizer is open.
          record.castShadow=true;
        }
        if(object.castShadow!==false){
          object.castShadow=false;
          changed=true;
        }
      });
    });
  }
  for(const [object,record] of stageOneShadowCasterOverrides){
    if(state.optimizeMode&&activeMeshes.has(object))continue;
    if(object.castShadow!==record.castShadow){
      object.castShadow=record.castShadow;
      changed=true;
    }
    stageOneShadowCasterOverrides.delete(object);
  }
  if(changed&&renderer?.shadowMap)renderer.shadowMap.needsUpdate=true;
}
function applyStageGeometryOpacity(){
  if(!isStageGeometryOpacityContextEnabled()){
    restoreStageGeometryOpacityOverrides();
    return;
  }
  const needsOverride=['stage_1','stage_2'].some(phase=>getStageGeometryOpacity(phase)<0.999999);
  if(!needsOverride){
    restoreStageGeometryOpacityOverrides();
    return;
  }
  syncStageGeometryOpacityOverrides();
}

function syncWeatherSunIntensityControl(){
  syncEffectiveSunIntensityControls();
}

function updateWeatherControls() {
  const settings = weatherSystem.getSettings();
  weatherCloudsInput.value = String(Math.round(settings.clouds * 100));
  weatherSnowInput.value = String(Math.round(settings.snowfall * 100));
  weatherWindInput.value = String(Math.round(settings.wind));
  weatherCloudsValue.textContent = weatherCloudsInput.value + '%';
  weatherSnowValue.textContent = weatherSnowInput.value + '%';
  weatherWindValue.textContent = weatherWindInput.value + ' км/ч';
  syncWeatherSunIntensityControl();
  if(weatherVolumetricsInput)weatherVolumetricsInput.checked=settings.volumetrics!==false;
  if(treesLayerVisibilityInput){
    treesLayerVisibilityInput.checked=QUEUE1_DEMO_MODE?false:!!state.treesVisible;
    treesLayerVisibilityInput.disabled=QUEUE1_DEMO_MODE;
  }
  syncSafetyFenceControls();
  const sceneVolumetrics=document.getElementById('sceneVolumetrics');
  if(sceneVolumetrics)sceneVolumetrics.checked=settings.volumetrics!==false;
  const sceneClouds=document.getElementById('sceneClouds');
  const sceneSnow=document.getElementById('sceneSnow');
  const sceneWind=document.getElementById('sceneWind');
  if(sceneClouds)sceneClouds.value=String(Math.round(settings.clouds*100));
  if(sceneSnow)sceneSnow.value=String(Math.round(settings.snowfall*100));
  if(sceneWind)sceneWind.value=String(Math.round(settings.wind));
  const sceneCloudsValue=document.getElementById('sceneCloudsValue');
  const sceneSnowValue=document.getElementById('sceneSnowValue');
  const sceneWindValue=document.getElementById('sceneWindValue');
  if(sceneCloudsValue)sceneCloudsValue.textContent=Math.round(settings.clouds*100)+'%';
  if(sceneSnowValue)sceneSnowValue.textContent=Math.round(settings.snowfall*100)+'%';
  if(sceneWindValue)sceneWindValue.textContent=Math.round(settings.wind)+' km/h';
  weatherPresetButtons.forEach(button => {
    const active = button.dataset.weatherPreset === settings.preset;
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  if (weatherStatus) {
    const preset = WeatherSystem.PRESETS[settings.preset];
    weatherStatus.textContent = settings.preset === 'custom'
      ? 'Пользовательская погода'
      : (preset?.label || 'Ясно');
  }
}

function persistWeatherSettings() {
  try {
    localStorage.setItem('preview219:' + WEATHER_STORAGE_KEY, JSON.stringify(weatherSystem.getSettings()));
  } catch (error) {
    console.warn('Не удалось сохранить настройки погоды в браузере:', error);
  }
}

function applyWeatherPreset(name) {
  if (!weatherSystem.setPreset(name)) return;
  updateDaylight(state.dayTime);
  updateWeatherControls();
  persistWeatherSettings();
  markClientProjectDirty('погодные настройки');
}

function applyCustomWeather() {
  const clouds = Number(weatherCloudsInput.value) / 100;
  const snowfall = Number(weatherSnowInput.value) / 100;
  const wind = Number(weatherWindInput.value);
  weatherSystem.setCustom({ clouds, snowfall, wind });
  updateDaylight(state.dayTime);
  updateWeatherControls();
  persistWeatherSettings();
  markClientProjectDirty('погодные настройки');
}
function applyVolumetricsToggle(event){weatherSystem.setVolumetrics(!!event.target.checked);updateWeatherControls();persistWeatherSettings();markClientProjectDirty('настройки volumetric effects');}
if(weatherVolumetricsInput)weatherVolumetricsInput.addEventListener('change',applyVolumetricsToggle);
if(treesLayerVisibilityInput)treesLayerVisibilityInput.addEventListener('change',event=>applyTreesVisibility(event.target.checked));
if(safetyFencesLayerVisibilityInput)safetyFencesLayerVisibilityInput.addEventListener('change',event=>applySafetyFencesVisibility(event.target.checked));
const sceneVolumetricsInput=document.getElementById('sceneVolumetrics');
if(sceneVolumetricsInput)sceneVolumetricsInput.addEventListener('change',applyVolumetricsToggle);

function applyWeatherSettingsFromProject(saved) {
  if(!saved||typeof saved!=='object')return;
  if(saved.preset==='custom')weatherSystem.setCustom(saved);
  else if(WeatherSystem.PRESETS[saved.preset])weatherSystem.setPreset(saved.preset);
  else weatherSystem.setCustom(saved);
  if(typeof saved.volumetrics==='boolean')weatherSystem.setVolumetrics(saved.volumetrics);
  updateDaylight(state.dayTime);
  updateWeatherControls();
  persistWeatherSettings();
}
function applySceneWeatherControls() {
  const clouds=Number(document.getElementById('sceneClouds').value)/100;
  const snowfall=Number(document.getElementById('sceneSnow').value)/100;
  const wind=Number(document.getElementById('sceneWind').value);
  weatherSystem.setCustom({clouds,snowfall,wind});
  updateDaylight(state.dayTime);
  updateWeatherControls();
  persistWeatherSettings();
  markClientProjectDirty('погодные настройки Scene Editor');
}
['sceneClouds','sceneSnow','sceneWind'].forEach(id=>{
  const input=document.getElementById(id);
  if(input)input.addEventListener('input',applySceneWeatherControls);
});

weatherPresetButtons.forEach(button => {
  button.addEventListener('click', () => applyWeatherPreset(button.dataset.weatherPreset));
});
weatherCloudsInput.addEventListener('input', applyCustomWeather);
weatherSnowInput.addEventListener('input', applyCustomWeather);
weatherWindInput.addEventListener('input', applyCustomWeather);

const OPTICS_STORAGE_KEY = 'grade_optimizer_optics_v5';
const opticsSettings = {
  // Keep the post-processing pipeline active for the normal WebGPU output path,
  // but start with an unstyled engineering image. Artistic effects remain optional.
  enabled:true,
  bloomEnabled:false, bloom:0, bloomThreshold:0.78,
  flare:false, flareStrength:0, dirtEnabled:false, dirt:0, bokeh:false, focusDistance:48, aperture:4,
  vignetteEnabled:false, vignette:0, chromaticEnabled:false, chromatic:0,
  grainEnabled:false, grain:0, sharpnessEnabled:false, sharpness:0,
  distortionEnabled:false, distortion:0,
  shadowLift:0, highlightCompression:0, focusMode:'target',
  temperature:6500, tint:0, contrast:100, saturation:100, exposure:0,
  cameraFov:55, toneMapping:'linear', quality:'balanced',
  sunIntensity:100, sunRotation:254, ambientFill:100, sunEnabled:true, shadowQuality:1
};
try {
  // v5 intentionally starts from the neutral engineering profile instead of
  // silently restoring the old heavily graded v4 defaults from local storage.
  const savedOptics=JSON.parse(localStorage.getItem('preview219:' + OPTICS_STORAGE_KEY)||'null');
  if(savedOptics&&typeof savedOptics==='object'){
    const numericKeys={
      bloom:[0,100],bloomThreshold:[0.1,2],flareStrength:[0,100],dirt:[0,100],
      focusDistance:[5,500],aperture:[1.4,16],vignette:[0,100],chromatic:[0,100],
      grain:[0,100],sharpness:[0,100],distortion:[0,100],shadowLift:[0,100],
      highlightCompression:[0,100],temperature:[3200,9000],tint:[-100,100],
      contrast:[60,160],saturation:[0,160],exposure:[-2,2],cameraFov:[30,90],
      sunIntensity:[0,300],ambientFill:[0,200],shadowQuality:[0,2]
    };
    Object.entries(numericKeys).forEach(([key,[min,max]])=>{
      if(Number.isFinite(Number(savedOptics[key])))opticsSettings[key]=THREE.MathUtils.clamp(Number(savedOptics[key]),min,max);
    });
    opticsSettings.sunRotation=Number.isFinite(Number(savedOptics.northOffset))
      ?THREE.MathUtils.clamp(Number(savedOptics.northOffset),0,360)
      :RESORT_SOLAR.northOffsetDegrees;
    // Persisted v5 settings are explicit user choices and override the neutral startup profile.
    const booleanKeys=['enabled','bloomEnabled','flare','dirtEnabled','bokeh','vignetteEnabled','chromaticEnabled','distortionEnabled','grainEnabled','sharpnessEnabled','sunEnabled'];
    booleanKeys.forEach(key=>{
      if(typeof savedOptics[key]==='boolean')opticsSettings[key]=savedOptics[key];
    });
    if(['aces','agx','reinhard','linear'].includes(savedOptics.toneMapping))opticsSettings.toneMapping=savedOptics.toneMapping;
    if(['target','manual'].includes(savedOptics.focusMode))opticsSettings.focusMode=savedOptics.focusMode;
    if(['performance','balanced','high','cinematic'].includes(savedOptics.quality))opticsSettings.quality=savedOptics.quality;
  }
} catch (error) {
  console.warn('Не удалось восстановить настройки камеры; используются стандартные.', error);
}
function persistOpticsSettings() {
  try { localStorage.setItem('preview219:' + OPTICS_STORAGE_KEY, JSON.stringify({...opticsSettings,northOffset:opticsSettings.sunRotation})); }
  catch (error) { console.warn('Не удалось сохранить настройки камеры:', error); }
}
function updateSceneLookRangeFill(){
  document.querySelectorAll('#sceneEditorPanel .scene-look-panel input[type="range"]').forEach(input=>{
    const min=Number.isFinite(Number(input.min))?Number(input.min):0;
    const max=Number.isFinite(Number(input.max))?Number(input.max):100;
    const value=Number(input.value);
    const ratio=max>min?THREE.MathUtils.clamp((value-min)/(max-min),0,1):0;
    input.style.setProperty('--range-fill',(ratio*100).toFixed(2)+'%');
  });
}
function syncSceneLookControls() {
  const setValue=(id,value)=>{const el=document.getElementById(id);if(el)el.value=String(value);};
  const setChecked=(id,value)=>{const el=document.getElementById(id);if(el)el.checked=!!value;};
  setValue('sceneCameraFov',opticsSettings.cameraFov);
  setValue('sceneExposure',opticsSettings.exposure);
  setValue('sceneWhiteBalance',opticsSettings.temperature);
  setValue('sceneTint',opticsSettings.tint);
  setValue('sceneContrast',opticsSettings.contrast);
  setValue('sceneSaturation',opticsSettings.saturation);
  setValue('sceneBloom',opticsSettings.bloom);
  setValue('sceneBloomThreshold',opticsSettings.bloomThreshold);
  setValue('sceneFlare',opticsSettings.flareStrength);
  setValue('sceneDirt',opticsSettings.dirt);
  setValue('sceneVignette',opticsSettings.vignette);
  setValue('sceneChromatic',opticsSettings.chromatic);
  setValue('sceneGrain',opticsSettings.grain);
  setValue('sceneSharpness',opticsSettings.sharpness);
  setValue('sceneDistortion',opticsSettings.distortion);
  setValue('sceneShadowLift',opticsSettings.shadowLift);
  setValue('sceneHighlightCompression',opticsSettings.highlightCompression);
  setValue('sceneFocusMode',opticsSettings.focusMode);
  setValue('sceneFocusDistance',opticsSettings.focusDistance);
  setValue('sceneAperture',opticsSettings.aperture);
  setValue('sceneQuality',opticsSettings.quality);
  setValue('sceneToneMapping',opticsSettings.toneMapping);
  setValue('sceneSunIntensity',getEffectiveSunIntensityLux());
  setValue('sceneSunRotation',opticsSettings.sunRotation);
  setValue('sceneAmbientFill',opticsSettings.ambientFill);
  setValue('sceneShadowQuality',opticsSettings.shadowQuality);
  setChecked('sceneOpticsEnabled',opticsSettings.enabled);
  setChecked('sceneBloomEnabled',opticsSettings.bloomEnabled);
  setChecked('sceneFlareEnabled',opticsSettings.flare);
  setChecked('sceneDirtEnabled',opticsSettings.dirtEnabled);
  setChecked('sceneVignetteEnabled',opticsSettings.vignetteEnabled);
  setChecked('sceneChromaticEnabled',opticsSettings.chromaticEnabled);
  setChecked('sceneDistortionEnabled',opticsSettings.distortionEnabled);
  setChecked('sceneGrainEnabled',opticsSettings.grainEnabled);
  setChecked('sceneSharpnessEnabled',opticsSettings.sharpnessEnabled);
  setChecked('sceneBokeh',opticsSettings.bokeh);
  document.querySelectorAll('#sceneEditorPanel .scene-effect-toggle').forEach(label=>{
    const input=label.querySelector('input[type="checkbox"]');
    const state=label.querySelector('.scene-effect-toggle-state');
    if(input&&state)state.textContent=input.checked?'ON':'OFF';
  });
  setChecked('sceneSunEnabled',opticsSettings.sunEnabled);
  const values={
    sceneCameraFovValue:Math.round(opticsSettings.cameraFov)+'°',
    sceneExposureValue:(Number(opticsSettings.exposure)>=0?'+':'')+Number(opticsSettings.exposure).toFixed(2)+' EV',
    sceneWhiteBalanceValue:Math.round(opticsSettings.temperature)+' K',
    sceneTintValue:Number(opticsSettings.tint).toFixed(0),
    sceneContrastValue:(Number(opticsSettings.contrast)/100).toFixed(2),
    sceneSaturationValue:(Number(opticsSettings.saturation)/100).toFixed(2),
    sceneBloomValue:Math.round(opticsSettings.bloom)+'%',
    sceneBloomThresholdValue:Number(opticsSettings.bloomThreshold).toFixed(2),
    sceneFlareValue:Math.round(opticsSettings.flareStrength)+'%',
    sceneDirtValue:Math.round(opticsSettings.dirt)+'%',
    sceneVignetteValue:Math.round(opticsSettings.vignette)+'%',
    sceneChromaticValue:Math.round(opticsSettings.chromatic)+'%',
    sceneGrainValue:Math.round(opticsSettings.grain)+'%',
    sceneSharpnessValue:Math.round(opticsSettings.sharpness)+'%',
    sceneDistortionValue:Math.round(opticsSettings.distortion)+'%',
    sceneShadowLiftValue:Math.round(opticsSettings.shadowLift)+'%',
    sceneHighlightCompressionValue:Math.round(opticsSettings.highlightCompression)+'%',
    sceneFocusDistanceValue:Math.round(opticsSettings.focusDistance)+' m',
    sceneApertureValue:'f/'+Number(opticsSettings.aperture).toFixed(1),
    sceneSunIntensityValue:getEffectiveSunIntensityLux().toLocaleString('ru-RU')+' lux',
    sceneSunRotationValue:Math.round(opticsSettings.sunRotation)+'°',
    sceneAmbientFillValue:Math.round(opticsSettings.ambientFill)+'%'
  };
  Object.entries(values).forEach(([id,value])=>{const el=document.getElementById(id);if(el)el.textContent=value;});
   const fxStatus=document.getElementById('sceneLookFxStatus');
   if(fxStatus){
     const live=!!opticsSettings.enabled;
     fxStatus.textContent=live?(opticsSettings.bokeh?'FX LIVE · DOF':'FX LIVE'):'FX BYPASSED';
     fxStatus.classList.toggle('is-off',!live);
     fxStatus.classList.toggle('has-dof',live&&!!opticsSettings.bokeh);
   }
   updateSceneLookRangeFill();
   syncEffectiveSunIntensityControls();
}
function updateOpticsControls() {
  camera.fov=opticsSettings.cameraFov;
  camera.updateProjectionMatrix();
  renderer.toneMapping={
    aces:THREE.ACESFilmicToneMapping,
    agx:THREE.AgXToneMapping,
    reinhard:THREE.ReinhardToneMapping,
    linear:THREE.LinearToneMapping
  }[opticsSettings.toneMapping]??THREE.ACESFilmicToneMapping;
  // Exposure is a scene-wide output transform in the WebGPU RenderPipeline.
  // Never divide it by the lux label: that darkens the sky, albedo and every material.
  renderer.toneMappingExposure=BASE_TONE_MAPPING_EXPOSURE*Math.pow(2,opticsSettings.exposure);
  sunAzimuthOffset=opticsSettings.sunRotation;
  syncSolarCalendarControls();
  ambientFillScale=opticsSettings.ambientFill/100;
  sunEnabled=opticsSettings.sunEnabled;
  const shadowSizes=[1024,2048,4096];
  const shadowSize=shadowSizes[opticsSettings.shadowQuality]||2048;
  if(sun.shadow.mapSize.x!==shadowSize||sun.shadow.mapSize.y!==shadowSize){
    if(sun.shadow.map){sun.shadow.map.dispose();sun.shadow.map=null;}
    sun.shadow.mapSize.set(shadowSize,shadowSize);
  }
  cameraOptics.setOptions({
    enabled:opticsSettings.enabled,
    bloomEnabled:opticsSettings.bloomEnabled,
    bloom:opticsSettings.bloom/100,
    bloomThreshold:opticsSettings.bloomThreshold,
    flare:opticsSettings.flare,
    flareStrength:opticsSettings.flareStrength/100,
    dirtEnabled:opticsSettings.dirtEnabled,
    dirt:opticsSettings.dirt/100,
    bokeh:opticsSettings.bokeh,
    focusDistance:opticsSettings.focusDistance,
    aperture:opticsSettings.aperture,
    vignetteEnabled:opticsSettings.vignetteEnabled,
    vignette:opticsSettings.vignette/100,
    chromaticEnabled:opticsSettings.chromaticEnabled,
    chromatic:opticsSettings.chromatic/100,
    grainEnabled:opticsSettings.grainEnabled,
    grain:opticsSettings.grain/100,
    sharpnessEnabled:opticsSettings.sharpnessEnabled,
    sharpness:opticsSettings.sharpness/100,
    distortionEnabled:opticsSettings.distortionEnabled,
    distortion:opticsSettings.distortion/100,
    shadowLift:opticsSettings.shadowLift/100,
    highlightCompression:opticsSettings.highlightCompression/100,
    focusMode:opticsSettings.focusMode,
    temperature:opticsSettings.temperature,
    tint:opticsSettings.tint/100,
    contrast:opticsSettings.contrast/100,
    saturation:opticsSettings.saturation/100,
    quality:opticsSettings.quality
  });
  syncSceneLookControls();
  syncWeatherSunIntensityControl();
  updateDaylight(state.dayTime);
}
if(weatherSunIntensityInput){
  // The mode defines sun intensity; keep a listener only to reassert the locked display.
  weatherSunIntensityInput.addEventListener('input',()=>syncEffectiveSunIntensityControls());
}
function applyOpticsSettings({persist=true,markDirty=true}={}) {
  updateOpticsControls();
  if(persist)persistOpticsSettings();
  if(markDirty)markClientProjectDirty('настройки камеры и рендеринга');
}
let activeSceneLookTab='camera';
let treeAreaDrawing=false,treeAreaDraftPoints=[];
function bindSceneHierarchyTabs(){const tabs=[...document.querySelectorAll("#sceneHierarchyPanel [data-hierarchy-tab]")],panels=[...document.querySelectorAll("#sceneHierarchyPanel [data-hierarchy-panel]")];if(!tabs.length||!panels.length)return;function activate(name){tabs.forEach(t=>{const active=t.dataset.hierarchyTab===name;t.classList.toggle("active",active);t.setAttribute("aria-selected",String(active));});panels.forEach(p=>{p.hidden=p.dataset.hierarchyPanel!==name;});}tabs.forEach(t=>t.addEventListener("click",()=>activate(t.dataset.hierarchyTab)));activate("project");}
function bindSceneLookTabs(){
  const tabs=[...document.querySelectorAll('#sceneEditorPanel [data-look-tab]')];
  const panels=[...document.querySelectorAll('#sceneEditorPanel [data-look-panel]')];
  if(!tabs.length||!panels.length)return;
  const activate=(name,{focus=false}={})=>{
    if(!tabs.some(tab=>tab.dataset.lookTab===name))name='camera';
    const previousTab=activeSceneLookTab;
    activeSceneLookTab=name;
    tabs.forEach(tab=>{
      const selected=tab.dataset.lookTab===name;
      tab.classList.toggle('active',selected);
      tab.setAttribute('aria-selected',String(selected));
      tab.tabIndex=selected?0:-1;
      if(selected&&focus)tab.focus();
    });
    panels.forEach(panel=>{
      const selected=panel.dataset.lookPanel===name;
      panel.hidden=!selected;
      panel.classList.toggle('active',selected);
    });
    const title=document.getElementById('sceneLookPanelTitle');
    const subtitle=document.getElementById('sceneLookPanelSubtitle');
    const labels={
      general:['GENERAL · OBJECT SETTINGS','TRANSFORM · METADATA · PROJECT TOOLS'],
      materials:['MATERIALS & PBR','MATERIAL SLOTS · MAPS · PRESETS'],
      environment:['ENVIRONMENT & LIGHTING','WEATHER · SUN · SHADOWS'],
      camera:['CAMERA · LENS & OPTICS','FRAMING · EXPOSURE · FOCUS · IMAGE CHARACTER · POST-PROCESSING'],
      color:['COLOR GRADING','TONAL RESPONSE & COLOR'],
      render:['RENDER PIPELINE','OUTPUT TRANSFORM & GPU QUALITY'],
      layers:['РЕДАКТОР СЛОЁВ','ОЧЕРЕДЬ 1 · ОЧЕРЕДЬ 2 · СЛОИ АНАЛИЗА'],
      trees:['TREE PLACEMENT AREAS','FOREST DISTRIBUTION · WORLD X/Z'],
      spawn:['SKIER SPAWN POINTS','10 START SLOTS · POSITION & DIRECTION'],
      'ski-lifts':['SKI LIFTS','CHAIRLIFT VISIBILITY · SPEED · CHAIR DISTRIBUTION · ROUTES'],
      annotations:['PROJECT ANNOTATIONS & ANALYTICS','3D HOTSPOTS · CAMERA EYE / TARGET · GEOMETRY METRICS']
    };
    const copy=labels[name]||['SCENE EDITOR','OBJECTS · MATERIALS · VISUAL SETTINGS'];
    if(title)title.textContent=copy[0];
    if(subtitle)subtitle.textContent=copy[1];
    const resetButton=document.getElementById('sceneLookReset');
    if(resetButton)resetButton.hidden=name==='general'||name==='materials'||name==='trees'||name==='spawn'||name==='layers'||name==='ski-lifts'||name==='annotations';
    if(name==='trees')updateTreeAreaPanel();
    if(name==='annotations')projectAnnotationSystem.onTabActivated();
    if(previousTab==='spawn'&&name!=='spawn'&&skierSpawnPlacementStep)cancelSkierSpawnPlacement();
    updateTreeAreaOverlayVisibility();
  };
  tabs.forEach((tab,index)=>{
    tab.addEventListener('click',()=>activate(tab.dataset.lookTab));
    tab.addEventListener('keydown',event=>{
      const key=event.key;
      if(!['ArrowLeft','ArrowRight','Home','End'].includes(key))return;
      event.preventDefault();
      let next=index;
      if(key==='ArrowRight')next=(index+1)%tabs.length;
      if(key==='ArrowLeft')next=(index-1+tabs.length)%tabs.length;
      if(key==='Home')next=0;
      if(key==='End')next=tabs.length-1;
      activate(tabs[next].dataset.lookTab,{focus:true});
    });
  });
  activate(activeSceneLookTab);
}
function bindSceneLookControls() {
  const numeric={
    sceneCameraFov:'cameraFov',sceneExposure:'exposure',sceneWhiteBalance:'temperature',
    sceneTint:'tint',sceneContrast:'contrast',sceneSaturation:'saturation',
    sceneBloom:'bloom',sceneBloomThreshold:'bloomThreshold',sceneFlare:'flareStrength',
    sceneDirt:'dirt',sceneVignette:'vignette',sceneChromatic:'chromatic',
    sceneGrain:'grain',sceneSharpness:'sharpness',sceneDistortion:'distortion',
    sceneShadowLift:'shadowLift',sceneHighlightCompression:'highlightCompression',
    sceneFocusDistance:'focusDistance',sceneAperture:'aperture',
    sceneSunIntensity:'sunIntensity',sceneSunRotation:'sunRotation',
    sceneAmbientFill:'ambientFill',sceneShadowQuality:'shadowQuality'
  };
  Object.entries(numeric).forEach(([id,key])=>{
    const input=document.getElementById(id);
    if(!input)return;
    input.addEventListener('input',()=>{
      opticsSettings[key]=Number(input.value);
      applyOpticsSettings();
    });
    input.addEventListener('change',()=>{
      opticsSettings[key]=Number(input.value);
      applyOpticsSettings();
    });
  });
  [['sceneToneMapping','toneMapping'],['sceneQuality','quality'],['sceneFocusMode','focusMode']].forEach(([id,key])=>{
    const input=document.getElementById(id);
    if(input)input.addEventListener('change',()=>{opticsSettings[key]=input.value;applyOpticsSettings();});
  });
  [['sceneOpticsEnabled','enabled'],['sceneBloomEnabled','bloomEnabled'],['sceneFlareEnabled','flare'],
   ['sceneDirtEnabled','dirtEnabled'],['sceneVignetteEnabled','vignetteEnabled'],
   ['sceneChromaticEnabled','chromaticEnabled'],['sceneDistortionEnabled','distortionEnabled'],
   ['sceneGrainEnabled','grainEnabled'],['sceneSharpnessEnabled','sharpnessEnabled'],
   ['sceneBokeh','bokeh'],['sceneSunEnabled','sunEnabled']].forEach(([id,key])=>{
    const input=document.getElementById(id);
    if(input)input.addEventListener('change',()=>{opticsSettings[key]=input.checked;applyOpticsSettings();});
  });
}
function applyOpticsSettingsFromProject(saved) {
  if(!saved||typeof saved!=='object')return;
  const numericKeys={
    bloom:[0,100],bloomThreshold:[0.1,2],flareStrength:[0,100],dirt:[0,100],
    focusDistance:[5,500],aperture:[1.4,16],vignette:[0,100],chromatic:[0,100],
    grain:[0,100],sharpness:[0,100],distortion:[0,100],shadowLift:[0,100],
    highlightCompression:[0,100],temperature:[3200,9000],tint:[-100,100],
    contrast:[60,160],saturation:[0,160],exposure:[-2,2],cameraFov:[30,90],
    sunIntensity:[0,300],ambientFill:[0,200],shadowQuality:[0,2]
  };
  Object.entries(numericKeys).forEach(([key,[min,max]])=>{
    if(Number.isFinite(Number(saved[key])))opticsSettings[key]=THREE.MathUtils.clamp(Number(saved[key]),min,max);
  });
  if(Number.isFinite(Number(saved.northOffset))){
    opticsSettings.sunRotation=THREE.MathUtils.clamp(Number(saved.northOffset),0,360);
  }
  ['enabled','bloomEnabled','flare','dirtEnabled','bokeh','vignetteEnabled','chromaticEnabled','distortionEnabled','grainEnabled','sharpnessEnabled','sunEnabled'].forEach(key=>{if(typeof saved[key]==='boolean')opticsSettings[key]=saved[key];});
  if(['aces','agx','reinhard','linear'].includes(saved.toneMapping))opticsSettings.toneMapping=saved.toneMapping;
  if(['target','manual'].includes(saved.focusMode))opticsSettings.focusMode=saved.focusMode;
  if(['performance','balanced','high','cinematic'].includes(saved.quality))opticsSettings.quality=saved.quality;
  applyOpticsSettings({persist:true,markDirty:false});
}
bindSceneHierarchyTabs();
bindSceneLookTabs();
document.querySelectorAll('#sceneEditorPanel .scene-look-panel input[type="range"]').forEach(input=>{
  input.addEventListener('input',updateSceneLookRangeFill);
  input.addEventListener('change',updateSceneLookRangeFill);
});
bindSceneLookControls();
document.getElementById('sceneLookReset').addEventListener('click',()=>{
  Object.assign(opticsSettings,{
    enabled:true,bloomEnabled:false,bloom:0,bloomThreshold:0.78,flare:false,flareStrength:0,
    dirtEnabled:false,dirt:0,bokeh:false,focusDistance:48,focusMode:'target',aperture:4,
    vignetteEnabled:false,vignette:0,chromaticEnabled:false,chromatic:0,
    grainEnabled:false,grain:0,sharpnessEnabled:false,sharpness:0,
    distortionEnabled:false,distortion:0,shadowLift:0,highlightCompression:0,
    temperature:6500,tint:0,contrast:100,saturation:100,exposure:0,cameraFov:55,
    toneMapping:'linear',quality:'balanced',sunIntensity:100,sunRotation:254,
    ambientFill:100,sunEnabled:true,shadowQuality:1
  });
  applyOpticsSettings();
  weatherSystem.setPreset('light');
  weatherSystem.setVolumetrics(true);
  updateWeatherControls();
  persistWeatherSettings();
  markClientProjectDirty('сброс Scene Look');
});
function setWeatherPanelOpen(open) {
  const app = document.getElementById('app');
  app.classList.toggle('weather-open', !!open);
  syncSlopeAnalysisLabelRendererVisibility();
  weatherToggle.classList.toggle('active', !!open);
  weatherToggle.setAttribute('aria-expanded', String(!!open));
}
weatherToggle.addEventListener('click', () => setWeatherPanelOpen(!document.getElementById('app').classList.contains('weather-open')));
weatherClose.addEventListener('click', () => setWeatherPanelOpen(false));

document.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    if (document.getElementById('app').classList.contains('weather-open')) setWeatherPanelOpen(false);
  }
});
updateOpticsControls();
try {
  const savedWeather = JSON.parse(localStorage.getItem('preview219:' + WEATHER_STORAGE_KEY) || 'null');
  let legacyWeather=null;
  if(!savedWeather){
    for(const legacyKey of LEGACY_WEATHER_STORAGE_KEYS){
      const stored=JSON.parse(localStorage.getItem('preview219:' + legacyKey)||'null');
      if(stored){legacyWeather=stored;break;}
    }
  }
  const weatherToRestore=savedWeather||legacyWeather;
  if(!weatherToRestore){weatherSystem.setPreset('light');persistWeatherSettings();}
  if(weatherToRestore){
    if(legacyWeather){
      const wasOldDefaultClear=legacyWeather.preset==='clear'&&Number(legacyWeather.clouds??0)<=0.01;
      if(wasOldDefaultClear){
        weatherSystem.setPreset('light');
      }else if(legacyWeather.preset==='custom'){
        weatherSystem.setCustom(legacyWeather);
      }else if(WeatherSystem.PRESETS[legacyWeather.preset]){
        weatherSystem.setPreset(legacyWeather.preset);
      }else{
        // Keep old partly/cloudy/overcast presets at their saved numeric values.
        weatherSystem.setCustom(legacyWeather);
      }
      persistWeatherSettings();
    }else if(savedWeather.preset==='custom'){
      weatherSystem.setCustom(savedWeather);
    }else if(WeatherSystem.PRESETS[savedWeather.preset]){
      weatherSystem.setPreset(savedWeather.preset);
    }else{
      // Preserve previously saved presets that are no longer offered in the UI.
      weatherSystem.setCustom(savedWeather);
    }
    if(typeof weatherToRestore.volumetrics==='boolean'){
      weatherSystem.setVolumetrics(weatherToRestore.volumetrics);
      if(legacyWeather)persistWeatherSettings();
    }
  }
} catch (error) {
  console.warn('Не удалось восстановить настройки погоды; используется лёгкая облачность.', error);
}
updateDaylight(state.dayTime);
updateWeatherControls();

let sceneViewMaxDistance = 4000;
let targetDist = null;
renderer.domElement.addEventListener('wheel', ev=>{
  if(state.mode !== 'overview') return;
  ev.preventDefault();
  const dir = new THREE.Vector3().subVectors(camera.position, controls.target);
  let d = dir.length();
  const factor = Math.exp(ev.deltaY * 0.0012);
  d = THREE.MathUtils.clamp(d * factor, 30, sceneViewMaxDistance);
  targetDist = d;
}, { passive:false });

let resizeRaf = 0;
let lastViewWidth = 0, lastViewHeight = 0;
function syncViewportSize() {
  const rect = view.getBoundingClientRect();
  const width = Math.max(1, Math.round(rect.width));
  const height = Math.max(1, Math.round(rect.height));
  if (width === lastViewWidth && height === lastViewHeight) return;
  lastViewWidth = width; lastViewHeight = height;
  // A viewport resize must preserve the skier's low-resolution render profile.
  const pixelRatio = resolveViewportPixelRatio(width,height,!!skierPerformanceRestore);
  if (renderer.getPixelRatio() !== pixelRatio) renderer.setPixelRatio(pixelRatio);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  renderer.setSize(width, height);
  cameraOptics.setSize(width, height);
  labelRenderer.setSize(width, height);
}
function scheduleViewportResize() {
  if (resizeRaf) cancelAnimationFrame(resizeRaf);
  resizeRaf = requestAnimationFrame(() => {
    resizeRaf = 0;
    syncViewportSize();
  });
}
window.addEventListener('resize', scheduleViewportResize, { passive:true });
window.visualViewport?.addEventListener('resize', scheduleViewportResize, { passive:true });
window.addEventListener('orientationchange', scheduleViewportResize, { passive:true });
if (typeof ResizeObserver !== 'undefined') {
  const viewResizeObserver = new ResizeObserver(scheduleViewportResize);
  viewResizeObserver.observe(view);
}
scheduleViewportResize();

const dbgEl = document.getElementById('debug');
function dbg(msg){ dbgEl.textContent += msg + "\n"; }
function clearOptimizerDebug(){ dbgEl.textContent=''; }
const bust = () => '?t=' + Date.now();
const assetManager = new THREE.LoadingManager();
let assetToken = Date.now();
assetManager.setURLModifier(url => {
  if (/\.bin(\?|$)/i.test(url)) return url + (url.includes('?') ? '&' : '?') + 't=' + assetToken;
  return url;
});
const loader = new GLTFLoader(assetManager);
const fbxLoader = new FBXLoader(assetManager);

function prepareFbxMaterials(root,{preserveSlopeAlbedo=false}={}){
  const converted=new Map();
  const canonicalBySourceName=new Map();
  const sourceNameKey=source=>{
    const name=String(source?.name||'').split('::').pop().trim().toLowerCase();
    return name||'';
  };
  const convert=source=>{
    if(!source)return source;
    if(converted.has(source))return converted.get(source);
    const sourceName=sourceNameKey(source);
    // FBX material IDs may be duplicated by Maya per mesh while retaining the
    // same shader name. Within one FBX, that name represents one shared slot.
    if(sourceName&&canonicalBySourceName.has(sourceName)){
      const canonical=canonicalBySourceName.get(sourceName);
      converted.set(source,canonical);
      return canonical;
    }
    if(source.isMeshStandardMaterial){
      source.userData={
        ...(source.userData||{}),
        ...(source.name?{gradeOptimizerFbxSourceMaterialName:source.name}:{})
      };
      converted.set(source,source);
      if(sourceName)canonicalBySourceName.set(sourceName,source);
      return source;
    }
    const shininess=Number(source.shininess);
    const roughness=Number.isFinite(shininess)&&shininess>0
      ?THREE.MathUtils.clamp(Math.sqrt(2/(shininess+2)),0.08,1)
      :0.85;
    const color=source.color?.clone?.()||new THREE.Color(0xffffff);
    const emissive=source.emissive?.clone?.()||new THREE.Color(0x000000);
    let map=source.map||null;
    let emissiveMap=source.emissiveMap||null;
    let albedoRecovery='';
    if(preserveSlopeAlbedo&&Math.max(color.r,color.g,color.b)<0.025){
      if(map){
        color.set(0xffffff);
        albedoRecovery='white-base-for-diffuse-map';
      }else if(emissiveMap){
        map=emissiveMap.clone();
        map.colorSpace=THREE.SRGBColorSpace;
        map.needsUpdate=true;
        emissiveMap=null;
        color.set(0xffffff);
        albedoRecovery='emissive-map-recovered-as-base-color-map';
      }else if(Math.max(emissive.r,emissive.g,emissive.b)>0.025){
        color.copy(emissive);
        emissive.setRGB(0,0,0);
        albedoRecovery='emissive-color-recovered-as-base-color';
      }
    }
    const material=new THREE.MeshStandardMaterial({
      color,map,normalMap:source.normalMap||null,bumpMap:source.bumpMap||null,
      alphaMap:source.alphaMap||null,displacementMap:source.displacementMap||null,
      emissive,emissiveMap,
      opacity:Number.isFinite(source.opacity)?source.opacity:1,
      transparent:!!source.transparent,side:source.side??THREE.FrontSide,
      wireframe:!!source.wireframe,vertexColors:!!source.vertexColors,roughness,metalness:0
    });
    material.name=source.name||'Material';
    material.userData={
      ...(source.userData||{}),
      fbxSourceMaterialType:source.type||'unknown',
      ...(source.name?{gradeOptimizerFbxSourceMaterialName:source.name}:{}),
      ...(albedoRecovery?{gradeOptimizerAlbedoRecovery:albedoRecovery}:{})
    };
    if(source.bumpScale!==undefined)material.bumpScale=source.bumpScale;
    if(source.displacementScale!==undefined)material.displacementScale=source.displacementScale;
    if(source.displacementBias!==undefined)material.displacementBias=source.displacementBias;
    converted.set(source,material);
    if(sourceName)canonicalBySourceName.set(sourceName,material);
    return material;
  };
  root.traverse(object=>{
    if(!object.isMesh||!object.material)return;
    object.material=Array.isArray(object.material)?object.material.map(convert):convert(object.material);
  });
  return {sourceMaterials:converted.size,sharedNames:canonicalBySourceName.size};
}

function isImportedShadowCasterExcluded(object,root){
  const names=[];
  for(let current=object;current;current=current.parent){
    if(current.name)names.push(current.name);
    if(current===root)break;
  }
  const normalized=names.join(' ')
    .replace(/([a-z0-9])([A-Z])/g,'$1 $2')
    .replace(/([A-Za-z])([0-9])/g,'$1 $2')
    .replace(/[^a-z0-9]+/gi,' ')
    .toLowerCase();
  return /\b(?:lift|chairlift|gondola|support|pylon|tower|bench|benches|seat|seating|tree|pine|spruce|fir|forest|vegetation)\b/.test(normalized);
}

function configureImportedShadowMeshes(root,{stageOne=false}={}){
  const stats={
    meshCount:0,directCasterCount:0,shadowProxyCount:0,shadowTriangleCount:0,
    skippedMixedMeshes:0,unclassifiedMeshes:0,excludedCasterCount:0
  };
  if(!root||typeof root.traverse!=='function')return stats;
  const meshes=[],previousProxies=[];
  root.traverse(object=>{
    if(object.userData?.gradeOptimizerStageOneShadowProxy)previousProxies.push(object);
    else if(object.isMesh&&object.geometry?.attributes?.position)meshes.push(object);
  });
  previousProxies.forEach(proxy=>{
    proxy.parent?.remove(proxy);
    proxy.geometry?.dispose?.();
    proxy.material?.dispose?.();
    proxy.customDepthMaterial?.dispose?.();
    proxy.customDistanceMaterial?.dispose?.();
  });
  if(!stageOne){
    meshes.forEach(object=>{
      const excludedFromShadowCasting=isImportedShadowCasterExcluded(object,root);
      object.castShadow=!excludedFromShadowCasting;
      object.receiveShadow=true;
      stats.meshCount++;
      if(excludedFromShadowCasting)stats.excludedCasterCount=(stats.excludedCasterCount||0)+1;
    });
    return stats;
  }

  const getPathSurfaceKind=object=>{
    let current=object,pathKind='';
    while(current){
      const kind=classifyStageOneSurfaceKind(current.name);
      if(kind==='angled')return 'angled';
      if(kind==='slopes'&&!pathKind)pathKind='slopes';
      current=current.parent;
    }
    return pathKind;
  };

  const casterExamples=[];
  meshes.forEach(object=>{
    stats.meshCount++;
    object.castShadow=false;
    object.receiveShadow=true;
    const materials=Array.isArray(object.material)?object.material:[object.material];
    const pathKind=getPathSurfaceKind(object);
    const classifyMaterial=material=>{
      const metadataKind=classifyStageOneSurfaceKind(material?.userData?.gradeOptimizerStageOneSurfaceKind);
      const sourceKind=classifyStageOneSurfaceKind(material?.userData?.gradeOptimizerFbxSourceMaterialName);
      const nameKind=classifyStageOneSurfaceKind(material?.name);
      // A specifically named AngledSlopes node is stronger evidence than a
      // generic or inherited material label on that node.
      return pathKind==='angled'?'angled':metadataKind||sourceKind||nameKind||pathKind;
    };
    const elementCount=object.geometry.index?.count??object.geometry.attributes.position.count;
    const selected=selectStageOneEmbankmentShadowGroups({
      groups:object.geometry.groups||[],materials,elementCount
    },classifyMaterial);

    if(!selected.wholeGeometry&&!selected.groups.length){
      const hasAngledMaterial=materials.some(material=>classifyMaterial(material)==='angled');
      if(hasAngledMaterial&&materials.length>1)stats.skippedMixedMeshes++;
      else stats.unclassifiedMeshes++;
      return;
    }

    const materialKinds=materials.map(classifyMaterial);
    const selectedElements=selected.wholeGeometry
      ?elementCount
      :selected.groups.reduce((sum,group)=>sum+group.count,0);
    const allGeometryIsAngled=
      (materials.length===1&&materialKinds[0]==='angled')||
      selected.wholeGeometry||
      (selectedElements>=elementCount&&materialKinds.every(kind=>kind==='angled'));

    if(allGeometryIsAngled){
      object.castShadow=true;
      materials.forEach(material=>{if(material)material.shadowSide=THREE.DoubleSide;});
      stats.directCasterCount++;
      stats.shadowTriangleCount+=Math.floor(elementCount/3);
      if(casterExamples.length<8)casterExamples.push({name:object.name||'(unnamed)',mode:'direct',triangles:Math.floor(elementCount/3)});
      return;
    }

    // A mixed-material mesh must be physically reduced to the selected
    // AngledSlopes triangles. Geometry groups alone are not sufficient when
    // the proxy has one material: Three.js then draws the whole geometry.
    const shadowGeometry=extractStageOneEmbankmentShadowGeometry(THREE,object.geometry,selected);
    if(!shadowGeometry){
      stats.skippedMixedMeshes++;
      return;
    }
    const shadowMaterial=new THREE.MeshBasicMaterial({
      colorWrite:false,depthWrite:false,depthTest:true,side:THREE.DoubleSide,fog:false,toneMapped:false
    });
    shadowMaterial.shadowSide=THREE.DoubleSide;
    const proxy=new THREE.Mesh(shadowGeometry,shadowMaterial);
    proxy.name=(object.name||'Stage1Mesh')+'_GO_EmbankmentShadow';
    proxy.userData.gradeOptimizerStageOneShadowProxy=true;
    proxy.castShadow=true;
    proxy.receiveShadow=false;
    proxy.frustumCulled=object.frustumCulled;
    proxy.renderOrder=object.renderOrder;
    proxy.customDepthMaterial=new THREE.MeshDepthMaterial({
      depthPacking:THREE.RGBADepthPacking,
      side:THREE.DoubleSide
    });
    object.add(proxy);
    stats.shadowProxyCount++;
    stats.shadowTriangleCount+=selected.triangleCount;
    if(casterExamples.length<8)casterExamples.push({
      name:object.name||'(unnamed)',mode:'filtered-proxy',triangles:selected.triangleCount
    });
  });
  const report={
    ...stats,
    casterSource:'AngledSlopes-material-or-node',
    regularSlopesCastShadows:false,
    materialSummary:root.userData?.gradeOptimizerStageOneMaterials||null,
    groupCompaction:root.userData?.gradeOptimizerStageOneGroupCompaction||null,
    casterExamples
  };
  root.userData=root.userData||{};
  root.userData.gradeOptimizerShadowParticipation=report;
  console.info('[Grade Optimizer] Stage1 embankment shadow casters:',report);
  return stats;
}
function isMayaStageOneFbx(root,fileName=''){
  const source=String(fileName||'').toLowerCase();
  if(/(?:slopes[_ -]?)?stage[_ -]?1(?:[^0-9]|$)/i.test(source))return true;
  let hasStageOneGroup=false;
  const surfaceNames=[];
  root?.traverse?.(node=>{
    const name=String(node.name||'');
    if(/slopes[_ -]*stage[_ -]*1/i.test(name))hasStageOneGroup=true;
    if(name)surfaceNames.push(name);
    const materials=node.isMesh?(Array.isArray(node.material)?node.material:[node.material]):[];
    materials.forEach(material=>{
      if(material?.name)surfaceNames.push(material.name);
    });
  });
  // Some FBX exports keep only the two real Maya surface names (Slopes and
  // AngledSlopes) and omit the old ZZ aliases / Stage1 group from the hierarchy.
  return hasStageOneGroup||hasStageOneSurfaceMaterialPair(surfaceNames);
}

function applyStageOneSurfaceMaterials(root){
  if(!root||typeof root.traverse!=='function')return {slopes:0,angled:0,materialCount:0};
  const counts={slopes:0,angled:0};
  let meshCount=0,materialSlots=0;
  const canonicalMaterials=new Map();
  const classify=classifyStageOneSurfaceKind;
  const canonicalFor=(source,kind)=>{
    if(!source||!source.color)return source;
    let material=canonicalMaterials.get(kind);
    if(!material){
      material=source.clone();
      material.name=kind==='slopes'?'Slopes':'AngledSlopes';
      // The Stage 1 FBX intentionally has two surface classes. Duplicate
      // Maya aliases (including pasted__ materials and converted OpenPBR
      // slots inherited from the Slopes_Stage1 group) share one material.
      material.color.set(kind==='slopes'?0xffffff:0x383838);
      material.map=null;
      material.emissiveMap=null;
      material.emissive?.setRGB?.(0,0,0);
      if('emissiveIntensity' in material)material.emissiveIntensity=0;
      material.vertexColors=false;
      material.userData={
        ...(material.userData||{}),
        gradeOptimizerStageOneSurfaceKind:kind
      };
      material.needsUpdate=true;
      canonicalMaterials.set(kind,material);
    }
    counts[kind]++;
    return material;
  };
  const visit=(object,inheritedKind='')=>{
    const objectKind=classify(object.name)||inheritedKind;
    if(object.isMesh&&object.material){
      meshCount++;
      const materials=Array.isArray(object.material)?object.material:[object.material];
      materialSlots+=materials.length;
      const next=materials.map(material=>{
        const materialName=String(material?.name||'');
        const kind=classify(materialName)||objectKind||(/openpbr/i.test(materialName)?'slopes':'');
        return kind?canonicalFor(material,kind):material;
      });
      object.material=Array.isArray(object.material)?next:next[0];
    }
    object.children?.forEach(child=>visit(child,objectKind));
  };
  visit(root);
  const summary={
    ...counts,
    meshCount,materialSlots,
    materialCount:canonicalMaterials.size,
    materialNames:[...canonicalMaterials.values()].map(material=>material.name)
  };
  root.userData=root.userData||{};
  root.userData.gradeOptimizerStageOneMaterials=summary;
  console.info('[Grade Optimizer] Consolidated Stage 1 materials:',summary);
  return summary;
}

function normalizeStageOneMayaHierarchy(root){
  if(!root||typeof root.getObjectByName!=='function')return null;
  const sketchfabGroup=root.getObjectByName('ToSketchfab');
  if(!sketchfabGroup)return null;

  const removedOffset=sketchfabGroup.position.toArray();
  const normalizedNodes=[];
  root.traverse(node=>{
    if(node===root)return;
    const previous=node.scale.toArray();
    if(previous.some(value=>Math.abs(value-1)>1e-4)){
      normalizedNodes.push({name:node.name||'(unnamed)',scale:previous});
      node.scale.set(1,1,1);
    }
  });
  sketchfabGroup.position.set(0,0,0);
  root.updateMatrixWorld(true,true);
  const result={
    strategy:'normalize-ToSketchfab-CADScale-hierarchy',
    removedGroup:'ToSketchfab',
    removedOffset,
    normalizedScaleNodeCount:normalizedNodes.length,
    normalizedScaleNodes:normalizedNodes
  };
  root.userData=root.userData||{};
  root.userData.gradeOptimizerFbxNormalization=result;
  console.info('[Grade Optimizer] Normalized Maya Stage1 FBX hierarchy:',result);
  return result;
}

const webGpuFallbackMaterials=new Map();
let webGpuMaterialAudit={visited:0,supported:0,converted:0,unsupported:[]};
function ensureWebGpuCompatibleMaterials(root){
  if(!root?.traverse)return webGpuMaterialAudit;
  const library=renderer.library;
  root.traverse(object=>{
    if(!object.isMesh||!object.material)return;
    const convert=source=>{
      if(!source)return source;
      webGpuMaterialAudit.visited++;
      if(source.isNodeMaterial||library?.getMaterialNodeClass?.(source.type)){
        webGpuMaterialAudit.supported++;
        return source;
      }
      if(webGpuFallbackMaterials.has(source))return webGpuFallbackMaterials.get(source);
      // WebGPU cannot compile arbitrary ShaderMaterial/RawShaderMaterial GLSL.
      // Keep the source's standard PBR inputs and use a renderer-supported
      // material so imported infrastructure remains visible and editable.
      const material=new THREE.MeshStandardMaterial({
        color:source.color?.clone?.()||new THREE.Color(0xffffff),
        map:source.map||null,
        alphaMap:source.alphaMap||null,
        normalMap:source.normalMap||null,
        bumpMap:source.bumpMap||null,
        roughnessMap:source.roughnessMap||null,
        metalnessMap:source.metalnessMap||null,
        emissiveMap:source.emissiveMap||null,
        emissive:source.emissive?.clone?.()||new THREE.Color(0x000000),
        emissiveIntensity:Number.isFinite(Number(source.emissiveIntensity))?Number(source.emissiveIntensity):1,
        roughness:Number.isFinite(Number(source.roughness))?source.roughness:0.85,
        metalness:Number.isFinite(Number(source.metalness))?source.metalness:0,
        opacity:Number.isFinite(Number(source.opacity))?source.opacity:1,
        transparent:!!source.transparent,
        alphaTest:Number(source.alphaTest)||0,
        side:source.side??THREE.FrontSide,
        depthTest:source.depthTest!==false,
        depthWrite:source.depthWrite!==false,
        vertexColors:!!source.vertexColors,
        wireframe:!!source.wireframe,
        fog:source.fog!==false
      });
      material.name=source.name||'WebGPU-compatible material';
      material.userData={
        ...(source.userData||{}),
        gradeOptimizerWebGpuFallbackFrom:source.type||'unknown'
      };
      webGpuFallbackMaterials.set(source,material);
      webGpuMaterialAudit.converted++;
      webGpuMaterialAudit.unsupported.push({name:source.name||'',type:source.type||'unknown'});
      return material;
    };
    object.material=Array.isArray(object.material)?object.material.map(convert):convert(object.material);
  });
  return webGpuMaterialAudit;
}
function configureWebGpuStageOneMaterialProfiles(root){
  const stats=enforceStageOneAngledBlackMaterial(THREE,root);
  if(root){
    root.userData=root.userData||{};
    root.userData.gradeOptimizerWebGpuStageOneMaterialProfile={
      angledMeshes:stats.angledMeshes,
      angledMaterials:stats.angledSlots,
      appearance:'unlit-black',
      toneMapped:false,
      fog:false
    };
  }
  console.info('[Grade Optimizer WebGPU] Stage 1 Angled surfaces locked to unlit black:',stats);
  return stats;
}

function disableMaterialEmissionByDefault(root){
  if(!root||typeof root.traverse!=='function')return 0;
  let affected=0;
  root.traverse(object=>{
    if(!object.isMesh||!object.material)return;
    const materials=Array.isArray(object.material)?object.material:[object.material];
    materials.forEach(material=>{
      if(!material||!('emissiveIntensity' in material))return;
      const userData=material.userData||{};
      const savedStrength=Number.isFinite(userData.gradeOptimizerEmissiveStrength)
        ?Math.max(0,userData.gradeOptimizerEmissiveStrength)
        :Math.max(0,Number(material.emissiveIntensity)||1);
      const enabled=userData.gradeOptimizerEmissiveEnabled===true;
      material.userData={
        ...userData,
        gradeOptimizerEmissiveEnabled:enabled,
        gradeOptimizerEmissiveStrength:savedStrength
      };
      material.emissiveIntensity=enabled?savedStrength:0;
      affected++;
    });
  });
  return affected;
}
async function parseSceneModel(buffer,fileName,resourcePath=''){
  if(/\.fbx$/i.test(String(fileName||''))){
    const root=fbxLoader.parse(buffer,resourcePath||'');
    if(!root)throw new Error('FBX не содержит сцены.');
    const isStageOneSlopes=isMayaStageOneFbx(root,fileName);
    if(isStageOneSlopes)normalizeStageOneMayaHierarchy(root);
    prepareFbxMaterials(root,{preserveSlopeAlbedo:isStageOneSlopes});
    if(isStageOneSlopes){
      applyStageOneSurfaceMaterials(root);
      shareStageOneMaterialsByKind(root);
      configureWebGpuStageOneMaterialProfiles(root);
      let compactedMeshCount=0,groupsBefore=0,groupsAfter=0;
      root.traverse(object=>{
        if(!object.isMesh||!object.geometry)return;
        groupsBefore+=object.geometry.groups?.length||0;
        const result=compactStageOneMaterialGroups(THREE,object);
        if(result.changed)compactedMeshCount++;
        groupsAfter+=object.geometry.groups?.length||0;
      });
      const summary={compactedMeshCount,groupsBefore,groupsAfter,meshCount:0};
      root.traverse(object=>{if(object.isMesh&&object.geometry?.attributes?.position)summary.meshCount++;});
      root.userData.gradeOptimizerStageOneGroupCompaction=summary;
      console.info('[Grade Optimizer] Stage1 material groups compacted:',summary);
    }
    disableMaterialEmissionByDefault(root);
    mergeEquivalentEditorMaterials(root);
    const namedMaterialMerge=mergeImportedMaterialsByName(root);
    if(namedMaterialMerge.mergedSlots){
      console.info('[Grade Optimizer] Shared FBX materials consolidated by source name:',namedMaterialMerge);
    }
    ensureWebGpuCompatibleMaterials(root);
    configureWebGpuStageOneMaterialProfiles(root);
    return {scene:root};
  }
  return await new Promise((resolve,reject)=>loader.parse(buffer,'',gltf=>{
    const sceneRoot=gltf.scene||gltf.scenes?.[0];
    if(isMayaStageOneFbx(sceneRoot,fileName)){
      applyStageOneSurfaceMaterials(sceneRoot);
      shareStageOneMaterialsByKind(sceneRoot);
      configureWebGpuStageOneMaterialProfiles(sceneRoot);
    }
    disableMaterialEmissionByDefault(sceneRoot);
    mergeEquivalentEditorMaterials(sceneRoot);
    const namedMaterialMerge=mergeImportedMaterialsByName(sceneRoot);
    if(namedMaterialMerge.mergedSlots){
      console.info('[Grade Optimizer] Shared GLB materials consolidated by source name:',namedMaterialMerge);
    }
    ensureWebGpuCompatibleMaterials(sceneRoot);
    configureWebGpuStageOneMaterialProfiles(sceneRoot);
    resolve(gltf);
  },reject));
}
const loadGLTF = (url,onProgress) => new Promise((resolve,reject)=>loader.load(url,gltf=>{
  const sceneRoot=gltf?.scene||gltf?.scenes?.[0];
  ensureWebGpuCompatibleMaterials(sceneRoot);
  configureWebGpuStageOneMaterialProfiles(sceneRoot);
  resolve(gltf);
},event=>{if(typeof onProgress==='function')onProgress(event);},reject));
const loadJSON = url => fetch(url).then(r => { if(!r.ok) throw new Error('HTTP '+r.status); return r.json(); });

function alignDir(ref, pts){
  const d1=Math.hypot(ref[0][0]-pts[0][0],ref[0][2]-pts[0][2])+Math.hypot(ref[ref.length-1][0]-pts[pts.length-1][0],ref[ref.length-1][2]-pts[pts.length-1][2]);
  const d2=Math.hypot(ref[0][0]-pts[pts.length-1][0],ref[0][2]-pts[pts.length-1][2])+Math.hypot(ref[ref.length-1][0]-pts[0][0],ref[ref.length-1][2]-pts[0][2]);
  return d2<d1 ? pts.slice().reverse() : pts;
}

const raycaster=new THREE.Raycaster();
const down=new THREE.Vector3(0,-1,0);
let slopeOptimizerHeightLookup=null;
let slopeOptimizerHeightLookupRoot=null;
let slopeOptimizerHeightLookupPromise=null;
let slopeOptimizerHeightLookupPromiseRoot=null;
let sharedTerrainHeightLookupPromise=null;
let sharedTerrainHeightLookupPromiseRoot=null;
async function ensureTerrainHeightLookup(root,options={}){
  if(!root)return null;
  if(state.safetyFenceTerrainLookupRoot===root&&state.safetyFenceTerrainLookup){
    return state.safetyFenceTerrainLookup;
  }
  if(sharedTerrainHeightLookupPromiseRoot===root&&sharedTerrainHeightLookupPromise){
    return sharedTerrainHeightLookupPromise;
  }
  const buildPromise=buildTerrainHeightLookup(THREE,root,{
    cellSize:12,yieldEveryVertices:16000,yieldEveryTriangles:9000,...options
  }).then(lookup=>{
    if(!lookup?.triangleCount)throw new Error('В исходном рельефе не найдены треугольники для индекса высот.');
    if(state.terrain===root||state.baseTerrain===root){
      state.safetyFenceTerrainLookup=lookup;
      state.safetyFenceTerrainLookupRoot=root;
    }
    return lookup;
  }).finally(()=>{
    if(sharedTerrainHeightLookupPromise===buildPromise){
      sharedTerrainHeightLookupPromise=null;
      sharedTerrainHeightLookupPromiseRoot=null;
    }
  });
  sharedTerrainHeightLookupPromise=buildPromise;
  sharedTerrainHeightLookupPromiseRoot=root;
  return buildPromise;
}
function resolveOptimizerTerrainRoot(){
  const active=state.terrain;
  if(active?.isObject3D)return active;
  const base=state.baseTerrain;
  if(base?.isObject3D)return base;
  if(!state.root?.isObject3D)return null;

  const candidates=[];
  state.root.updateWorldMatrix(true,true);
  state.root.traverse(object=>{
    if(!object.isMesh||!object.geometry?.attributes?.position)return;
    object.updateWorldMatrix(true,false);
    const bounds=new THREE.Box3().setFromObject(object);
    if(bounds.isEmpty())return;
    const size=bounds.getSize(new THREE.Vector3());
    const name=[object.name,object.userData?.originalName].filter(Boolean).join(' ');
    const terrainName=/terrain|topo|ground|dem|surface/i.test(name);
    candidates.push({
      object,
      terrainName,
      area:Math.max(0,size.x)*Math.max(0,size.z),
      vertices:object.geometry.attributes.position.count||0
    });
  });
  const namedCandidates=candidates.filter(candidate=>candidate.terrainName);
  const eligible=namedCandidates.length
    ?namedCandidates
    :(candidates.length===1||state.canonicalTerrainLoaded?candidates:[]);
  eligible.sort((a,b)=>b.area-a.area||b.vertices-a.vertices);
  const recovered=eligible[0]?.object||null;
  state.optimizerTerrainResolutionDiagnostics=recovered?{
    reason:'recovered',
    source:namedCandidates.length?'terrain-name-match':'largest-unambiguous-mesh',
    meshCount:candidates.length,
    name:recovered.name||'unnamed'
  }:{
    reason:candidates.length?'ambiguous-root-without-terrain-name':'root-has-no-meshes',
    meshCount:candidates.length
  };
  if(recovered){
    state.terrain=recovered;
    state.baseTerrain=state.baseTerrain||recovered;
    if(!state.baseTerrainMats.length)state.baseTerrainMats=collectTerrainMaterials(recovered);
    console.warn('[Grade Optimizer WebGPU] Recovered terrain mesh from canonical FBX root:',{
      name:recovered.name,vertices:recovered.geometry.attributes.position.count
    });
  }
  return recovered;
}
async function ensureSlopeOptimizerHeightLookup(){
  const root=resolveOptimizerTerrainRoot();
  if(!root){
    const detail=state.canonicalTerrainError
      ?' Ошибка Original Terrain FBX: '+state.canonicalTerrainError
      :'';
    throw new Error('Исходный рельеф ещё не загружен.'+detail);
  }
  if(root===slopeOptimizerHeightLookupRoot&&slopeOptimizerHeightLookup)return slopeOptimizerHeightLookup;
  if(root===slopeOptimizerHeightLookupPromiseRoot&&slopeOptimizerHeightLookupPromise)return slopeOptimizerHeightLookupPromise;
  const buildPromise=ensureTerrainHeightLookup(root,{
    cellSize:12,yieldEveryVertices:12000,yieldEveryTriangles:8000
  }).then(lookup=>{
    if(state.terrain!==root)throw new Error('Рельеф изменился во время построения индекса. Повтори открытие оптимизатора.');
    slopeOptimizerHeightLookup=lookup;
    slopeOptimizerHeightLookupRoot=root;
    console.info('[Grade Optimizer] Optimizer terrain height index ready:',{
      meshes:lookup.meshCount,vertices:lookup.vertexCount,triangles:lookup.triangleCount,
      cells:lookup.cells.size,cellSize:lookup.cellSize,
      sharedWithSafetyFences:state.safetyFenceTerrainLookupRoot===root
    });
    return lookup;
  }).finally(()=>{
    if(slopeOptimizerHeightLookupPromise===buildPromise){
      slopeOptimizerHeightLookupPromise=null;
      slopeOptimizerHeightLookupPromiseRoot=null;
    }
  });
  slopeOptimizerHeightLookupPromise=buildPromise;
  slopeOptimizerHeightLookupPromiseRoot=root;
  return buildPromise;
}
let slopeOptimizerStageOneSurfaceLookup=null;
let slopeOptimizerStageOneSurfaceLookupRoot=null;
let slopeOptimizerStageOneSurfaceLookupSignature='';
let slopeOptimizerStageOneSurfaceLookupPromise=null;
let slopeOptimizerStageOneSurfaceLookupPromiseRoot=null;
let slopeOptimizerStageOneSurfaceLookupPromiseSignature='';
function stageOneRootTransformSignature(root){
  if(!root)return '';
  root.updateWorldMatrix(true,true);
  return (root.matrixWorld?.elements||[]).map(value=>Number(value).toFixed(5)).join(',');
}
function cacheStageOneSurfaceLookup(root,lookup){
  if(!root||!lookup)return null;
  slopeOptimizerStageOneSurfaceLookup=lookup;
  slopeOptimizerStageOneSurfaceLookupRoot=root;
  slopeOptimizerStageOneSurfaceLookupSignature=stageOneRootTransformSignature(root);
  return lookup;
}
function getOptimizerStageOneAsset(){
  return state.importedAssets.find(asset=>{
    if(!asset?.root)return false;
    if(asset.id==='slopes_stage1')return true;
    const names=[asset.name,asset.root.name,asset.meta?.name,asset.meta?.sourceFile];
    return names.some(value=>{
      const normalized=String(value||'').toLowerCase().replace(/[^a-z0-9]+/g,'_');
      return normalized.includes('slopes_stage1')||normalized.includes('slopes_stage_1');
    });
  })||getSafetyFenceStageOneAsset()||null;
}
async function ensureSlopeOptimizerStageOneSurfaceLookup(){
  const asset=getOptimizerStageOneAsset();
  const root=asset?.root;
  if(!root){
    slopeOptimizerStageOneSurfaceLookup=null;
    slopeOptimizerStageOneSurfaceLookupRoot=null;
    slopeOptimizerStageOneSurfaceLookupSignature='';
    return null;
  }
  const signature=stageOneRootTransformSignature(root);
  if(root===slopeOptimizerStageOneSurfaceLookupRoot&&signature===slopeOptimizerStageOneSurfaceLookupSignature&&slopeOptimizerStageOneSurfaceLookup)return slopeOptimizerStageOneSurfaceLookup;
  if(root===slopeOptimizerStageOneSurfaceLookupPromiseRoot&&signature===slopeOptimizerStageOneSurfaceLookupPromiseSignature&&slopeOptimizerStageOneSurfaceLookupPromise)return slopeOptimizerStageOneSurfaceLookupPromise;
  // A Stage 1 surface index improves earthwork accounting, but must never
  // block the optimizer itself. If the imported asset cannot be indexed, keep
  // the normal cut/fill calculation and simply skip the existing-fill mask.
  slopeOptimizerStageOneSurfaceLookup=null;
  slopeOptimizerStageOneSurfaceLookupRoot=null;
  slopeOptimizerStageOneSurfaceLookupSignature='';
  const buildPromise=buildStageOneSlopeSurfaceLookup(THREE,root,{
    cellSize:3.0,yieldEveryTriangles:14000
  }).then(lookup=>{
    if(!state.importedAssets.includes(asset)||asset.root!==root){
      console.warn('[Grade Optimizer] Stage 1 changed during surface indexing; existing-fill mask skipped.');
      return null;
    }
    if(!lookup?.stats?.triangleCount){
      console.warn('[Grade Optimizer] No Stage 1 Slopes / AngledSlopes surface was indexed; optimizer continues without the existing-fill mask.');
      return null;
    }
    cacheStageOneSurfaceLookup(root,lookup);
    console.info('[Grade Optimizer] Stage 1 existing-fill mask ready; removed the +'+(STAGE_ONE_WEB_RENDER_LIFT_METERS*100).toFixed(0)+' cm web-only display lift before comparing with Original Terrain:',lookup.stats);
    return lookup;
  }).catch(error=>{
    console.warn('[Grade Optimizer] Stage 1 existing-fill mask unavailable; optimizer continues without it.',error);
    return null;
  }).finally(()=>{
    if(slopeOptimizerStageOneSurfaceLookupPromise===buildPromise){
      slopeOptimizerStageOneSurfaceLookupPromise=null;
      slopeOptimizerStageOneSurfaceLookupPromiseRoot=null;
      slopeOptimizerStageOneSurfaceLookupPromiseSignature='';
    }
  });
  slopeOptimizerStageOneSurfaceLookupPromise=buildPromise;
  slopeOptimizerStageOneSurfaceLookupPromiseRoot=root;
  slopeOptimizerStageOneSurfaceLookupPromiseSignature=signature;
  return buildPromise;
}
function terrainProjectedWinding(root){
  if(!root)return 1;
  root.updateWorldMatrix(true,true);
  const a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3();
  let positive=0,negative=0,scanned=0;
  root.traverseVisible(object=>{
    if(!object.isMesh||!object.geometry?.attributes?.position||scanned>=12000)return;
    object.updateWorldMatrix(true,false);
    const geometry=object.geometry,positions=geometry.attributes.position,index=geometry.index;
    const count=index?index.count:positions.count;
    const start=Math.max(0,geometry.drawRange?.start||0);
    const end=Math.min(count,Number.isFinite(geometry.drawRange?.count)?start+geometry.drawRange.count:count);
    for(let offset=start;offset+2<end&&scanned<12000;offset+=3){
      const ia=index?index.getX(offset):offset;
      const ib=index?index.getX(offset+1):offset+1;
      const ic=index?index.getX(offset+2):offset+2;
      a.fromBufferAttribute(positions,ia).applyMatrix4(object.matrixWorld);
      b.fromBufferAttribute(positions,ib).applyMatrix4(object.matrixWorld);
      c.fromBufferAttribute(positions,ic).applyMatrix4(object.matrixWorld);
      const orientation=(b.z-a.z)*(c.x-a.x)-(b.x-a.x)*(c.z-a.z);
      if(orientation>1e-10)positive++;
      else if(orientation< -1e-10)negative++;
      scanned++;
    }
  });
  return positive>=negative?1:-1;
}
function terrainY(x,z){
  if(slopeOptimizerHeightLookup&&state.terrain===slopeOptimizerHeightLookupRoot){
    return sampleTerrainHeight(slopeOptimizerHeightLookup,x,z);
  }
  raycaster.set(new THREE.Vector3(x,1e5,z), down);
  const h=raycaster.intersectObject(state.terrain,true);
  return h.length? h[0].point.y : null;
}

// ---------- Snow surface + lightweight test forest ----------
let snowTextures = null;
let treeBillboardMaterial = null;
function updateForestDaylight(daylight) {
  // A restrained albedo-matched emissive lift keeps the atlas readable in
  // daytime without bringing back the old permanently bright night forest.
  forestEmissiveIntensity = 0.035 + THREE.MathUtils.clamp(daylight,0,1) * 0.24;
  treeLightingMaterials.forEach(material => {
    material.emissiveIntensity = forestEmissiveIntensity;
  });
}

const AI_PINE_VARIANTS=[
  'spruce_dense','spruce_slim','spruce_broad','spruce_windswept',
  'fir_compact','fir_layered','fir_irregular','spruce_mountain'
];
let aiPineTextures=null,aiPineTexturesPromise=null;
let forestPlacementCache=null;
function getVisibleSlopeAssets(){
  return state.importedAssets.filter(asset=>
    asset?.meta?.category==='slope'&&asset.root?.visible!==false&&asset.meta?.visible!==false
  );
}
function getStageTwoForestAssets(){
  return (state.importedAssets||[]).filter(asset=>
    asset?.root?.isObject3D&&isStageTwoForestAsset(asset)
  );
}
function slopeAssetsSignature(assets,{includeHiddenRootAssets=false}={}){
  return assets.map(asset=>{
    asset.root.updateWorldMatrix(true,true);
    const bounds=new THREE.Box3().setFromObject(asset.root);
    const parts=[asset.id,asset.root.uuid,...bounds.min.toArray(),...bounds.max.toArray()];
    const visit=object=>{
      if(!object.isMesh||!object.geometry?.attributes?.position)return;
      if(includeHiddenRootAssets){
        let current=object;
        while(current&&current!==asset.root){
          if(current.visible===false)return;
          current=current.parent;
        }
        if(current!==asset.root)return;
      }
      object.updateWorldMatrix(true,false);
      const geometry=object.geometry,position=geometry.attributes.position;
      parts.push(object.uuid,geometry.uuid,position.count,position.version,geometry.index?.count||0,
        ...object.matrixWorld.elements.map(value=>Math.round(value*10000)/10000));
    };
    if(includeHiddenRootAssets)asset.root.traverse(visit);
    else asset.root.traverseVisible(visit);
    return parts.join(':');
  }).join('|');
}
function safetyFenceTerrainSignature(root){
  if(!root)return 'no-terrain';
  root.updateWorldMatrix(true,true);
  const parts=[root.uuid];
  root.traverseVisible(object=>{
    if(!object.isMesh||!object.geometry?.attributes?.position)return;
    object.updateWorldMatrix(true,false);
    const geometry=object.geometry,position=geometry.attributes.position;
    parts.push(object.uuid,geometry.uuid,position.count,position.version,geometry.index?.count||0,
      ...object.matrixWorld.elements.map(value=>Math.round(value*10000)/10000));
  });
  return parts.join(':');
}
function safetyFenceCacheKey(slopeAssets,terrainRoot){
  const source='safety-fences-v6|'+slopeAssetsSignature(slopeAssets)+'|'+safetyFenceTerrainSignature(terrainRoot);
  let hash=2166136261;
  for(let i=0;i<source.length;i++){hash^=source.charCodeAt(i);hash=Math.imul(hash,16777619);}
  return 'safety-fence-v4-'+(hash>>>0).toString(16);
}

function buildSlopeFootprintLookup(baseBounds,assets,{includeHiddenRootAssets=false}={}){
  if(!assets.length)return null;
  const size=baseBounds.getSize(new THREE.Vector3());
  const cellSize=Math.max(12,Math.min(32,Math.max(size.x,size.z)/300));
  const cols=Math.max(1,Math.ceil(size.x/cellSize)),rows=Math.max(1,Math.ceil(size.z/cellSize));
  const cells=new Map(),large=[],edgeMap=new Map(),meshBounds=[];
  const a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3();
  const edgePointKey=(x,z)=>Math.round(x*4)+','+Math.round(z*4);
  const addBoundaryEdge=(p0,p1,targetMap=edgeMap)=>{
    const k0=edgePointKey(p0.x,p0.z),k1=edgePointKey(p1.x,p1.z);
    if(k0===k1)return;
    const key=k0<k1?k0+'|'+k1:k1+'|'+k0;
    const existing=targetMap.get(key);
    if(existing)existing.count++;
    else targetMap.set(key,{ax:p0.x,az:p0.z,bx:p1.x,bz:p1.z,count:1});
  };
  const insert=(ax,az,bx,bz,cx,cz)=>{
    const den=(bz-cz)*(ax-cx)+(cx-bx)*(az-cz);
    if(Math.abs(den)<1e-10)return;
    const triangle={ax,az,bx,bz,cx,cz,den};
    const ix0=Math.max(0,Math.floor((Math.min(ax,bx,cx)-baseBounds.min.x)/cellSize));
    const ix1=Math.min(cols-1,Math.floor((Math.max(ax,bx,cx)-baseBounds.min.x)/cellSize));
    const iz0=Math.max(0,Math.floor((Math.min(az,bz,cz)-baseBounds.min.z)/cellSize));
    const iz1=Math.min(rows-1,Math.floor((Math.max(az,bz,cz)-baseBounds.min.z)/cellSize));
    if(ix1<ix0||iz1<iz0)return;
    if((ix1-ix0+1)*(iz1-iz0+1)>256){large.push(triangle);return;}
    for(let iz=iz0;iz<=iz1;iz++)for(let ix=ix0;ix<=ix1;ix++){
      const key=iz*cols+ix;
      let bucket=cells.get(key);
      if(!bucket){bucket=[];cells.set(key,bucket);}
      bucket.push(triangle);
    }
  };
  for(const asset of assets){
    asset.root.updateWorldMatrix(true,true);
    const visit=object=>{
      if(!object.isMesh||!object.geometry?.attributes?.position)return;
      if(includeHiddenRootAssets){
        // Ignore the phase-controlled root visibility, but still respect hidden
        // child meshes and nested groups inside the Stage 2 model.
        let current=object;
        while(current&&current!==asset.root){
          if(current.visible===false)return;
          current=current.parent;
        }
        if(current!==asset.root)return;
      }
      object.updateWorldMatrix(true,false);
      const geometry=object.geometry,positions=geometry.attributes.position,index=geometry.index;
      if(includeHiddenRootAssets){
        // Triangle coverage is the precise mask. Per-mesh projected bounds are
        // a conservative fallback for open surfaces, non-indexed seams or
        // topology gaps in the dedicated Stage 2 FBX.
        if(!geometry.boundingBox)geometry.computeBoundingBox();
        if(geometry.boundingBox&&!geometry.boundingBox.isEmpty()){
          const meshBox=geometry.boundingBox.clone().applyMatrix4(object.matrixWorld);
          if(Number.isFinite(meshBox.min.x)&&Number.isFinite(meshBox.max.x)&&
             Number.isFinite(meshBox.min.z)&&Number.isFinite(meshBox.max.z)){
            meshBounds.push({
              minX:meshBox.min.x-1.5,maxX:meshBox.max.x+1.5,
              minZ:meshBox.min.z-1.5,maxZ:meshBox.max.z+1.5,
              meshName:object.name||object.uuid
            });
          }
        }
      }
      const count=index?index.count:positions.count;
      for(let offset=0;offset+2<count;offset+=3){
        const ia=index?index.getX(offset):offset;
        const ib=index?index.getX(offset+1):offset+1;
        const ic=index?index.getX(offset+2):offset+2;
        a.fromBufferAttribute(positions,ia).applyMatrix4(object.matrixWorld);
        b.fromBufferAttribute(positions,ib).applyMatrix4(object.matrixWorld);
        c.fromBufferAttribute(positions,ic).applyMatrix4(object.matrixWorld);
        const projectedArea=(b.x-a.x)*(c.z-a.z)-(c.x-a.x)*(b.z-a.z);
        if(Math.abs(projectedArea)<1e-6)continue;
        insert(a.x,a.z,b.x,b.z,c.x,c.z);
        addBoundaryEdge(a,b);addBoundaryEdge(b,c);addBoundaryEdge(c,a);
      }
    };
    if(includeHiddenRootAssets)asset.root.traverse(visit);
    else asset.root.traverseVisible(visit);
  }
  const boundaryEdges=[...edgeMap.values()].filter(edge=>edge.count===1);
  const edgeCellSize=80,edgeCells=new Map(),largeEdges=[];
  for(const edge of boundaryEdges){
    const ix0=Math.floor((Math.min(edge.ax,edge.bx)-baseBounds.min.x)/edgeCellSize);
    const ix1=Math.floor((Math.max(edge.ax,edge.bx)-baseBounds.min.x)/edgeCellSize);
    const iz0=Math.floor((Math.min(edge.az,edge.bz)-baseBounds.min.z)/edgeCellSize);
    const iz1=Math.floor((Math.max(edge.az,edge.bz)-baseBounds.min.z)/edgeCellSize);
    if((ix1-ix0+1)*(iz1-iz0+1)>256){largeEdges.push(edge);continue;}
    for(let iz=iz0;iz<=iz1;iz++)for(let ix=ix0;ix<=ix1;ix++){
      const key=ix+':'+iz;
      let bucket=edgeCells.get(key);if(!bucket){bucket=[];edgeCells.set(key,bucket);}
      bucket.push(edge);
    }
  }
  return {originX:baseBounds.min.x,originZ:baseBounds.min.z,cellSize,cols,rows,cells,large,
    meshBoundsFallback:includeHiddenRootAssets?meshBounds:[],
    edges:boundaryEdges,
    edgeLookup:{originX:baseBounds.min.x,originZ:baseBounds.min.z,cellSize:edgeCellSize,cells:edgeCells,large:largeEdges}};
}
function pointInSlopeTriangle(x,z,t){
  const wa=((t.bz-t.cz)*(x-t.cx)+(t.cx-t.bx)*(z-t.cz))/t.den;
  const wb=((t.cz-t.az)*(x-t.cx)+(t.ax-t.cx)*(z-t.cz))/t.den;
  return wa>=-1e-5&&wb>=-1e-5&&1-wa-wb>=-1e-5;
}
function isTreePointOnSlope(x,z,lookup){
  if(!lookup)return false;
  const ix=Math.floor((x-lookup.originX)/lookup.cellSize);
  const iz=Math.floor((z-lookup.originZ)/lookup.cellSize);
  if(ix>=0&&iz>=0&&ix<lookup.cols&&iz<lookup.rows){
    const bucket=lookup.cells.get(iz*lookup.cols+ix);
    if(bucket&&bucket.some(t=>pointInSlopeTriangle(x,z,t)))return true;
  }
  if(lookup.large.some(t=>pointInSlopeTriangle(x,z,t)))return true;
  return !!lookup.meshBoundsFallback?.some(bounds=>
    x>=bounds.minX&&x<=bounds.maxX&&z>=bounds.minZ&&z<=bounds.maxZ
  );
}
function findNearestSlopeBoundary(x,z,lookup,maxDistance=105){
  const index=lookup?.edgeLookup;
  if(!index||(!index.cells?.size&&!index.large?.length))return null;
  const cx=Math.floor((x-index.originX)/index.cellSize),cz=Math.floor((z-index.originZ)/index.cellSize);
  const radius=Math.ceil(maxDistance/index.cellSize);
  let best=null,bestDistanceSq=maxDistance*maxDistance;
  const tested=new Set();
  const test=edge=>{
    if(tested.has(edge))return;
    tested.add(edge);
    const dx=edge.bx-edge.ax,dz=edge.bz-edge.az,lengthSq=dx*dx+dz*dz;
    const t=lengthSq>1e-8?THREE.MathUtils.clamp(((x-edge.ax)*dx+(z-edge.az)*dz)/lengthSq,0,1):0;
    const px=edge.ax+dx*t,pz=edge.az+dz*t,ex=x-px,ez=z-pz,distanceSq=ex*ex+ez*ez;
    if(distanceSq<bestDistanceSq){bestDistanceSq=distanceSq;best={distance:Math.sqrt(distanceSq),x:px,z:pz,edge};}
  };
  for(let ring=0;ring<=radius;ring++){
    for(let dz=-ring;dz<=ring;dz++)for(let dx=-ring;dx<=ring;dx++){
      if(ring>0&&Math.abs(dx)!==ring&&Math.abs(dz)!==ring)continue;
      const bucket=index.cells.get((cx+dx)+':'+(cz+dz));
      if(bucket)for(const edge of bucket)test(edge);
    }
    if(best&&best.distance<=Math.max(0,ring-1)*index.cellSize)break;
  }
  for(const edge of index.large)test(edge);
  return best;
}
function buildSlopeEdgeCandidates(candidates,slopeFootprint,treeAreas=[],reservedLaneZ=null,maxElevation=FOREST_MIN_ELEVATION_METERS+1){
  if(!slopeFootprint?.edges?.length||!candidates.length)return [];
  const results=[];
  for(const candidate of candidates){
    if(isTreePointOnSlope(candidate.x,candidate.z,slopeFootprint))continue;
    if(treeAreas.length&&!treeAreas.some(area=>pointInPoly(candidate.x,candidate.z,area.points)))continue;
    if(reservedLaneZ!==null&&Math.abs(candidate.z-reservedLaneZ)<35)continue;
    if(candidate.y<FOREST_MIN_ELEVATION_METERS)continue;
    const nearest=findNearestSlopeBoundary(candidate.x,candidate.z,slopeFootprint,FOREST_EDGE_MAX_DISTANCE_METERS+25);
    if(!nearest||nearest.distance<FOREST_EDGE_MIN_DISTANCE_METERS||nearest.distance>FOREST_EDGE_MAX_DISTANCE_METERS)continue;
    results.push({x:candidate.x,y:candidate.y,z:candidate.z,edgeDistance:nearest.distance});
  }
  // Balance piste proximity with elevation: high terrain gets priority without losing the piste-edge focus.
  results.sort((a,b)=>{
    const scoreA=(a.edgeDistance/FOREST_EDGE_MAX_DISTANCE_METERS)*0.48+(1-forestElevationDensity(a.y,maxElevation))*0.52;
    const scoreB=(b.edgeDistance/FOREST_EDGE_MAX_DISTANCE_METERS)*0.48+(1-forestElevationDensity(b.y,maxElevation))*0.52;
    return scoreA-scoreB||forestPlacementRandom(a.x,a.z,73)-forestPlacementRandom(b.x,b.z,73);
  });
  return results;
}
function forestPlacementRandom(x,z,salt=0){
  const value=Math.sin(x*12.9898+z*78.233+salt*37.719)*43758.5453;
  return value-Math.floor(value);
}
function buildSlopeEdgeTreePlacements(edgeCandidates,densityPercent,baseTrees,maxElevation=FOREST_MIN_ELEVATION_METERS+1){
  const density=normalizeForestEdgeDensity(densityPercent)/100;
  if(density<=0||!edgeCandidates.length)return [];
  const maxTrees=Math.round(FOREST_EDGE_TREE_TARGET_PER_100_PERCENT*density);
  const minSpacing=Math.max(4.1,10.5-(density-1)*2.8);
  const cellSize=18,occupied=new Map(),edgeTrees=[];
  const addOccupied=tree=>{
    const cx=Math.floor(tree.x/cellSize),cz=Math.floor(tree.z/cellSize),key=cx+':'+cz;
    let bucket=occupied.get(key);if(!bucket){bucket=[];occupied.set(key,bucket);}
    bucket.push(tree);
  };
  const canPlace=candidate=>{
    const cx=Math.floor(candidate.x/cellSize),cz=Math.floor(candidate.z/cellSize);
    for(let dz=-1;dz<=1;dz++)for(let dx=-1;dx<=1;dx++){
      const bucket=occupied.get((cx+dx)+':'+(cz+dz));
      if(bucket&&bucket.some(tree=>Math.hypot(tree.x-candidate.x,tree.z-candidate.z)<minSpacing))return false;
    }
    return true;
  };
  for(const tree of baseTrees)addOccupied(tree);
  const keepByBand=[0.99,0.66,0.20];
  for(let index=0;index<edgeCandidates.length&&edgeTrees.length<maxTrees;index++){
    const candidate=edgeCandidates[index];
    const band=candidate.edgeDistance<20?0:candidate.edgeDistance<45?1:2;
    const chance=Math.min(1,density*keepByBand[band]*forestElevationDensity(candidate.y,maxElevation));
    if(forestPlacementRandom(candidate.x,candidate.z,band+401)>chance||!canPlace(candidate))continue;
    const random=forestPlacementRandom(candidate.z,candidate.x,band+917);
    const height=6.8+random*7.8;
    const tree={x:candidate.x,y:candidate.y,z:candidate.z,height,
      width:height*(0.44+forestPlacementRandom(candidate.x,candidate.z,band+1201)*0.12),edgeSprite:true};
    edgeTrees.push(tree);addOccupied(tree);
  }
  return edgeTrees;
}
function loadAiPineTextures(){
  if(!aiPineTexturesPromise){
    aiPineTexturesPromise=(async()=>{
      const atlas=await new THREE.TextureLoader().loadAsync('./assets/trees/snowy_conifer_atlas.webp');
      const image=atlas.image;
      const cellWidth=Math.floor(image.width/4);
      const cellHeight=Math.floor(image.height/2);
      if(image.width!==1632||image.height!==1200){
        throw new Error('Unexpected OpenAI tree atlas dimensions: '+image.width+'x'+image.height);
      }

      // Crop each tree into its own canvas before mipmap generation.
      // This prevents mip levels from blending pixels from neighbouring atlas cells.
      aiPineTextures=AI_PINE_VARIANTS.map((name,index)=>{
        const column=index%4;
        const row=Math.floor(index/4);
        const canvas=document.createElement('canvas');
        canvas.width=cellWidth;
        canvas.height=cellHeight;
        const context=canvas.getContext('2d');
        if(!context)throw new Error('Cannot create canvas for '+name);
        context.clearRect(0,0,cellWidth,cellHeight);
        context.drawImage(
          image,
          column*cellWidth,row*cellHeight,cellWidth,cellHeight,
          0,0,cellWidth,cellHeight
        );
        const texture=new THREE.CanvasTexture(canvas);
        texture.colorSpace=THREE.SRGBColorSpace;
        texture.wrapS=THREE.ClampToEdgeWrapping;
        texture.wrapT=THREE.ClampToEdgeWrapping;
        texture.generateMipmaps=true;
        texture.minFilter=THREE.LinearMipmapLinearFilter;
        texture.magFilter=THREE.LinearFilter;
        texture.anisotropy=Math.min(8,getRendererMaxAnisotropy());
        texture.name='OpenAI_Generated_'+name;
        return texture;
      });
      atlas.dispose();
      return aiPineTextures;
    })().catch(error=>{
      console.warn('OpenAI snowy-tree atlas did not load; procedural forest fallback remains active.',error);
      aiPineTexturesPromise=null;
      return null;
    });
  }
  return aiPineTexturesPromise;
}
const TERRAIN_SNOW_TILE_METERS=120;

function makeSnowTextures() {
  if (snowTextures) return snowTextures;
  const size=512;
  const colorCanvas=document.createElement('canvas');
  colorCanvas.width=colorCanvas.height=size;
  const colorCtx=colorCanvas.getContext('2d');
  const colorImage=colorCtx.createImageData(size,size);

  // Smooth, tileable, low-frequency snow variation. The old per-pixel random
  // grain and high-frequency bump map shimmered across the kilometre-scale
  // source terrain when the camera moved or the surface was minified.
  // All waves repeat on the same 512-texel grid. Wrap negative phases too.
  const mask=size-1;
  const sine=Float64Array.from({length:size},(_,i)=>Math.sin(2*Math.PI*i/size));
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const i=(y*size+x)*4;
    const shade=sine[(2*x+y)&mask]*1.65+sine[(x-3*y)&mask]*1.15
      +sine[(4*x+2*y+size/4)&mask]*0.55;
    colorImage.data[i]=Math.max(0,Math.min(255,232+shade));
    colorImage.data[i+1]=Math.max(0,Math.min(255,240+shade));
    colorImage.data[i+2]=Math.max(0,Math.min(255,247+shade));
    colorImage.data[i+3]=255;
  }
  colorCtx.putImageData(colorImage,0,0);

  // Stage 1 gets its own snow albedo: narrow 7.8 cm grooming ribs plus a
  // broader 31 cm light/shade rhythm. The base terrain keeps the smooth map.
  const corduroyCanvas=document.createElement('canvas');
  corduroyCanvas.width=corduroyCanvas.height=size;
  const corduroyCtx=corduroyCanvas.getContext('2d');
  const corduroyImage=corduroyCtx.createImageData(size,size);
  const ridgeAt=y=>sine[(64*y+size/4)&mask];
  const ribShades=Float64Array.from({length:32},(_,y)=>ridgeAt(y)*5+sine[(16*y+size/4)&mask]*4);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const i=(y*size+x)*4;
    const ribShade=ribShades[y%32];
    // Lift the groomed snow albedo slightly toward clean white without
    // changing the smoother Original Terrain material.
    corduroyImage.data[i]=Math.max(0,Math.min(255,colorImage.data[i]+4+ribShade));
    corduroyImage.data[i+1]=Math.max(0,Math.min(255,colorImage.data[i+1]+4+ribShade));
    corduroyImage.data[i+2]=Math.max(0,Math.min(255,colorImage.data[i+2]+3+ribShade));
    corduroyImage.data[i+3]=255;
  }
  corduroyCtx.putImageData(corduroyImage,0,0);

  const bumpCanvas=document.createElement('canvas');
  bumpCanvas.width=bumpCanvas.height=size;
  const bumpCtx=bumpCanvas.getContext('2d');
  const bumpImage=bumpCtx.createImageData(size,size);
  // Coherent, seamless 8-pixel corduroy ribs (about 7.8 cm on the ground).
  // This texture is consumed only by the Stage 1 material named Slopes;
  // Original Terrain receives low-frequency albedo without this bump.
  // The height pattern repeats every 64 columns and 8 rows.
  for(let y=0;y<8;y++){
    const row=y*size*4;
    for(let x=0;x<64;x++){
      const i=row+x*4;
      const value=128+42*ridgeAt(y)+0.72*sine[(8*x+64*y)&mask];
      bumpImage.data[i]=bumpImage.data[i+1]=bumpImage.data[i+2]=value;
      bumpImage.data[i+3]=255;
    }
    for(let x=64;x<size;x*=2)bumpImage.data.copyWithin(row+x*4,row,row+x*4);
  }
  for(let y=8;y<size;y*=2)bumpImage.data.copyWithin(y*size*4,0,y*size*4);
  bumpCtx.putImageData(bumpImage,0,0);
  const bump=new THREE.CanvasTexture(bumpCanvas);
  bump.name='GO_Stage1_Slopes_Corduroy_Bump';
  bump.colorSpace=THREE.NoColorSpace;
  bump.wrapS=bump.wrapT=THREE.RepeatWrapping;
  bump.repeat.set(24,24);
  bump.generateMipmaps=true;
  bump.minFilter=THREE.LinearMipmapLinearFilter;
  bump.magFilter=THREE.LinearFilter;
  bump.anisotropy=Math.min(8,getRendererMaxAnisotropy());

  const map=new THREE.CanvasTexture(colorCanvas);
  map.name='GO_Terrain_Snow_LowFrequency_Albedo';
  map.colorSpace=THREE.SRGBColorSpace;
  map.wrapS=map.wrapT=THREE.RepeatWrapping;
  map.generateMipmaps=true;
  map.minFilter=THREE.LinearMipmapLinearFilter;
  map.magFilter=THREE.LinearFilter;
  map.anisotropy=Math.min(8,getRendererMaxAnisotropy());

  const slopesMap=new THREE.CanvasTexture(corduroyCanvas);
  slopesMap.name='GO_Stage1_Slopes_Corduroy_Albedo';
  slopesMap.colorSpace=THREE.SRGBColorSpace;
  slopesMap.wrapS=slopesMap.wrapT=THREE.RepeatWrapping;
  slopesMap.repeat.set(24,24);
  slopesMap.generateMipmaps=true;
  slopesMap.minFilter=THREE.LinearMipmapLinearFilter;
  slopesMap.magFilter=THREE.LinearFilter;
  slopesMap.anisotropy=Math.min(8,getRendererMaxAnisotropy());

  // The smooth map is used by Original Terrain; the explicit rib map and bump
  // are applied only to the semantic Stage 1 Slopes material.
  snowTextures={map,bump,slopesMap};
  return snowTextures;
}

function setTerrainSnowMaterial(mesh, metersPerLocalUnit = 1) {
  const geometry=mesh.geometry;
  const position=geometry&&geometry.attributes&&geometry.attributes.position;
  if(!position)return;
  const uv=new Float32Array(position.count*2);
  // One subtle, seamless snow-variation tile spans 120 metres.
  for(let i=0;i<position.count;i++){
    uv[i*2]=position.getX(i)*metersPerLocalUnit/TERRAIN_SNOW_TILE_METERS;
    uv[i*2+1]=position.getZ(i)*metersPerLocalUnit/TERRAIN_SNOW_TILE_METERS;
  }
  geometry.setAttribute('uv',new THREE.BufferAttribute(uv,2));
  const tex=makeSnowTextures();
  const material=new THREE.MeshStandardMaterial({
    // Give only the Queue 1 demo's Original Terrain a soft sage-green cast.
    color:QUEUE1_DEMO_MODE?0xb9dda8:0xffffff,
    map:tex.map,
    roughness:1,
    metalness:0,
    side:THREE.DoubleSide,
    emissive:0x000000,
    emissiveIntensity:0
  });
  material.userData={
    gradeOptimizerEmissiveEnabled:false,
    gradeOptimizerEmissiveStrength:1,
    gradeOptimizerTerrainTexture:'low-frequency-snow-albedo-only'
  };
  mesh.material=material;
  mesh.receiveShadow=true;
  state.terrainMats.push(material);
}

function applySnowCorduroyToStageOneAsset(root) {
  const textures=makeSnowTextures();
  const report=applyStageOneSnowCorduroy(THREE,root,{
    map:textures.slopesMap,
    bumpMap:textures.bump,
    bumpScale:0.12,
    tileMeters:TERRAIN_SNOW_TILE_METERS
  });
  if(report.meshCount){
    console.info('[Grade Optimizer WebGPU] Snow corduroy assigned to Stage 1 Slopes material only:',report);
  }
  return report;
}

function makePineTextures() {
  const width=256, height=512;
  const canvas=document.createElement('canvas');
  canvas.width=width; canvas.height=height;
  const ctx=canvas.getContext('2d');
  const cx=128;

  // Trunk and layered conifer silhouette, with small snowy branch highlights.
  const trunk=ctx.createLinearGradient(115,0,143,0);
  trunk.addColorStop(0,'#382f2a'); trunk.addColorStop(0.45,'#765b43'); trunk.addColorStop(1,'#302b29');
  ctx.fillStyle=trunk;
  ctx.beginPath(); ctx.moveTo(119,490); ctx.lineTo(121,275); ctx.lineTo(136,275); ctx.lineTo(140,490); ctx.closePath(); ctx.fill();

  const greens=['#477d58','#538b63','#60996d','#3e724f','#6b9d70'];
  for (let layer=0;layer<5;layer++) {
    const top=24+layer*63;
    const base=105+layer*58;
    const half=31+layer*18;
    const grad=ctx.createLinearGradient(0,top,0,base);
    grad.addColorStop(0,greens[layer]);
    grad.addColorStop(1,layer%2?'#315b40':'#356448');
    ctx.fillStyle=grad;
    ctx.beginPath();
    ctx.moveTo(cx,top);
    ctx.lineTo(cx-half*0.55,top+27);
    ctx.lineTo(cx-half*0.37,top+26);
    ctx.lineTo(cx-half,base-8);
    ctx.lineTo(cx-half*0.56,base-2);
    ctx.lineTo(cx-half*0.72,base+8);
    ctx.lineTo(cx,base-4);
    ctx.lineTo(cx+half*0.72,base+8);
    ctx.lineTo(cx+half*0.56,base-2);
    ctx.lineTo(cx+half,base-8);
    ctx.lineTo(cx+half*0.37,top+26);
    ctx.lineTo(cx+half*0.55,top+27);
    ctx.closePath(); ctx.fill();

    ctx.strokeStyle='rgba(218,238,229,0.42)';
    ctx.lineWidth=3.2;
    ctx.lineCap='round';
    ctx.beginPath();
    ctx.moveTo(cx-half*0.80,base-10);
    ctx.lineTo(cx-half*0.43,top+34);
    ctx.lineTo(cx-half*0.14,top+7);
    ctx.stroke();
    for (let k=0;k<12;k++) {
      const yy=top+18+Math.random()*Math.max(8,base-top-26);
      const side=Math.random()<0.5?-1:1;
      const xx=cx+side*(8+Math.random()*half*0.72);
      ctx.strokeStyle='rgba(8,28,25,0.22)';
      ctx.lineWidth=1.2;
      ctx.beginPath(); ctx.moveTo(xx,yy); ctx.lineTo(xx+side*7,yy+4); ctx.stroke();
    }
  }

  const map=new THREE.CanvasTexture(canvas);
  map.colorSpace=THREE.SRGBColorSpace;
  map.minFilter=THREE.LinearMipmapLinearFilter;
  map.magFilter=THREE.LinearFilter;
  map.anisotropy=Math.min(4,getRendererMaxAnisotropy());

  // Approximate tangent-space normal map from the cutout silhouette.
  // The alpha gradient gives the card subtle edge lighting rather than a flat plane look.
  const src=ctx.getImageData(0,0,width,height).data;
  const normalCanvas=document.createElement('canvas');
  normalCanvas.width=width; normalCanvas.height=height;
  const nctx=normalCanvas.getContext('2d');
  const nimg=nctx.createImageData(width,height);
  const alpha=(x,y)=> {
    if(x<0||x>=width||y<0||y>=height)return 0;
    return src[(y*width+x)*4+3];
  };
  for(let y=0;y<height;y++) for(let x=0;x<width;x++) {
    const i=(y*width+x)*4;
    const dx=(alpha(x+1,y)-alpha(x-1,y))/255;
    const dy=(alpha(x,y+1)-alpha(x,y-1))/255;
    nimg.data[i]=Math.max(0,Math.min(255,128-dx*42));
    nimg.data[i+1]=Math.max(0,Math.min(255,128+dy*42));
    nimg.data[i+2]=245;
    nimg.data[i+3]=255;
  }
  nctx.putImageData(nimg,0,0);
  const normalMap=new THREE.CanvasTexture(normalCanvas);
  normalMap.minFilter=THREE.LinearMipmapLinearFilter;
  normalMap.magFilter=THREE.LinearFilter;
  treeBillboardMaterial=new THREE.MeshStandardMaterial({
    map, normalMap, normalScale:new THREE.Vector2(0.32,0.32),
    color:0xffffff, emissive:0xffffff, emissiveMap:map, emissiveIntensity:forestEmissiveIntensity,
    roughness:1, metalness:0, side:THREE.DoubleSide,
    alphaTest:0.12, transparent:false
  });
  treeLightingMaterials.push(treeBillboardMaterial);
  return treeBillboardMaterial;
}

let safetyFenceTexture=null;
let safetyFenceTexturePromise=null;
function clearSafetyFences(){
  state.safetyFenceBuildRevision=(state.safetyFenceBuildRevision||0)+1;
  state.safetyFenceBuilding=false;
  if(state.safetyFenceGroup){
    scene.remove(state.safetyFenceGroup);
    state.safetyFenceGroup.traverse(object=>{
      object.geometry?.dispose?.();
      if(object.material){
        const materials=Array.isArray(object.material)?object.material:[object.material];
        materials.forEach(material=>material.dispose?.());
      }
    });
  }
  state.safetyFenceGroup=null;
  state.safetyFenceCount=0;
  syncSafetyFenceControls();
}
async function loadSafetyFenceTexture(){
  if(safetyFenceTexture)return safetyFenceTexture;
  if(!safetyFenceTexturePromise){
    safetyFenceTexturePromise=new THREE.TextureLoader().loadAsync('./assets/safety-fences/orange-safety-net.svg')
      .then(texture=>{
        texture.colorSpace=THREE.SRGBColorSpace;
        texture.wrapS=THREE.ClampToEdgeWrapping;
        texture.wrapT=THREE.ClampToEdgeWrapping;
        texture.generateMipmaps=true;
        texture.minFilter=THREE.LinearMipmapLinearFilter;
        texture.magFilter=THREE.LinearFilter;
        texture.anisotropy=Math.min(8,getRendererMaxAnisotropy());
        texture.name='GO_Orange_Alpine_Safety_Net';
        safetyFenceTexture=texture;
        return texture;
      }).catch(error=>{
        safetyFenceTexturePromise=null;
        console.warn('Safety fence texture could not be loaded:',error);
        throw error;
      });
  }
  return safetyFenceTexturePromise;
}
function resumeSafetyFenceBuildAfterAssetsReady(source='scene-assets-ready'){
  if(STRAIGHT_SLOPES_DEMO_MODE){
    state.safetyFenceBuildDiagnostics={reason:'disabled-for-straight-slopes-demo',source};
    return;
  }
  safetyFenceAutoStartAllowed=true;
  state.safetyFenceBuildDiagnostics={
    reason:'queued',source,curveCount:getSafetyFenceCenterlineRecords().length,
    stageOneAssetFound:!!getSafetyFenceStageOneAsset()
  };
  if(!state.safetyFencesVisible)return;
  const start=()=>{
    if(state.safetyFencesVisible)schedulePisteSafetyFenceBuild();
  };
  if(typeof window.requestIdleCallback==='function')window.requestIdleCallback(start,{timeout:1200});
  else setTimeout(start,350);
}

function schedulePisteSafetyFenceBuild(){
  if(STRAIGHT_SLOPES_DEMO_MODE){
    state.safetyFenceBuildDiagnostics={reason:'disabled-for-straight-slopes-demo'};
    return;
  }
  const curves=getSafetyFenceCenterlineRecords();
  const stageOneAsset=getSafetyFenceStageOneAsset();
  const terrainRoot=state.terrain||state.baseTerrain;
  if(!state.safetyFencesVisible){
    state.safetyFenceBuildDiagnostics={
      reason:'disabled',curveCount:curves.length,stageOneAssetFound:!!stageOneAsset
    };
    return;
  }
  if(state.safetyFenceGroup||state.safetyFenceBuilding)return;
  if(!curves.length||!stageOneAsset?.root){
    const reason=!curves.length?'piste-centerlines-not-loaded':'stage-one-asset-not-found';
    state.safetyFenceBuildDiagnostics={
      reason,curveCount:curves.length,
      stageOneAssetFound:!!stageOneAsset,
      importedAssetCount:state.importedAssets.length,
      candidateIds:state.importedAssets.map(asset=>asset.id||asset.name||'').slice(0,24)
    };
    state.safetyFenceStatus=!curves.length
      ?'Сетки ожидают загрузки центральных линий трасс.'
      :'Сетки ожидают Stage 1. Проверь ID и видимость модели Slopes_Stage1.';
    syncSafetyFenceControls();
    console.warn('[Grade Optimizer WebGPU] Safety-fence build deferred:',state.safetyFenceBuildDiagnostics);
    return;
  }
  state.safetyFenceBuildDiagnostics={
    reason:'building',curveCount:curves.length,stageOneAssetId:stageOneAsset.id||'',
    stageOneAssetName:stageOneAsset.name||stageOneAsset.root.name||''
  };
  state.safetyFenceBuilding=true;
  state.safetyFenceStatus='Подготавливаю поверхность Stage 1 для A/B/C/G/U/T/H…';
  syncSafetyFenceControls();
  const revision=state.safetyFenceBuildRevision;
  const run=async()=>{
    try{
      const surfaceData=await buildStageOneSlopeSurfaceLookup(THREE,stageOneAsset.root,{
        cellSize:3.0,yieldEveryTriangles:10000
      });
      cacheStageOneSurfaceLookup(stageOneAsset.root,surfaceData);
      if(revision!==state.safetyFenceBuildRevision||!state.safetyFencesVisible)return;
      if(!surfaceData)throw new Error('Не удалось прочитать геометрию Stage 1.');
      console.info('[Grade Optimizer] A/B/C/G/U/T/H Stage1 surface index:',surfaceData.stats);

      let terrainLookup=null;
      if(terrainRoot){
        terrainLookup=await ensureTerrainHeightLookup(terrainRoot);
      }
      if(revision!==state.safetyFenceBuildRevision||!state.safetyFencesVisible)return;
      state.safetyFenceTerrainLookup=terrainLookup;
      state.safetyFenceTerrainLookupRoot=terrainLookup?terrainRoot:null;
      const sampleTerrainY=terrainLookup
        ?(x,z)=>sampleTerrainHeight(terrainLookup,x,z)
        :()=>null;
      const allPlacements=[],curveDiagnostics=[];
      for(const curve of curves){
        const candidates=[];
        for(const kind of ['slopes','angled']){
          const surface=surfaceData.byKind[kind];
          if(!surface||(!surface.triangleCount&&!surface.large.length))continue;
          const result=await findCenterlineSafetyFencePlacements(curve,surface,sampleTerrainY,{
            coverageMode:'full',
            stationSpacing:3.5,panelSpacing:3.8,panelWidth:3.5,panelHeight:1.4,
            maxPanels:1200,maxHalfWidth:64,crossSectionStep:0.625,
            maximumPisteWidthMeters:55,
            turnWindowMeters:8,minimumTurnDegrees:20,
            edgeSampleDistance:8,panelTangentWindowMeters:3.5,fenceInsetMeters:1.25,
            yieldEveryStations:18
          });
          candidates.push(result);
          if(revision!==state.safetyFenceBuildRevision||!state.safetyFencesVisible)return;
        }
        candidates.sort((a,b)=>
          (b.diagnostics.surfaceHitRatio||0)-(a.diagnostics.surfaceHitRatio||0)||
          (b.diagnostics.panelCount||0)-(a.diagnostics.panelCount||0));
        const best=candidates[0]||{
          placements:[],
          diagnostics:{curveName:String(curve.name||curve.id||'A/B/C/G/U/T/H'),reason:'no-stage1-surface-material',surfaceHitRatio:0,panelCount:0}
        };
        if((best.diagnostics.surfaceHitRatio||0)>=0.2){
          allPlacements.push(...best.placements);
          curveDiagnostics.push(best.diagnostics);
        }else{
          curveDiagnostics.push({...best.diagnostics,reason:'centerline-not-found-on-stage1-surface'});
        }
      }

      state.safetyFenceAssetStats=curveDiagnostics;
      const finalPlacements=dedupeSafetyFencePlacements(allPlacements,{
        endpointToleranceMeters:2.0,midpointToleranceMeters:1.9,
        parallelDotMinimum:0.82,cellSize:3.0
      });
      const duplicatesRemoved=allPlacements.length-finalPlacements.length;
      console.info('[Grade Optimizer] A/B/C/G/U/T/H full-coverage edge analysis:',{
        curveDiagnostics,rawPanels:allPlacements.length,duplicatesRemoved,finalPanels:finalPlacements.length
      });
      if(revision!==state.safetyFenceBuildRevision||!state.safetyFencesVisible)return;
      if(!finalPlacements.length){
        state.safetyFenceCount=0;
        const matched=curveDiagnostics.some(item=>(item.surfaceHitRatio||0)>=0.2);
        state.safetyFenceStatus=matched
          ?'Для трасс A/B/C/G/U/T/H не осталось секций, прошедших проверку непрерывности и попадания на Stage 1.'
          :'Кривые трасс A/B/C/G/U/T/H не совпали с поверхностью Slopes/AngledSlopes Stage 1. См. диагностику консоли.';
        console.warn('[Grade Optimizer] A/B/C/G/U/T/H safety fences: no panels passed placement rules.',{
          stageOne:surfaceData.stats,terrainAvailable:!!terrainLookup,curveDiagnostics
        });
        return;
      }

      const texture=await loadSafetyFenceTexture();
      if(revision!==state.safetyFenceBuildRevision||!state.safetyFencesVisible)return;
      const result=buildSafetyFenceGroup(THREE,finalPlacements,texture,{visible:shouldRenderSafetyFences()});
      if(!result.group)throw new Error('Не удалось создать InstancedMesh сеток.');
      result.group.name='H_slopes_Full_Coverage_Safety_Fences';
      state.safetyFenceGroup=result.group;
      state.safetyFenceCount=result.count;
      state.safetyFenceBuildDiagnostics={
        reason:'ready',count:result.count,curveCount:curves.length,
        stageOneAssetId:stageOneAsset.id||'',
        coveredCurveCount:curveDiagnostics.filter(item=>(item.surfaceHitRatio||0)>=0.2).length,
        terrainAvailable:!!terrainLookup
      };
      scene.add(result.group);
      const coveredCurves=curveDiagnostics.filter(item=>(item.surfaceHitRatio||0)>=0.2).length;
      state.safetyFenceStatus='Полное покрытие H-склонов: '+result.count+' секций · обе кромки · шаг 3,5 м · дублей удалено '+duplicatesRemoved+
        (terrainLookup?' · рельеф проверен':' · без индекса рельефа');
      console.info('[Grade Optimizer] A/B/C/G/U/T/H full-length safety fences built:',{
        count:result.count,rawCount:allPlacements.length,duplicatesRemoved,
        coveredCurves,totalHCurves:curves.length,terrainAvailable:!!terrainLookup,curveDiagnostics
      });
    }catch(error){
      state.safetyFenceStatus='Ошибка построения сеток A/B/C/G/U/T/H: '+(error?.message||String(error));
      state.safetyFenceBuildDiagnostics={
        reason:'build-failed',message:error?.message||String(error),
        curveCount:curves.length,stageOneAssetId:stageOneAsset?.id||''
      };
      if(revision===state.safetyFenceBuildRevision)console.warn('[Grade Optimizer] A/B/C/G/U/T/H safety fence build failed:',error);
    }finally{
      if(revision===state.safetyFenceBuildRevision){
        state.safetyFenceBuilding=false;
        syncSafetyFenceControls();
      }
    }
  };
  if(typeof requestAnimationFrame==='function')requestAnimationFrame(()=>run());
  else setTimeout(run,0);
}

function clearTestForest() {
  clearSafetyFences();
  state.safetyFenceFootprint=null;
  state.safetyFenceAssets=[];state.safetyFenceAnalysisFootprint=null;state.safetyFenceAssetStats=[];state.safetyFenceTerrainLookup=null;state.safetyFenceTerrainLookupRoot=null;
  state.safetyFenceStatus='Ожидаю анализ видимых склонов.';
  if(state.forestGroup){
    scene.remove(state.forestGroup);
    disposeObjectTree(state.forestGroup);
  }
  if(treeBillboardMaterial) {
    treeBillboardMaterial.map?.dispose();
    treeBillboardMaterial.normalMap?.dispose();
    treeBillboardMaterial.dispose();
    treeBillboardMaterial=null;
  }
  treeLightingMaterials=[];
  state.forestGroup=null;
  state.billboardMesh=null;
  state.billboardMeshes=[];
  state.billboardTrees=[];
  state.forestEdgeSpriteCount=0;
  syncForestEdgeDensityControl();
  lastBillboardCameraX=NaN;lastBillboardCameraZ=NaN;
}

const SKI_CENTER_TREE_CLEARANCE_METERS=20;
function getSkiCenterTreeExclusionBounds(){
  const asset=state.importedAssets.find(item=>{
    const identity=[item?.id,item?.meta?.id,item?.name,item?.meta?.name,item?.root?.name]
      .some(value=>String(value||'').toLowerCase().replace(/[^a-z]/g,'')==='skicenter');
    return identity&&item?.meta?.forestBlocker!==false&&item?.root?.isObject3D;
  });
  if(!asset?.root)return null;
  asset.root.updateWorldMatrix(true,true);
  const bounds=new THREE.Box3().setFromObject(asset.root);
  if(bounds.isEmpty())return null;
  const padding=SKI_CENTER_TREE_CLEARANCE_METERS;
  return {
    minX:bounds.min.x-padding,maxX:bounds.max.x+padding,
    minZ:bounds.min.z-padding,maxZ:bounds.max.z+padding
  };
}
function isWithinSkiCenterTreeExclusion(x,z,bounds){
  return !!bounds&&x>=bounds.minX&&x<=bounds.maxX&&z>=bounds.minZ&&z<=bounds.maxZ;
}

function getSkierSceneCollisionBoxes(){
  const boxes=[];
  for(const asset of state.importedAssets||[]){
    const root=asset?.root;
    if(asset?.meta?.collision!==true||asset.meta.templateOnly||!root?.isObject3D||root.visible===false)continue;
    root.updateWorldMatrix(true,true);
    const bounds=new THREE.Box3().setFromObject(root);
    if(bounds.isEmpty())continue;
    boxes.push({
      minX:bounds.min.x,maxX:bounds.max.x,
      minY:bounds.min.y,maxY:bounds.max.y,
      minZ:bounds.min.z,maxZ:bounds.max.z
    });
  }
  return boxes;
}
function getSkierStaticObstacleBoxes(){
  return [...skiLiftSystem.getSupportCollisionBoxes(),...getSkierSceneCollisionBoxes()];
}

function buildTestForest({reusePlacements=false}={}) {
  if(DEMO_TREES_DISABLED){
    // Demo pages do not build forest geometry; later callbacks cannot bring trees back.
    state.treesVisible=false;
    if(state.forestGroup){
      scene.remove(state.forestGroup);
      disposeObjectTree(state.forestGroup);
    }
    if(treeBillboardMaterial){
      treeBillboardMaterial.map?.dispose();
      treeBillboardMaterial.normalMap?.dispose();
      treeBillboardMaterial.dispose();
      treeBillboardMaterial=null;
    }
    treeLightingMaterials=[];
    state.forestGroup=null;
    state.billboardMesh=null;
    state.billboardMeshes=[];
    state.billboardTrees=[];
    state.forestEdgeSpriteCount=0;
    state.forestBuildDiagnostics={
      reason:QUEUE1_DEMO_MODE?'disabled-for-queue1-demo':'disabled-for-straight-slopes-demo',
      treeCount:0,
      visible:false
    };
    syncTreesVisibility();
    return;
  }
  clearTestForest();
  const forestTerrain=state.baseTerrain?.isObject3D
    ?state.baseTerrain
    :(state.terrain?.isObject3D?state.terrain:resolveOptimizerTerrainRoot());
  if(!forestTerrain){
    state.forestBuildDiagnostics={
      reason:'terrain-not-found',
      rootLoaded:!!state.root,
      canonicalTerrainLoaded:state.canonicalTerrainLoaded,
      canonicalTerrainError:state.canonicalTerrainError||''
    };
    console.warn('[Grade Optimizer WebGPU] Forest build skipped: terrain mesh is unavailable.',state.forestBuildDiagnostics);
    return;
  }
  if(!state.baseTerrain)state.baseTerrain=forestTerrain;
  forestTerrain.updateWorldMatrix(true,true);
  const bounds=new THREE.Box3().setFromObject(forestTerrain);
  const skiCenterTreeExclusionBounds=getSkiCenterTreeExclusionBounds();
  const spanX=bounds.max.x-bounds.min.x;
  const spanZ=bounds.max.z-bounds.min.z;
  const laneZ=bounds.min.z+spanZ*0.187;
  let seed=0x51A1;
  const rnd=()=>{ seed=(seed*1664525+1013904223)>>>0; return seed/4294967296; };
  const desiredCount=FOREST_BACKGROUND_TREE_TARGET,minSpacing=FOREST_BACKGROUND_TREE_MIN_SPACING;
  const xMin=bounds.min.x+spanX*0.025,xMax=bounds.max.x-spanX*0.025;
  const zMin=bounds.min.z+spanZ*0.025,zMax=bounds.max.z-spanZ*0.025;
  const boundsKey=[bounds.min.x,bounds.min.y,bounds.min.z,bounds.max.x,bounds.max.y,bounds.max.z].join('|');
  const hasTreeAreas=state.treeAreas.length>0;
  const areasKey=JSON.stringify(state.treeAreas.map(area=>({id:area.id,points:area.points})));
  const slopeAssets=getVisibleSlopeAssets();
  const slopeKey=slopeAssetsSignature(slopeAssets);
  // Stage 2 is intentionally absent from the visible slope list while Queue 1
  // is active. Its projected mesh footprint must nevertheless stay tree-free.
  const stageTwoForestAssets=getStageTwoForestAssets();
  const stageTwoForestKey=slopeAssetsSignature(stageTwoForestAssets,{includeHiddenRootAssets:true});
  const stageTwoForestFootprint=buildSlopeFootprintLookup(bounds,stageTwoForestAssets,{includeHiddenRootAssets:true});
  const liftTreeExclusionLookup=buildLiftTreeExclusionLookup(state.skiLiftsData,{
    minX:bounds.min.x,minZ:bounds.min.z
  });
  const forestClearanceKey=stageTwoForestKey+'|'+(liftTreeExclusionLookup?.signature||'no-lift-routes');
  let trees=null,slopeFootprint=null,edgeCandidates=[],sampledCandidateCount=0;
  let stageTwoExcludedBaseCandidateCount=0,liftExcludedBaseCandidateCount=0;
  let stageTwoExcludedEdgeCandidateCount=0,liftExcludedEdgeCandidateCount=0;
  if(reusePlacements&&forestPlacementCache?.terrain===forestTerrain&&forestPlacementCache.boundsKey===boundsKey&&
     forestPlacementCache.areasKey===areasKey&&forestPlacementCache.slopeKey===slopeKey&&
     forestPlacementCache.clearanceKey===forestClearanceKey){
    trees=forestPlacementCache.trees.map(tree=>({...tree}));
    slopeFootprint=forestPlacementCache.slopeFootprint||null;
    edgeCandidates=(forestPlacementCache.edgeCandidates||[]).map(candidate=>({...candidate}));
    const exclusion=forestPlacementCache.exclusionDiagnostics||{};
    stageTwoExcludedBaseCandidateCount=Number(exclusion.stageTwoExcludedBaseCandidateCount)||0;
    liftExcludedBaseCandidateCount=Number(exclusion.liftExcludedBaseCandidateCount)||0;
    stageTwoExcludedEdgeCandidateCount=Number(exclusion.stageTwoExcludedEdgeCandidateCount)||0;
    liftExcludedEdgeCandidateCount=Number(exclusion.liftExcludedEdgeCandidateCount)||0;
  }else{
    const meshes=[];
    forestTerrain.traverse(object=>{if(object.isMesh&&object.geometry?.attributes?.position)meshes.push(object);});
    const totalVertices=meshes.reduce((sum,mesh)=>sum+mesh.geometry.attributes.position.count,0);
    if(!totalVertices){
      state.forestBuildDiagnostics={reason:'terrain-has-no-vertices',meshCount:meshes.length,totalVertices};
      console.warn('[Grade Optimizer WebGPU] Forest build skipped: terrain has no vertices.',state.forestBuildDiagnostics);
      return;
    }
    const stride=Math.max(1,Math.ceil(totalVertices/24000));
    const candidates=[],vertex=new THREE.Vector3();
    for(const mesh of meshes){
      mesh.updateWorldMatrix(true,false);
      const positions=mesh.geometry.attributes.position;
      for(let i=0;i<positions.count;i+=stride){
        vertex.fromBufferAttribute(positions,i).applyMatrix4(mesh.matrixWorld);
        if(vertex.x>=xMin&&vertex.x<=xMax&&vertex.z>=zMin&&vertex.z<=zMax&&vertex.y>=FOREST_MIN_ELEVATION_METERS)candidates.push({x:vertex.x,y:vertex.y,z:vertex.z});
      }
    }
    // Tree Area polygons are world-space X/Z; visible piste geometry is excluded.
    slopeFootprint=buildSlopeFootprintLookup(bounds,slopeAssets);
    for(let i=candidates.length-1;i>0;i--){
      const j=Math.floor(rnd()*(i+1));[candidates[i],candidates[j]]=[candidates[j],candidates[i]];
    }
    sampledCandidateCount=candidates.length;
    const rawEdgeCandidates=buildSlopeEdgeCandidates(candidates,slopeFootprint,hasTreeAreas?state.treeAreas:[],hasTreeAreas?null:laneZ,bounds.max.y);
    edgeCandidates=rawEdgeCandidates.filter(candidate=>{
      if(isTreePointOnSlope(candidate.x,candidate.z,stageTwoForestFootprint)){
        stageTwoExcludedEdgeCandidateCount++;return false;
      }
      if(isTreePointInLiftClearance(candidate.x,candidate.z,liftTreeExclusionLookup)){
        liftExcludedEdgeCandidateCount++;return false;
      }
      return true;
    });
    trees=[];
    const occupied=new Map();
    for(const candidate of candidates){
      if(rnd()>forestElevationDensity(candidate.y,bounds.max.y))continue;
      if(hasTreeAreas&&!state.treeAreas.some(area=>pointInPoly(candidate.x,candidate.z,area.points)))continue;
      if(isTreePointOnSlope(candidate.x,candidate.z,slopeFootprint))continue;
      if(isTreePointOnSlope(candidate.x,candidate.z,stageTwoForestFootprint)){
        stageTwoExcludedBaseCandidateCount++;continue;
      }
      if(isTreePointInLiftClearance(candidate.x,candidate.z,liftTreeExclusionLookup)){
        liftExcludedBaseCandidateCount++;continue;
      }
      if(!hasTreeAreas&&Math.abs(candidate.z-laneZ)<27+rnd()*8)continue;
      const cx=Math.floor(candidate.x/minSpacing),cz=Math.floor(candidate.z/minSpacing);
      let tooClose=false;
      for(let dz=-1;dz<=1&&!tooClose;dz++)for(let dx=-1;dx<=1;dx++){
        const bucket=occupied.get((cx+dx)+':'+(cz+dz));
        if(bucket&&bucket.some(tree=>Math.hypot(tree.x-candidate.x,tree.z-candidate.z)<minSpacing)){tooClose=true;break;}
      }
      if(tooClose)continue;
      const height=6+rnd()*5.6;
      const tree={...candidate,height,width:height*(0.44+rnd()*0.10)};
      trees.push(tree);
      const key=cx+':'+cz;let bucket=occupied.get(key);
      if(!bucket){bucket=[];occupied.set(key,bucket);}
      bucket.push(tree);
      if(trees.length>=desiredCount)break;
    }
    forestPlacementCache={terrain:forestTerrain,boundsKey,areasKey,slopeKey,clearanceKey:forestClearanceKey,
      slopeFootprint,
      exclusionDiagnostics:{
        stageTwoExcludedBaseCandidateCount,liftExcludedBaseCandidateCount,
        stageTwoExcludedEdgeCandidateCount,liftExcludedEdgeCandidateCount
      },
      edgeCandidates:edgeCandidates.map(candidate=>({...candidate})),trees:trees.map(tree=>({...tree}))};
  }
  const baseTreesBeforeSkiCenterExclusion=trees.length;
  const edgeCandidatesBeforeSkiCenterExclusion=edgeCandidates.length;
  if(skiCenterTreeExclusionBounds){
    trees=trees.filter(tree=>!isWithinSkiCenterTreeExclusion(tree.x,tree.z,skiCenterTreeExclusionBounds));
    edgeCandidates=edgeCandidates.filter(candidate=>!isWithinSkiCenterTreeExclusion(candidate.x,candidate.z,skiCenterTreeExclusionBounds));
  }
  const skiCenterExcludedBaseTreeCount=baseTreesBeforeSkiCenterExclusion-trees.length;
  const skiCenterExcludedEdgeCandidateCount=edgeCandidatesBeforeSkiCenterExclusion-edgeCandidates.length;
  const baseTreeCount=trees.length;
  const edgeTrees=buildSlopeEdgeTreePlacements(edgeCandidates,state.forestEdgeDensity,trees,bounds.max.y);
  state.forestBuildDiagnostics={
    reason:trees.length?'ready':'no-valid-tree-placements',
    terrain:forestTerrain.name||'terrain',
    bounds:{minY:bounds.min.y,maxY:bounds.max.y,spanX,spanZ},
    sampledCandidates:sampledCandidateCount,
    skiCenterTreeClearanceMeters:skiCenterTreeExclusionBounds?SKI_CENTER_TREE_CLEARANCE_METERS:0,
    skiCenterExcludedBaseTreeCount,skiCenterExcludedEdgeCandidateCount,
    stageTwoAssetCount:stageTwoForestAssets.length,
    stageTwoAssetIds:stageTwoForestAssets.map(asset=>asset.id||asset.meta?.id||asset.root?.name||'unnamed'),
    stageTwoFootprintTriangleCellCount:stageTwoForestFootprint?.cells?.size||0,
    stageTwoFootprintFallbackMeshCount:stageTwoForestFootprint?.meshBoundsFallback?.length||0,
    stageTwoFootprintFallbackBounds:(stageTwoForestFootprint?.meshBoundsFallback||[]).map(bounds=>({
      minX:Math.round(bounds.minX*10)/10,maxX:Math.round(bounds.maxX*10)/10,
      minZ:Math.round(bounds.minZ*10)/10,maxZ:Math.round(bounds.maxZ*10)/10,
      meshName:bounds.meshName
    })),
    stageTwoExcludedBaseCandidateCount,stageTwoExcludedEdgeCandidateCount,
    liftRouteCount:liftTreeExclusionLookup?.routeCount||0,
    liftCorridorSegmentCount:liftTreeExclusionLookup?.segmentCount||0,
    liftStationClearanceCount:liftTreeExclusionLookup?.stationCount||0,
    liftCorridorClearanceMeters:liftTreeExclusionLookup?.corridorClearanceMeters||0,
    liftStationClearanceMeters:liftTreeExclusionLookup?.stationClearanceMeters||0,
    liftExcludedBaseCandidateCount,liftExcludedEdgeCandidateCount,
    baseTreeCount,edgeTreeCount:edgeTrees.length,
    hasTreeAreas,treesVisible:state.treesVisible,optimizeMode:state.optimizeMode
  };
  if(!trees.length)console.warn('[Grade Optimizer WebGPU] Forest has no valid placements:',state.forestBuildDiagnostics);
  trees=trees.concat(edgeTrees);
  state.forestBuildDiagnostics={
    ...state.forestBuildDiagnostics,
    treeCount:trees.length,
    visible:state.treesVisible&&!state.optimizeMode
  };
  // Fence generation includes every A/B/C/G/U/T/H piste centerline in the manifest.
  // Stage 1 remains the shared surface and its mesh child names are irrelevant.
  const centrelineCurves=getSafetyFenceCenterlineRecords();
  const stageOneAsset=getSafetyFenceStageOneAsset();
  state.safetyFenceAssets=stageOneAsset?[stageOneAsset]:[];
  state.safetyFenceAnalysisFootprint=null;
  state.safetyFenceFootprint=null;
  state.safetyFenceCacheKey='';
  state.safetyFenceAssetStats=[];
  state.safetyFenceTerrainLookup=null;state.safetyFenceTerrainLookupRoot=null;
  state.safetyFenceCount=0;
  state.safetyFenceBuilding=false;
  state.safetyFenceStatus=centrelineCurves.length
    ?'A/B/C/G/U/T/H: '+centrelineCurves.map(curve=>curve.name||curve.id||'Без имени').join(', ')+
      ' · Stage 1: '+(stageOneAsset?(stageOneAsset.meta?.name||stageOneAsset.name||stageOneAsset.id):'не найден')+
      ' · Сетки только на поворотах и крутых внешних кромках.'
    :'Центральные кривые трасс A/B/C/G/U/T/H не найдены в manifest.slopeCurves.curves.';
  console.info('[Grade Optimizer] A/B/C/G/U/T/H safety-fence inputs:',{
    curveCount:centrelineCurves.length,
    curves:centrelineCurves.map(curve=>({
      id:curve.id,name:curve.name,points:curve.points.length,sourcePath:curve.sourcePath,
      sourceDigest:curve.sourceDigest||''
    })),
    stageOneAsset:stageOneAsset?{
      id:stageOneAsset.id,name:stageOneAsset.name,sourceFile:stageOneAsset.meta?.sourceFile
    }:null
  });
  syncSafetyFenceControls();
  if(state.safetyFencesVisible&&safetyFenceAutoStartAllowed)schedulePisteSafetyFenceBuild();
  state.forestEdgeSpriteCount=edgeTrees.length;
  syncForestEdgeDensityControl();
  if(!trees.length)return;
  const forest=new THREE.Group();
  forest.visible=state.treesVisible&&!state.optimizeMode;
  forest.name='TestForest_Billboards_LOD';
  state.forestGroup=forest;
  scene.add(forest);

  // A single camera-facing card per tree: no intersecting planes, so no z-fighting.
  if(aiPineTextures&&aiPineTextures.length===AI_PINE_VARIANTS.length){
    const byVariant=AI_PINE_VARIANTS.map(()=>[]);
    trees.forEach(t=>{
      t.variant=Math.floor(rnd()*AI_PINE_VARIANTS.length);
      byVariant[t.variant].push(t);
    });
    const sets=[];
    const dummy=new THREE.Object3D();
    const geometry=new THREE.PlaneGeometry(1,1);
    byVariant.forEach((variantTrees,variantIndex)=>{
      if(!variantTrees.length)return;
      const treeTexture=aiPineTextures[variantIndex].clone();
      const material=new THREE.MeshStandardMaterial({
        map:treeTexture,
        color:0xffffff,
        emissive:0xffffff,
        emissiveMap:treeTexture,
        emissiveIntensity:forestEmissiveIntensity,
        roughness:0.98,
        metalness:0,
        side:THREE.DoubleSide,
        alphaTest:0.10,
        alphaToCoverage:true,
        fog:true,
        depthWrite:true
      });
      treeLightingMaterials.push(material);
      const mesh=new THREE.InstancedMesh(geometry,material,variantTrees.length);
      mesh.name='OpenAI_'+AI_PINE_VARIANTS[variantIndex]+'_CameraFacing';
      mesh.frustumCulled=false;
      mesh.castShadow=false;
      mesh.receiveShadow=false;
      variantTrees.forEach((t,i)=>{
        const scale=t.height*(.92+rnd()*.16);
        t.billboardHeight=scale;
        t.billboardWidth=scale*.64;
        dummy.position.set(t.x,t.y+scale*.5,t.z);
        dummy.rotation.set(0,Math.atan2(camera.position.x-t.x,camera.position.z-t.z),0);
        dummy.scale.set(t.billboardWidth,scale,1);
        dummy.updateMatrix();
        mesh.setMatrixAt(i,dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate=true;
      forest.add(mesh);
      sets.push({mesh,trees:variantTrees,offset:0});
    });
    state.billboardMesh=sets.length?sets[0].mesh:null;
    state.billboardMeshes=sets;
    state.billboardTrees=trees.map(t=>({
      x:t.x,y:t.y,z:t.z,
      height:t.billboardHeight||t.height,
      width:t.billboardWidth||t.width
    }));
    dbg('OpenAI AI-лес: '+trees.length+' деревьев ('+baseTreeCount+' редких фоновых + '+edgeTrees.length+' у трасс · '+FOREST_MIN_ELEVATION_METERS+' м минимум)'+(hasTreeAreas?' · '+state.treeAreas.length+' Tree Areas':'')+' · '+AI_PINE_VARIANTS.length+' вариантов · single camera-facing card');
    return;
  }
  // Procedural fallback while the generated texture is loading.
  const closeTrees=trees.filter((t,i)=>Math.abs(t.z-laneZ)<105 && i%4===0).slice(0,42);
  if(closeTrees.length) {
    const trunkGeo=new THREE.CylinderGeometry(0.08,0.13,1,5);
    const coneGeo=new THREE.ConeGeometry(1,2,6,1);
    const trunkMat=new THREE.MeshStandardMaterial({color:0x8b7055,roughness:1});
    const foliageMat=new THREE.MeshStandardMaterial({
      color:0x4d875c, emissive:0x4d875c, emissiveIntensity:forestEmissiveIntensity, roughness:0.96
    });
    treeLightingMaterials.push(foliageMat);
    const trunkMesh=new THREE.InstancedMesh(trunkGeo,trunkMat,closeTrees.length);
    const lowerMesh=new THREE.InstancedMesh(coneGeo,foliageMat,closeTrees.length);
    const middleMesh=new THREE.InstancedMesh(coneGeo,foliageMat,closeTrees.length);
    const topMesh=new THREE.InstancedMesh(coneGeo,foliageMat,closeTrees.length);
    const dummy=new THREE.Object3D();
    closeTrees.forEach((t,i)=>{
      const h=t.height*1.04;
      dummy.rotation.set(0,rnd()*Math.PI*2,0);
      dummy.position.set(t.x,t.y+h*0.15,t.z);
      dummy.scale.set(0.82,h*0.19,0.82);
      dummy.updateMatrix(); trunkMesh.setMatrixAt(i,dummy.matrix);

      const tiers=[[0.46,0.40,0.43],[0.68,0.33,0.34],[0.86,0.23,0.26]];
      for(const [index,mesh] of [lowerMesh,middleMesh,topMesh].entries()) {
        const tier=tiers[index];
        dummy.position.set(t.x,t.y+h*tier[0],t.z);
        dummy.scale.set(h*tier[1],h*tier[2],h*tier[1]);
        dummy.updateMatrix(); mesh.setMatrixAt(i,dummy.matrix);
      }
      const tint=new THREE.Color().setHSL(0.36+rnd()*0.035,0.28+rnd()*0.10,0.43+rnd()*0.09);
      lowerMesh.setColorAt(i,tint);
      middleMesh.setColorAt(i,tint.clone().offsetHSL(0,0,0.035));
      topMesh.setColorAt(i,tint.clone().offsetHSL(0,0,0.07));
    });
    [trunkMesh,lowerMesh,middleMesh,topMesh].forEach(m=>{
      m.castShadow=false; m.receiveShadow=false; m.frustumCulled=false; forest.add(m);
    });
  }

  const billboardTrees=trees.filter(t=>!closeTrees.includes(t));
  if(billboardTrees.length) {
    const material=makePineTextures();
    const geometry=new THREE.PlaneGeometry(1,1);
    const mesh=new THREE.InstancedMesh(geometry,material,billboardTrees.length);
    mesh.name='Pine_Billboard_Impostors';
    mesh.frustumCulled=false;
    mesh.castShadow=false;
    mesh.receiveShadow=false;
    const dummy=new THREE.Object3D();
    billboardTrees.forEach((t,i)=>{
      dummy.position.set(t.x,t.y+t.height*0.5,t.z);
      dummy.rotation.set(0,rnd()*Math.PI*2,0);
      dummy.scale.set(t.width,t.height,1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i,dummy.matrix);
      // Keep billboard albedo untinted: setColorAt here multiplied an already dark map.
    });
    mesh.instanceMatrix.needsUpdate=true;
    forest.add(mesh);
    state.billboardMesh=mesh;
    state.billboardTrees=billboardTrees.map(t=>({x:t.x,y:t.y,z:t.z,height:t.height,width:t.width}));
  }
  dbg('Лес исходного рельефа: '+trees.length+' деревьев'+(hasTreeAreas?' в '+state.treeAreas.length+' Tree Areas':'')+' · 3D '+closeTrees.length+' · billboard '+billboardTrees.length);
}

const forestUp=new THREE.Vector3(0,1,0);
const forestPosition=new THREE.Vector3();
const forestScale=new THREE.Vector3();
const forestQuaternion=new THREE.Quaternion();
const forestMatrix=new THREE.Matrix4();
let lastBillboardCameraX=NaN,lastBillboardCameraZ=NaN,lastForestBillboardUpdateAt=0;
const FOREST_BILLBOARD_UPDATE_INTERVAL_MS=66;
function updateForestBillboards() {
  const now=performance.now();
  const updateInterval=state.mode==='skier'?100:FOREST_BILLBOARD_UPDATE_INTERVAL_MS;
  if(now-lastForestBillboardUpdateAt<updateInterval)return;
  const cameraX=camera.position.x,cameraZ=camera.position.z;
  if(Number.isFinite(lastBillboardCameraX)&&
     (cameraX-lastBillboardCameraX)**2+(cameraZ-lastBillboardCameraZ)**2<0.0001)return;
  if(state.billboardMeshes?.length){
    state.billboardMeshes.forEach(set=>{
      const trees=set.trees||state.billboardTrees;
      trees.forEach((t,i)=>{
        const height=t.billboardHeight||t.height;
        const width=t.billboardWidth||t.width*1.08;
        const yaw=Math.atan2(camera.position.x-t.x,camera.position.z-t.z)+set.offset;
        forestQuaternion.setFromAxisAngle(forestUp,yaw);
        forestPosition.set(t.x,t.y+height*.5,t.z);
        forestScale.set(width,height,1);
        forestMatrix.compose(forestPosition,forestQuaternion,forestScale);
        set.mesh.setMatrixAt(i,forestMatrix);
      });
      set.mesh.instanceMatrix.needsUpdate=true;
    });
    lastBillboardCameraX=cameraX;lastBillboardCameraZ=cameraZ;lastForestBillboardUpdateAt=now;
    return;
  }
  if(!state.billboardMesh||!state.billboardTrees.length)return;
  state.billboardTrees.forEach((t,i)=>{
    const yaw=Math.atan2(camera.position.x-t.x,camera.position.z-t.z);
    forestQuaternion.setFromAxisAngle(forestUp,yaw);
    forestPosition.set(t.x,t.y+t.height*.5,t.z);
    forestScale.set(t.width,t.height,1);
    forestMatrix.compose(forestPosition,forestQuaternion,forestScale);
    state.billboardMesh.setMatrixAt(i,forestMatrix);
  });
  state.billboardMesh.instanceMatrix.needsUpdate=true;
  lastBillboardCameraX=cameraX;lastBillboardCameraZ=cameraZ;lastForestBillboardUpdateAt=now;
}


function disposeObjectTree(root){
  if(!root)return;
  const geometries=new Set(),materials=new Set(),textures=new Set();
  root.traverse(object=>{
    if(object.geometry)geometries.add(object.geometry);
    const list=Array.isArray(object.material)?object.material:(object.material?[object.material]:[]);
    list.forEach(material=>{
      if(!material)return;
      materials.add(material);
      Object.values(material).forEach(value=>{if(value&&value.isTexture)textures.add(value);});
    });
  });
  textures.forEach(texture=>{
    if(texture.userData?.editorObjectUrl)URL.revokeObjectURL(texture.userData.editorObjectUrl);
    texture.dispose();
  });
  materials.forEach(material=>material.dispose());
  geometries.forEach(geometry=>geometry.dispose());
}
function clearGroup(g){
  if(g){scene.remove(g);disposeObjectTree(g);}
  return null;
}

function applyTerrainLook(){
  // Queue 1 is a presentation demo: tint every active Original Terrain material,
  // including imported/replaced terrain assets. The initial loader-only tint was
  // lost whenever a client manifest activated its own terrain material set.
  if(QUEUE1_DEMO_MODE){
    state.terrainMats.forEach(material=>{
      if(!material)return;
      if(material.color?.setHex)material.color.setHex(0x68d982);
    });
  }
  // Outside optimizer mode Original Terrain is an opaque, depth-writing surface.
  // Reset render-state flags that the Scene Editor or opacity slider may have changed.
  const effectiveOpacity=state.optimizeMode
    ?THREE.MathUtils.clamp(Number(state.terrainOpacity)||0,0,1)
    :1;
  const transparent=state.optimizeMode&&effectiveOpacity<0.999999;
  state.terrainMats.forEach(material=>{
    if(!material)return;
    const programStateChanged=
      material.transparent!==transparent||
      material.side!==THREE.DoubleSide||
      material.blending!==THREE.NormalBlending||
      material.alphaTest!==0||
      ('alphaHash' in material&&material.alphaHash)||
      ('alphaToCoverage' in material&&material.alphaToCoverage);
    material.opacity=effectiveOpacity;
    material.transparent=transparent;
    material.depthWrite=!transparent;
    material.side=THREE.DoubleSide;
    material.blending=THREE.NormalBlending;
    material.alphaTest=0;
    if('alphaHash' in material)material.alphaHash=false;
    if('alphaToCoverage' in material)material.alphaToCoverage=false;
    material.colorWrite=true;
    if(programStateChanged)material.needsUpdate=true;
  });
  if(state.terrain)state.terrain.visible=state.sceneLayer==='original'?true:state.terrainVisible;
  // Original terrain elevations and axis-grade labels are optimizer overlays.
  if(state.terrainLabelsGroup){
    state.terrainLabelsGroup.visible=state.optimizeMode&&state.terrainLabelsVisible;
  }
}
function applyDesignLook(){
  // The designed slope, segment grid, alignment grades and heights are not
  // part of Overview / Skier / Drone presentation.
  if(state.designGroup)state.designGroup.visible=state.optimizeMode&&state.designVisible;
  if(state.labelsGroup)state.labelsGroup.visible=state.optimizeMode&&state.labelsVisible;
}

const clickRay=new THREE.Raycaster();
const ndc=new THREE.Vector2();

function collectVisibleOverviewMeshes(root,targets,seen){
  if(!root||!root.visible||typeof root.traverseVisible!=='function')return;
  root.traverseVisible(object=>{
    if((object.isMesh||object.isLine||object.isPoints)&&object.geometry&&!seen.has(object)){
      seen.add(object);targets.push(object);
    }
  });
}
function getOverviewGeometryTargets(){
  const targets=[],seen=new Set();
  const roots=[state.root];
  if(state.terrain&&state.terrainVisible)roots.push(state.terrain);
  if(state.designGroup&&state.designVisible)roots.push(state.designGroup);
  state.importedAssets.forEach(asset=>{if(asset?.root)roots.push(asset.root);});
  roots.forEach(root=>collectVisibleOverviewMeshes(root,targets,seen));
  return targets;
}
function focusOverviewGeometryAt(clientX,clientY,{touch=false}={}){
  if(state.mode!=='overview'||!controls.enabled)return false;
  const rect=renderer.domElement.getBoundingClientRect();
  if(!rect.width||!rect.height)return false;
  ndc.x=((clientX-rect.left)/rect.width)*2-1;
  ndc.y=-((clientY-rect.top)/rect.height)*2+1;
  clickRay.setFromCamera(ndc,camera);
  const hits=clickRay.intersectObjects(getOverviewGeometryTargets(),false);
  if(!hits.length)return false;

  const currentDistance=camera.position.distanceTo(controls.target);
  // Ignore distant back-faces / stray geometry beyond the current viewing area.
  const maxHitDistance=touch
    ? THREE.MathUtils.clamp(currentDistance*1.35,180,900)
    : THREE.MathUtils.clamp(currentDistance*2.0,250,1800);
  const hit=hits.find(item=>Number.isFinite(item.distance)&&item.distance<=maxHitDistance);
  if(!hit)return false;

  const point=hit.point.clone();
  const direction=camera.position.clone().sub(point);
  if(direction.lengthSq()<1e-8)return false;
  direction.normalize();
  // Re-aim at the selected point without changing the current zoom / camera radius.
  const nextDistance=Math.max(1,currentDistance);
  controls.target.copy(point);
  camera.position.copy(point).addScaledVector(direction,nextDistance);
  camera.lookAt(point);
  camera.updateMatrixWorld(true);
  controls.update();
  targetDist=null;
  return true;
}

// Mouse double-click and touch double-tap share the same geometry picking / focus path.
let lastTouchFocusAt=0;
renderer.domElement.addEventListener('dblclick',event=>{
  // Spawn-placement clicks must never trigger the overview geometry focus picker.
  if(performance.now()-lastSkierSpawnPlacementPointerAt<700)return;
  // Some mobile browsers synthesize dblclick after the two pointer taps.
  if(performance.now()-lastTouchFocusAt<700)return;
  // Place the flag before moving the camera, so both actions use the same clicked point.
  placeSharedFlagFromOverviewClick(event);
  focusOverviewGeometryAt(event.clientX,event.clientY);
});

// OrbitControls can occasionally retain a stale touch pointer after an iOS
// pinch sequence is interrupted (for example by pointercancel/lost capture).
// Reconnect only after the final finger is up; this clears its internal pointer
// registry while preserving the camera, target, zoom limits and touch mappings.
const mobileOverviewTouchPointers=new Set();
let mobileOverviewControlsRecoveryFrame=0;
function scheduleMobileOverviewControlsRecovery(){
  if(!mobileTouch.enabled||state.mode!=='overview')return;
  if(mobileOverviewControlsRecoveryFrame)cancelAnimationFrame(mobileOverviewControlsRecoveryFrame);
  mobileOverviewControlsRecoveryFrame=requestAnimationFrame(()=>{
    mobileOverviewControlsRecoveryFrame=0;
    if(mobileOverviewTouchPointers.size!==0||!mobileTouch.enabled||state.mode!=='overview')return;
    controls.disconnect();
    controls.connect(renderer.domElement);
    renderer.domElement.style.touchAction='none';
  });
}
function trackMobileOverviewPointerStart(event){
  if(event.pointerType==='touch'&&mobileTouch.enabled&&state.mode==='overview'){
    mobileOverviewTouchPointers.add(event.pointerId);
  }
}
function trackMobileOverviewPointerEnd(event){
  if(event.pointerType!=='touch'||!mobileOverviewTouchPointers.has(event.pointerId))return;
  mobileOverviewTouchPointers.delete(event.pointerId);
  if(mobileOverviewTouchPointers.size===0)scheduleMobileOverviewControlsRecovery();
}
renderer.domElement.addEventListener('pointerdown',trackMobileOverviewPointerStart,true);
renderer.domElement.addEventListener('pointerup',trackMobileOverviewPointerEnd,true);
renderer.domElement.addEventListener('pointercancel',trackMobileOverviewPointerEnd,true);
renderer.domElement.addEventListener('lostpointercapture',trackMobileOverviewPointerEnd,true);
function recoverMobileOverviewAfterNativeTouchEnd(event){
  if(!mobileTouch.enabled||state.mode!=='overview'||event.touches?.length!==0)return;
  mobileOverviewTouchPointers.clear();
  scheduleMobileOverviewControlsRecovery();
}
window.addEventListener('touchend',recoverMobileOverviewAfterNativeTouchEnd,{capture:true,passive:true});
window.addEventListener('touchcancel',recoverMobileOverviewAfterNativeTouchEnd,{capture:true,passive:true});
window.addEventListener('blur',()=>{
  mobileOverviewTouchPointers.clear();
  scheduleMobileOverviewControlsRecovery();
});
let overviewTouchStart=null;
let lastOverviewTouchTap=null;
renderer.domElement.addEventListener('pointerdown',event=>{
  if(event.pointerType!=='touch')return;
  if(state.mode!=='overview'||event.isPrimary===false){
    overviewTouchStart=null;lastOverviewTouchTap=null;return;
  }
  overviewTouchStart={
    pointerId:event.pointerId,
    x:event.clientX,
    y:event.clientY,
    maxMove:0,
    time:performance.now()
  };
},{passive:true});
renderer.domElement.addEventListener('pointermove',event=>{
  if(event.pointerType!=='touch'||!overviewTouchStart||event.pointerId!==overviewTouchStart.pointerId)return;
  overviewTouchStart.maxMove=Math.max(
    overviewTouchStart.maxMove,
    Math.hypot(event.clientX-overviewTouchStart.x,event.clientY-overviewTouchStart.y)
  );
},{passive:true});
renderer.domElement.addEventListener('pointerup',event=>{
  if(event.pointerType!=='touch'||!overviewTouchStart||event.pointerId!==overviewTouchStart.pointerId)return;
  const start=overviewTouchStart;
  overviewTouchStart=null;
  const now=performance.now();
  const moved=Math.max(start.maxMove,Math.hypot(event.clientX-start.x,event.clientY-start.y));
  if(state.mode!=='overview'||now-start.time>260||moved>8){
    lastOverviewTouchTap=null;return;
  }
  const previous=lastOverviewTouchTap;
  if(previous&&now-previous.time<=360&&Math.hypot(event.clientX-previous.x,event.clientY-previous.y)<=36){
    lastOverviewTouchTap=null;
    // Touch double-tap performs the same two actions as mouse double-click.
    placeSharedFlagFromOverviewClick(event);
    focusOverviewGeometryAt(event.clientX,event.clientY,{touch:true});
    lastTouchFocusAt=performance.now();
  }else{
    lastOverviewTouchTap={x:event.clientX,y:event.clientY,time:now};
  }
},{passive:true});
renderer.domElement.addEventListener('pointercancel',event=>{
  if(overviewTouchStart?.pointerId===event.pointerId)overviewTouchStart=null;
  lastOverviewTouchTap=null;
});

// ===== Прозрачность лейблов =====
function applyLabelOpacity(){
  const v=(state.labelOpacity===undefined)?1:state.labelOpacity;
  const hide=v<=0;
  optimizerAngleMeshLabelSystem.setOpacity(v);
  optimizerAngleMeshLabelSystem.setVisible(!hide);
  [state.labelsGroup,state.terrainLabelsGroup].forEach(g=>{
    if(!g)return;
    g.traverse(o=>{
      if(o.isSprite&&o.material){
        o.material.opacity=v;
        o.material.transparent=true;
        o.material.depthWrite=false;
        o.visible=!hide;
      }
    });
  });
}

// ===== 3D-линейка =====
let measureMode=false,measurePts=[],measureGroup=null,measureComplete=false,activeSharedMeasureId='',measureTotalLabel=null;
const measureBtn=document.getElementById('measureBtn');
let syncClearTrashButton=()=>{};
function clearMeasure(){
  if(activeSharedMeasureId){
    multiplayerClient?.clearMeasurement(activeSharedMeasureId);
    activeSharedMeasureId='';
  }
  if(measureGroup){
    scene.remove(measureGroup);
    disposeObjectTree(measureGroup);
    measureGroup=null;
  }
  measurePts=[];
  measureComplete=false;
  measureTotalLabel=null;
  syncClearTrashButton();
}
// Ruler geometry and text are camera-optics annotations: the CameraOptics
// overlayMask routes them around exposure, tone mapping, grading, bloom and lens FX.
const MEASURE_LABEL_OPACITY=0.95;
const MEASURE_ANNOTATION_MRT=CAMERA_ANNOTATION_MRT;
function createMeasureAnnotationMaterial(MaterialClass,parameters={}){
  const material=new MaterialClass({...parameters,toneMapped:false});
  material.mrtNode=MEASURE_ANNOTATION_MRT;
  return material;
}
function measureLabel(content,p,small){
  const cnv=document.createElement('canvas');cnv.width=small?300:640;cnv.height=96;
  const ctx=cnv.getContext('2d');
  ctx.fillStyle='rgba(0,0,0,0.3)';ctx.fillRect(0,0,cnv.width,96);
  ctx.font=(small?'bold 40px':'bold 38px')+' sans-serif';
  ctx.textAlign='left';ctx.textBaseline='middle';
  const segments=(Array.isArray(content)?content:[{text:String(content??''),color:'#ffd54a'}])
    .filter(segment=>segment&&String(segment.text??'').length)
    .map(segment=>({...segment,text:String(segment.text),width:ctx.measureText(String(segment.text)).width}));
  const totalWidth=segments.reduce((sum,segment)=>sum+segment.width,0);
  const scale=totalWidth>0?Math.min(1,(cnv.width-40)/totalWidth):1;
  ctx.save();
  ctx.translate((cnv.width-totalWidth*scale)/2,0);
  ctx.scale(scale,1);
  let cursor=0;
  for(const segment of segments){
    if(segment.background){
      ctx.fillStyle=segment.background;
      ctx.fillRect(cursor-7,24,segment.width+14,68);
    }
    ctx.fillStyle=segment.color||'#e4edf5';
    ctx.fillText(segment.text,cursor,60);
    cursor+=segment.width;
  }
  ctx.restore();
  const texture=new THREE.CanvasTexture(cnv);
  texture.colorSpace=THREE.SRGBColorSpace;
  texture.needsUpdate=true;
  const material=createMeasureAnnotationMaterial(THREE.SpriteNodeMaterial,{
    map:texture,depthTest:false,depthWrite:false,transparent:true,opacity:MEASURE_LABEL_OPACITY
  });
  const sp=new THREE.Sprite(material);
  sp.scale.set(small?11:28,small?3.5:4.2,1);sp.position.copy(p);sp.renderOrder=11;
  return sp;
}
function measurePathDistance(points=measurePts){
  let total=0;
  for(let index=1;index<points.length;index++)total+=points[index-1].distanceTo(points[index]);
  return total;
}
function disposeMeasureLabel(label){
  if(!label)return;
  measureGroup?.remove(label);
  label.material?.map?.dispose?.();
  label.material?.dispose?.();
}
function updateMeasureTotalLabel(){
  if(measureTotalLabel){
    disposeMeasureLabel(measureTotalLabel);
    measureTotalLabel=null;
  }
  if(measurePts.length<2||!measureGroup)return;
  const last=measurePts[measurePts.length-1];
  measureTotalLabel=measureLabel(
    [{text:'Σ '+measurePathDistance().toFixed(1)+' м',color:'#69bfff',background:'rgba(8,28,44,0.92)'}],
    new THREE.Vector3(last.x,last.y+11,last.z),
    false
  );
  measureGroup.add(measureTotalLabel);
}
function addMeasureSegment(a,b,index){
  const geometry=new THREE.BufferGeometry().setFromPoints([a,b]);
  const material=createMeasureAnnotationMaterial(THREE.LineDashedNodeMaterial,{
    color:0xffd54a,dashSize:4,gapSize:2.5
  });
  const line=new THREE.Line(geometry,material);
  line.computeLineDistances();
  measureGroup.add(line);

  const distance=a.distanceTo(b),dh=Math.hypot(b.x-a.x,b.z-a.z),dzv=b.y-a.y;
  const ang=Math.atan2(Math.abs(dzv),Math.max(dh,1e-6))*180/Math.PI;
  const gradePercent=dh>1e-6?Math.abs(dzv)/dh*100:(Math.abs(dzv)>1e-6?Infinity:0);
  const gradePercentText=Number.isFinite(gradePercent)?gradePercent.toFixed(1)+'%':'∞%';
  const midpoint=new THREE.Vector3().addVectors(a,b).multiplyScalar(0.5);
  midpoint.y+=7;
  measureGroup.add(measureLabel([
    {text:(index+1)+' · ',color:'#e4edf5'},
    {text:distance.toFixed(1)+' м',color:'#69bfff'},
    {text:' · ',color:'#e4edf5'},
    {text:ang.toFixed(1)+'° · '+gradePercentText,color:'#ffd54a'},
    {text:' · Δh '+(dzv>=0?'+':'')+dzv.toFixed(1),color:'#101820',background:'rgba(255,230,150,0.96)'}
  ],midpoint,false));
}
function syncMeasureButton(){
  if(!measureBtn)return;
  measureBtn.classList.toggle('active',measureMode);
  const hasMeasurement=!!(measureGroup||measurePts.length);
  const title=measureMode
    ?'Линейка: клик — следующая точка; Enter / Esc — завершить; кнопка — удалить замер'
    :(hasMeasurement?'Удалить линейку':'Включить линейку');
  measureBtn.title=title;
  measureBtn.setAttribute('aria-label',title);
}
function finishMeasure(){
  if(!measureMode)return;
  measureMode=false;
  if(measurePts.length>=2)measureComplete=true;
  else clearMeasure();
  syncMeasureButton();
}
measureBtn.addEventListener('click',()=>{
  // The ruler icon is a two-way start / clear control:
  // first click starts measuring, the next click removes the whole measurement.
  if(measureMode||measureGroup||measurePts.length){
    measureMode=false;
    clearMeasure();
  }else{
    measureMode=true;
  }
  syncMeasureButton();
});

const screenshotBtn=document.getElementById('screenshotBtn');
let screenshotToastTimer=0;
function showScreenshotToast(message,isError=false){
  let toast=document.getElementById('screenshotStatus');
  if(!toast){
    toast=document.createElement('div');
    toast.id='screenshotStatus';
    toast.setAttribute('role','status');
    toast.style.cssText='position:absolute;z-index:9;right:16px;bottom:72px;max-width:min(360px,calc(100% - 32px));padding:9px 12px;border:1px solid rgba(135,190,220,.35);border-radius:8px;background:rgba(20,29,39,.94);color:#eaf4fb;font:12px/1.45 system-ui,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.3);pointer-events:none';
    view.appendChild(toast);
  }
  toast.textContent=message;
  toast.style.borderColor=isError?'rgba(255,130,115,.55)':'rgba(135,190,220,.35)';
  toast.hidden=false;
  if(screenshotToastTimer)window.clearTimeout(screenshotToastTimer);
  screenshotToastTimer=window.setTimeout(()=>{
    toast.remove();
    screenshotToastTimer=0;
  },3200);
}
function sceneScreenshotFilename(){
  return 'Grade-Optimizer-'+new Date().toISOString().replace(/[:.]/g,'-')+'.png';
}
async function saveSceneScreenshot(){
  if(!screenshotBtn)return;
  const filename=sceneScreenshotFilename();
  screenshotBtn.disabled=true;
  screenshotBtn.setAttribute('aria-busy','true');
  try{
    // Open the native Save As picker while the click's user activation is live.
    // Browsers without the File System Access API use a normal PNG download.
    let pickerRequest=null;
    if(typeof window.showSaveFilePicker==='function'){
      try{
        pickerRequest=window.showSaveFilePicker({
          suggestedName:filename,
          types:[{description:'PNG image',accept:{'image/png':['.png']}}]
        }).then(handle=>({handle}),error=>({error}));
      }catch(error){
        pickerRequest=Promise.resolve({error});
      }
    }

    // Render one fresh frame through the same post-processing pipeline as the
    // live viewport, then snapshot the WebGL canvas before the browser presents it.
    cameraOptics.render(0,weatherSystem.sunGlow,controls.target);
    const blob=await new Promise((resolve,reject)=>{
      if(typeof renderer.domElement.toBlob!=='function'){
        reject(new Error('Браузер не поддерживает сохранение PNG из 3D-сцены.'));
        return;
      }
      renderer.domElement.toBlob(result=>{
        if(result)resolve(result);
        else reject(new Error('Не удалось сформировать PNG-файл.'));
      },'image/png');
    });

    let savedWithPicker=false;
    if(pickerRequest){
      const result=await pickerRequest;
      if(result.error?.name==='AbortError')return;
      if(result.handle){
        try{
          const writable=await result.handle.createWritable();
          await writable.write(blob);
          await writable.close();
          savedWithPicker=true;
        }catch(error){
          if(error?.name==='AbortError')return;
          console.warn('[Grade Optimizer] Save picker failed; falling back to browser download.',error);
        }
      }
    }
    if(!savedWithPicker){
      const objectUrl=URL.createObjectURL(blob);
      const link=document.createElement('a');
      link.href=objectUrl;
      link.download=filename;
      link.style.display='none';
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(()=>URL.revokeObjectURL(objectUrl),1500);
    }
    showScreenshotToast('Скриншот сохранён в PNG.');
  }catch(error){
    console.error('[Grade Optimizer] Could not save scene screenshot:',error);
    showScreenshotToast('Не удалось сохранить скриншот: '+(error?.message||String(error)),true);
  }finally{
    screenshotBtn.disabled=false;
    screenshotBtn.removeAttribute('aria-busy');
  }
}
screenshotBtn?.addEventListener('click',saveSceneScreenshot);
let measureDown=null;
renderer.domElement.addEventListener('pointerdown',e=>{
  measureDown=e.button===0?[e.clientX,e.clientY]:null;
});
renderer.domElement.addEventListener('pointerup',e=>{
  if(e.button!==0){measureDown=null;return;}
  if(state.mode !== 'overview'||!measureMode||!measureDown)return;
  if(Math.hypot(e.clientX-measureDown[0],e.clientY-measureDown[1])>5){measureDown=null;return;}
  measureDown=null;
  const rect=renderer.domElement.getBoundingClientRect();
  ndc.x=((e.clientX-rect.left)/rect.width)*2-1;
  ndc.y=-((e.clientY-rect.top)/rect.height)*2+1;
  clickRay.setFromCamera(ndc,camera);
  // Use the same complete visible geometry inventory as Overview focus and shared flags.
  // This includes imported Stage 1 Geo meshes, not only the base terrain / optimizer surface.
  const targets=getOverviewGeometryTargets();
  if(!targets.length)return;
  const hits=clickRay.intersectObjects(targets,false);
  const hit=hits.find(item=>item.object?.isMesh&&item.face&&Number.isFinite(item.distance)&&item.distance>0.2&&item.distance<1800);
  if(!hit)return;
  const p=hit.point.clone();
  if(measureComplete)clearMeasure();
  if(!measureGroup){measureGroup=new THREE.Group();scene.add(measureGroup);}
  if(!activeSharedMeasureId)activeSharedMeasureId=crypto.randomUUID().toLowerCase();
  const previous=measurePts[measurePts.length-1]||null;
  measurePts.push(p);
  const sharedPoints=measurePts.map(point=>point.toArray());
  const markerMaterial=createMeasureAnnotationMaterial(THREE.MeshBasicNodeMaterial,{color:0xffd54a});
  const mk=new THREE.Mesh(new THREE.SphereGeometry(1.1,12,12),markerMaterial);
  mk.position.copy(p);measureGroup.add(mk);
  measureGroup.add(measureLabel([{text:'H '+p.y.toFixed(1),color:'#101820',background:'rgba(255,230,150,0.96)'}],new THREE.Vector3(p.x,p.y+5,p.z),true));
  if(previous){
    addMeasureSegment(previous,p,measurePts.length-2);
    updateMeasureTotalLabel();
    applyLabelOpacity();
  }
  multiplayerClient.publishMeasurement(sharedPoints,activeSharedMeasureId);
  syncClearTrashButton();
});
document.addEventListener('keydown',event=>{
  if(!measureMode||state.mode!=='overview')return;
  const target=event.target;
  if(target?.isContentEditable||/^(INPUT|TEXTAREA|SELECT)$/.test(target?.tagName||''))return;
  if(event.key==='Escape'||event.key==='Enter'){
    event.preventDefault();event.stopPropagation();
    finishMeasure();
  }
},true);

function normalizeOverviewCameraMap(value){
  if(!value||typeof value!=='object'||Array.isArray(value))return {};
  const normalized={};
  Object.entries(value).forEach(([rawSlope,pose])=>{
    const slope=String(rawSlope||'').trim();
    if(!slope||['__proto__','prototype','constructor'].includes(slope)||!pose||typeof pose!=='object')return;
    const position=Array.isArray(pose.position)?pose.position.map(Number):null;
    const target=Array.isArray(pose.target)?pose.target.map(Number):null;
    if(!position||position.length!==3||!target||target.length!==3||
       !position.every(Number.isFinite)||!target.every(Number.isFinite))return;
    if(Math.hypot(position[0]-target[0],position[1]-target[1],position[2]-target[2])<0.5)return;
    normalized[slope]={position,target};
  });
  return normalized;
}
function normalizeTreeAreas(value){
  if(!Array.isArray(value))return [];
  const result=[],seen=new Set();
  for(const item of value.slice(0,80)){
    if(!item||typeof item!=='object')continue;
    const id=String(item.id||'').trim();
    if(!/^[A-Za-z0-9_-]{1,80}$/.test(id)||seen.has(id))continue;
    const points=[];
    for(const p of (Array.isArray(item.points)?item.points.slice(0,256):[])){
      if(!Array.isArray(p)||p.length<2)continue;
      const x=Number(p[0]),z=Number(p[1]);
      if(!Number.isFinite(x)||!Number.isFinite(z)||Math.abs(x)>1e7||Math.abs(z)>1e7)continue;
      const last=points[points.length-1];
      if(!last||Math.hypot(last[0]-x,last[1]-z)>0.05)points.push([x,z]);
    }
    if(points.length>2&&Math.hypot(points[0][0]-points[points.length-1][0],points[0][1]-points[points.length-1][1])<0.05)points.pop();
    if(points.length<3)continue;
    let area=0;
    for(let i=0;i<points.length;i++){const next=points[(i+1)%points.length];area+=points[i][0]*next[1]-next[0]*points[i][1];}
    if(Math.abs(area)<1)continue;
    seen.add(id);
    result.push({id,name:String(item.name||('Tree Area '+(result.length+1))).trim().slice(0,80)||('Tree Area '+(result.length+1)),points});
  }
  return result;
}
const SKIER_SPAWN_KEYS=['1','2','3','4','5','6','7','8','9','0'];
let skierSpawnPlacementStep=0;
let lastSkierSpawnPlacementPointerAt=0;
let skierSpawnDraft=null;
let skierSpawnPreviewMarker=null;
const skierSpawnRaycaster=new THREE.Raycaster();
const skierSpawnNdc=new THREE.Vector2();

function normalizeSkierSpawnMap(value){
  if(!value||typeof value!=='object'||Array.isArray(value))return {};
  const normalized={};
  for(const slot of SKIER_SPAWN_KEYS){
    const item=value[slot];
    if(!item||typeof item!=='object')continue;
    const position=Array.isArray(item.position)?item.position.map(Number):null;
    const headingYaw=Number(item.headingYaw);
    if(!position||position.length!==3||!position.every(Number.isFinite)||
       position.some(component=>Math.abs(component)>1e7)||!Number.isFinite(headingYaw))continue;
    normalized[slot]={
      position:position.map(component=>Number(component.toFixed(3))),
      headingYaw:Math.atan2(Math.sin(headingYaw),Math.cos(headingYaw))
    };
  }
  return normalized;
}
function setSkierSpawnStatus(message,isError=false){
  const status=document.getElementById('skierSpawnStatus');
  if(status){status.textContent=message;status.classList.toggle('error',isError);}
}
function disposeSkierSpawnGroup(group){
  if(!group)return;
  group.traverse(object=>{
    object.geometry?.dispose?.();
    const materials=Array.isArray(object.material)?object.material:(object.material?[object.material]:[]);
    materials.forEach(material=>{
      material.map?.dispose?.();
      material.dispose?.();
    });
  });
  scene.remove(group);
}
function createSkierSpawnMarker(slot,position,headingYaw,{preview=false,selected=false}={}){
  const group=new THREE.Group();
  group.name='GradeOptimizer_Skier_Spawn_'+slot+(preview?'_Preview':'');
  const color=preview?0xffd36b:(selected?0x7de0b3:0x78c8f4);
  const pad=new THREE.Mesh(
    new THREE.CylinderGeometry(0.72,0.86,0.14,24),
    createCameraAnnotationMaterial(THREE.MeshBasicNodeMaterial,{color,transparent:true,opacity:preview?0.72:0.92,depthWrite:false})
  );
  pad.position.y=0.11;pad.renderOrder=28;group.add(pad);
  const ring=new THREE.Mesh(
    new THREE.TorusGeometry(1.0,0.055,8,28),
    createCameraAnnotationMaterial(THREE.MeshBasicNodeMaterial,{color,transparent:true,opacity:preview?0.82:1,depthTest:false})
  );
  ring.rotation.x=Math.PI/2;ring.position.y=0.19;ring.renderOrder=29;group.add(ring);
  const arrow=new THREE.ArrowHelper(
    new THREE.Vector3(-Math.sin(headingYaw),0,-Math.cos(headingYaw)),
    new THREE.Vector3(0,0.3,0),3.8,color,1.15,0.62
  );
  const oldArrowLineMaterial=arrow.line.material;
  arrow.line.material=createCameraAnnotationMaterial(THREE.LineBasicNodeMaterial,{
    color:oldArrowLineMaterial.color,linewidth:oldArrowLineMaterial.linewidth,depthTest:false
  });
  oldArrowLineMaterial.dispose();
  const oldArrowConeMaterial=arrow.cone.material;
  arrow.cone.material=createCameraAnnotationMaterial(THREE.MeshBasicNodeMaterial,{color:oldArrowConeMaterial.color,depthTest:false});
  oldArrowConeMaterial.dispose();
  arrow.renderOrder=30;group.add(arrow);
  group.userData.directionArrow=arrow;
  const canvas=document.createElement('canvas');canvas.width=128;canvas.height=128;
  const context=canvas.getContext('2d');
  if(context){
    context.clearRect(0,0,128,128);
    context.beginPath();context.arc(64,64,52,0,Math.PI*2);
    context.fillStyle='rgba(12,22,32,.94)';context.fill();
    context.lineWidth=7;context.strokeStyle='#'+color.toString(16).padStart(6,'0');context.stroke();
    context.fillStyle='#f5fbff';context.font='700 62px system-ui,sans-serif';
    context.textAlign='center';context.textBaseline='middle';context.fillText(slot,64,67);
  }
  const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;
  const badgeMaterial=createCameraAnnotationMaterial(THREE.SpriteNodeMaterial,{map:texture,transparent:true,depthTest:false,depthWrite:false});
  const badge=new THREE.Sprite(badgeMaterial);
  badge.position.set(0,2.25,0);badge.scale.set(2.3,2.3,1);badge.renderOrder=32;group.add(badge);
  group.position.fromArray(position);group.position.y+=0.12;
  group.userData.slot=slot;
  return group;
}
function setSkierSpawnMarkerHeading(marker,headingYaw){
  const arrow=marker?.userData?.directionArrow;
  if(!arrow||!Number.isFinite(headingYaw))return;
  arrow.setDirection(new THREE.Vector3(-Math.sin(headingYaw),0,-Math.cos(headingYaw)));
}
function updateSkierSpawnOverlayVisibility(){
  if(state.skierSpawnGroup){
    state.skierSpawnGroup.visible=state.sceneLayer==='queue1'&&state.mode==='overview'&&appRoot.classList.contains('editor-open');
  }
}
function renderSkierSpawnOverlays(){
  disposeSkierSpawnGroup(state.skierSpawnGroup);
  state.skierSpawnGroup=new THREE.Group();
  state.skierSpawnGroup.name='GradeOptimizer_Skier_Spawn_Overlays';
  SKIER_SPAWN_KEYS.forEach(slot=>{
    const spawn=state.skierSpawns?.[slot];
    if(!spawn)return;
    const marker=createSkierSpawnMarker(slot,spawn.position,spawn.headingYaw,{
      selected:slot===state.selectedSkierSpawnSlot
    });
    state.skierSpawnGroup.add(marker);
  });
  skierSpawnPreviewMarker=null;
  if(skierSpawnDraft){
    skierSpawnPreviewMarker=createSkierSpawnMarker(
      state.selectedSkierSpawnSlot,skierSpawnDraft.position,skierSpawnDraft.headingYaw,
      {preview:true,selected:true}
    );
    state.skierSpawnGroup.add(skierSpawnPreviewMarker);
  }
  scene.add(state.skierSpawnGroup);
  updateSkierSpawnOverlayVisibility();
}
function updateSkierSpawnPanel(){
  const slots=document.getElementById('skierSpawnSlots');
  if(!slots)return;
  const spawns=normalizeSkierSpawnMap(state.skierSpawns);
  state.skierSpawns=spawns;
  let count=0;
  slots.querySelectorAll('[data-skier-spawn-slot]').forEach(button=>{
    const slot=button.dataset.skierSpawnSlot;
    const assigned=!!spawns[slot];
    if(assigned)count++;
    button.classList.toggle('active',slot===state.selectedSkierSpawnSlot);
    button.classList.toggle('assigned',assigned);
    button.setAttribute('aria-pressed',String(slot===state.selectedSkierSpawnSlot));
    const status=button.querySelector('span');
    if(status)status.textContent=assigned?'SET':'EMPTY';
  });
  const countEl=document.getElementById('skierSpawnCount');
  if(countEl)countEl.textContent=count+' / 10 SET';
  const selected=state.selectedSkierSpawnSlot;
  const selectionLabel=document.getElementById('skierSpawnSelectionLabel');
  if(selectionLabel)selectionLabel.textContent='SLOT '+selected+' · '+(spawns[selected]?'POSITION SAVED':'EMPTY');
  const place=document.getElementById('placeSkierSpawnButton');
  const remove=document.getElementById('deleteSkierSpawnButton');
  const cancel=document.getElementById('cancelSkierSpawnPlacementButton');
  if(place){
    place.disabled=state.mode!=='overview'||!clientWorkspaceReady||!resolveSkierTerrain()||!!skierSpawnPlacementStep;
    place.textContent=spawns[selected]?'↻ UPDATE SPAWN':'＋ PLACE SPAWN';
    place.classList.toggle('active',!!skierSpawnPlacementStep);
  }
  if(remove)remove.disabled=!spawns[selected]||!!skierSpawnPlacementStep;
  if(cancel)cancel.hidden=!skierSpawnPlacementStep;
}
function pickSkierSpawnSurface(event){
  const surface=resolveSkierTerrain();
  if(!surface)return null;
  const rect=renderer.domElement.getBoundingClientRect();
  if(!rect.width||!rect.height)return null;
  skierSpawnNdc.x=((event.clientX-rect.left)/rect.width)*2-1;
  skierSpawnNdc.y=-((event.clientY-rect.top)/rect.height)*2+1;
  skierSpawnRaycaster.setFromCamera(skierSpawnNdc,camera);
  surface.updateWorldMatrix(true,true);
  const hits=skierSpawnRaycaster.intersectObject(surface,true);
  const hit=hits.find(entry=>{
    if(!entry.object?.isMesh)return false;
    let node=entry.object;
    while(node){
      if(node.visible===false)return false;
      node=node.parent;
    }
    return true;
  });
  return hit?.point?.clone()||null;
}
function beginSkierSpawnPlacement(){
  if(state.mode!=='overview'||!clientWorkspaceReady){
    setSkierSpawnStatus('Открой проект в режиме «Обзор», чтобы размещать spawn-точки.',true);
    return;
  }
  if(!resolveSkierTerrain()){
    setSkierSpawnStatus('Не найдена поверхность Slopes_Stage1 / активный рельеф для лыжника.',true);
    return;
  }
  if(treeAreaDrawing)stopTreeAreaDrawing();
  skierSpawnPlacementStep=1;
  skierSpawnDraft=null;
  renderer.domElement.style.cursor='crosshair';
  document.body.classList.add('skier-spawn-placement');
  updateSkierSpawnPanel();
  setSkierSpawnStatus('Шаг 1/2 · кликни по поверхности трассы, чтобы поставить лыжника.');
}
function finishSkierSpawnPlacement(message){
  skierSpawnPlacementStep=0;
  skierSpawnDraft=null;
  renderer.domElement.style.cursor='';
  document.body.classList.remove('skier-spawn-placement');
  renderSkierSpawnOverlays();
  updateSkierSpawnPanel();
  if(message)setSkierSpawnStatus(message);
}
function cancelSkierSpawnPlacement(){
  if(!skierSpawnPlacementStep&&!skierSpawnDraft)return;
  finishSkierSpawnPlacement('Размещение отменено. Сохранённые точки не изменены.');
}
function onSkierSpawnPlacementPointerDown(event){
  if(!skierSpawnPlacementStep||state.mode!=='overview'||event.target!==renderer.domElement||event.button!==0)return;
  lastSkierSpawnPlacementPointerAt=performance.now();
  event.preventDefault();event.stopPropagation();event.stopImmediatePropagation();
  const point=pickSkierSpawnSurface(event);
  if(!point){
    setSkierSpawnStatus('Под курсором не найдена поверхность лыжника. Попробуй ещё раз.',true);
    return;
  }
  if(skierSpawnPlacementStep===1){
    const existing=state.skierSpawns?.[state.selectedSkierSpawnSlot];
    skierSpawnDraft={
      position:point.toArray().map(value=>Number(value.toFixed(3))),
      headingYaw:Number.isFinite(existing?.headingYaw)?existing.headingYaw:0
    };
    skierSpawnPlacementStep=2;
    renderSkierSpawnOverlays();
    setSkierSpawnStatus('Шаг 2/2 · наведи курсор в сторону, куда должен смотреть лыжник, и кликни ещё раз.');
    updateSkierSpawnPanel();
    return;
  }
  const dx=point.x-skierSpawnDraft.position[0];
  const dz=point.z-skierSpawnDraft.position[2];
  if(Math.hypot(dx,dz)<1.25){
    setSkierSpawnStatus('Точка направления слишком близко. Кликни дальше от spawn-точки.',true);
    return;
  }
  const headingYaw=Math.atan2(-dx,-dz);
  const slot=state.selectedSkierSpawnSlot;
  state.skierSpawns=normalizeSkierSpawnMap(state.skierSpawns);
  state.skierSpawns[slot]={
    position:skierSpawnDraft.position.slice(),
    headingYaw
  };
  markClientProjectDirty('spawn-точка лыжника '+slot);
  finishSkierSpawnPlacement('Слот '+slot+' сохранён. В режиме лыжника нажми '+slot+' для телепорта.');
}
function onSkierSpawnPlacementPointerMove(event){
  if(skierSpawnPlacementStep!==2||!skierSpawnDraft||event.target!==renderer.domElement)return;
  const point=pickSkierSpawnSurface(event);
  if(!point)return;
  const dx=point.x-skierSpawnDraft.position[0];
  const dz=point.z-skierSpawnDraft.position[2];
  if(Math.hypot(dx,dz)<0.5)return;
  skierSpawnDraft.headingYaw=Math.atan2(-dx,-dz);
  setSkierSpawnMarkerHeading(skierSpawnPreviewMarker,skierSpawnDraft.headingYaw);
}
function deleteSelectedSkierSpawn(){
  const slot=state.selectedSkierSpawnSlot;
  if(!state.skierSpawns?.[slot])return;
  const next={...state.skierSpawns};delete next[slot];
  state.skierSpawns=normalizeSkierSpawnMap(next);
  markClientProjectDirty('удаление spawn-точки лыжника '+slot);
  renderSkierSpawnOverlays();
  updateSkierSpawnPanel();
  setSkierSpawnStatus('Слот '+slot+' очищен.');
}
const skierSpawnSlotsEl=document.getElementById('skierSpawnSlots');
skierSpawnSlotsEl?.addEventListener('click',event=>{
  const button=event.target?.closest?.('[data-skier-spawn-slot]');
  if(!button||skierSpawnPlacementStep)return;
  state.selectedSkierSpawnSlot=button.dataset.skierSpawnSlot;
  renderSkierSpawnOverlays();
  updateSkierSpawnPanel();
  const spawn=state.skierSpawns?.[state.selectedSkierSpawnSlot];
  setSkierSpawnStatus(spawn
    ?'Слот '+state.selectedSkierSpawnSlot+' готов. Нажми UPDATE SPAWN, чтобы заменить точку и направление.'
    :'Слот '+state.selectedSkierSpawnSlot+' пуст. Нажми PLACE SPAWN для установки.');
});
document.getElementById('placeSkierSpawnButton')?.addEventListener('click',beginSkierSpawnPlacement);
document.getElementById('deleteSkierSpawnButton')?.addEventListener('click',deleteSelectedSkierSpawn);
document.getElementById('cancelSkierSpawnPlacementButton')?.addEventListener('click',cancelSkierSpawnPlacement);
document.addEventListener('pointerdown',onSkierSpawnPlacementPointerDown,true);
renderer.domElement.addEventListener('pointermove',onSkierSpawnPlacementPointerMove);

function applyOverviewCameraPose(pose){
  const safe=normalizeOverviewCameraMap({current:pose}).current;
  if(!safe)return false;
  camera.position.fromArray(safe.position);
  controls.target.fromArray(safe.target);
  controls.update();
  camera.updateMatrixWorld(true);
  targetDist=null;
  state.homePos=camera.position.clone();
  state.homeTarget=controls.target.clone();
  return true;
}
function restoreSavedOverviewCameraForCurrentSlope(){
  const pose=state.savedOverviewCameras?.[String(state.slope)];
  return pose?applyOverviewCameraPose(pose):false;
}
function saveOverviewCamera(){
  if(state.mode!=='overview'){
    setEditorStatus('Сохранять стартовый ракурс можно только в режиме «Обзор».',true);
    return;
  }
  if(!state.root||!clientWorkspaceReady){
    setEditorStatus('Дождись загрузки сцены и проекта, затем сохрани стартовый ракурс.',true);
    return;
  }
  const position=camera.position.toArray();
  const target=controls.target.toArray();
  if(!position.every(Number.isFinite)||!target.every(Number.isFinite)||
     Math.hypot(position[0]-target[0],position[1]-target[1],position[2]-target[2])<0.5){
    setEditorStatus('Не удалось сохранить ракурс: проверь положение камеры и фокусную точку.',true);
    return;
  }
  const slope=String(state.slope||'A1');
  state.savedOverviewCameras=normalizeOverviewCameraMap(state.savedOverviewCameras);
  state.savedOverviewCameras[slope]={position,target};
  state.homePos=camera.position.clone();
  state.homeTarget=controls.target.clone();
  const button=document.getElementById('saveOverviewCamera');
  if(button)button.classList.add('saved');
  setEditorStatus('Стартовый ракурс обзора сохранён для '+slope+'. Кнопка «Домой» вернёт к нему; ракурс записывается в проект.');
  markClientProjectDirty('стартовый ракурс обзорной камеры');
  updateModeSwitcher();
}
document.getElementById('saveOverviewCamera')?.addEventListener('click',saveOverviewCamera);

const treeAreaDrawRaycaster=new THREE.Raycaster();
const treeAreaProjectionRaycaster=new THREE.Raycaster();
const treeAreaDown=new THREE.Vector3(0,-1,0);
const treeAreaRayOrigin=new THREE.Vector3();
function treeAreaProjectionBounds(){
  if(!state.baseTerrain)return null;
  state.baseTerrain.updateWorldMatrix(true,true);
  const bounds=new THREE.Box3().setFromObject(state.baseTerrain);
  return bounds.isEmpty()?null:bounds;
}
function treeAreaSurfaceY(x,z,bounds){
  if(!state.baseTerrain||!bounds)return null;
  const size=bounds.getSize(new THREE.Vector3()),top=bounds.max.y+Math.max(100,size.y*0.1);
  treeAreaRayOrigin.set(x,top,z);
  treeAreaProjectionRaycaster.set(treeAreaRayOrigin,treeAreaDown);
  treeAreaProjectionRaycaster.near=0;
  treeAreaProjectionRaycaster.far=Math.max(200,top-bounds.min.y+100);
  const hit=treeAreaProjectionRaycaster.intersectObject(state.baseTerrain,true).find(item=>item.object?.isMesh);
  return hit?.point?.y??null;
}
function addTreeAreaOverlay(group,area,index,{draft=false}={}){
  const points=area.points||[];
  if(points.length<3||!state.baseTerrain)return;
  const bounds=treeAreaProjectionBounds();
  if(!bounds)return;
  const color=[0x5bc99a,0x63a9df,0xd7ad58,0xb38be1,0x67c5cf,0xd27e86][index%6];
  const shape=new THREE.Shape();
  shape.moveTo(points[0][0],points[0][1]);
  for(let i=1;i<points.length;i++)shape.lineTo(points[i][0],points[i][1]);
  shape.closePath();
  const geometry=new THREE.ShapeGeometry(shape);
  geometry.rotateX(Math.PI*0.5);
  const positions=geometry.attributes.position;
  for(let i=0;i<positions.count;i++){
    const y=treeAreaSurfaceY(positions.getX(i),positions.getZ(i),bounds);
    positions.setY(i,(y??bounds.max.y)+0.45);
  }
  positions.needsUpdate=true;
  geometry.computeVertexNormals();
  const fill=new THREE.Mesh(geometry,createCameraAnnotationMaterial(THREE.MeshBasicNodeMaterial,{
    color,transparent:true,opacity:draft?0.12:0.18,side:THREE.DoubleSide,depthWrite:false,
    polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2,toneMapped:false
  }));
  fill.name='TreeArea_'+area.id+'_Fill';
  fill.renderOrder=18;fill.frustumCulled=false;group.add(fill);
  const borderPoints=[];
  for(let i=0;i<points.length;i++){
    const a=points[i],b=points[(i+1)%points.length];
    const steps=Math.max(1,Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])/10));
    for(let j=0;j<steps;j++){
      const t=j/steps,x=a[0]+(b[0]-a[0])*t,z=a[1]+(b[1]-a[1])*t;
      const y=treeAreaSurfaceY(x,z,bounds);
      borderPoints.push(new THREE.Vector3(x,(y??bounds.max.y)+1,z));
    }
  }
  if(borderPoints.length){
    borderPoints.push(borderPoints[0].clone());
    const borderMaterial=createCameraAnnotationMaterial(THREE.LineBasicNodeMaterial,{color,depthTest:false});
    const border=new THREE.Line(new THREE.BufferGeometry().setFromPoints(borderPoints),borderMaterial);
    border.name='TreeArea_'+area.id+'_Border';border.renderOrder=25;group.add(border);
  }
  const markerGeometry=new THREE.SphereGeometry(1.15,8,6);
  const markerMaterial=createCameraAnnotationMaterial(THREE.MeshBasicNodeMaterial,{color,depthTest:false});
  points.forEach(point=>{
    const y=treeAreaSurfaceY(point[0],point[1],bounds);
    const marker=new THREE.Mesh(markerGeometry,markerMaterial);
    marker.position.set(point[0],(y??bounds.max.y)+1.6,point[1]);marker.renderOrder=26;group.add(marker);
  });
}
function updateTreeAreaOverlayVisibility(){
  if(!state.treeAreaGroup)return;
  state.treeAreaGroup.visible=!state.moundAnalysisMode&&state.sceneLayer==='queue1'&&(treeAreaDrawing||
    (state.mode==='overview'&&appRoot.classList.contains('editor-open')&&activeSceneLookTab==='trees'));
}
function renderTreeAreaOverlays(){
  if(state.treeAreaGroup){
    scene.remove(state.treeAreaGroup);disposeObjectTree(state.treeAreaGroup);state.treeAreaGroup=null;
  }
  const group=new THREE.Group();
  group.name='GradeOptimizer_Tree_Area_Overlays';
  state.treeAreaGroup=group;scene.add(group);
  state.treeAreas.forEach((area,index)=>addTreeAreaOverlay(group,area,index));
  if(treeAreaDraftPoints.length>=3)addTreeAreaOverlay(group,{id:'draft',points:treeAreaDraftPoints},state.treeAreas.length,{draft:true});
  else if(treeAreaDraftPoints.length){
    const bounds=treeAreaProjectionBounds();
    if(bounds){
      const points=treeAreaDraftPoints.map(point=>new THREE.Vector3(point[0],(treeAreaSurfaceY(point[0],point[1],bounds)??bounds.max.y)+1.5,point[1]));
      const draftLineMaterial=createCameraAnnotationMaterial(THREE.LineBasicNodeMaterial,{color:0x75e2ae,depthTest:false});
      const line=new THREE.Line(new THREE.BufferGeometry().setFromPoints(points),draftLineMaterial);
      line.renderOrder=26;group.add(line);
      const markerGeometry=new THREE.SphereGeometry(1.2,8,6);
      const markerMaterial=createCameraAnnotationMaterial(THREE.MeshBasicNodeMaterial,{color:0x75e2ae,depthTest:false});
      points.forEach(point=>{const marker=new THREE.Mesh(markerGeometry,markerMaterial);marker.position.copy(point);group.add(marker);});
    }
  }
  updateTreeAreaOverlayVisibility();
}
function syncForestEdgeDensityControl(){
  const input=document.getElementById('forestEdgeSpriteDensity');
  const value=document.getElementById('forestEdgeSpriteDensityValue');
  const count=document.getElementById('forestEdgeSpriteCount');
  if(input)input.value=String(state.forestEdgeDensity);
  if(value)value.textContent=state.forestEdgeDensity+'%';
  if(count)count.textContent=(state.forestEdgeSpriteCount||0).toLocaleString('ru-RU')+' SPRITES';
}
function updateTreeAreaPanel(){
  const count=document.getElementById('treeAreaCount'),list=document.getElementById('treeAreaList');
  const draw=document.getElementById('treeAreaDrawButton'),finish=document.getElementById('treeAreaFinishButton');
  const cancel=document.getElementById('treeAreaCancelButton'),clear=document.getElementById('treeAreaClearButton');
  const status=document.getElementById('treeAreaStatus'),name=document.getElementById('treeAreaName');
  if(count)count.textContent=state.treeAreas.length+' AREAS';
  if(draw)draw.disabled=treeAreaDrawing||state.mode!=='overview'||!state.baseTerrain||!clientWorkspaceReady;
  if(finish)finish.disabled=!treeAreaDrawing||treeAreaDraftPoints.length<3;
  if(cancel)cancel.disabled=!treeAreaDrawing;
  if(clear)clear.disabled=!state.treeAreas.length||treeAreaDrawing;
  if(name)name.disabled=!treeAreaDrawing;
  if(status)status.textContent=treeAreaDrawing
    ?'Рисование зоны: кликай по исходному рельефу, добавляя вершины ('+treeAreaDraftPoints.length+'). Нужны минимум 3 точки, затем FINISH AREA.'
    :state.treeAreas.length
      ?'Деревья размещаются только внутри '+state.treeAreas.length+' сохранённых зон, на исходном рельефе. Координаты зон — world X/Z.'
      :'Зон пока нет. Лес размещается на исходном рельефе автоматически. После первой зоны посадка ограничится объединением областей.';
  if(list){
    list.innerHTML='';
    if(!state.treeAreas.length){
      const empty=document.createElement('div');empty.className='tree-area-empty';
      empty.textContent='Нет зон посадки. Нажми DRAW AREA, чтобы создать первую.';
      list.appendChild(empty);
    }else{
      state.treeAreas.forEach(area=>{
        const row=document.createElement('div');row.className='tree-area-row';
        const label=document.createElement('div');label.className='tree-area-row-label';
        const title=document.createElement('strong');title.textContent=area.name;
        const meta=document.createElement('small');meta.textContent=area.points.length+' точек · world X/Z';
        label.append(title,meta);
        const remove=document.createElement('button');remove.type='button';remove.className='tree-area-remove secondary';
        remove.textContent='УДАЛИТЬ';remove.addEventListener('click',()=>removeTreeArea(area.id));
        row.append(label,remove);list.appendChild(row);
      });
    }
  }
}
function beginTreeAreaDrawing(){
  if(state.mode!=='overview'||!state.baseTerrain||!clientWorkspaceReady){
    const status=document.getElementById('treeAreaStatus');
    if(status)status.textContent='Открой проект и перейди в режим «Обзор», чтобы рисовать зоны на исходном рельефе.';
    return;
  }
  if(treeAreaDrawing)return;
  const input=document.getElementById('treeAreaName');
  if(input&&!input.value.trim())input.value='Tree Area '+String(state.treeAreas.length+1).padStart(2,'0');
  treeAreaDraftPoints=[];treeAreaDrawing=true;
  renderer.domElement.style.cursor='crosshair';document.body.classList.add('tree-area-drawing');
  updateTreeAreaPanel();renderTreeAreaOverlays();
  setEditorStatus('Tree Area: кликай по исходному рельефу, затем нажми FINISH AREA.');
}
function stopTreeAreaDrawing(){
  treeAreaDrawing=false;treeAreaDraftPoints=[];renderer.domElement.style.cursor='';
  document.body.classList.remove('tree-area-drawing');updateTreeAreaPanel();renderTreeAreaOverlays();
}
function onTreeAreaPointerDown(event){
  if(!treeAreaDrawing||state.mode!=='overview'||event.target!==renderer.domElement||event.button!==0)return;
  event.preventDefault();event.stopPropagation();
  const rect=renderer.domElement.getBoundingClientRect();if(!rect.width||!rect.height)return;
  ndc.x=((event.clientX-rect.left)/rect.width)*2-1;
  ndc.y=-((event.clientY-rect.top)/rect.height)*2+1;
  treeAreaDrawRaycaster.setFromCamera(ndc,camera);
  const hit=treeAreaDrawRaycaster.intersectObject(state.baseTerrain,true).find(item=>item.object?.isMesh);
  if(!hit){const status=document.getElementById('treeAreaStatus');if(status)status.textContent='Под курсором не найден исходный рельеф. Точка не добавлена.';return;}
  const point=[Number(hit.point.x.toFixed(3)),Number(hit.point.z.toFixed(3))];
  const last=treeAreaDraftPoints[treeAreaDraftPoints.length-1];
  if(last&&Math.hypot(last[0]-point[0],last[1]-point[1])<2)return;
  treeAreaDraftPoints.push(point);updateTreeAreaPanel();renderTreeAreaOverlays();
}
document.addEventListener('pointerdown',onTreeAreaPointerDown,true);
function finishTreeAreaDrawing(){
  if(!treeAreaDrawing||treeAreaDraftPoints.length<3)return;
  const input=document.getElementById('treeAreaName');
  const name=input?.value.trim()||('Tree Area '+String(state.treeAreas.length+1).padStart(2,'0'));
  const id='tree-area-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,7);
  const next=normalizeTreeAreas([...state.treeAreas,{id,name,points:treeAreaDraftPoints}]);
  if(next.length!==state.treeAreas.length+1){const status=document.getElementById('treeAreaStatus');if(status)status.textContent='Не удалось создать зону: проверь размер и форму полигона.';return;}
  state.treeAreas=next;stopTreeAreaDrawing();forestPlacementCache=null;
  buildTestForest();markClientProjectDirty('Tree Area: '+name);
  setEditorStatus('Сохранена зона «'+name+'». Лес перестроен с учётом всех Tree Areas.');
}
function removeTreeArea(id){
  state.treeAreas=state.treeAreas.filter(area=>area.id!==id);forestPlacementCache=null;
  renderTreeAreaOverlays();updateTreeAreaPanel();buildTestForest();markClientProjectDirty('удаление Tree Area');
}
function clearTreeAreas(){
  if(!state.treeAreas.length)return;
  state.treeAreas=[];forestPlacementCache=null;renderTreeAreaOverlays();updateTreeAreaPanel();buildTestForest();markClientProjectDirty('очистка Tree Areas');
}
document.getElementById('treeAreaDrawButton')?.addEventListener('click',beginTreeAreaDrawing);
document.getElementById('treeAreaFinishButton')?.addEventListener('click',finishTreeAreaDrawing);
document.getElementById('treeAreaCancelButton')?.addEventListener('click',stopTreeAreaDrawing);
document.getElementById('treeAreaClearButton')?.addEventListener('click',clearTreeAreas);
const forestEdgeSpriteDensityInput=document.getElementById('forestEdgeSpriteDensity');
forestEdgeSpriteDensityInput?.addEventListener('input',()=>{
  state.forestEdgeDensity=normalizeForestEdgeDensity(forestEdgeSpriteDensityInput.value);
  syncForestEdgeDensityControl();
});
forestEdgeSpriteDensityInput?.addEventListener('change',()=>{
  state.forestEdgeDensity=normalizeForestEdgeDensity(forestEdgeSpriteDensityInput.value);
  syncForestEdgeDensityControl();
  buildTestForest({reusePlacements:true});
  if(clientWorkspaceReady)markClientProjectDirty('плотность спрайтов у края трасс');
});
syncForestEdgeDensityControl();
function goHome(){
  if(restoreSavedOverviewCameraForCurrentSlope())return;
  if(state.homePos&&state.homeTarget){
    camera.position.copy(state.homePos);
    controls.target.copy(state.homeTarget);
    controls.update(); targetDist=null;
  }
}
document.getElementById('homeBtn').addEventListener('click',goHome);

// ================== ПОРТ ДВИЖКА MAYA ==================
const p2=p=>[p[0],p[2]];
const hyp=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
function signedArea(poly){
  let a=0,n=poly.length;
  for(let i=0;i<n;i++){a+=poly[i][0]*poly[(i+1)%n][1]-poly[(i+1)%n][0]*poly[i][1];}
  return 0.5*a;
}
function pointInPoly(x,z,poly){
  let inside=false,n=poly.length,j=n-1;
  for(let i=0;i<n;i++){
    const xi=poly[i][0],zi=poly[i][1],xj=poly[j][0],zj=poly[j][1];
    if((zi>z)!==(zj>z)){ if(x<(xj-xi)*(z-zi)/(zj-zi)+xi) inside=!inside; }
    j=i;
  }
  return inside;
}
const _orient=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
function segsCross(a,b,c,d){
  const o1=_orient(a,b,c),o2=_orient(a,b,d),o3=_orient(c,d,a),o4=_orient(c,d,b);
  return (o1*o2<0)&&(o3*o4<0);
}
function pointInTri(q,a,b,c){
  const d1=_orient(a,b,q),d2=_orient(b,c,q),d3=_orient(c,a,q);
  return !(((d1<0)||(d2<0)||(d3<0))&&((d1>0)||(d2>0)||(d3>0)));
}
const unit=v=>{const l=Math.hypot(v[0],v[1]);return l<1e-12?[0,0]:[v[0]/l,v[1]/l];};
class Engine{
  constructor(P,up=1,stageOneSurface=null,heightLookup=null,{optimizerQueue='queue1'}={}){
    this.optimizerQueue=optimizerQueue==='queue2'?'queue2':'queue1';
    this._rcHit=0;this._rcMiss=0;
    this._cache=new Map();
    this._originalTerrainCache=new Map();
    this.stageOneSurface=stageOneSurface;
    this.heightLookup=heightLookup;
    this._stageOneHeightCache=new Map();
    this._stageOneGroundSampleCount=0;
    this._stageOneMaxRaisedMeters=0;
    this._stageOneSurfaceSampleCount=0;
    this._stageOneSurfaceHitCount=0;
    // Keep an independent Original Terrain sampler for earthwork eligibility.
    // The working ground sampler may rise to the actual Stage 1 surface where
    // existing fill is present, so those two height sources must not be mixed.
    this.originalS=(x,z)=>{
      const key=Math.round(x*100)+'_'+Math.round(z*100);
      let v=this._originalTerrainCache.get(key);
      if(v===undefined){
        v=terrainY(x,z);
        this._originalTerrainCache.set(key,v);
      }
      return v;
    };
    this.S=(x,z)=>{
      const key=Math.round(x*100)+'_'+Math.round(z*100);
      let v=this._cache.get(key);
      if(v===undefined){
        const original=this.originalS(x,z);
        const stageOne=this.stageOneHeightAt(x,z);
        v=optimizerWorkingGroundHeight(this.optimizerQueue,original,stageOne);
        if(this.optimizerQueue!=='queue2'&&Number.isFinite(original)&&Number.isFinite(v)&&v>original){
          this._stageOneGroundSampleCount++;
          this._stageOneMaxRaisedMeters=Math.max(this._stageOneMaxRaisedMeters,v-original);
        }
        this._cache.set(key,v);
      }
      if(v===null){this._rcMiss++;return null;}
      this._rcHit++;
      return v;
    };
    this.P=P;
    this.step=P.march_step;
    // The projected winding is sampled from the mesh. The old edge adjacency map was never used.
    this.up=up;
  }
  stageOneHeightAt(x,z){
    // Stage 1 is the only previously constructed fill eligible for masking
    // Queue 2 earthworks. Stage 2 describes the new queue's corridor geometry;
    // it must never become its own working ground or hide its own cut/fill.
    if(!this.stageOneSurface)return null;
    const key=Math.round(x*4)+'_'+Math.round(z*4);
    if(this._stageOneHeightCache.has(key))return this._stageOneHeightCache.get(key);
    const sampled=sampleStageOneLookupHeight(this.stageOneSurface,x,z,sampleStageOneSurfaceHeight);
    this._stageOneSurfaceSampleCount++;
    const height=normalizeStageOneHeightForEarthwork(sampled);
    if(Number.isFinite(height))this._stageOneSurfaceHitCount++;
    this._stageOneHeightCache.set(key,height);
    return height;
  }
  earthworkFraction(points){
    if(!this.stageOneSurface||!Array.isArray(points)||!points.length)return 1;
    return activeEarthworkFraction(
      points.map(point=>this.stageOneHeightAt(point.x,point.z)),
      points.map(point=>this.originalS(point.x,point.z))
    );
  }
  prepare(centre,left,right,{allowExistingFillOverlap=false}={}){
    const P=this.P;
    let n=centre.length;
    const fix=(line,name)=>{
      const fwd=hyp(p2(centre[0]),p2(line[0]))+hyp(p2(centre[n-1]),p2(line[n-1]));
      const rev=hyp(p2(centre[0]),p2(line[n-1]))+hyp(p2(centre[n-1]),p2(line[0]));
      if(rev<fwd){line=line.slice().reverse();dbg(name+' развернута.');}
      return line;
    };
    left=fix(left,'Left');right=fix(right,'Right');
    if(left.length!==n||right.length!==n){
      throw new Error('Границы коридора Left / Right не совпадают по числу станций с центральной линией.');
    }

    const sourceStationCount=n;
    let previewStopStation=null;
    // Existing Stage 1 is the stop boundary, not a second piste to optimize.
    // Require a majority of the five probes so a neighbouring piste touching
    // only one edge cannot prematurely truncate this corridor.
    if(this.stageOneSurface&&n>=3&&!allowExistingFillOverlap){
      const crossFractions=[0,0.25,0.5,0.75,1];
      let raisedFractions=[];
      for(let i=0;i<n;i++){
        const stageHeights=[],originalHeights=[];
        for(const t of crossFractions){
          const x=left[i][0]+(right[i][0]-left[i][0])*t;
          const z=left[i][2]+(right[i][2]-left[i][2])*t;
          // Shared corridors retain their Queue 1 endpoint. Stage 1 alone
          // defines the already-built boundary; Stage 2 is not existing fill.
          stageHeights.push(this.stageOneHeightAt(x,z));
          originalHeights.push(this.originalS(x,z));
        }
        raisedFractions.push(1-activeEarthworkFraction(stageHeights,originalHeights));
      }
      // Centreline/boundary exports can run downhill or uphill. Scan both ends
      // and start from the end with the longer unbuilt corridor. When reversing,
      // swap Left/Right as well as point order to preserve their viewed direction.
      const fillScan=resolveExistingFillScanDirection(raisedFractions,{
        minimumRaisedFraction:0.6,
        consecutiveStations:2
      });
      if(fillScan.reverse){
        const previousLeft=left;
        centre=centre.slice().reverse();
        left=right.slice().reverse();
        right=previousLeft.slice().reverse();
        raisedFractions=raisedFractions.slice().reverse();
        dbg('НАПРАВЛЕНИЕ КОРИДОРА: автоматически развёрнуты Center / Left / Right — с этой стороны до существующей насыпи больше свободных станций ('+
          fillScan.reverseClearStations+' против '+fillScan.forwardClearStations+').');
      }
      const firstFillStation=fillScan.firstFillStation;
      if(firstFillStation!==null){
        if(firstFillStation<3){
          throw new Error('Stage 1 насыпь начинается уже у начала выбранной центральной линии. До насыпи осталось менее трёх расчётных станций; проверь направление или границы выбранного коридора.');
        }
        let distanceToFillStart=0;
        for(let i=1;i<firstFillStation;i++)distanceToFillStart+=hyp(p2(centre[i]),p2(centre[i-1]));
        const transitionPercent=Math.round(raisedFractions[firstFillStation]*100);
        previewStopStation=firstFillStation;
        centre=centre.slice(0,firstFillStation);
        left=left.slice(0,firstFillStation);
        right=right.slice(0,firstFillStation);
        n=centre.length;
        dbg('ГРАНИЦА СУЩЕСТВУЮЩЕЙ НАСЫПИ: коридор обрезан перед станцией '+firstFillStation+
          ' (примерно '+distanceToFillStart.toFixed(1)+' м от начала). На первой станции насыпи поднято '+
          transitionPercent+'% поперечных проб (порог 60%); оставлено '+n+' из '+sourceStationCount+' станций до насыпи.');
      }else{
        dbg('Граница существующей насыпи вдоль выбранного коридора не обнаружена; длина коридора не обрезалась.');
      }
    }
    this.previewLeft=left.map(point=>point.slice());
    this.previewRight=right.map(point=>point.slice());
    this.previewStopStation=previewStopStation;
    this.previewSourceStationCount=sourceStationCount;
    this.n=n;this.m=P.core_cols;
    this.A=left.map(p2);this.B=right.map(p2);this.C=centre.map(p2);
    const tb=new THREE.Box3().setFromObject(state.terrain);
    const tmin=tb.min,tmax=tb.max;
    dbg('--- ДИАГНОСТИКА ---');
    dbg('Terrain bbox: X['+tmin.x.toFixed(1)+'..'+tmax.x.toFixed(1)+'] Y['+tmin.y.toFixed(1)+'..'+tmax.y.toFixed(1)+'] Z['+tmin.z.toFixed(1)+'..'+tmax.z.toFixed(1)+']');
    let cminx=1e9,cmaxx=-1e9,cminz=1e9,cmaxz=-1e9,cminy=1e9,cmaxy=-1e9;
    centre.forEach(p=>{cminx=Math.min(cminx,p[0]);cmaxx=Math.max(cmaxx,p[0]);cminz=Math.min(cminz,p[2]);cmaxz=Math.max(cmaxz,p[2]);cminy=Math.min(cminy,p[1]);cmaxy=Math.max(cmaxy,p[1]);});
    dbg('Centre bbox: X['+cminx.toFixed(1)+'..'+cmaxx.toFixed(1)+'] Y(Z кривой)['+cminy.toFixed(1)+'..'+cmaxy.toFixed(1)+'] Z['+cminz.toFixed(1)+'..'+cmaxz.toFixed(1)+']');
    const gc=[];
    let missCount=0;
    for(let i=0;i<n;i++){
      const v=this.S(this.C[i][0],this.C[i][1]);
      if(v===null){gc.push(null);missCount++;}
      else gc.push(v);
    }
    dbg('Центральные станции: raycast='+this._rcHit+', не найдено='+missCount+' (единый метод сэмплинга — raycast).');
    let diffSum=0,diffCnt=0;
    for(let i=0;i<n;i++){
      if(gc[i]!==null){
        const dz=gc[i]-centre[i][1];
        diffSum+=dz;diffCnt++;
      }
    }
    if(diffCnt)dbg('Средняя разница (рабочая поверхность - Z кривой): '+(diffSum/diffCnt).toFixed(2)+' м по '+diffCnt+' станциям.');
    const valid=gc.map((v,i)=>v!==null?i:-1).filter(i=>i>=0);
    if(valid.length){
      for(let i=0;i<n;i++){
        if(gc[i]!==null)continue;
        let prev=-1,next=-1;
        for(const vi of valid){if(vi<i)prev=vi;if(vi>i){next=vi;break;}}
        if(prev<0&&next>=0)gc[i]=gc[next];
        else if(next<0&&prev>=0)gc[i]=gc[prev];
        else if(prev>=0&&next>=0){
          const t=(i-prev)/(next-prev);
          gc[i]=gc[prev]+(gc[next]-gc[prev])*t;
        }
      }
    }
    for(let i=0;i<n;i++)if(gc[i]===null)gc[i]=centre[i][1];
    let gmin=1e9,gmax=-1e9;
    gc.forEach(v=>{gmin=Math.min(gmin,v);gmax=Math.max(gmax,v);});
    dbg('Высоты рельефа по оси: min='+gmin.toFixed(1)+', max='+gmax.toFixed(1)+' м.');
    let prof=gc.slice();
    for(let k=0;k<P.profile_passes;k++){
      const old=prof.slice();
      for(let i=1;i<n-1;i++){
        const a=Math.max(0,i-2),b=Math.min(n,i+3);
        let s=0;for(let j=a;j<b;j++)s+=old[j];
        prof[i]=s/(b-a);
      }
    }
    dbg('Профиль оси: из высот рельефа по оси (как в Maya; сглажено '+P.profile_passes+' проходов).');
    this.groundC=gc;this.prof=prof;
    this.G=[];this.TG=[];this.u=[];
    for(let i=0;i<n;i++){
      const e=unit([this.B[i][0]-this.A[i][0],this.B[i][1]-this.A[i][1]]);
      const row=[],trow=[],urow=[];
      for(let j=0;j<this.m;j++){
        const t=j/(this.m-1);
        const q=[this.A[i][0]+(this.B[i][0]-this.A[i][0])*t,this.A[i][1]+(this.B[i][1]-this.A[i][1])*t];
        let z=this.S(q[0],q[1]);if(z===null)z=prof[i];
        row.push(q);trow.push(z);
        urow.push((q[0]-this.C[i][0])*e[0]+(q[1]-this.C[i][1])*e[1]);
      }
      this.G.push(row);this.TG.push(trow);this.u.push(urow);
    }
    if(this.stageOneSurface){
      dbg('Выборки Stage 1 для маски ранее существующей насыпи: найдено '+this._stageOneSurfaceHitCount+' из '+this._stageOneSurfaceSampleCount+
        ' запрошенных точек по индексам Slopes / AngledSlopes.');
      if(this.optimizerQueue==='queue2'){
        dbg('QUEUE 2: профиль, рабочий грунт и внешние откосы рассчитываются только по Original Terrain. Stage 1 применяется только для маски ранее существующей насыпи и границы общих трасс; Stage 2 используется только для измеренных границ коридора.');
      }else{
        dbg('Stage 1 включён в рабочую поверхность вместо Original Terrain на '+this._stageOneGroundSampleCount+
          ' точках; максимальный подъём базовой поверхности '+this._stageOneMaxRaisedMeters.toFixed(2)+' м. Для проверки существующей насыпи кубатура по-прежнему сравнивается с Original Terrain.');
      }
    }else{
      dbg('Рабочая поверхность: только Original Terrain (поверхность Stage 1 для маски недоступна).');
    }
    this.cellArea=[];
    this.coreEarthworkWeights=[];
    for(let i=0;i<n-1;i++){
      const areaRow=[],weightRow=[];
      for(let j=0;j<this.m-1;j++){
        const p00=this.G[i][j],p01=this.G[i][j+1],p11=this.G[i+1][j+1],p10=this.G[i+1][j];
        areaRow.push(Math.abs(signedArea([p00,p01,p11,p10])));
        const centerX=(p00[0]+p01[0]+p11[0]+p10[0])*0.25;
        const centerZ=(p00[1]+p01[1]+p11[1]+p10[1])*0.25;
        weightRow.push(this.earthworkFraction([
          {x:p00[0],z:p00[1]},
          {x:p01[0],z:p01[1]},
          {x:p11[0],z:p11[1]},
          {x:p10[0],z:p10[1]},
          {x:centerX,z:centerZ}
        ]));
      }
      this.cellArea.push(areaRow);
      this.coreEarthworkWeights.push(weightRow);
    }
    let steep=[];
    for(let i=1;i<n;i++){
      const h=hyp(this.C[i],this.C[i-1]);
      if(h>0.1){
        const s=Math.atan2(prof[i]-prof[i-1],h)*180/Math.PI;
        if(Math.abs(s)>25)steep.push(i+':'+s.toFixed(0)+'°');
      }
    }
    dbg('Станции с уклоном профиля >25°: '+(steep.length?steep.slice(0,15).join(', ')+(steep.length>15?' …':''):'нет'));
    dbg('--- КОНЕЦ ДИАГНОСТИКИ ---');
  }
  async makeRays(limitPoly){
    const P=this.P,n=this.n,m=this.m;
    const loop=[];
    for(let i=0;i<n;i++)loop.push([i,0]);
    for(let j=1;j<m;j++)loop.push([n-1,j]);
    for(let i=n-2;i>=0;i--)loop.push([i,m-1]);
    for(let j=m-2;j>0;j--)loop.push([0,j]);
    this.loop=loop;
    const q=loop.map(ij=>this.G[ij[0]][ij[1]]);
    const area=signedArea(q),sgn=area>0?1:-1;
    const outn=e=>[sgn*e[1],-sgn*e[0]];
    const theta=[],ds=[],rays=[];
    for(let k=0;k<q.length;k++){
      const qp=q[(k-1+q.length)%q.length],qc=q[k],qn=q[(k+1)%q.length];
      const ep=unit([qc[0]-qp[0],qc[1]-qp[1]]),en=unit([qn[0]-qc[0],qn[1]-qc[1]]);
      const cr=ep[0]*en[1]-ep[1]*en[0],dt=ep[0]*en[0]+ep[1]*en[1];
      theta.push(sgn*Math.atan2(cr,dt));
      ds.push(0.5*(hyp(qp,qc)+hyp(qc,qn)));
      const np_=outn(ep),nn=outn(en);
      const ang=Math.abs(Math.atan2(np_[0]*nn[1]-np_[1]*nn[0],np_[0]*nn[0]+np_[1]*nn[1]))*180/Math.PI;
      if(ang>P.corner_deg){
        const F=Math.max(1,Math.ceil(ang/P.fan_deg));
        const a0=Math.atan2(np_[1],np_[0]);
        const dl=Math.atan2(np_[0]*nn[1]-np_[1]*nn[0],np_[0]*nn[0]+np_[1]*nn[1]);
        for(let f=0;f<=F;f++){
          const aa=a0+dl*f/F;
          rays.push({k,p:qc,n:[Math.cos(aa),Math.sin(aa)],corner:true});
        }
      } else rays.push({k,p:qc,n:unit([np_[0]+nn[0],np_[1]+nn[1]]),corner:false});
    }
    this.rays=rays;
    const w=3,clamp=new Array(q.length).fill(1e9);
    const terminalTangent=unit([
      this.C[n-1][0]-this.C[n-2][0],
      this.C[n-1][1]-this.C[n-2][1]
    ]);
    const terminalPoint=this.C[n-1];
    for(let k=0;k<q.length;k++){
      let st=0,sd=0;
      for(let o=-w;o<=w;o++){st+=theta[(k+o+q.length)%q.length];sd+=ds[(k+o+q.length)%q.length];}
      const kap=st/Math.max(sd,1e-9);
      if(kap<-1e-6)clamp[k]=P.curv_factor/Math.abs(kap);
    }

    // Gather ray samples first so WebGPU can evaluate independent terrain
    // queries in parallel. The established CPU sampler remains the fallback.
    const kmax=Math.floor(P.max_skirt/this.step);
    const raySampleRuns=[];
    const allSamplePoints=[];
    for(const ray of rays){
      const px=ray.p[0],pz=ray.p[1],nx=ray.n[0],nz=ray.n[1];
      const forwardComponent=nx*terminalTangent[0]+nz*terminalTangent[1];
      if(forwardComponent>1e-6){
        const remaining=(terminalPoint[0]-px)*terminalTangent[0]+(terminalPoint[1]-pz)*terminalTangent[1];
        ray.endCapDistance=Math.max(0,remaining/forwardComponent);
      }
      const rayMaxSteps=Number.isFinite(ray.endCapDistance)
        ?Math.min(kmax,Math.ceil((ray.endCapDistance-1e-8)/this.step))
        :kmax;
      const samples=[];
      for(let kk=0;kk<=rayMaxSteps;kk++){
        const distance=kk*this.step;
        const x=px+nx*distance,z=pz+nz*distance;
        if(limitPoly&&!pointInPoly(x,z,limitPoly))break;
        const point={x,z};
        samples.push(point);
        allSamplePoints.push(point);
      }
      raySampleRuns.push(samples);
    }

    let gpuHeights=null,gpuDiagnostics=null;
    if(allSamplePoints.length>=1024&&this.heightLookup&&renderer.backend?.isWebGPUBackend===true){
      gpuHeights=await sampleTerrainHeightsGpu(THREE,renderer,this.heightLookup,allSamplePoints,{
        onDiagnostics:diagnostics=>{gpuDiagnostics=diagnostics;}
      });
    }
    if(gpuHeights&&gpuHeights.length===allSamplePoints.length){
      // Engine.originalS caches to centimetre-rounded XZ keys. Preserve the
      // original CPU first-sample-wins rule when several ray points map to one key.
      const seededKeys=new Set();
      for(let index=0;index<allSamplePoints.length;index++){
        const point=allSamplePoints[index];
        const key=Math.round(point.x*100)+'_'+Math.round(point.z*100);
        if(seededKeys.has(key)||this._originalTerrainCache.has(key))continue;
        seededKeys.add(key);
        this._originalTerrainCache.set(key,Number.isFinite(gpuHeights[index])?gpuHeights[index]:null);
      }
      const diagnostic=gpuDiagnostics||{};
      dbg('WEBGPU COMPUTE: высоты '+allSamplePoints.length+' точек рассчитаны параллельно; GPU '+
        Number(diagnostic.computeMs||0).toFixed(1)+' мс, readback '+
        Number(diagnostic.readbackMs||0).toFixed(1)+' мс, CPU-проверка '+
        Number(diagnostic.validationMaxErrorMeters||0).toFixed(4)+' м макс. ошибка.');
    }else if(allSamplePoints.length>=1024&&renderer.backend?.isWebGPUBackend===true){
      dbg('WEBGPU COMPUTE: пакетная выборка не прошла проверку; для этого расчёта используется точный CPU-сэмплер.');
    }

    for(let rayIndex=0;rayIndex<rays.length;rayIndex++){
      const ray=rays[rayIndex];
      const T=[];
      for(const point of raySampleRuns[rayIndex]){
        const h=this.S(point.x,point.z);
        if(h===null)break;
        T.push(h);
      }
      if(!T.length)T.push(this.TG[loop[ray.k][0]][loop[ray.k][1]]);
      ray.T=T;
      const sampledDistance=(T.length-1)*this.step;
      let dcl=Math.min(sampledDistance,clamp[ray.k]);
      if(Number.isFinite(ray.endCapDistance)){
        ray.endCapClamped=ray.endCapDistance<=sampledDistance+1e-6&&
          ray.endCapDistance<=clamp[ray.k]+1e-6;
        dcl=Math.min(dcl,ray.endCapDistance);
      }else ray.endCapClamped=false;
      ray.dclamp=dcl;
    }
  }
  design(off,cross){
    const n=this.n,m=this.m;
    const zc=this.prof.map(v=>v+off);
    const Z=[];
    for(let i=0;i<n;i++){
      const row=[];
      for(let j=0;j<m;j++)row.push(zc[i]-cross*this.u[i][j]);
      Z.push(row);
    }
    const mc=this.P.max_cut_depth;
    if(mc>0){
      for(let i=0;i<n;i++){
        const floorI=Math.min(...this.TG[i])-mc;
        if(zc[i]<floorI)zc[i]=floorI;
        for(let j=0;j<m;j++){
          const floor=this.TG[i][j]-mc;
          if(Z[i][j]<floor)Z[i][j]=floor;
        }
      }
    }
    const zl=this.loop.map(ij=>Z[ij[0]][ij[1]]);
    return {zc,Z,zl};
  }
  static tget(T,step,s){
    if(s<=0)return T[0];
    const f=s/step,k=Math.floor(f);
    if(k>=T.length-1)return T[T.length-1];
    return T[k]+(T[k+1]-T[k])*(f-k);
  }
  solveRays(zl,fillN,cutN){
    const P=this.P,step=this.step,R=this.rays.length;
    const d=new Array(R).fill(0),mode=new Array(R).fill(1),forced=new Array(R).fill(0);
    this.rays.forEach((ray,r)=>{
      const T=ray.T,K=T.length,ze=zl[ray.k];
      const diff0=ze-T[0];
      let slope,mm;
      if(diff0>=0){slope=-1/fillN;mm=1;}else{slope=1/cutN;mm=-1;}
      let prev=diff0,found=null;
      for(let k=1;k<K;k++){
        const dk=ze+slope*k*step-T[k];
        if((mm===1&&dk<=0)||(mm===-1&&dk>=0)){
          const t=prev!==dk?prev/(prev-dk):1;
          found=(k-1+t)*step;break;
        }
        prev=dk;
      }
      let dd;
      if(found===null){dd=ray.dclamp;forced[r]=ray.endCapClamped?0:1;}
      else if(found>ray.dclamp){dd=ray.dclamp;forced[r]=ray.endCapClamped?0:1;}
      else dd=found;
      d[r]=dd;mode[r]=mm;
    });
    for(let p=0;p<P.smooth_passes;p++){
      const old=d.slice();
      for(let r=0;r<R;r++)d[r]=(old[(r-1+R)%R]+2*old[r]+old[(r+1)%R])*0.25;
    }
    const dmin=P.min_skirt,zout=new Array(R).fill(0);
    this.rays.forEach((ray,r)=>{
      if(d[r]>ray.dclamp)d[r]=ray.dclamp;
      if(d[r]<dmin){
        // A terminal cap takes priority over the normal minimum skirt depth.
        const allowedMinimum=ray.endCapClamped?Math.min(dmin,ray.dclamp):dmin;
        d[r]=Math.min(allowedMinimum,ray.dclamp);
        if(forced[r]===0)forced[r]=2;
      }
      zout[r]=Engine.tget(ray.T,step,d[r]);
    });
    return {d,zout,mode,forced};
  }
  volumes(Z,zl,d,zout){
    const n=this.n,m=this.m,P=this.P;
    let cut=0,fill=0,coreCut=0,coreFill=0,skirtCut=0,skirtFill=0;
    let maskedCoreCells=0,fullyMaskedCoreCells=0,maskedSkirtSegments=0;
    const coreVertex=(i,j)=>{
      const point=this.G[i][j];
      const original=this.originalS(point[0],point[1]);
      return {
        x:point[0],z:point[1],designHeight:Z[i][j],
        originalHeight:Number.isFinite(original)?original:this.TG[i][j],
        stageOneHeight:this.stageOneHeightAt(point[0],point[1])
      };
    };
    // Core quads use the same diagonal and projected footprint as the visible
    // design mesh. Existing Stage 1 fill is clipped before cut/fill integration.
    for(let i=0;i<n-1;i++)for(let j=0;j<m-1;j++){
      const p00=coreVertex(i,j),p01=coreVertex(i,j+1);
      const p11=coreVertex(i+1,j+1),p10=coreVertex(i+1,j);
      const cell=integrateEarthworkQuad([p00,p01,p11,p10]);
      coreCut+=cell.cut;coreFill+=cell.fill;
      const weight=this.coreEarthworkWeights?.[i]?.[j]??1;
      if(weight<0.999999)maskedCoreCells++;
      if(weight<=1e-6)fullyMaskedCoreCells++;
    }

    // Build the exact ray/ring columns used by the rendered outer-slope mesh.
    // Each column is separated from its neighbour by the actual perimeter
    // spacing, not by an assumed 1 m strip. Integrating the connecting quads
    // therefore accounts for their real XZ footprint, including corner fans.
    const step=this.step;
    const ringCount=Math.max(1,Math.floor(Number(P.skirt_rings)||6));
    const rayColumns=this.rays.map((ray,r)=>{
      const [i,j]=this.loop[ray.k];
      const ze=zl[ray.k],distance=Math.max(0,Number(d[r])||0);
      const px=ray.p[0],pz=ray.p[1],nx=ray.n[0],nz=ray.n[1];
      const endX=px+nx*distance,endZ=pz+nz*distance;
      let outerGround=this.S(endX,endZ);
      if(outerGround===null)outerGround=zout[r];
      const column=[];
      for(let ring=0;ring<=ringCount;ring++){
        const t=ring/ringCount,s=distance*t;
        const x=px+nx*s,z=pz+nz*s;
        const original=this.originalS(x,z);
        const fallback=Engine.tget(ray.T,step,s);
        column.push({
          x,z,designHeight:ze+(outerGround-ze)*t,
          originalHeight:Number.isFinite(original)?original:fallback,
          stageOneHeight:this.stageOneHeightAt(x,z)
        });
      }
      return column;
    });
    for(let r=0;r<rayColumns.length;r++){
      const next=(r+1)%rayColumns.length;
      const columnA=rayColumns[r],columnB=rayColumns[next];
      for(let ring=0;ring<ringCount;ring++){
        // Match the renderer's quad order and a-c diagonal exactly.
        const a=columnA[ring],b=columnB[ring];
        const c=columnB[ring+1],e=columnA[ring+1];
        const quad=integrateEarthworkQuad([a,b,c,e]);
        skirtCut+=quad.cut;skirtFill+=quad.fill;
        const activeFraction=this.earthworkFraction([
          {x:a.x,z:a.z},{x:b.x,z:b.z},{x:c.x,z:c.z},{x:e.x,z:e.z},
          {x:(a.x+b.x+c.x+e.x)*0.25,z:(a.z+b.z+c.z+e.z)*0.25}
        ]);
        if(activeFraction<0.999999)maskedSkirtSegments++;
      }
    }
    cut=coreCut+skirtCut;
    fill=coreFill+skirtFill;
    return {cut,fill,coreCut,coreFill,skirtCut,skirtFill,
      maskedCoreCells,fullyMaskedCoreCells,maskedSkirtSegments};
  }
  evaluate(off,cross,fillN,cutN){
    const P=this.P;
    const {zc,Z,zl}=this.design(off,cross);
    const {d,zout,mode,forced}=this.solveRays(zl,fillN,cutN);
    const {cut,fill,coreCut,coreFill,skirtCut,skirtFill,maskedCoreCells,fullyMaskedCoreCells,maskedSkirtSegments}=this.volumes(Z,zl,d,zout);
    const usable=cut*P.usable,bal=usable-fill;
    const nforced=forced.reduce((s,f)=>s+(f===1?1:0),0);
    const maxFillPenalty=P.max_fill>0&&fill>P.max_fill
      ?1000*(fill-P.max_fill)/P.max_fill
      :0;
    const objective=evaluateSoilBalanceCandidate({
      cut,fill,balance:bal,forcedRays:nforced,maxFillPenalty
    },{earthworkWeight:P.earthwork_w});
    return {off,cross,fillN,cutN,cut,fill,usable,bal,nforced,score:objective.score,
      totalEarthwork:objective.totalEarthwork,coreCut,coreFill,skirtCut,skirtFill,maskedCoreCells,fullyMaskedCoreCells,maskedSkirtSegments};
  }
  optimize(progress){
    const P=this.P,fill0=P.fill_n,cut0=P.cut_n;
    if(!P.optimize)return this.evaluate(P.offset,P.crossfall/100,fill0,cut0);
    // The user's manual Offset / Crossfall result is the activity reference.
    // Auto-pick may improve its soil balance, but must not collapse the design
    // into a near-zero-earthwork surface just because that trivially balances.
    const reference=this.evaluate(P.offset,P.crossfall/100,fill0,cut0);
    const minimumTotalEarthwork=getMinimumRetainedEarthwork(reference.totalEarthwork);
    let best=reference,tot=13*9,k=0;
    const consider=candidate=>{
      if(!isEarthworkCandidateEligible(candidate.totalEarthwork,minimumTotalEarthwork))return;
      if(candidate.score<best.score)best=candidate;
    };
    dbg('РУЧНОЙ ОРИЕНТИР: срезано '+reference.cut.toFixed(2)+' м³; пригодно '+reference.usable.toFixed(2)+
      ' м³; насыпано '+reference.fill.toFixed(2)+' м³; баланс '+reference.bal.toFixed(2)+' м³.');
    dbg('АВТОПОДБОР ГРУНТА: ручной объём работ '+reference.totalEarthwork.toFixed(2)+
      ' м³; минимально разрешено '+minimumTotalEarthwork.toFixed(2)+
      ' м³ (70%). Баланс — главная цель, общий объём работ — вторичный.');
    const Roff=P.off_range,cmax=P.cross_max/100;
    const offs=Array.from({length:13},(_,i)=>-Roff+2*Roff*i/12);
    const crs=cmax>0?Array.from({length:9},(_,i)=>-cmax+2*cmax*i/8):[0];
    for(const o of offs)for(const c of crs){
      consider(this.evaluate(o,c,fill0,cut0));
      k++;
      if(progress&&k%10===0)progress(60*k/tot,'Coarse '+k+'/'+tot);
    }
    let so=2*Roff/12*0.5,sc=cmax>0?2*cmax/8*0.5:0,it=0;
    while(it<60){
      it++;let improved=false;const cands=[];
      for(const sgn of [-1,1]){
        cands.push([best.off+sgn*so,best.cross,fill0,cut0]);
        if(cmax>0)cands.push([best.off,best.cross+sgn*sc,fill0,cut0]);
      }
      for(let [o,c,f,cu] of cands){
        o=Math.max(-Roff*1.5,Math.min(Roff*1.5,o));
        c=Math.max(-cmax,Math.min(cmax,c));
        const candidate=this.evaluate(o,c,f,cu);
        const previousBest=best;
        consider(candidate);
        if(best!==previousBest)improved=true;
      }
      if(!improved){so*=0.5;sc*=0.5;if(so<0.005&&sc<0.00005)break;}
      if(progress)progress(60+35*it/60,'Refining '+it);
    }
    return best;
  }
  labelRows(best){
    const n=this.n,m=this.m;
    const {Z}=this.design(best.off,best.cross);
    const mid=Math.floor(m/2);
    const step=Math.max(1,Math.round(20/Math.max(0.5,this.P.spacing)));
    const idxs=[];for(let i=0;i<n;i+=step)idxs.push(i);
    if(idxs[idxs.length-1]!==n-1)idxs.push(n-1);
    const rows=[];let prev=null;
    for(const i of idxs){
      const cp=[this.C[i][0],Z[i][mid],this.C[i][1]];
      const lp=[this.A[i][0],Z[i][0],this.A[i][1]];
      const rp=[this.B[i][0],Z[i][m-1],this.B[i][1]];
      let slope=null;
      if(prev){
        const h=hyp([cp[0],cp[2]],[prev[0],prev[2]]);
        slope=h<=0.1?0:Math.atan2(cp[1]-prev[1],h)*180/Math.PI;
      }
      rows.push({station:i,centerPoint:cp,leftPoint:lp,rightPoint:rp,slope,centerHeight:cp[1],leftHeight:lp[1],rightHeight:rp[1]});
      prev=cp;
    }
    return rows;
  }
}
// ================== КОНЕЦ ДВИЖКА ==================

function optimizerHasRenderedGeometry(){
  const group=state.designGroup;
  if(!group||!Array.isArray(group.children)||!group.children.length)return false;
  let hasTriangles=false;
  group.traverse(object=>{
    if(!object.isMesh||!object.geometry?.attributes?.position)return;
    const vertexCount=object.geometry.attributes.position.count||0;
    const indexCount=object.geometry.index?.count??vertexCount;
    if(vertexCount>=3&&indexCount>=3)hasTriangles=true;
  });
  return hasTriangles;
}

let optimizerRebuildSequence=0;
const queueTwoLookups=new WeakMap();
async function queueTwoLookup(id){
  const root=state.importedAssets.find(asset=>asset.id===id)?.root;
  if(!root)throw new Error('Queue 2 — отсутствует модель '+id);
  const signature=stageOneRootTransformSignature(root);
  const cached=queueTwoLookups.get(root);
  if(cached?.signature===signature)return cached.lookup;
  // Index a detached copy, independent of the user's layer visibility.
  const copy=root.clone(true);
  copy.matrixAutoUpdate=false;
  copy.matrix.copy(root.matrixWorld);
  copy.visible=true;
  const lookup=await buildStageOneSlopeSurfaceLookup(THREE,copy,{cellSize:3,yieldEveryTriangles:14000});
  if(!lookup?.stats?.byKind?.slopes?.triangles)throw new Error('Queue 2 — нет поверхности склонов '+id);
  queueTwoLookups.set(root,{signature,lookup});
  return lookup;
}
async function rebuild(){
  const rebuildSequence=++optimizerRebuildSequence;
  if(!state.terrain||!state.curves) return;
  clearMeasure();
  optimizerAngleMeshLabelSystem.detach();
  optimizerAngleLabelRecords=[];
  optimizerAngleMeshLabelSystem.setRecords(optimizerAngleLabelRecords);
  optimizerAngleMeshLabelHasQuaternion=false;
  state.designGroup=clearGroup(state.designGroup);
  state.labelsGroup=clearGroup(state.labelsGroup);
  state.terrainLabelsGroup=clearGroup(state.terrainLabelsGroup);
  const g=new THREE.Group();state.designGroup=g;scene.add(g);
  const lg=new THREE.Group();state.labelsGroup=lg;scene.add(lg);
  const tg=new THREE.Group();state.terrainLabelsGroup=tg;scene.add(tg);
  applyDesignLook();applyTerrainLook();

  state.terrain.updateMatrixWorld(true);
  const terrainUp=terrainProjectedWinding(state.terrain);
  const heightLookup=slopeOptimizerHeightLookupRoot===state.terrain?slopeOptimizerHeightLookup:null;
  if(!heightLookup)throw new Error('Для оптимизатора не построен пространственный индекс высот рельефа.');
  dbg('Terrain sampler: '+heightLookup.vertexCount+' вершин, '+heightLookup.triangleCount+
    ' треугольников · spatial grid '+heightLookup.cells.size+' ячеек · '+heightLookup.cellSize+' м.');
  const cv=state.curves;
  const P={
    spacing:5,core_cols:9,skirt_rings:6,march_step:1.0,min_skirt:2.0,max_skirt:60.0,
    smooth_passes:3,profile_passes:state.prof*2,corner_deg:25,fan_deg:20,curv_factor:0.85,
    slope_angle:state.ang,max_cut_depth:state.cut,usable:state.usable/100,
    earthwork_w:state.earthwork_w,max_fill:state.max_fill,
    off_range:state.off_range,cross_max:state.cross_max,
    offset:state.off,crossfall:state.cross,
    optimize:state.optimize===true,opt_slopes:false,
    fill_n:1/Math.tan(THREE.MathUtils.degToRad(state.ang)),
    cut_n:1/Math.tan(THREE.MathUtils.degToRad(state.ang))
  };
  const secondQueue=state.optimizerQueue==='queue2';
  // Queue 2 still indexes Stage 1 for the already-built Queue 1 mask, but does
  // not index Stage 2 at runtime: its profile and rays must sample Original Terrain.
  const one=secondQueue?await queueTwoLookup('slopes_stage1'):slopeOptimizerStageOneSurfaceLookup;
  if(rebuildSequence!==optimizerRebuildSequence||cv!==state.curves)return;
  const eng=new Engine(P,terrainUp,one,heightLookup,{optimizerQueue:secondQueue?'queue2':'queue1'});
  let C=cv.centre.map(p=>[p[0],p[1],p[2]]);
  let L=alignDir(C,cv.left.map(p=>[p[0],p[1],p[2]]));
  let R=alignDir(C,cv.right.map(p=>[p[0],p[1],p[2]]));
  // Maya-style: 3D длина + ресемплинг; точные Maya-станции имеют приоритет
  const spacing=P.spacing;
  const dist3=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
  function polyLen3(pts){let s=0;for(let i=1;i<pts.length;i++)s+=dist3(pts[i],pts[i-1]);return s;}
  function densifyCatmullRom(pts,per=20){
    if(pts.length<3)return pts.slice();
    const out=[];const get=i=>pts[Math.max(0,Math.min(pts.length-1,i))];
    for(let i=0;i<pts.length-1;i++){
      const p0=get(i-1),p1=get(i),p2p=get(i+1),p3=get(i+2);
      for(let k=0;k<per;k++){
        const t=k/per,t2=t*t,t3=t2*t;
        out.push([
          0.5*((2*p1[0])+(-p0[0]+p2p[0])*t+(2*p0[0]-5*p1[0]+4*p2p[0]-p3[0])*t2+(-p0[0]+3*p1[0]-3*p2p[0]+p3[0])*t3),
          0.5*((2*p1[1])+(-p0[1]+p2p[1])*t+(2*p0[1]-5*p1[1]+4*p2p[1]-p3[1])*t2+(-p0[1]+3*p1[1]-3*p2p[1]+p3[1])*t3),
          0.5*((2*p1[2])+(-p0[2]+p2p[2])*t+(2*p0[2]-5*p1[2]+4*p2p[2]-p3[2])*t2+(-p0[2]+3*p1[2]-3*p2p[2]+p3[2])*t3)
        ]);
      }
    }
    out.push(pts[pts.length-1].slice());
    return out;
  }
  function resampleByLength3(pts,count){
    if(pts.length<2||count<2)return pts.slice();
    const segs=[];let total=0;
    for(let i=1;i<pts.length;i++){const d=dist3(pts[i],pts[i-1]);segs.push(d);total+=d;}
    const out=[];let acc=0,i=0;
    // Targets increase monotonically, so advance one shared segment cursor.
    // Resetting this scan for every station made dense centerlines quadratic.
    for(let k=0;k<count;k++){
      const target=total*k/(count-1);
      while(i<segs.length-1&&acc+segs[i]<target){acc+=segs[i];i++;}
      const t=segs[i]>0?(target-acc)/segs[i]:0;
      const a=pts[i],b=pts[i+1];
      out.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,a[2]+(b[2]-a[2])*t]);
    }
    return out;
  }
  if(cv.centre_stations&&cv.left_stations&&cv.right_stations&&cv.centre_stations.length===cv.left_stations.length&&cv.centre_stations.length===cv.right_stations.length){
    C=cv.centre_stations.map(p=>[p[0],p[1],p[2]]);
    L=cv.left_stations.map(p=>[p[0],p[1],p[2]]);
    R=cv.right_stations.map(p=>[p[0],p[1],p[2]]);
    dbg('Коридор: '+C.length+' станций — использованы ТОЧНЫЕ станции, экспортированные из Maya.');
  } else {
    const Cd=densifyCatmullRom(C,20),Ld=densifyCatmullRom(L,20),Rd=densifyCatmullRom(R,20);
    const centreLen3=polyLen3(Cd),centreLen2=(()=>{let s=0;for(let i=1;i<Cd.length;i++)s+=hyp(p2(Cd[i]),p2(Cd[i-1]));return s;})();
    const ns=Math.max(3,Math.ceil(centreLen3/Math.max(0.5,spacing))+1);
    if(cv.boundaryStationAlignment==='centerline-station-index'){
      if(Ld.length!==Rd.length)throw new Error('Парные границы Left / Right имеют разное число станций; пересэмплирование отменено.');
      // The precomputed ownership samples are emitted as paired left/right
      // points at shared horizontal centreline stations. Resample the centre
      // by XZ distance and both edges by the same station-index progress.
      C=resampleByHorizontalLength(Cd,ns);
      L=resampleByStationIndex(Ld,ns);
      R=resampleByStationIndex(Rd,ns);
      dbg('ГРАНИЦЫ СОХРАНИЛИ ОБЩИЕ СТАНЦИИ: '+L.length+' пар Left / Right; Centre — по горизонтальному XZ-прогрессу, обе границы — синхронно по индексу станции.');
    }else{
      // Legacy curves have no station-pair metadata; preserve their historic
      // independent 3D arc-length resampling.
      C=resampleByLength3(Cd,ns);L=resampleByLength3(Ld,ns);R=resampleByLength3(Rd,ns);
    }
    dbg('Коридор: '+C.length+' станций (3D длина '+centreLen3.toFixed(1)+' м; 2D проекция '+centreLen2.toFixed(1)+' м; spacing '+spacing+' м).');
  }
  const widths=C.map((c,i)=>hyp(p2(L[i]),p2(R[i])));
  dbg('Ширина коридора: min '+Math.min(...widths).toFixed(1)+' / mean '+(widths.reduce((a,b)=>a+b,0)/widths.length).toFixed(1)+' / max '+Math.max(...widths).toFixed(1)+' м.');
  eng.prepare(C,L,R,{allowExistingFillOverlap:cv.allowExistingFillOverlap===true});
  renderSlopeBoundaryPreview(state.slope,eng.previewLeft,eng.previewRight);
  const limitPoly=(cv.limit&&cv.limit.length)?cv.limit.map(p=>[p[0],p[2]]):null;
  await eng.makeRays(limitPoly);
  if(rebuildSequence!==optimizerRebuildSequence)return;
  const endCapRayCount=eng.rays.filter(ray=>ray.endCapClamped).length;
  dbg('Лучей: '+eng.rays.length+' · лучей, ограниченных торцевой плоскостью перед насыпью: '+endCapRayCount);
  const best=state.optimize===true?eng.optimize():eng.evaluate(state.off,state.cross/100,P.fill_n,P.cut_n);
  dbg('РАЗБИВКА КУБАТУРЫ: ядро — срезано '+best.coreCut.toFixed(2)+' м³ / насыпано '+best.coreFill.toFixed(2)+' м³; внешний откос — срезано '+best.skirtCut.toFixed(2)+' м³ / насыпано '+best.skirtFill.toFixed(2)+' м³.');
  if(one){
    dbg('Готовая насыпь '+(secondQueue?'Stage 1 (предыдущая очередь)':'Stage 1')+' выше Original Terrain исключена из объёмного расчёта: '+best.fullyMaskedCoreCells+
      ' ячеек полностью, '+best.maskedCoreCells+' частично и '+best.maskedSkirtSegments+' сегментов внешнего откоса. Stage 2 не маскирует работы Queue 2.');
  }else{
    dbg('Поверхность Stage 1 для маски насыпи не найдена; расчёт выполнен без исключения готовых участков.');
  }
  const appliedOffset=state.optimize===true?best.off:state.off;
  const appliedCross=state.optimize===true?best.cross:state.cross/100;
  if(state.optimize===true){
    dbg('ПОДОБРАНО: Offset '+best.off.toFixed(3)+' м; Crossfall '+(best.cross*100).toFixed(3)+
      '%. Срезано '+best.cut.toFixed(2)+' м³; пригодно '+best.usable.toFixed(2)+
      ' м³; насыпано '+best.fill.toFixed(2)+' м³; остаток '+best.bal.toFixed(3)+' м³. Ручные исходные значения сохранены.');
  }
  const {Z,zl}=eng.design(appliedOffset,appliedCross);
  const {d,zout}=eng.solveRays(zl,P.fill_n,P.cut_n);
  const n=eng.n,m=eng.m,S=P.skirt_rings;

  const pos=[],cols=[],idx=[];
  const zoneColors={
    cut:[0.82,0.48,0.36],
    neutral:[1.0,0.86,0.0],
    fill:[0.35,0.55,0.85]
  };
  function addTri(a,b,c,col){
    const ar=(b[2]-a[2])*(c[0]-a[0])-(b[0]-a[0])*(c[2]-a[2]);
    if(Math.abs(ar)<1e-9)return;
    if(ar*eng.up<0){const t=b;b=c;c=t;}
    const base=pos.length/3;
    for(const p of [a,b,c]){pos.push(p[0],p[1],p[2]);cols.push(...col);}
    idx.push(base,base+1,base+2);
  }
  function addClassifiedTri(a,b,c,da,db,dc){
    const regions=splitTriangleByScalarBands([a,b,c],[da,db,dc],[-0.02,0.02]);
    for(const region of regions){
      const color=zoneColors[region.zone];
      if(!color)continue;
      for(let i=1;i<region.points.length-1;i++){
        addTri(region.points[0],region.points[i],region.points[i+1],color);
      }
    }
  }
  function addClassifiedQuad(a,b,c,d,da,db,dc,dd){
    addClassifiedTri(a,b,c,da,db,dc);
    addClassifiedTri(a,c,d,da,dc,dd);
  }
  const IDc=[];
  for(let i=0;i<n;i++){
    const row=[];
    for(let j=0;j<m;j++)row.push([eng.G[i][j][0],Z[i][j],eng.G[i][j][1]]);
    IDc.push(row);
  }
  for(let i=0;i<n-1;i++)for(let j=0;j<m-1;j++){
    const a=IDc[i][j],b=IDc[i][j+1],c=IDc[i+1][j+1],e=IDc[i+1][j];
    const da=a[1]-eng.TG[i][j];
    const db=b[1]-eng.TG[i][j+1];
    const dc=c[1]-eng.TG[i+1][j+1];
    const de=e[1]-eng.TG[i+1][j];
    addClassifiedQuad(a,b,c,e,da,db,dc,de);
  }
  const rid=[],zex=[];
  eng.rays.forEach((ray,r)=>{
    const i=eng.loop[ray.k][0],j=eng.loop[ray.k][1];
    const ze=zl[ray.k],px=ray.p[0],pz=ray.p[1],nx=ray.n[0],nz=ray.n[1];
    const ox=px+nx*d[r],oz=pz+nz*d[r];
    let zo=eng.S(ox,oz);if(zo===null)zo=zout[r];
    zex.push(zo);
    const col=[IDc[i][j]];
    for(let k=1;k<=S;k++){
      const s=d[r]*k/S,zz=ze+(zo-ze)*k/S;
      col.push([px+nx*s,zz,pz+nz*s]);
    }
    rid.push(col);
  });
  for(let r=0;r<eng.rays.length;r++){
    const r2=(r+1)%eng.rays.length;
    for(let k=0;k<S;k++){
      const a=rid[r][k],b=rid[r2][k],c=rid[r2][k+1],e=rid[r][k+1];
      const za0=eng.S(a[0],a[2]),zb0=eng.S(b[0],b[2]),zc0=eng.S(c[0],c[2]),ze0=eng.S(e[0],e[2]);
      const za=(za0===null?a[1]:za0),zb=(zb0===null?b[1]:zb0);
      const zc2=(zc0===null?c[1]:zc0),ze2=(ze0===null?e[1]:ze0);
      const da=a[1]-za;
      const db=b[1]-zb;
      const dc=c[1]-zc2;
      const de=e[1]-ze2;
      addClassifiedQuad(a,b,c,e,da,db,dc,de);
    }
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
  geo.setAttribute('color',new THREE.Float32BufferAttribute(cols,3));
  geo.setIndex(idx);geo.computeVertexNormals();
  const mesh=new THREE.Mesh(geo,new THREE.MeshStandardMaterial({vertexColors:true,side:THREE.DoubleSide,roughness:0.95,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1}));
  mesh.castShadow=true;mesh.receiveShadow=true;
  g.add(mesh);
  dbg('Проектная геометрия: '+geo.getAttribute('position').count+' вершин, '+idx.length/3+' треугольников.');

  if(state.gridVisible){
    const rows=eng.labelRows(best);
    const linePos=[];
    for(const r of rows){
      const i=r.station;
      if(i===undefined||i<0||i>=n-1)continue;
      for(let j=0;j<m-1;j++){
        const a=IDc[i][j],b=IDc[i][j+1];
        linePos.push(a[0],a[1]+0.2,a[2],b[0],b[1]+0.2,b[2]);
      }
    }
    const lgeo=new THREE.BufferGeometry();
    lgeo.setAttribute('position',new THREE.Float32BufferAttribute(linePos,3));
    // Grid lines must remain visible through the translucent Original Terrain,
    // including in cut zones where the soil surface sits above the designed mesh.
    const gridMaterial=createCameraAnnotationMaterial(THREE.LineBasicNodeMaterial,{
      color:0xffffff,transparent:true,opacity:0.85,depthTest:false,depthWrite:false
    });
    const lines=new THREE.LineSegments(lgeo,gridMaterial);
    lines.renderOrder=1000;
    g.add(lines);
  }

  const rows=eng.labelRows(best);
  {
  const labelDiv=document.getElementById('labels');
  labelDiv.innerHTML=rows.map(r=>{
    const s=r.slope===null?'—':r.slope.toFixed(1);
    return '<div>Ст. '+r.station+': уклон <b>'+s+'°</b> | H: '+r.centerHeight.toFixed(1)+' / '+r.leftHeight.toFixed(1)+' / '+r.rightHeight.toFixed(1)+' м</div>';
  }).join('')||'-';
  const makeSprite=(text, p, color, small)=>{
    const cnv=document.createElement('canvas'); cnv.width=384; cnv.height=96;
    const ctx=cnv.getContext('2d');
    ctx.fillStyle='rgba(0,0,0,0.3)'; ctx.fillRect(0,0,384,96);
    ctx.fillStyle=color; ctx.font=(small?'33px':'bold 45px')+' sans-serif'; ctx.textAlign='center';
    ctx.fillText(text,192,small?60:66);
    const tex=new THREE.CanvasTexture(cnv);
    tex.colorSpace=THREE.SRGBColorSpace;
    tex.needsUpdate=true;
    const spriteMaterial=createCameraAnnotationMaterial(THREE.SpriteNodeMaterial,{map:tex, depthTest:false, transparent:true, opacity:state.labelOpacity});
    const sp=new THREE.Sprite(spriteMaterial);
    sp.scale.set(small?10.5:15, small?2.6:3.75, 1);
    sp.position.copy(p);
    sp.renderOrder=10;
    return sp;
  };
  const slopeColor=s=>s<0?'#ff9a3c':(s<10?'#5cff7a':(s<15?'#6aa8ff':(s<25?'#ff5c5c':'#ffffff')));
  rows.forEach(r=>{
    const i=r.station;
    if(i===undefined||i<0)return;
    const cp=new THREE.Vector3(r.centerPoint[0],r.centerPoint[1],r.centerPoint[2]);
    const pl=new THREE.Vector3(r.leftPoint[0],r.leftPoint[1],r.leftPoint[2]);
    const pr=new THREE.Vector3(r.rightPoint[0],r.rightPoint[1],r.rightPoint[2]);
    const slope=(r.slope===null||r.slope===undefined)?0:r.slope;
    const across=new THREE.Vector3().subVectors(pr,pl).setY(0).normalize();
    const inward=across.clone();
    const smpL=pl.clone().addScaledVector(inward,1.5);
    const smpR=pr.clone().addScaledVector(inward,-1.5);
    const tgl=terrainY(smpL.x,smpL.z),tgr=terrainY(smpR.x,smpR.z);
    optimizerAngleLabelRecords.push({
      x:cp.x,y:cp.y+10,z:cp.z,
      text:(r.slope===null?'—':slope.toFixed(1))+'°',
      colorHex:new THREE.Color(slopeColor(slope)).getHex(),
      worldHeightMeters:3.75
    });
    lg.add(makeSprite((r.centerHeight).toFixed(1),new THREE.Vector3(cp.x,cp.y+5,cp.z),'#ffffff'));
    lg.add(makeSprite((r.leftHeight).toFixed(1),new THREE.Vector3(pl.x,pl.y+5,pl.z),'#7fd4ff'));
    lg.add(makeSprite((r.rightHeight).toFixed(1),new THREE.Vector3(pr.x,pr.y+5,pr.z),'#ffb0a0'));
    tg.add(makeSprite('орг.: '+(eng.groundC[i]).toFixed(1),new THREE.Vector3(cp.x,cp.y-2.8,cp.z),'#cfe3cf',true));
    tg.add(makeSprite('орг.: '+(tgl!==null?(tgl).toFixed(1):'-'),new THREE.Vector3(pl.x,pl.y-2.8,pl.z),'#cfe3cf',true));
    tg.add(makeSprite('орг.: '+(tgr!==null?(tgr).toFixed(1):'-'),new THREE.Vector3(pr.x,pr.y-2.8,pr.z),'#cfe3cf',true));
    if(state.terrainSlopesVisible&&r.slope!==null){
      const originalSlopeLabelY=eng.groundC[i]+6.5;
      lg.add(makeSprite('орг. уклон:',new THREE.Vector3(cp.x-1.3,originalSlopeLabelY,cp.z),'#7fd4ff',true));
      optimizerAngleLabelRecords.push({
        x:cp.x+2.2,y:originalSlopeLabelY,z:cp.z,
        text:slope.toFixed(1)+'°',
        colorHex:new THREE.Color('#7fd4ff').getHex(),
        worldHeightMeters:0.9
      });
    }
  });
  optimizerAngleMeshLabelSystem.setRecords(optimizerAngleLabelRecords);
  optimizerAngleMeshLabelSystem.setOpacity(state.labelOpacity);
  optimizerAngleMeshLabelSystem.attach(lg);
  optimizerAngleMeshLabelHasQuaternion=false;
  applyLabelOpacity();

  dbg('3D-подписей создано: проект '+(lg.children.length+optimizerAngleLabelRecords.length)+', рельеф '+tg.children.length+'.');
  }
  if(idx.length<3)throw new Error('Проектная геометрия не содержит ни одного треугольника. Проверь координаты Left / Right и сэмплинг Original Terrain.');

  const f=v=>Number(v).toLocaleString('ru-RU',{minimumFractionDigits:1,maximumFractionDigits:1});
  const fBalance=v=>Math.abs(v)<0.05?'0.0':(v>0?'+':'')+f(v);
  document.getElementById('stats').innerHTML=
    '<div class="stats-section">'+
    (secondQueue&&best.cut===0&&best.fill===0&&best.fullyMaskedCoreCells===(n-1)*(m-1)?'Весь коридор занят готовой насыпью.<br>':'')+
    'Срезано: <b>'+f(best.cut)+'</b> м³<br>'+
    'Пригодно к использованию: <b>'+f(best.usable)+'</b> м³ ('+state.usable+'%)<br>'+
    'Насыпано: <b>'+f(best.fill)+'</b> м³'+
    '</div>'+
    '<div class="stats-section">'+
    'Требуется привезти: <b>'+f(Math.max(0,best.fill-best.usable))+'</b> м³<br>'+
    'Останется вывезти: <b>'+f(Math.max(0,best.usable-best.fill))+'</b> м³<br>'+
    'Баланс: <b>'+fBalance(best.bal)+'</b> м³'+
    '</div>'+
    '<div class="stats-section">'+
    'Угол откоса: <b>'+state.ang+'°</b> (1:'+best.fillN.toFixed(2)+')<br>'+
    'Применённые Offset / Crossfall: <b>'+best.off.toFixed(2)+' м / '+(best.cross*100).toFixed(3)+'%</b>' +
    '</div>';
}

function slopeOptimizationNameKey(value){
  return String(value||'').trim().toLowerCase().replace(/[^a-z0-9]/g,'');
}
function sliceSlopeCenterlineByFraction(points,startFraction,endFraction){
  if(!Array.isArray(points)||points.length<2)throw new Error('В общей центральной линии должно быть минимум две точки.');
  const start=Math.max(0,Math.min(1,Number(startFraction)));
  const end=Math.max(0,Math.min(1,Number(endFraction)));
  if(!Number.isFinite(start)||!Number.isFinite(end)||end-start<1e-6){
    throw new Error('У границ склона некорректный диапазон по общей центральной линии.');
  }
  const source=points.map(point=>[Number(point[0]),Number(point[1]),Number(point[2])]);
  const distances=[0];
  for(let i=1;i<source.length;i++){
    const a=source[i-1],b=source[i];
    // centerlineRange fractions are authored from horizontal XZ distances by the boundary generator.
    distances.push(distances[i-1]+Math.hypot(b[0]-a[0],b[2]-a[2]));
  }
  const total=distances[distances.length-1];
  if(!Number.isFinite(total)||total<=1e-6)throw new Error('Общая центральная линия имеет нулевую длину.');
  const sampleAt=target=>{
    const distance=target*total;
    let lo=1,hi=distances.length-1;
    while(lo<hi){
      const mid=(lo+hi)>>1;
      if(distances[mid]<distance)lo=mid+1;else hi=mid;
    }
    const index=Math.max(1,lo),a=source[index-1],b=source[index];
    const span=distances[index]-distances[index-1];
    const t=span>1e-9?(distance-distances[index-1])/span:0;
    return a.map((value,axis)=>value+(b[axis]-value)*t);
  };
  const startDistance=start*total,endDistance=end*total;
  const result=[sampleAt(start)];
  for(let i=1;i<source.length-1;i++){
    if(distances[i]>startDistance+1e-7&&distances[i]<endDistance-1e-7)result.push(source[i].slice());
  }
  result.push(sampleAt(end));
  return result;
}

async function loadSlopeList(bootstrapNames=null){
  const selectedQueue=state.sceneLayer==='queue2'?'queue2':'queue1';
  let names=[];
  const manifestSlopes=Array.isArray(state.slopeOptimizationData?.slopes)
    ?state.slopeOptimizationData.slopes.filter(item=>item&&typeof item==='object')
    :[];
  const sharedCurves=Array.isArray(state.slopeCurvesData?.curves)?state.slopeCurvesData.curves:[];

  if(manifestSlopes.length){
    const seen=new Set();
    names=manifestSlopes.filter(item=>{
      const centerlineId=String(item.centerlineId||item.id||'');
      const centerlineName=String(item.centerlineName||item.name||centerlineId).trim();
      const nameKey=slopeOptimizationNameKey(centerlineName);
      const centerline=findSlopeOptimizationCenterlineForQueue(item,sharedCurves,selectedQueue);
      const hasLeft=Array.isArray(item.left?.points)&&item.left.points.length>=2;
      const hasRight=Array.isArray(item.right?.points)&&item.right.points.length>=2;
      const ready=!!centerlineName&&!!centerline&&
        Array.isArray(centerline.points)&&centerline.points.length>=2&&hasLeft&&hasRight;
      if(!ready)return false;
      if(seen.has(nameKey))return false;
      seen.add(nameKey);
      return true;
    }).map(item=>String(item.centerlineName||item.name||item.centerlineId||item.id||'').trim());
  }else if(selectedQueue==='queue1'){
    try{
      const m=bootstrapNames||await loadJSON('./assets/slopes.json'+bust());
      if(Array.isArray(m)&&m.length)names=m.map(String);
    }catch(e){dbg('slopes.json не найден — использую A1');}
  }

  names=[...new Set(names)].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true,sensitivity:'base'}));
  if(!names.includes(state.slope))state.slope=names[0]||'';
  const list=document.getElementById('slopeList');
  list.innerHTML='';

  if(!names.length){
    const empty=document.createElement('div');
    empty.textContent='Для выбранной очереди пока нет подготовленных склонов.';
    list.appendChild(empty);
    return '';
  }

  const groups=new Map();
  names.forEach(name=>{
    const prefix=String(name).match(/^[a-z]+/i)?.[0]?.toUpperCase()||'OTHER';
    if(!groups.has(prefix))groups.set(prefix,[]);
    groups.get(prefix).push(name);
  });
  groups.forEach((groupNames,groupName)=>{
    const row=document.createElement('div');
    row.className='slope-button-row';
    row.dataset.slopeGroup=groupName;
    const label=document.createElement('span');
    label.className='slope-button-row-label';
    label.textContent=groupName==='OTHER'?'•':groupName;
    const cells=document.createElement('div');
    cells.className='slope-button-cells';
    groupNames.forEach(n=>{
      const b=document.createElement('button');
      b.type='button';
      b.className='slope-btn'+(n===state.slope?' active':'');
      b.dataset.slope=n;
      b.textContent=n;
      b.title='Оптимизировать склон '+n;
      b.setAttribute('aria-label','Оптимизировать склон '+n);
      b.addEventListener('click',()=>selectSlope(n));
      cells.appendChild(b);
    });
    row.append(label,cells);
    list.appendChild(row);
  });
  return state.slope;
}
const loadingEl=document.getElementById('loading');
const sceneLoadingEl=document.getElementById('sceneLoading');
const sceneLoadingDom={
  title:sceneLoadingEl?.querySelector('.load-title'),
  message:sceneLoadingEl?.querySelector('#sceneLoadingMessage'),
  percent:sceneLoadingEl?.querySelector('#sceneLoadingPercent'),
  mountainFill:sceneLoadingEl?.querySelector('#sceneLoadingMountainFill'),
  track:sceneLoadingEl?.querySelector('#sceneLoadingTrack'),
  trackFill:sceneLoadingEl?.querySelector('#sceneLoadingProgressFill'),
  readout:sceneLoadingEl?.querySelector('#sceneLoadingReadout'),
  phase:sceneLoadingEl?.querySelector('#sceneLoadingPhase'),
  stage:sceneLoadingEl?.querySelector('#sceneLoadingStage'),
  live:sceneLoadingEl?.querySelector('#sceneLoadingLive')
};
let sceneLoadingProgress=0;
let sceneLoadingProgressTimer=null;
let sceneLoadingProgressAnimationStarted=false;
function stopSceneLoadingProgressAnimation(){
  if(sceneLoadingProgressTimer!==null){
    window.clearInterval(sceneLoadingProgressTimer);
    sceneLoadingProgressTimer=null;
  }
  sceneLoadingProgressAnimationStarted=false;
  if(sceneLoadingEl){
    sceneLoadingEl.classList.remove('is-waiting-frame');
    sceneLoadingEl.style.removeProperty('--scene-loading-progress-start');
    sceneLoadingEl.style.removeProperty('--scene-loading-fill-start');
    sceneLoadingDom.trackFill?.style.removeProperty('transform');
  }
}
function startSceneLoadingProgressAnimation(){
  if(sceneLoadingProgressAnimationStarted||!sceneLoadingEl)return;
  sceneLoadingProgressAnimationStarted=true;
  const startedAt=performance.now();
  const startValue=THREE.MathUtils.clamp(sceneLoadingProgress,96,98.9);
  const progressCap=99.45;
  const progressTimeConstantMs=15500;
  sceneLoadingEl.classList.add('is-waiting-frame');
  const statusSteps=[
    {at:0,message:'Проверяем первый кадр'},
    {at:3800,message:'Подготавливаем графику для отображения'},
    {at:7800,message:'Проверяем отображение склонов'},
    {at:12000,message:'Синхронизируем освещение и материалы'},
    {at:17500,message:'Завершаем запуск 3D-сцены'},
    {at:24500,message:'Готовим сцену к показу'},
    {at:33000,message:'Ожидаем завершения первого кадра'}
  ];
  const waitingMessages=[
    'Завершаем проверку отображения',
    'Ждём подтверждения первого кадра',
    'Сцена почти готова — заканчиваем вывод изображения'
  ];
  const update=()=>{
    if(!sceneLoadingEl||!sceneLoadingEl.isConnected){
      stopSceneLoadingProgressAnimation();
      return;
    }
    const elapsed=Math.max(0,performance.now()-startedAt);
    // This is an estimated "working" animation, not a measured percentage.
    // It advances visibly at first, then eases toward 99% without faking readiness.
    const ratio=1-Math.exp(-elapsed/progressTimeConstantMs);
    const estimated=startValue+(progressCap-startValue)*ratio;
    sceneLoadingProgress=Math.max(sceneLoadingProgress,Math.min(progressCap,estimated));
    const rounded=Math.min(99,Math.round(sceneLoadingProgress));
    const padded=String(rounded).padStart(2,'0');
    let message;
    if(elapsed<statusSteps[statusSteps.length-1].at){
      message=([...statusSteps].reverse().find(step=>elapsed>=step.at)||statusSteps[0]).message;
    }else{
      const cycle=Math.floor((elapsed-statusSteps[statusSteps.length-1].at)/7200);
      message=waitingMessages[cycle%waitingMessages.length];
    }
    if(sceneLoadingDom.percent)sceneLoadingDom.percent.textContent=padded;
    if(sceneLoadingDom.readout)sceneLoadingDom.readout.textContent=padded+' / 100';
    if(sceneLoadingDom.mountainFill)sceneLoadingDom.mountainFill.style.transform='scaleY('+(sceneLoadingProgress/100)+')';
    if(sceneLoadingDom.trackFill){
      sceneLoadingDom.trackFill.style.width='100%';
      sceneLoadingDom.trackFill.style.transform='scaleX('+(sceneLoadingProgress/100)+')';
    }
    if(sceneLoadingDom.track){
      sceneLoadingDom.track.setAttribute('aria-valuenow',String(rounded));
      sceneLoadingDom.track.setAttribute('aria-valuetext',rounded+'% · '+message);
    }
    if(sceneLoadingDom.message&&sceneLoadingDom.message.textContent!==message){
      sceneLoadingDom.message.textContent=message;
    }
  };
  sceneLoadingProgressTimer=window.setInterval(update,160);
  update();
}
function setSceneLoadingProgress(value,message='',stage='TERRAIN',phase=1){
  if(!sceneLoadingEl)return;
  const requested=Number(value);
  const bounded=THREE.MathUtils.clamp(Number.isFinite(requested)?requested:sceneLoadingProgress,0,100);
  sceneLoadingProgress=Math.max(sceneLoadingProgress,bounded);
  const rounded=Math.round(sceneLoadingProgress);
  const padded=String(rounded).padStart(2,'0');
  if(sceneLoadingDom.percent)sceneLoadingDom.percent.textContent=padded;
  if(sceneLoadingDom.readout)sceneLoadingDom.readout.textContent=padded+' / 100';
  if(sceneLoadingDom.mountainFill)sceneLoadingDom.mountainFill.style.transform='scaleY('+(sceneLoadingProgress/100)+')';
  if(sceneLoadingDom.trackFill)sceneLoadingDom.trackFill.style.width=rounded+'%';
  if(sceneLoadingDom.track){
    sceneLoadingDom.track.setAttribute('aria-valuenow',String(rounded));
    sceneLoadingDom.track.setAttribute('aria-valuetext',rounded+'% · '+(message||stage||'Загрузка сцены'));
  }
  if(message&&sceneLoadingDom.message)sceneLoadingDom.message.textContent=message;
  if(stage){
    if(sceneLoadingDom.stage)sceneLoadingDom.stage.textContent=stage;
    if(sceneLoadingDom.live)sceneLoadingDom.live.textContent=stage==='READY'?'READY':'LIVE · '+stage;
  }
  if(sceneLoadingDom.phase)sceneLoadingDom.phase.textContent=String(phase).padStart(2,'0')+' / 04';
  if(stage==='RENDERING'&&/первый кадр/i.test(message))startSceneLoadingProgressAnimation();
}
function resetSceneLoading(){
  stopSceneLoadingProgressAnimation();
  sceneLoadingProgress=0;
  sceneLoadingEl.style.display='flex';
  sceneLoadingEl.classList.remove('is-complete');
  sceneLoadingEl.setAttribute('aria-busy','true');
  if(sceneLoadingDom.title)sceneLoadingDom.title.textContent='Подготавливаем склоны';
  setSceneLoadingProgress(0,'Загружаем рельеф и собираем сцену','INITIALIZING',1);
}
function updateSceneLoadingAssetProgress(event,start,end,description,stage='TERRAIN',phase=1){
  const loaded=Number(event?.loaded);
  const total=Number(event?.total);
  if(Number.isFinite(total)&&total>0&&Number.isFinite(loaded)){
    const ratio=THREE.MathUtils.clamp(loaded/total,0,1);
    const detail=Math.round(ratio*100);
    setSceneLoadingProgress(start+(end-start)*ratio,description+' · '+detail+'%',stage,phase);
  }else{
    setSceneLoadingProgress(start,description,stage,phase);
  }
}
async function finishSceneLoading(isCurrent=()=>true){
  if(!sceneLoadingEl)return;
  stopSceneLoadingProgressAnimation();
  setSceneLoadingProgress(100,'Готово','READY',4);
  sceneLoadingEl.setAttribute('aria-busy','false');
  sceneLoadingEl.classList.add('is-complete');
  await new Promise(resolve=>setTimeout(resolve,340));
  if(!isCurrent())return;
  sceneLoadingEl.style.display='none';
  sceneLoadingEl.classList.remove('is-complete');
}
function setOptimizerLoadingText(message){
  const text=loadingEl?.querySelector('.txt');
  if(text)text.textContent=message;
}
async function loadOptimizerData(id,isCurrent=()=>true){
    const selectedQueue=state.sceneLayer==='queue2'?'queue2':'queue1';
    const sharedCurves=Array.isArray(state.slopeCurvesData?.curves)?state.slopeCurvesData.curves:[];
    const requestedKey=slopeOptimizationNameKey(id);
    const boundaryRecords=Array.isArray(state.slopeOptimizationData?.slopes)
      ?state.slopeOptimizationData.slopes:[];
    const mappedBoundaries=boundaryRecords
      .filter(record=>
        slopeOptimizationNameKey(record.centerlineName||record.name)===requestedKey||
        slopeOptimizationNameKey(record.centerlineId||record.id)===requestedKey
      )
      .map(record=>({
        record,
        centerline:findSlopeOptimizationCenterlineForQueue(record,sharedCurves,selectedQueue)
      }))
      .filter(entry=>!!entry.centerline);
    if(mappedBoundaries.length>1)throw new Error('Для «'+id+'» найдено несколько наборов границ '+selectedQueue+'.');
    const selected=mappedBoundaries[0]||null;
    const centerline=selected?.centerline||null;
    const boundaries=selected?.record||null;
    if(centerline&&boundaries){
      const range=boundaries.centerlineRange||{};
      const centre=sliceSlopeCenterlineByFraction(
        centerline.points,range.startFraction,range.endFraction
      );
      const left=boundaries.left?.points;
      const right=boundaries.right?.points;
      if(!Array.isArray(left)||left.length<2||!Array.isArray(right)||right.length<2){
        throw new Error('Для '+id+' отсутствует полная пара открытых границ Left / Right.');
      }
      const limit=Array.isArray(boundaries.limit?.points)&&boundaries.limit.points.length>=4
        ?boundaries.limit.points:null;
      const boundaryDiagnostics=boundaries.boundaryGeneration?.diagnostics||{};
      const boundaryMethod=String(boundaries.boundaryGeneration?.method||boundaryDiagnostics.method||'');
      const hasSharedStationSamples=boundaryMethod.includes('centreline-ownership')&&
        left.length===right.length&&
        (!Number.isFinite(Number(boundaryDiagnostics.sampledStations))||
          Number(boundaryDiagnostics.sampledStations)===left.length)&&
        (!Number.isFinite(Number(boundaryDiagnostics.validStations))||
          Number(boundaryDiagnostics.validStations)===left.length);
      state.curves={
        centre,left,right,limit:limit||undefined,
        ...(boundaries.queue==='queue2'?{
          centre_stations:resampleByHorizontalLength(centre,left.length),
          left_stations:left,right_stations:right
        }:{}),
        boundaryStationAlignment:hasSharedStationSamples?'centerline-station-index':null,
        allowExistingFillOverlap:boundaries.optimizerSettings?.allowExistingFillOverlap===true
      };
      state.optimizerQueue=selectedQueue;
      state.optimizerSlope=String(id);
      clearSlopeBoundaryPreview();
      if(!isCurrent())return;
      dbg(
        'Геометрия '+id+' загружена из общей сцены: полная центральная линия '+centerline.points.length+
        ' точек, рабочий диапазон '+centre.length+' точек, Left '+left.length+', Right '+right.length+
        (limit?' · Limit '+limit.length:' · без Limit, действует max_skirt')+'.'
      );
      const mayaEl=document.getElementById('mayaLabels');
      mayaEl.textContent=
        'Центральная линия: '+String(centerline.name||id)+' (общая, полная).\\n'+
        'Рабочий диапазон: '+Number(range.startDistanceMeters||0).toFixed(1)+'–'+
        Number(range.endDistanceMeters||0).toFixed(1)+' м.\\n'+
        'Left / Right: '+left.length+' / '+right.length+' точек.\\n'+
        'Внешняя Limit: '+(limit?'экспортирована':'не задана — переходы ограничены max_skirt')+'.';
      return;
    }
    if(centerline&&!boundaries){
      throw new Error('Для '+id+' найдена центральная линия, но ещё не экспортированы Left / Right.');
    }
    if(selectedQueue==='queue2')throw new Error('Queue 2 — нет проверенных границ для '+id);
    const cv=await loadJSON('./assets/'+id+'.curves.json'+bust());
    if(!isCurrent())return;
    state.curves=cv;
    state.optimizerQueue=selectedQueue;
    state.optimizerSlope=String(id);
    dbg('Загружены legacy-кривые: centre '+(cv.centre||[]).length+', left '+(cv.left||[]).length+', right '+(cv.right||[]).length);
    const mayaEl=document.getElementById('mayaLabels');
    mayaEl.textContent='Загрузка подписей Maya…';
    let mayaLoaded=false;
    try{
      const m=await loadJSON('./assets/'+id+'_labels.json'+bust());
      if(!isCurrent())return;
      const rows=(m&&Array.isArray(m.labels))?m.labels:[];
      if(rows.length){
        mayaEl.textContent=rows.map(r=>{
          const s=(r.slope_deg===null||r.slope_deg===undefined)?'—':Number(r.slope_deg).toFixed(1);
          return 'Ст. '+r.station+': уклон '+s+'° | H: '+Number(r.h_center).toFixed(1)+' / '+Number(r.h_left).toFixed(1)+' / '+Number(r.h_right).toFixed(1)+' м';
        }).join('\n');
        mayaLoaded=true;
        dbg('Подписи Maya загружены: '+rows.length+' станций');
      }
    }catch(e){
      if(!isCurrent())return;
    }
    if(!isCurrent())return;
    if(!mayaLoaded){mayaEl.textContent='Нет данных — файл '+id+'_labels.json не найден в assets/ (сначала ЗАПУСК в Maya).';}
}


function clearSlopeBoundaryPreview() {
  const group = state.slopeBoundaryPreviewGroup;
  if (!group) return;
  scene.remove(group);
  group.traverse(object => {
    object.geometry?.dispose?.();
    object.material?.dispose?.();
  });
  state.slopeBoundaryPreviewGroup = null;
}

function syncSlopeBoundaryPreviewVisibility(){
  if(!state.slopeBoundaryPreviewGroup)return;
  state.slopeBoundaryPreviewGroup.visible=state.sceneLayer==='queue1'&&state.optimizeMode&&state.mode==='overview';
}

function renderSlopeBoundaryPreview(slopeName, leftPoints, rightPoints) {
  clearSlopeBoundaryPreview();
  if (!Array.isArray(leftPoints) || leftPoints.length < 2 ||
      !Array.isArray(rightPoints) || rightPoints.length < 2) return;
  const group = new THREE.Group();
  group.name = 'GO_Precomputed_Slope_Boundaries_' + slopeName;
  group.renderOrder = 30;
  const addLine = (points, color, label) => {
    const vertices = points.map(point => new THREE.Vector3(point[0], point[1] + 0.16, point[2]));
    const geometry = new THREE.BufferGeometry().setFromPoints(vertices);
    const material = createCameraAnnotationMaterial(THREE.LineBasicNodeMaterial,{
      color, transparent: true, opacity: 0.98, depthTest: true, depthWrite: false
    });
    const line = new THREE.Line(geometry, material);
    line.name = label;
    line.frustumCulled = false;
    line.renderOrder = 30;
    group.add(line);
  };
  addLine(leftPoints, 0x36d9ff, slopeName + '_Left_Precomputed');
  addLine(rightPoints, 0xffbd55, slopeName + '_Right_Precomputed');
  group.visible=state.sceneLayer==='queue1'&&state.optimizeMode&&state.mode==='overview';
  scene.add(group);
  state.slopeBoundaryPreviewGroup = group;
}

// Depth-buffer priority for imported piste overlays; this never changes world-space Y.
function applyImportedSlopeDepthBias(target, factor = -1, units = -1) {
  target.traverse(object => {
    if (!object.isMesh || object.userData.renderDepthBiasApplied) return;
    const apply = material => {
      const copy = material.clone();
      copy.polygonOffset = true;
      copy.polygonOffsetFactor = factor;
      copy.polygonOffsetUnits = units;
      copy.needsUpdate = true;
      return copy;
    };
    object.material = Array.isArray(object.material) ? object.material.map(apply) : apply(object.material);
    object.userData.renderDepthBiasApplied = true;
  });
}

const MAYA_LINEAR_UNIT_TO_METERS = Object.freeze({
  mm:0.001,
  cm:0.01,
  m:1,
  in:0.0254,
  ft:0.3048,
  yd:0.9144
});

// Maya 0.8.8 stores FBX vertices with the CAD Bridge ancestor removed.
// The published terrain may still be in the original working-world frame.
// Restore any such FBX to that frame before applying its cm -> metre scale.
function restoreCadBridgeWorkingCoordinates(root,mayaExport,assetLabel='Maya asset'){
  const bridge=mayaExport?.cadBridge;
  if(bridge?.inverseApplied!==true)return null;

  const groups=Array.isArray(bridge.workingGroups)?bridge.workingGroups:[];
  const record=groups.find(item=>
    Array.isArray(item?.originalOffset)&&item.originalOffset.length===3&&
    Number.isFinite(Number(item?.originalScale))&&Number(item.originalScale)>0
  );
  if(!record){
    throw new Error(assetLabel+': CAD Bridge отмечен как inverseApplied, но исходные offset / scale отсутствуют.');
  }
  const offset=record.originalOffset.map(Number);
  const scale=Number(record.originalScale);
  if(!offset.every(Number.isFinite)){
    throw new Error(assetLabel+': CAD Bridge содержит некорректный originalOffset.');
  }

  const geometries=new Set();
  let meshCount=0,vertexCount=0;
  const transformAttribute=(attribute,{relative=false}={})=>{
    if(!attribute)return;
    for(let index=0;index<attribute.count;index++){
      const x=attribute.getX(index),y=attribute.getY(index),z=attribute.getZ(index);
      attribute.setXYZ(
        index,
        relative?x*scale:(x-offset[0])*scale,
        relative?y*scale:(y-offset[1])*scale,
        relative?z*scale:(z-offset[2])*scale
      );
    }
    attribute.needsUpdate=true;
    vertexCount+=attribute.count;
  };

  root.traverse(object=>{
    if(!object.isMesh||!object.geometry||geometries.has(object.geometry))return;
    const geometry=object.geometry;
    const position=geometry.attributes?.position;
    if(!position||position.count<3)return;
    geometries.add(geometry);
    transformAttribute(position);
    for(const morphPosition of geometry.morphAttributes?.position||[]){
      transformAttribute(morphPosition,{relative:geometry.morphTargetsRelative===true});
    }
    geometry.boundingBox=null;
    geometry.boundingSphere=null;
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    meshCount++;
  });

  if(!meshCount){
    throw new Error(assetLabel+': CAD Bridge correction requested, but no polygon mesh positions were found.');
  }
  root.updateMatrixWorld(true,true);
  const result={strategy:'restore-original-cad-working-world',offset,scale,meshCount,vertexCount};
  root.userData=root.userData||{};
  root.userData.gradeOptimizerCadBridgeRestoration=result;
  console.info('[Grade Optimizer] Restored CAD Bridge working-world coordinates:',{asset:assetLabel,...result});
  return result;
}

async function loadCanonicalTerrainFbx(isCurrentLoad=()=>true,onProgress=null){
  // The forced refresh is only for the app's module graph. Release its cache-bypass
  // wrappers before requesting the large terrain binary so normal browser caching works.
  window.__GRADE_OPTIMIZER_RELEASE_FORCE_REFRESH?.();
  const manifest=await withStartupTimeout(
    loadJSON('./assets/real-terrain.json'+bust()),
    15000,
    'Манифест основного рельефа не ответил'
  );
  if(!isCurrentLoad())return null;
  if(manifest?.assetId!=='real-terrain'||manifest?.category!=='terrain'){
    throw new Error('real-terrain.json не описывает активный terrain asset.');
  }
  const linearUnit=String(manifest?.mayaExport?.linearUnit||'').trim().toLowerCase();
  const metersPerUnit=MAYA_LINEAR_UNIT_TO_METERS[linearUnit];
  if(!Number.isFinite(metersPerUnit)||metersPerUnit<=0){
    throw new Error('Неизвестная единица Maya в real-terrain.json: '+(linearUnit||'не указана'));
  }

  const root=await withStartupTimeout(
    new Promise((resolve,reject)=>{
      // Keep this URL stable so the browser can reuse the large canonical terrain file.
      fbxLoader.load('./assets/real-terrain.fbx?v=1',resolve,event=>{
        if(isCurrentLoad()&&typeof onProgress==='function')onProgress(event);
      },reject);
    }),
    120000,
    'Основной рельеф FBX не ответил'
  );
  if(!isCurrentLoad())return null;
  const cadBridgeRestoration=restoreCadBridgeWorkingCoordinates(root,manifest?.mayaExport,'canonical terrain');

  const meshes=[];
  root.traverse(object=>{
    if(object.isMesh&&object.geometry?.attributes?.position?.count>=3)meshes.push(object);
  });
  const component=(manifest?.mayaExport?.components||[]).find(item=>item?.name||item?.shape);
  const expectedNames=[component?.name,component?.shape].filter(Boolean).map(value=>String(value).toLowerCase());
  const namedTerrain=meshes.find(mesh=>{
    const names=[mesh.name,mesh.userData?.originalName].filter(Boolean).map(value=>String(value).toLowerCase());
    return expectedNames.some(expected=>names.some(name=>name===expected));
  });
  const terrainMesh=namedTerrain||(meshes.length===1?meshes[0]:null);
  if(!terrainMesh){
    throw new Error('В real-terrain.fbx не найден mesh terrainShape. Найдено mesh: '+meshes.length);
  }

  // Three.js FBXLoader exposes unitScaleFactor as metadata; it does not convert
  // Maya centimetre coordinates into the metre-based world used by this app.
  root.scale.multiplyScalar(metersPerUnit);
  root.updateMatrixWorld(true);
  const bounds=new THREE.Box3().setFromObject(terrainMesh);
  const size=bounds.getSize(new THREE.Vector3());
  if(bounds.isEmpty()||!Number.isFinite(size.x)||!Number.isFinite(size.z)||size.x<=0||size.z<=0){
    throw new Error('FBX terrainShape не имеет корректных world bounds.');
  }
  return {root,terrainMesh,metersPerUnit,linearUnit,bounds,size,component,cadBridgeRestoration};
}

function adaptSceneScaleToBounds(bounds){
  const size=bounds.getSize(new THREE.Vector3());
  const horizontalDiagonal=Math.hypot(size.x,size.z);
  const diagonal=size.length();
  if(!Number.isFinite(diagonal)||diagonal<=0)return;

  // Keep the Maya world origin and dimensions. Only adapt scene-wide viewing ranges.
  sceneViewMaxDistance=Math.max(4000,diagonal*1.8);
  controls.maxDistance=sceneViewMaxDistance;

  camera.far=Math.max(20000,diagonal*4);
  camera.updateProjectionMatrix();

  // The old 2.4 km shadow frustum clipped most of this 4.5 km terrain.
  const shadowHalfSpan=THREE.MathUtils.clamp((controls.getDistance()||1100)*0.68,700,2400);
  const shadowCamera=sun.shadow.camera;
  shadowCamera.left=-shadowHalfSpan;
  shadowCamera.right=shadowHalfSpan;
  shadowCamera.top=shadowHalfSpan;
  shadowCamera.bottom=-shadowHalfSpan;
  shadowCamera.near=1;
  shadowCamera.far=Math.max(3000,diagonal*1.5);
  shadowCamera.updateProjectionMatrix();
  sun.shadow.needsUpdate=true;

  activeShadowHalfSpan=shadowHalfSpan;
  return {size,diagonal,shadowHalfSpan,maxDistance:sceneViewMaxDistance};
}

let activeShadowHalfSpan=0;
let shadowAnchorCacheValid=false;
let shadowAnchorCache=new THREE.Vector3();
let shadowCoverageLastUpdateAt=0;
function syncSunShadowCoverage(now=performance.now()){
  if(!renderer.shadowMap.enabled||!sun.castShadow||now-shadowCoverageLastUpdateAt<100)return;
  shadowCoverageLastUpdateAt=now;
  const anchor=state.mode==='overview'?controls.target:camera.position;
  const viewDistance=state.mode==='overview'?controls.getDistance():900;
  const halfSpan=THREE.MathUtils.clamp((viewDistance||1100)*0.68,700,2400);
  const moved=!shadowAnchorCacheValid||shadowAnchorCache.distanceToSquared(anchor)>144;
  const spanChanged=Math.abs(halfSpan-activeShadowHalfSpan)>40;
  if(!moved&&!spanChanged)return;
  shadowAnchorCache.copy(anchor);
  shadowAnchorCacheValid=true;
  activeShadowHalfSpan=halfSpan;
  sun.target.position.copy(anchor);
  sun.position.copy(anchor).addScaledVector(weatherSystem.sunDirection,1400);
  sun.shadow.camera.left=-halfSpan;
  sun.shadow.camera.right=halfSpan;
  sun.shadow.camera.top=halfSpan;
  sun.shadow.camera.bottom=-halfSpan;
  sun.shadow.camera.updateProjectionMatrix();
  sun.target.updateMatrixWorld(true);
  sun.updateMatrixWorld(true);
  sun.shadow.needsUpdate=true;
}


function focusCameraOnSelectedSlope(){
  const curves=state.curves;
  if(!curves)return false;
  const bounds=new THREE.Box3();
  let pointCount=0;
  for(const key of ['centre','left','right']){
    const points=curves[key];
    if(!Array.isArray(points))continue;
    for(const point of points){
      if(!Array.isArray(point)||point.length<3)continue;
      const x=Number(point[0]),y=Number(point[1]),z=Number(point[2]);
      if(!Number.isFinite(x)||!Number.isFinite(y)||!Number.isFinite(z))continue;
      bounds.expandByPoint(new THREE.Vector3(x,y,z));
      pointCount++;
    }
  }
  if(!pointCount||bounds.isEmpty())return false;

  const center=bounds.getCenter(new THREE.Vector3());
  const size=bounds.getSize(new THREE.Vector3());
  const radius=Math.max(size.length()*0.5,3);
  const savedPose=state.savedOverviewCameras?.[String(state.slope)];
  const direction=new THREE.Vector3(1,0.68,1);
  if(Array.isArray(savedPose?.position)&&Array.isArray(savedPose?.target)){
    direction.set(
      Number(savedPose.position[0])-Number(savedPose.target[0]),
      Number(savedPose.position[1])-Number(savedPose.target[1]),
      Number(savedPose.position[2])-Number(savedPose.target[2])
    );
    if(!Number.isFinite(direction.lengthSq())||direction.lengthSq()<1e-8)direction.set(1,0.68,1);
  }
  direction.normalize();
  const distance=radius/Math.max(0.1,Math.sin(THREE.MathUtils.degToRad(camera.fov*0.5)))*1.18;
  camera.position.copy(center).addScaledVector(direction,distance);
  camera.near=0.5;
  // The world sky dome has a 16 km radius. Never clip it after framing a piste.
  camera.far=Math.max(camera.far||0,20000,distance+radius*20);
  camera.updateProjectionMatrix();
  controls.target.copy(center);
  camera.lookAt(center);
  controls.update();
  camera.updateMatrixWorld(true);
  targetDist=null;
  lightingCenter.copy(center);
  updateDaylight(state.dayTime);
  state.homePos=camera.position.clone();
  state.homeTarget=controls.target.clone();
  return true;
}

function selectSlope(id){
  const name=String(id||'').trim();
  if(!name)return;
  document.querySelectorAll('.slope-btn').forEach(button=>{
    const active=button.dataset.slope===name;
    button.classList.toggle('active',active);
    button.disabled=false;
  });
  const sameSlope=String(state.slope)===name;
  state.slope=name;
  if(sameSlope&&state.curves){
    focusCameraOnSelectedSlope();
    return;
  }
  if(state.root&&state.canonicalTerrainLoaded&&state.optimizeMode){
    void switchSlopeWithoutReload(name);
  }else{
    void loadSlope(name);
  }
}

async function switchSlopeWithoutReload(id){
  const loadSequence=++slopeLoadSequence;
  const isCurrentLoad=()=>loadSequence===slopeLoadSequence;
  if(state.mode!=='overview')await setSceneMode('overview');
  if(!isCurrentLoad())return;
  if(!state.root||!state.canonicalTerrainLoaded){
    await loadSlope(id);
    return;
  }

  clearSlopeBoundaryPreview();
  clearEditorSelectionHelper();
  clearMeasure();
  state.curves=null;
  state.designGroup=clearGroup(state.designGroup);
  state.labelsGroup=clearGroup(state.labelsGroup);
  state.terrainLabelsGroup=clearGroup(state.terrainLabelsGroup);
  clearOptimizerDebug();
  document.getElementById('stats').textContent='Загрузка данных склона '+id+'…';
  const buttons=[...document.querySelectorAll('.slope-btn')];
  buttons.forEach(button=>button.disabled=true);

  try{
    await loadOptimizerData(id,isCurrentLoad);
    if(!isCurrentLoad())return;
    if(!state.curves)throw new Error('Не удалось загрузить центральную линию и границы выбранного склона.');
    await ensureSlopeOptimizerHeightLookup();
    await ensureSlopeOptimizerStageOneSurfaceLookup();
    if(!isCurrentLoad())return;
    await waitForAnimationFrameOrHidden();
    await rebuild();
    if(!optimizerHasRenderedGeometry()){
      throw new Error('Расчёт завершился без треугольников проектной геометрии.');
    }
    focusCameraOnSelectedSlope();
    updateModeSwitcher();
  }catch(error){
    if(!isCurrentLoad())return;
    state.designGroup=clearGroup(state.designGroup);
    state.labelsGroup=clearGroup(state.labelsGroup);
    state.terrainLabelsGroup=clearGroup(state.terrainLabelsGroup);
    const message='Не удалось переключить склон "'+id+'": '+(error?.message||String(error));
    document.getElementById('stats').textContent=message;
    dbg(message);
    console.error('[Grade Optimizer] Fast slope switch failed:',error);
  }finally{
    if(isCurrentLoad()){
      buttons.forEach(button=>button.disabled=false);
      if(state.mode==='overview'){
        controls.enabled=true;
        controls.update();
      }
    }
  }
}

let slopeLoadSequence=0;
let lastSlopeLoadFailure=null;
async function loadSlope(id,{deferSceneLoadingHide=false}={}){
  const loadSequence=++slopeLoadSequence;
  lastSlopeLoadFailure=null;
  const isCurrentLoad=()=>loadSequence===slopeLoadSequence;
  state.canonicalTerrainLoaded=false;
  state.canonicalTerrainError='';
  clearSlopeBoundaryPreview();
  safetyFenceAutoStartAllowed=false;
  weatherSystem.setSceneReady(false);
  if(state.mode!=='overview')setSceneMode('overview');
  clearEditorSelectionHelper();
  clearTestForest();
  if(state.root){scene.remove(state.root);state.root=null;}
  state.terrain=null;state.baseTerrain=null;state.baseTerrainMats=[];state.activeTerrainAssetId=null;state.curves=null;state.terrainMats=[];
  state.designGroup=clearGroup(state.designGroup);
  state.labelsGroup=clearGroup(state.labelsGroup);
  state.terrainLabelsGroup=clearGroup(state.terrainLabelsGroup);
  clearOptimizerDebug();
  clearMeasure();
  assetToken=Date.now();
  document.getElementById('stats').textContent='Загрузка рельефа…';
  resetSceneLoading();
  const loadTitle=sceneLoadingDom.title;
  const loadSub=sceneLoadingDom.message;
  if(loadTitle)loadTitle.textContent='Подготавливаем склоны';
  if(loadSub)loadSub.textContent='Подключаемся к данным рельефа и собираем зимнюю сцену';
  setSceneLoadingProgress(5,'Готовим рельеф','INITIALIZING',1);
  try{
    let root=null;
    let canonicalTerrain=null;
    // Every piste is optimized against the same canonical Original Terrain.
    try{
      setSceneLoadingProgress(8,'Загружаем рельеф','TERRAIN',1);
      canonicalTerrain=await loadCanonicalTerrainFbx(isCurrentLoad,event=>{
        if(isCurrentLoad())updateSceneLoadingAssetProgress(event,8,64,'Загружаем рельеф','TERRAIN',1);
      });
    }catch(realTerrainError){
      if(!isCurrentLoad())return;
      state.canonicalTerrainError=String(realTerrainError?.message||realTerrainError);
      dbg('ОШИБКА загрузки Original Terrain FBX: '+state.canonicalTerrainError);
      console.error('[Grade Optimizer WebGPU] Canonical Original Terrain FBX failed:',realTerrainError);
      // The published project has no assets/<slope>.gltf fallback. Do not mask
      // the canonical FBX failure with a guaranteed 404 and a generic root error.
      throw new Error('Основной рельеф assets/real-terrain.fbx не загрузился: '+state.canonicalTerrainError);
    }
    if(!isCurrentLoad())return;
    if(canonicalTerrain){
      root=canonicalTerrain.root;
    }else{
      const gltf=await withStartupTimeout(
        loadGLTF('./assets/'+id+'.gltf'+bust(),event=>{
          if(isCurrentLoad())updateSceneLoadingAssetProgress(event,Math.max(8,sceneLoadingProgress),64,'Загружаем резервный склон '+id,'TERRAIN',1);
        }),
        20000,
        'Резервная модель склона GLTF не ответила'
      );
      if(!isCurrentLoad())return;
      root=gltf.scene;
    }
    state.canonicalTerrainLoaded=!!canonicalTerrain;
    webGpuMaterialAudit={visited:0,supported:0,converted:0,unsupported:[]};
    ensureWebGpuCompatibleMaterials(root);
    disableMaterialEmissionByDefault(root);
    scene.add(root);state.root=root;
    root.updateMatrixWorld(true);
    setSceneLoadingProgress(70,'Собираем зимний ландшафт','LANDSCAPE',2);
    if(canonicalTerrain){
      state.terrain=canonicalTerrain.terrainMesh;
      setTerrainSnowMaterial(canonicalTerrain.terrainMesh,canonicalTerrain.metersPerUnit);
      const size=canonicalTerrain.size;
      dbg(
        'Maya terrainShape загружен · '+canonicalTerrain.linearUnit+' → metres ×'+canonicalTerrain.metersPerUnit+
        ' · '+Math.round(size.x)+' × '+Math.round(size.z)+' m · '+Math.round(size.y)+' m высота.'
      );
    }else{
      root.traverse(o=>{
        const objectName=(o.name||'').toLowerCase();
        if(objectName.includes('slope')) applyImportedSlopeDepthBias(o,-1,-1);
        if(objectName.includes('terrain')){
          state.terrain=o;
          o.traverse(c=>{
            if(c.isMesh){
              setTerrainSnowMaterial(c);
            }
          });
        }
      });
    }
    state.baseTerrain=state.terrain;
    state.baseTerrainMats=state.terrainMats.slice();
    renderTreeAreaOverlays();
    renderTreeAreaOverlays();
    const savedTerrainAsset=state.importedAssets.find(asset=>asset.meta?.category==='terrain'&&asset.meta?.activeTerrain);
    if(savedTerrainAsset)activateImportedTerrain(savedTerrainAsset,{rebuildForest:false,refreshList:false});
    applyTerrainLook();
    root.updateMatrixWorld(true);
    refreshEditorAssetList();
    buildTestForest();
    setSceneLoadingProgress(80,'Формируем зимний лес','LANDSCAPE',2);
    const loadedRoot=state.root;
    if(!DEMO_TREES_DISABLED)loadAiPineTextures().then(textures=>{
      if(!textures||state.root!==loadedRoot)return;
      const upgradeForest=()=>{
        if(state.root===loadedRoot){
          buildTestForest({reusePlacements:true});
          dbg('OpenAI-текстуры зимних елей активированы: '+AI_PINE_VARIANTS.length+' вариантов.');
        }
      };
      if(typeof window.requestIdleCallback==='function')window.requestIdleCallback(upgradeForest,{timeout:1600});
      else setTimeout(upgradeForest,900);
    });
    dbg('Terrain загружен.');
    if(state.optimizeMode){
      setSceneLoadingProgress(83,'Готовим инструменты оптимизации','OPTIMIZATION',3);
    }else{
      setSceneLoadingProgress(87,'Настраиваем освещение и камеру','LIGHTING',3);
    }
    if(state.optimizeMode){
      await loadOptimizerData(id,isCurrentLoad);
      if(!isCurrentLoad())return;
      setSceneLoadingProgress(88,'Подготавливаем данные рельефа','OPTIMIZATION',3);
      await ensureSlopeOptimizerHeightLookup();
      await ensureSlopeOptimizerStageOneSurfaceLookup();
      if(!isCurrentLoad())return;
      setSceneLoadingProgress(92,'Завершаем подготовку','OPTIMIZATION',3);
    }else{
      state.curves=null;
      document.getElementById('stats').textContent='Презентационный режим. Откройте «Оптимизация», чтобы загрузить инструменты выравнивания.';
      document.getElementById('mayaLabels').textContent='Инструменты оптимизации не загружены.';
    }
    setSceneLoadingProgress(state.optimizeMode?93:90,'Настраиваем освещение и камеру','CAMERA',4);
    const viewTarget=state.terrain||root;
    const box=new THREE.Box3().setFromObject(viewTarget);
    const ctr=box.getCenter(new THREE.Vector3()),sz=box.getSize(new THREE.Vector3()).length();
    const scaleFit=adaptSceneScaleToBounds(box);
    if(scaleFit){
      dbg('Scene scale: '+Math.round(scaleFit.size.x)+' × '+Math.round(scaleFit.size.z)+' m · camera max '+Math.round(scaleFit.maxDistance)+' m · shadow coverage ±'+Math.round(scaleFit.shadowHalfSpan)+' m.');
    }
    lightingCenter.copy(ctr); updateDaylight(state.dayTime);
    camera.position.set(ctr.x+sz*.5,ctr.y+sz*.5,ctr.z+sz*.7);
    controls.target.copy(ctr);controls.update();
    state.homePos=camera.position.clone();
    state.homeTarget=controls.target.clone();
    restoreSavedOverviewCameraForCurrentSlope();
    focusCameraOnSelectedSlope();
    updateModeSwitcher();
    setSceneLoadingProgress(96,'Готовим сцену к показу','RENDERING',4);
    if(state.optimizeMode){
      await new Promise(r=>setTimeout(r,50));
      if(!isCurrentLoad())return;
      try{ await rebuild(); }
      catch(e){
        dbg('ОШИБКА РАСЧЁТА: '+(e&&e.message?e.message:String(e)));
        console.error(e);
        document.getElementById('stats').textContent='Ошибка расчёта: '+(e&&e.message?e.message:String(e));
      }
    }else{
      document.getElementById('stats').textContent='Рельеф загружен. Режим презентации готов.';
    }
    setSceneLoadingProgress(96,'Проверяем первый кадр','RENDERING',4);
  }catch(err){
    if(!isCurrentLoad())return;
    const msg=err&&(err.message||err.description)?(err.message||err.description):String(err);
    lastSlopeLoadFailure={id:String(id),message:msg,stack:err?.stack||'',canonicalTerrainError:state.canonicalTerrainError||''};
    document.getElementById('stats').textContent='Ошибка загрузки склона "'+id+'": '+msg;
    dbg('ОШИБКА: '+msg);
    console.error(err);
    if(!state.root&&!deferSceneLoadingHide){
      const details=state.canonicalTerrainError?'\nОсновной FBX: '+state.canonicalTerrainError:'';
      window.__GRADE_OPTIMIZER_SHOW_STARTUP_ERROR?.('Не удалось загрузить склон '+id+': '+msg+details);
    }
  }finally{
    if(isCurrentLoad()){
      weatherSystem.setSceneReady(!!state.root);
      let resumePendingSkier=false;
      if(pendingSceneMode==='skier'){
        pendingSceneMode=null;
        const terrain=resolveSkierTerrain();
        if(terrain)resumePendingSkier=true;
        else{
          const rootInfo=state.root?'root существует, но mesh не найден':'корень сцены не создан';
          const message='ЛЫЖНИК: загрузка завершилась без доступного рельефа ('+rootInfo+').';
          dbg(message);skierLockHintEl.textContent=message;showModeSwitchFeedback(message);
        }
      }
      await waitForAnimationFrameOrHidden();
      await waitForAnimationFrameOrHidden();
      if(isCurrentLoad()){
        if(state.mode==='overview'){controls.enabled=true;controls.update();}
        if(!deferSceneLoadingHide&&!window.__GRADE_OPTIMIZER_STARTUP_FAILED){
          await waitForRenderedFrames(1);
          if(isCurrentLoad())await finishSceneLoading(isCurrentLoad);
        }else{
          setSceneLoadingProgress(96,'Проверяем первый кадр','RENDERING',4);
        }
        if(resumePendingSkier)requestAnimationFrame(()=>setSceneMode('skier'));

        // Resume automatic fence generation only after the terrain and first
        // rendered frame are ready. Keep the feature on by default without
        // making the initial scene load wait for the piste scan.
        safetyFenceAutoStartAllowed=true;
        if(state.safetyFencesVisible){
          const startFenceBuild=()=>{
            if(isCurrentLoad()&&state.safetyFencesVisible)schedulePisteSafetyFenceBuild();
          };
          if(typeof window.requestIdleCallback==='function'){
            window.requestIdleCallback(startFenceBuild,{timeout:1800});
          }else{
            setTimeout(startFenceBuild,700);
          }
        }
      }
    }
  }
}


const map=[['pAng','ang','vAng',v=>v+'°'],['pProf','prof','vProf',v=>v],['pCut','cut','vCut',v=>v.toFixed(1)],['pOff','off','vOff',v=>v],['pCross','cross','vCross',v=>v],['pUsable','usable','vUsable',v=>v],['pEarth','earthwork_w','vEarth',v=>v],['pMaxFill','max_fill','vMaxFill',v=>v],['pOffR','off_range','vOffR',v=>v],['pCrossMax','cross_max','vCrossMax',v=>v]];
let timer=null;
function scheduleRebuild(delay=150){
  clearTimeout(timer);
  timer=setTimeout(()=>{
    clearOptimizerDebug();
    loadingEl.style.display='flex';
    setOptimizerLoadingText('Подготавливаем быстрый индекс рельефа…');
    setTimeout(async()=>{
      try{
        await ensureSlopeOptimizerHeightLookup();
        await ensureSlopeOptimizerStageOneSurfaceLookup();
        setOptimizerLoadingText('Оптимизация склона — идёт расчёт…');
        await waitForAnimationFrameOrHidden();
        await rebuild();
      }catch(e){dbg('ОШИБКА РАСЧЁТА: '+(e&&e.message?e.message:String(e)));console.error(e);}
      finally{loadingEl.style.display='none';}
    },30);
  },delay);
}
map.forEach(([id,key,vid,fm])=>{
  const el=document.getElementById(id);
  const vEl=document.getElementById(vid);
  if(!el||!vEl){console.warn('Нет элемента',id,vid);return;}
  el.value=state[key];
  vEl.textContent=fm(state[key]);
  el.addEventListener('input',()=>{
    state[key]=parseFloat(el.value);
    vEl.textContent=fm(state[key]);
  });
});

document.getElementById('apply').addEventListener('click',()=>{
  clearOptimizerDebug();
  loadingEl.style.display='flex';
  setOptimizerLoadingText('Подготавливаем быстрый индекс рельефа…');
  setTimeout(async()=>{
    try{
      await ensureSlopeOptimizerHeightLookup();
      await ensureSlopeOptimizerStageOneSurfaceLookup();
      setOptimizerLoadingText('Оптимизация склона — идёт расчёт…');
      await waitForAnimationFrameOrHidden();
      await rebuild();
    }catch(e){dbg('ОШИБКА РАСЧЁТА: '+(e&&e.message?e.message:String(e)));console.error(e);}
    finally{loadingEl.style.display='none';}
  },30);
});
const optimizeCheckbox=document.getElementById('pOptimize');
if(optimizeCheckbox){
  optimizeCheckbox.checked=state.optimize===true;
  optimizeCheckbox.addEventListener('change',()=>{
    state.optimize=optimizeCheckbox.checked;
  });
}

document.getElementById('pTerrain').addEventListener('change',e=>{
  state.terrainVisible=e.target.checked;applyTerrainLook();
});
const terrainOpacityInput=document.getElementById('pTerrOp');
const terrainOpacityValue=document.getElementById('vTerrOp');
if(terrainOpacityInput&&terrainOpacityValue){
  terrainOpacityInput.value=String(Math.round(state.terrainOpacity*100));
  terrainOpacityValue.textContent=Math.round(state.terrainOpacity*100)+'%';
  terrainOpacityInput.addEventListener('input',event=>{
    state.terrainOpacity=THREE.MathUtils.clamp(Number(event.target.value)/100,0,1);
    terrainOpacityValue.textContent=Math.round(state.terrainOpacity*100)+'%';
    applyTerrainLook();
  });
}
document.getElementById('pDesign').addEventListener('change',e=>{
  state.designVisible=e.target.checked;applyDesignLook();
});
document.getElementById('pGrid').addEventListener('change',e=>{
  state.gridVisible=e.target.checked;scheduleRebuild(50);
});
document.getElementById('pLabels').addEventListener('change',e=>{
  state.labelsVisible=e.target.checked;applyDesignLook();
});
document.getElementById('pTerrainLabels').addEventListener('change',e=>{
  state.terrainLabelsVisible=e.target.checked;applyTerrainLook();
});
document.getElementById('pTerrainSlopes').addEventListener('change',e=>{
  state.terrainSlopesVisible=e.target.checked;scheduleRebuild(50);
});

// Mirror the optimizer's six display switches in the legend. Both control sets
// share the same state and route changes through the original panel handlers.
const optimizerLegendDisplayPairs=[
  ['pTerrain','legendPTerrain'],
  ['pDesign','legendPDesign'],
  ['pLabels','legendPLabels'],
  ['pTerrainLabels','legendPTerrainLabels'],
  ['pTerrainSlopes','legendPTerrainSlopes'],
  ['pGrid','legendPGrid']
];
optimizerLegendDisplayPairs.forEach(([panelId,legendId])=>{
  const panelInput=document.getElementById(panelId);
  const legendInput=document.getElementById(legendId);
  if(!panelInput||!legendInput)return;
  legendInput.checked=panelInput.checked;
  panelInput.addEventListener('change',()=>{legendInput.checked=panelInput.checked;});
  legendInput.addEventListener('change',()=>{
    panelInput.checked=legendInput.checked;
    panelInput.dispatchEvent(new Event('change'));
  });
});
const optimizerSunRotationInput=document.getElementById('optimizerSunRotation');
const optimizerSunRotationValue=document.getElementById('vOptimizerSunRotation');
if(optimizerSunRotationInput&&optimizerSunRotationValue){
  optimizerSunRotationInput.value=String(Math.round(state.optimizerSunRotation));
  optimizerSunRotationValue.textContent=Math.round(state.optimizerSunRotation)+'°';
  optimizerSunRotationInput.addEventListener('input',event=>{
    state.optimizerSunRotation=THREE.MathUtils.clamp(Number(event.target.value),0,360);
    optimizerSunRotationValue.textContent=Math.round(state.optimizerSunRotation)+'°';
    if(state.optimizeMode)updateDaylight(state.dayTime);
  });
}
const labelOpacityInput=document.getElementById('pLabelOp');
const labelOpacityValue=document.getElementById('vLabelOp');
if(labelOpacityInput&&labelOpacityValue){
  labelOpacityInput.value=String(Math.round(state.labelOpacity*100));
  labelOpacityValue.textContent=Math.round(state.labelOpacity*100)+'%';
  labelOpacityInput.addEventListener('input',event=>{
    state.labelOpacity=THREE.MathUtils.clamp(Number(event.target.value)/100,0,1);
    labelOpacityValue.textContent=Math.round(state.labelOpacity*100)+'%';
    applyLabelOpacity();
  });
}
const stageOneGeometryOpacityInput=document.getElementById('stageOneGeometryOpacity');
const stageOneGeometryOpacityValue=document.getElementById('vStageOneGeometryOpacity');
if(stageOneGeometryOpacityInput&&stageOneGeometryOpacityValue){
  stageOneGeometryOpacityInput.value=String(Math.round(state.stageOneGeometryOpacity*100));
  stageOneGeometryOpacityValue.textContent=Math.round(state.stageOneGeometryOpacity*100)+'%';
  stageOneGeometryOpacityInput.addEventListener('input',event=>{
    state.stageOneGeometryOpacity=THREE.MathUtils.clamp(Number(event.target.value)/100,0,1);
    stageOneGeometryOpacityValue.textContent=Math.round(state.stageOneGeometryOpacity*100)+'%';
    applyStageGeometryOpacity();
  });
}

const stageTwoGeometryOpacityInput=document.getElementById('stageTwoGeometryOpacity');
const stageTwoGeometryOpacityValue=document.getElementById('vStageTwoGeometryOpacity');
if(stageTwoGeometryOpacityInput&&stageTwoGeometryOpacityValue){
  stageTwoGeometryOpacityInput.value=String(Math.round(state.stageTwoGeometryOpacity*100));
  stageTwoGeometryOpacityValue.textContent=Math.round(state.stageTwoGeometryOpacity*100)+'%';
  stageTwoGeometryOpacityInput.addEventListener('input',event=>{
    state.stageTwoGeometryOpacity=THREE.MathUtils.clamp(Number(event.target.value)/100,0,1);
    stageTwoGeometryOpacityValue.textContent=Math.round(state.stageTwoGeometryOpacity*100)+'%';
    applyStageGeometryOpacity();
  });
}

document.getElementById('save').addEventListener('click',()=>{
  const fillN=1/Math.tan(THREE.MathUtils.degToRad(state.ang));
  const preset={
    version:'web-preset-2',slope:state.slope,slope_angle:state.ang,
    profile_level:state.prof,max_cut_depth:state.cut,offset:state.off,
    crossfall_percent:state.cross,fill_n:parseFloat(fillN.toFixed(4)),
    cut_n:parseFloat(fillN.toFixed(4)),saved_at:new Date().toISOString()
  };
  const a=document.createElement('a');
  a.href=URL.createObjectURL(new Blob([JSON.stringify(preset,null,2)],{type:'application/json'}));
  a.download='ssgo_preset_'+state.slope+'_'+Date.now()+'.json';
  a.click();
});

document.getElementById('reset').addEventListener('click',()=>{
  localStorage.removeItem('preview219:' + 'ssgo_default_preset');
  const d={pAng:35,pProf:1,pCut:8,pOff:-0.75,pCross:0.264,pUsable:90,pEarth:0.03,pMaxFill:0,pOffR:3,pCrossMax:3};
  for(const k in d){const e=document.getElementById(k);if(e){e.value=d[k];e.dispatchEvent(new Event('input'));}}
  state.optimize=false;
  const optimizeCheckbox=document.getElementById('pOptimize');
  if(optimizeCheckbox)optimizeCheckbox.checked=false;
});


const appRoot = document.getElementById('app');
const skiWindFx = document.getElementById('skiWindFx');
if(STRAIGHT_SLOPES_DEMO_MODE)appRoot.classList.add('straight-slopes-demo');
const SLOPE_LABEL_MENU_PANEL_IDS=[
  'panel','sceneHierarchyPanel','sceneEditorPanel',
  'weatherPanel','slopeLayersPanel','materialLibraryWindow'
];
function isVisibleSlopeLabelMenu(panel){
  if(!panel||panel.hidden)return false;
  const style=window.getComputedStyle(panel);
  return style.display!=='none'&&style.visibility!=='hidden'&&panel.getClientRects().length>0;
}
function syncSlopeAnalysisLabelRendererVisibility(){
  const materialLibrary=document.getElementById('materialLibraryWindow');
  const materialLibraryOpen=!!materialLibrary?.classList.contains('open');
  appRoot.classList.toggle('material-library-open',materialLibraryOpen);
  // Menus are layered above CSS2D labels. Keep labels visible in the unobscured
  // viewport instead of hiding the entire renderer whenever any panel opens.
  const hidden=state.optimizeMode||state.mode==='skier'||appRoot.classList.contains('skier-mode');
  labelRenderer.domElement.style.display=hidden?'none':'';
  if(!hidden)slopeAnalysisAngleLabelViewCache.updatedAt=0;
}
const slopeLabelMenuObserver=new MutationObserver(syncSlopeAnalysisLabelRendererVisibility);
slopeLabelMenuObserver.observe(appRoot,{attributes:true,attributeFilter:['class']});
for(const id of SLOPE_LABEL_MENU_PANEL_IDS){
  const panel=document.getElementById(id);
  if(panel)slopeLabelMenuObserver.observe(panel,{attributes:true,attributeFilter:['class','hidden','style']});
}
document.addEventListener('click',()=>queueMicrotask(syncSlopeAnalysisLabelRendererVisibility),true);
syncSlopeAnalysisLabelRendererVisibility();
bindSlopeAnalysisLayerControls();
const optimizerToggleButton = document.getElementById('optimizerToggle');
const overviewModeButton = document.getElementById('overviewMode');
async function setOptimizerOpen(open) {
  if(open&&state.moundAnalysisMode)moundAnalysisTab.close();
  if(QUEUE1_DEMO_MODE&&open)return false;
  if(STRAIGHT_SLOPES_DEMO_MODE&&!open)return false;
  if(open)closeSkierRouteAssistPicker();
  if(open&&state.sceneLayer==='original'){
    showModeSwitchFeedback('Сначала выбери Очередь 1 или Очередь 2.');
    return false;
  }
  if(open){
    // Slope optimization uses OrbitControls. Never leave a skier/drone
    // Pointer Lock active behind the optimizer panel.
    if(state.mode!=='overview')setSceneMode('overview');
    if(document.pointerLockElement===renderer.domElement)document.exitPointerLock?.();
    skierController.stop();
    droneController.stop();
    if(appRoot.classList.contains('editor-open')){
      appRoot.classList.remove('editor-open');
      editorToggleButton.classList.remove('active');
      editorToggleButton.setAttribute('aria-expanded','false');
      if(editorSelectionHelper)editorSelectionHelper.visible=false;
    }
  }
  state.optimizeMode = open;
  syncGlobalSceneLayerVisibility();
  skiLiftSystem.setDisplayEnabled(!open);
  syncEffectiveSunIntensityControls();
  syncStageOneShadowCasterOverrides();
  syncSlopeBoundaryPreviewVisibility();
  weatherSystem.setCloudsVisible(!open);
  weatherSystem.setVolumetricsVisible(!open);
  updateDaylight(state.dayTime);
  applyStageGeometryOpacity();
  syncSkiLiftLayerVisibility();
  // Re-apply the mode gate in both directions. Leaving optimization restores
  // opaque terrain and hides every optimizer-only layer.
  applyTerrainLook();
  applyDesignLook();
  appRoot.classList.toggle('optimizer-open',open);
  // Optimizer presentation is a temporary visibility override: do not modify
  // persisted tree/fence toggles or the user's saved slope-analysis layers.
  syncTreesVisibility();
  syncSafetyFenceModeVisibility();
  applySlopeAnalysisLayerVisibility();
  syncParkingCurvesLayerVisibility();
  syncSlopeAnalysisLabelRendererVisibility();
  optimizerToggleButton.classList.toggle('active',open);
  optimizerToggleButton.textContent = open ? 'ЗАКРЫТЬ ОПТИМИЗАЦИЮ' : 'ОПТИМИЗАЦИЯ СКЛОНОВ';
  if(!open || !state.terrain) return;
  const selectedSlope=await loadSlopeList();
  if(!selectedSlope){
    state.curves=null;
    state.optimizerQueue=null;
    state.optimizerSlope=null;
    state.designGroup=clearGroup(state.designGroup);
    state.labelsGroup=clearGroup(state.labelsGroup);
    state.terrainLabelsGroup=clearGroup(state.terrainLabelsGroup);
    clearSlopeBoundaryPreview();
    document.getElementById('stats').textContent=state.sceneLayer==='queue2'
      ?'Для индивидуальных склонов Queue 2 пока не экспортированы пары Left / Right. Общие склоны появятся в списке после экспорта их границ.'
      :'Для выбранной очереди нет готовых пар Left / Right.';
    document.getElementById('mayaLabels').textContent='Нет данных Left / Right для выбранной очереди.';
    return;
  }
  if(state.optimizerQueue!==state.sceneLayer||state.optimizerSlope!==selectedSlope){
    state.curves=null;
    state.optimizerQueue=null;
    state.optimizerSlope=null;
    state.designGroup=clearGroup(state.designGroup);
    state.labelsGroup=clearGroup(state.labelsGroup);
    state.terrainLabelsGroup=clearGroup(state.terrainLabelsGroup);
    clearSlopeBoundaryPreview();
  }
  // Loaded boundaries are not proof that the 3D result exists. A previous
  // failed rebuild can leave state.curves populated and an empty designGroup.
  // Retry that build on the next optimizer open instead of returning early.
  if(state.curves&&optimizerHasRenderedGeometry()){
    focusCameraOnSelectedSlope();
    return;
  }
  clearOptimizerDebug();
  loadingEl.style.display='flex';
  setOptimizerLoadingText(state.curves
    ?'Восстанавливаем отсутствующую геометрию оптимизации…'
    :'Загружаем готовые границы склона…');
  try {
    if(!state.curves)await loadOptimizerData(state.slope);
    if(!state.curves)throw new Error('Границы склона не загружены: проверь центральную линию и пару Left / Right.');
    setOptimizerLoadingText('Индексируем 3D-рельеф для быстрых выборок высоты…');
    await ensureSlopeOptimizerHeightLookup();
    await ensureSlopeOptimizerStageOneSurfaceLookup();
    setOptimizerLoadingText('Оптимизация склона — идёт расчёт…');
    await waitForAnimationFrameOrHidden();
    await rebuild();
    focusCameraOnSelectedSlope();
    if(!optimizerHasRenderedGeometry()){
      throw new Error('Расчёт завершился без треугольников проектной геометрии. Открой раздел Debug и проверь диагностику границ и Terrain.');
    }
  } catch(e) {
    dbg('ОШИБКА ЗАГРУЗКИ ИНСТРУМЕНТОВ: '+(e?.message||String(e)));
    document.getElementById('stats').textContent='Ошибка загрузки инструментов: '+(e?.message||String(e));
    console.error('[Grade Optimizer] Optimizer geometry build/recovery failed:',e);
  } finally {
    loadingEl.style.display='none';
  }
}

async function buildStraightSlopesDemo(){
  const rawRecords=Array.isArray(state.slopeOptimizationData?.slopes)
    ?state.slopeOptimizationData.slopes:[];
  const records=rawRecords.filter(item=>{
    const kind=String(item?.boundaryGeneration?.materialKind||
      item?.boundaryGeneration?.diagnostics?.materialKind||'').trim().toLowerCase();
    return kind==='slopes'&&
      Array.isArray(item.left?.points)&&item.left.points.length>=2&&
      Array.isArray(item.right?.points)&&item.right.points.length>=2;
  });
  const seen=new Set();
  const names=records.map(item=>String(item.centerlineName||item.name||item.centerlineId||item.id||'').trim())
    .filter(name=>{
      const key=slopeOptimizationNameKey(name);
      if(!key||seen.has(key))return false;
      seen.add(key);return true;
    })
    .sort((a,b)=>a.localeCompare(b,undefined,{numeric:true,sensitivity:'base'}));
  if(!names.length)throw new Error('В sidecar-файле не найдены прямые склоны с полной парой границ Left / Right.');

  const previousSlope=state.slope;
  const previousOptimize=state.optimize;
  const startedAt=performance.now();
  const timings={heightLookupMs:0,stageOneLookupMs:0,rebuilds:[]};
  const combined=new THREE.Group();
  combined.name='GO_StraightSlopes_Demo_All';
  const combinedLabels=new THREE.Group();
  combinedLabels.name='GO_StraightSlopes_Demo_All_Labels';
  const combinedTerrainLabels=new THREE.Group();
  combinedTerrainLabels.name='GO_StraightSlopes_Demo_All_Terrain_Labels';
  const completed=[],failed=[];
  loadingEl.style.display='flex';
  // This is a geometry showcase, not 18 independent soil-balance jobs.
  // Keep the normal terrain + Stage 1 samplers and generate every piste using
  // the current Offset/Crossfall once; skip the expensive 117+ candidate search
  // and iterative refinement that the interactive optimizer performs per piste.
  state.optimize=false;
  try{
    let phaseStarted=performance.now();
    await ensureSlopeOptimizerHeightLookup();
    timings.heightLookupMs=Math.round(performance.now()-phaseStarted);
    phaseStarted=performance.now();
    await ensureSlopeOptimizerStageOneSurfaceLookup();
    timings.stageOneLookupMs=Math.round(performance.now()-phaseStarted);
    for(let index=0;index<names.length;index++){
      const name=names[index];
      const slopeStarted=performance.now();
      try{
        setOptimizerLoadingText('Строим прямые склоны '+(index+1)+' / '+names.length+' · '+name+'…');
        const canReuseCurrent=state.slope===name&&state.curves&&optimizerHasRenderedGeometry();
        if(!canReuseCurrent){
          state.slope=name;
          await loadOptimizerData(name);
          if(!state.curves)throw new Error('Не удалось загрузить центральную линию и границы Left / Right.');
          await waitForAnimationFrameOrHidden();
          await rebuild();
        }
        if(!optimizerHasRenderedGeometry())throw new Error('Результат не содержит треугольников.');
        const design=state.designGroup;
        if(!design)throw new Error('Не создана группа проектной геометрии.');
        scene.remove(design);
        design.name='GO_StraightSlope_'+name;
        combined.add(design);
        state.designGroup=null;

        // Keep each piste's cyan/orange boundary guides alongside its surface.
        const boundary=state.slopeBoundaryPreviewGroup;
        if(boundary){
          scene.remove(boundary);
          boundary.visible=true;
          combined.add(boundary);
          state.slopeBoundaryPreviewGroup=null;
        }
        const slopeLabels=state.labelsGroup;
        if(slopeLabels){
          scene.remove(slopeLabels);
          combinedLabels.add(slopeLabels);
        }
        state.labelsGroup=null;
        const slopeTerrainLabels=state.terrainLabelsGroup;
        if(slopeTerrainLabels){
          scene.remove(slopeTerrainLabels);
          combinedTerrainLabels.add(slopeTerrainLabels);
        }
        state.terrainLabelsGroup=null;
        completed.push(name);
        timings.rebuilds.push({name,ms:Math.round(performance.now()-slopeStarted)});
      }catch(error){
        timings.rebuilds.push({name,ms:Math.round(performance.now()-slopeStarted),failed:true});
        failed.push({name,error:error?.message||String(error)});
        state.designGroup=clearGroup(state.designGroup);
        state.labelsGroup=clearGroup(state.labelsGroup);
        state.terrainLabelsGroup=clearGroup(state.terrainLabelsGroup);
        clearSlopeBoundaryPreview();
        console.warn('[Grade Optimizer] Straight-slope demo skipped '+name+':',error);
      }
      await waitForAnimationFrameOrHidden();
    }
    if(!completed.length)throw new Error('Не удалось построить ни одного прямого склона. Проверьте sidecar и диагностические сообщения.');
    scene.add(combined);
    state.designGroup=combined;
    scene.add(combinedLabels);
    state.labelsGroup=combinedLabels;
    scene.add(combinedTerrainLabels);
    state.terrainLabelsGroup=combinedTerrainLabels;
    state.slope=previousSlope;
    state.curves=null;
    applyTerrainLook();
    applyDesignLook();
    clearSlopeBoundaryPreview();

    const bounds=new THREE.Box3().setFromObject(combined);
    if(!bounds.isEmpty()){
      const center=bounds.getCenter(new THREE.Vector3());
      const size=bounds.getSize(new THREE.Vector3());
      const radius=Math.max(size.length()*0.5,50);
      const direction=camera.position.clone().sub(controls.target);
      if(!Number.isFinite(direction.lengthSq())||direction.lengthSq()<1e-8)direction.set(1,0.68,1);
      direction.normalize();
      const distance=radius/Math.max(0.1,Math.sin(THREE.MathUtils.degToRad(camera.fov*0.5)))*1.22;
      camera.position.copy(center).addScaledVector(direction,distance);
      camera.near=0.5;
      camera.far=Math.max(20000,camera.far||0,distance+radius*20);
      camera.updateProjectionMatrix();
      controls.target.copy(center);
      camera.lookAt(center);
      camera.updateMatrixWorld(true);
      controls.update();
      targetDist=null;
      lightingCenter.copy(center);
      updateDaylight(state.dayTime);
      state.homePos=camera.position.clone();
      state.homeTarget=controls.target.clone();
    }
    const resultText='Показано прямых склонов: '+completed.length+' из '+names.length+
      ' · быстрый просмотр без автоподбора параметров'+
      (failed.length?' · пропущено: '+failed.map(item=>item.name).join(', '):'');
    const stats=document.getElementById('stats');
    if(stats)stats.textContent=resultText;
    console.info('[Grade Optimizer] Straight-slope demo complete:',{
      completed,failed,meshCount:combined.children.length,
      autoOptimization:false,
      fixedOffsetMeters:state.off,
      fixedCrossfallPercent:state.cross,
      timings,
      elapsedMs:Math.round(performance.now()-startedAt)
    });
  }finally{
    state.optimize=previousOptimize;
    loadingEl.style.display='none';
  }
}

optimizerToggleButton.addEventListener('click',()=>setOptimizerOpen(!state.optimizeMode));

/* ---------- Scene Editor / GLB import / PBR material inspector · v132 ---------- */
const editorToggleButton=document.getElementById('editorToggle');
const editorPanel=document.getElementById('sceneEditorPanel');
const sceneHierarchyPanel=document.getElementById('sceneHierarchyPanel');
const editorTreeList=document.getElementById('editorTreeList');
const editorTreeSearch=document.getElementById('editorTreeSearch');
const glbFileInput=document.getElementById('glbFileInput');
const editorStatus=document.getElementById('editorStatus');
const editorObjectSelect=document.getElementById('editorObjectSelect');
const editorMaterialSelect=document.getElementById('editorMaterialSelect');
let editorSelectedAsset=null;
let editorSelectedNode=null;
let editorSelectedMaterialKey='';
const editorOriginalVisibility=new WeakMap();
let editorTreeExpanded=new Set();
let editorTreeInitialized=new Set();
let editorMaterialTargets=[];
let editorSelectionHelper=null;
const editorSelectionPulses=[];

function setEditorStatus(message,isError=false){
  editorStatus.textContent=message;
  editorStatus.classList.toggle('error',isError);
}
function updateTerrainResetControl(){
  const button=document.getElementById('resetTerrainButton');
  if(button)button.disabled=!state.activeTerrainAssetId;
}
function focusSceneObject(target){
  if(!target)return;
  target.updateWorldMatrix(true,true);
  const box=new THREE.Box3().setFromObject(target);
  if(box.isEmpty())return;
  const center=box.getCenter(new THREE.Vector3());
  const size=box.getSize(new THREE.Vector3());
  const radius=Math.max(size.length()*0.5,3);
  const distance=radius/Math.max(0.1,Math.sin(THREE.MathUtils.degToRad(camera.fov*0.5)))*1.18;
  const direction=new THREE.Vector3(1,0.68,1).normalize();
  camera.position.copy(center).addScaledVector(direction,distance);
  camera.near=0.5;
  // Preserve the 16 km world sky dome when framing editor assets as well.
  camera.far=Math.max(camera.far||0,20000,distance+radius*20);
  camera.updateProjectionMatrix();
  controls.target.copy(center);
  controls.update();
  lightingCenter.copy(center);
  updateDaylight(state.dayTime);
  state.homePos=camera.position.clone();
  state.homeTarget=controls.target.clone();
}
function collectTerrainMaterials(root){
  const materials=[];
  root?.traverse(object=>{
    if(!object.isMesh||!object.material)return;
    (Array.isArray(object.material)?object.material:[object.material]).forEach(material=>{
      if(material)materials.push(material);
    });
  });
  return materials;
}
function syncActiveTerrainTransform(asset,rebuildForest=false){
  if(!asset||asset.id!==state.activeTerrainAssetId)return;
  asset.root.updateWorldMatrix(true,true);
  state.terrain=asset.root;
  droneController.setTerrain(asset.root);
  if(rebuildForest){clearTestForest();buildTestForest();}
}
function normalizeMayaExportNodeName(value){
  return String(value||'').toLowerCase()
    .replace(/^go_export_/,'')
    .replace(/_\d+$/,'')
    .replace(/[^a-z0-9]/g,'');
}
function resolveMayaExportComponentQueue(_component,fallback='queue1'){
  // Queue ownership belongs to the exported asset phase only. Maya mesh names
  // and parent DAG groups are not queue metadata: Queue 1 legitimately
  // contains objects named Stage2_40mNew_Slopes3 under Slopes_Stage2.
  return String(fallback||'').trim().toLowerCase()==='stage_2'?'queue2':'queue1';
}
function initializeImportedAssetQueueComponents(root,meta){
  const components=Array.isArray(meta?.mayaExport?.components)?meta.mayaExport.components:[];
  if(!root||!components.length)return {matched:0,queue1:0,queue2:0,unmatched:0};
  const byName=new Map();
  for(const component of components){
    const key=normalizeMayaExportNodeName(component?.name);
    if(!key)continue;
    byName.set(key,{component,queue:resolveMayaExportComponentQueue(component,meta.phase)});
  }
  const counts={matched:0,queue1:0,queue2:0,unmatched:0};
  root.traverse(object=>{
    if(!object.isMesh)return;
    const key=normalizeMayaExportNodeName(object.name);
    const match=byName.get(key);
    if(!match){counts.unmatched++;return;}
    object.userData.gradeOptimizerComponentQueue=match.queue;
    object.userData.gradeOptimizerComponentOriginalVisible=object.visible!==false;
    counts.matched++;
    counts[match.queue]++;
  });
  root.userData.gradeOptimizerQueueComponentCounts=counts;
  return counts;
}
function syncImportedAssetQueueComponentVisibility(root,layer=state.sceneLayer){
  if(!root||typeof root.traverse!=='function')return;
  root.traverse(object=>{
    const queue=object.userData?.gradeOptimizerComponentQueue;
    if(!queue)return;
    const visibleInLayer=layer==='queue2'||queue==='queue1';
    object.visible=object.userData.gradeOptimizerComponentOriginalVisible!==false&&visibleInLayer;
  });
}
function isImportedAssetInScenePhase(meta,layer=state.sceneLayer){
  const phase=String(meta?.phase||'always').trim().toLowerCase();
  if(phase==='analysis')return !!state.moundAnalysisMode;
  if(phase==='always'||!phase)return true;
  if(layer==='queue2')return phase==='stage_1'||phase==='stage_2';
  return phase==='stage_1';
}
function hasQueue2SceneAssets(){
  return (state.importedAssets||[]).some(asset=>
    (String(asset?.meta?.phase||'').trim().toLowerCase()==='stage_2'||
     String(asset?.id||asset?.meta?.id||'').trim().toLowerCase()==='stage_2')&&
    asset?.meta?.templateOnly!==true&&asset?.root?.isObject3D
  );
}

function activateImportedTerrain(asset,{rebuildForest=true,refreshList=true,persist=true}={}){
  if(!asset?.root||asset.sourceType==='scene')return false;
  state.importedAssets.forEach(other=>{
    if(other!==asset&&other.meta?.category==='terrain'){
      other.meta.activeTerrain=false;
      other.meta.visible=false;
      other.root.visible=false;
      persistImportedEditorAsset(other).catch(error=>console.warn('Не удалось сохранить переключение рельефа:',error));
    }
  });
  asset.meta.category='terrain';
  asset.meta.activeTerrain=true;
  asset.meta.visible=true;
  asset.meta.collision=true;
  asset.root.visible=state.sceneLayer!=='original'&&isImportedAssetInScenePhase(asset.meta);
  if(state.baseTerrain)state.baseTerrain.visible=state.sceneLayer==='original'||!asset.root.visible;
  state.activeTerrainAssetId=asset.id;
  state.terrain=asset.root;
  state.terrainVisible=true;
  state.terrainMats=collectTerrainMaterials(asset.root);
  asset.root.updateWorldMatrix(true,true);
  droneController.setTerrain(asset.root);
  applyTerrainLook();
  if(rebuildForest){clearTestForest();buildTestForest();}
  updateTerrainResetControl();
  if(refreshList)refreshEditorAssetList(asset.id);
  if(persist)persistImportedEditorAsset(asset).catch(error=>console.warn('Не удалось сохранить настройки рельефа:',error));
  return true;
}
function resetImportedTerrain({rebuildForest=true,persist=true}={}){
  const active=state.importedAssets.find(asset=>asset.id===state.activeTerrainAssetId);
  if(active){
    active.meta.activeTerrain=false;
    active.meta.visible=false;
    active.root.visible=false;
    if(persist)persistImportedEditorAsset(active).catch(error=>console.warn('Не удалось сохранить настройки модели:',error));
  }
  state.activeTerrainAssetId=null;
  state.terrain=state.baseTerrain;
  state.terrainMats=state.baseTerrainMats.slice();
  state.terrainVisible=true;
  if(state.baseTerrain)state.baseTerrain.visible=true;
  if(state.terrain)state.terrain.updateWorldMatrix(true,true);
  droneController.setTerrain(state.terrain);
  applyTerrainLook();
  if(rebuildForest){clearTestForest();buildTestForest();}
  updateTerrainResetControl();
  refreshEditorAssetList();
  setEditorStatus('Восстановлен исходный рельеф текущей трассы.');
}
function slugAssetName(value){
  return String(value||'asset').replace(/\\.[^.]+$/,'').replace(/[^A-Za-z0-9_.-]+/g,'_').replace(/^_+|_+$/g,'')||'asset';
}
function collectLiveSceneAssets(){
  const assets=[];
  if(!state.root)return assets;
  let meshIndex=0;
  state.root.traverse(object=>{
    if(!object.isMesh||!object.material)return;
    captureEditorNodeVisibilityDefaults(object);
    const objectName=object.name||('Mesh '+(meshIndex+1));
    const id='scene:'+state.slope+':'+meshIndex+':'+objectName;
    const defaults={
      id,name:objectName,
      category:/terrain|ground/i.test(objectName)?'terrain':(/slope|piste/i.test(objectName)?'slope':'infrastructure'),
      phase:'always',
      collision:/terrain|ground/i.test(objectName),
      forestBlocker:/terrain|ground|slope|road|lift/i.test(objectName),
      sourceFile:state.slope+'.gltf'
    };
    const meta=object.userData.resortAsset||defaults;
    meta.id=id;meta.name=objectName;
    object.userData.resortAsset=meta;
    assets.push({id,name:'SCENE · '+objectName,root:object,meta,sourceType:'scene'});
    meshIndex++;
  });
  return assets;
}
function getAllEditorAssets(){
  return [
    ...state.importedAssets.filter(asset=>!asset.meta?.templateOnly).map(asset=>{
      asset.sourceType='imported';
      return asset;
    }),
    ...collectLiveSceneAssets()
  ];
}
function clearEditorSelectionHelper(){
  if(!editorSelectionHelper)return;
  scene.remove(editorSelectionHelper);
  editorSelectionHelper.geometry?.dispose();
  if(Array.isArray(editorSelectionHelper.material))editorSelectionHelper.material.forEach(m=>m.dispose());
  else editorSelectionHelper.material?.dispose();
  editorSelectionHelper=null;
}
function updateEditorSelectionHelper(asset){
  clearEditorSelectionHelper();
  if(!asset?.root)return;
  editorSelectionHelper=new THREE.BoxHelper(asset.root,0x53d69a);
  editorSelectionHelper.material.depthTest=false;
  editorSelectionHelper.material.transparent=true;
  editorSelectionHelper.material.opacity=0.95;
  editorSelectionHelper.renderOrder=1000;
  editorSelectionHelper.visible=appRoot.classList.contains('editor-open');
  scene.add(editorSelectionHelper);
}
// Imported FBX files may duplicate one material slot across several mesh groups.
function editorTexturesEquivalent(a,b){
  if(a===b)return true;
  if(!a||!b)return false;
  const source=texture=>{
    const image=texture.image||texture.source?.data||{};
    return {
      name:String(texture.name||'').trim(),
      image:String(image.currentSrc||image.src||image.name||'')
    };
  };
  const sourceA=source(a),sourceB=source(b);
  if(sourceA.name!==sourceB.name||sourceA.image!==sourceB.image)return false;
  if(!sourceA.name&&!sourceA.image&&a.image!==b.image&&a.source?.data!==b.source?.data)return false;
  const scalarFields=['mapping','channel','wrapS','wrapT','magFilter','minFilter','anisotropy',
    'format','type','colorSpace','flipY','generateMipmaps','premultiplyAlpha','unpackAlignment',
    'rotation','matrixAutoUpdate'];
  for(const key of scalarFields)if(a[key]!==b[key])return false;
  for(const key of ['offset','repeat','center']){
    const av=a[key],bv=b[key];
    if(!!av!==!!bv)return false;
    if(av&&(Math.abs(av.x-bv.x)>1e-6||Math.abs(av.y-bv.y)>1e-6))return false;
  }
  const matrixA=a.matrix?.elements,matrixB=b.matrix?.elements;
  if(!!matrixA!==!!matrixB)return false;
  if(matrixA&&matrixA.some((value,index)=>Math.abs(value-matrixB[index])>1e-6))return false;
  return true;
}
function editorMaterialsEquivalent(a,b){
  if(a===b)return true;
  if(!a||!b||a.type!==b.type)return false;
  const nameA=String(a.name||'').trim().toLowerCase();
  const nameB=String(b.name||'').trim().toLowerCase();
  if(!nameA||nameA!==nameB)return false;
  const colorKeys=['color','emissive','specular','sheenColor','attenuationColor'];
  for(const key of colorKeys){
    const av=a[key],bv=b[key];
    if(!!av!==!!bv)return false;
    if(av&&av.getHexString?.()!==bv.getHexString?.())return false;
  }
  const scalarKeys=['opacity','transparent','alphaTest','side','depthTest','depthWrite','wireframe',
    'wireframeLinewidth','vertexColors','fog','lights','flatShading','toneMapped','roughness',
    'metalness','emissiveIntensity','aoMapIntensity','bumpScale','displacementScale',
    'displacementBias','envMapIntensity','reflectivity','refractionRatio','shininess',
    'specularIntensity','clearcoat','clearcoatRoughness','ior','transmission','thickness',
    'attenuationDistance','sheen','sheenRoughness','iridescence','iridescenceIOR','anisotropy',
    'polygonOffset','polygonOffsetFactor','polygonOffsetUnits'];
  for(const key of scalarKeys){
    const av=a[key],bv=b[key];
    if(typeof av==='number'&&typeof bv==='number'){
      if(Math.abs(av-bv)>1e-6)return false;
    }else if(av!==bv)return false;
  }
  for(const key of ['normalScale','clearcoatNormalScale']){
    const av=a[key],bv=b[key];
    if(!!av!==!!bv)return false;
    if(av&&(Math.abs(av.x-bv.x)>1e-6||Math.abs(av.y-bv.y)>1e-6))return false;
  }
  const textureKeys=new Set([
    ...Object.keys(a).filter(key=>a[key]?.isTexture),
    ...Object.keys(b).filter(key=>b[key]?.isTexture)
  ]);
  for(const key of textureKeys)if(!editorTexturesEquivalent(a[key],b[key]))return false;
  return true;
}
function mergeEquivalentEditorMaterials(root){
  const canonicalMaterials=[];
  let materialSlots=0,mergedSlots=0;
  root?.traverse(object=>{
    if(!object.isMesh||!object.material)return;
    const source=Array.isArray(object.material)?object.material:[object.material];
    const normalized=source.map(material=>{
      if(!material)return material;
      materialSlots++;
      const canonical=canonicalMaterials.find(candidate=>editorMaterialsEquivalent(candidate,material));
      if(canonical){
        if(canonical!==material)mergedSlots++;
        return canonical;
      }
      canonicalMaterials.push(material);
      return material;
    });
    object.material=Array.isArray(object.material)?normalized:normalized[0];
  });
  return {materialCount:canonicalMaterials.length,materialSlots,mergedSlots};
}
function editorGeometryForMaterial(object,materialFilter,ownedGeometries){
  const geometry=object.geometry;
  if(!materialFilter)return geometry;
  const groups=Array.isArray(geometry.groups)?geometry.groups:[];
  if(!groups.length){
    const assigned=Array.isArray(object.material)?object.material[0]:object.material;
    return assigned===materialFilter?geometry:null;
  }
  const matchingGroups=groups.filter(group=>{
    const assigned=Array.isArray(object.material)?object.material[group.materialIndex]:object.material;
    return assigned===materialFilter;
  });
  if(!matchingGroups.length)return null;
  const filtered=geometry.clone();
  filtered.clearGroups();
  matchingGroups.forEach(group=>filtered.addGroup(group.start,group.count,0));
  ownedGeometries.push(filtered);
  return filtered;
}
function disposeEditorSelectionPulse(effect){
  if(!effect)return;
  scene.remove(effect.overlayRoot);
  effect.materials.forEach(material=>material.dispose());
  effect.geometries?.forEach(geometry=>geometry.dispose());
  effect.overlayRoot.clear();
}
function clearEditorSelectionPulses(){
  editorSelectionPulses.splice(0).forEach(disposeEditorSelectionPulse);
}
function pulseEditorSelection(target,materialFilter=null){
  if(!target||!appRoot.classList.contains('editor-open')||state.mode!=='overview')return;
  // A new click replaces the previous pulse. Object and material selections
  // use the same one-second fade instead of leaving a persistent yellow overlay.
  clearEditorSelectionPulses();
  target.updateWorldMatrix(true,true);
  const overlayRoot=new THREE.Group();
  overlayRoot.name=materialFilter?'GradeOptimizer_MaterialSelection':'GradeOptimizer_SelectionPulse';
  scene.add(overlayRoot);
  const materials=[],geometries=[],items=[];
  target.traverseVisible(object=>{
    if(!object.isMesh||!object.geometry)return;
    const geometry=editorGeometryForMaterial(object,materialFilter,geometries);
    if(!geometry)return;
    const overlayMaterial=new THREE.MeshBasicMaterial({
      color:0xffd52f,
      transparent:true,
      opacity:0.001,
      depthTest:true,
      depthWrite:false,
      side:THREE.DoubleSide,
      blending:THREE.AdditiveBlending,
      polygonOffset:true,
      polygonOffsetFactor:-1,
      polygonOffsetUnits:-1,
      toneMapped:false
    });
    const overlay=new THREE.Mesh(geometry,overlayMaterial);
    overlay.name='GradeOptimizer_SelectionPulseMesh';
    overlay.matrixAutoUpdate=false;
    overlay.matrix.copy(object.matrixWorld);
    overlay.matrixWorldNeedsUpdate=true;
    overlay.frustumCulled=false;
    overlay.renderOrder=900;
    overlayRoot.add(overlay);
    materials.push(overlayMaterial);
    items.push({source:object,overlay});
  });
  if(!items.length){
    scene.remove(overlayRoot);
    geometries.forEach(geometry=>geometry.dispose());
    return;
  }
  const effect={
    target,overlayRoot,materials,geometries,items,
    started:performance.now(),duration:1000
  };
  editorSelectionPulses.push(effect);
}
function updateEditorSelectionPulses(now=performance.now()){
  if(!appRoot.classList.contains('editor-open')||state.mode!=='overview'){
    clearEditorSelectionPulses();
    return;
  }
  for(let index=editorSelectionPulses.length-1;index>=0;index--){
    const effect=editorSelectionPulses[index];
    if(effect.target!==state.root&&!effect.target.parent){
      disposeEditorSelectionPulse(effect);
      editorSelectionPulses.splice(index,1);
      continue;
    }
    const progress=(now-effect.started)/effect.duration;
    if(progress>=1){
      disposeEditorSelectionPulse(effect);
      editorSelectionPulses.splice(index,1);
      continue;
    }
    const opacity=0.66*Math.pow(Math.max(0,Math.sin(Math.PI*Math.max(0,progress))),0.78);
    effect.items.forEach(({source,overlay})=>{
      if(source.parent)source.updateWorldMatrix(true,false);
      overlay.matrix.copy(source.matrixWorld);
      overlay.matrixWorldNeedsUpdate=true;
      overlay.material.opacity=opacity;
    });
  }
}

function editorNodeKey(owner,node){
  return owner.id+'::node::'+node.uuid;
}
function editorMaterialKey(owner,node,index){
  return owner.id+'::material::'+node.uuid+'::'+index;
}
function editorNodeIsInside(root,node){
  let current=node;
  while(current){if(current===root)return true;current=current.parent;}
  return false;
}
function editorSelectionKey(){
  if(!editorSelectedAsset||!editorSelectedNode)return '';
  return editorSelectedMaterialKey||editorNodeKey(editorSelectedAsset,editorSelectedNode);
}
function editorNodeLabel(node){
  return node.name||((node.isMesh?'Mesh':node.type)||'Object');
}
function editorNodeMaterialList(node){
  if(!node?.isMesh||!node.material)return [];
  return Array.isArray(node.material)?node.material:[node.material];
}
function editorNodeSearchSelfMatches(owner,node,query){
  if(!query)return true;
  const metadata=node.userData?.gradeOptimizerMetadata||{};
  const metadataText=[metadata.role||'',...(Array.isArray(metadata.tags)?metadata.tags:[])].join(' ');
  const text=[editorNodeLabel(node),node.type,owner.name,owner.meta?.category||'',metadataText].join(' ').toLowerCase();
  if(text.includes(query))return true;
  return editorNodeMaterialList(node).some(material=>(material?.name||'Material').toLowerCase().includes(query));
}
function editorNodeHasSearchMatch(owner,node,query){
  if(editorNodeSearchSelfMatches(owner,node,query))return true;
  return (node.children||[]).some(child=>editorNodeHasSearchMatch(owner,child,query));
}
function collectSharedMaterialUseCounts(assets){
  const counts=new Map();
  assets.forEach(asset=>asset.root.traverse(node=>{
    editorNodeMaterialList(node).forEach(material=>{
      if(material)counts.set(material.uuid,(counts.get(material.uuid)||0)+1);
    });
  }));
  return counts;
}
function collectEditorMaterialLibrary(assets=getAllEditorAssets()){
  const library=new Map();
  assets.forEach(owner=>owner.root.traverse(mesh=>{
    if(!mesh.isMesh||!mesh.material)return;
    editorNodeMaterialList(mesh).forEach((material,index)=>{
      if(!material)return;
      let entry=library.get(material.uuid);
      if(!entry){
        entry={id:material.uuid,material,targets:[],firstOwner:owner,firstMesh:mesh};
        library.set(material.uuid,entry);
      }
      entry.targets.push({owner,mesh,index});
    });
  }));
  return [...library.values()].sort((a,b)=>(a.material.name||'Material').localeCompare(b.material.name||'Material'));
}

function editorTexturePreviewSource(texture){
  if(!texture)return '';
  return texture.userData?.editorObjectUrl
    ||texture.userData?.editorTextureDataUrl
    ||texture.image?.currentSrc
    ||texture.image?.src
    ||'';
}
function refreshEditorTexturePreviews(material=selectedEditorMaterial()?.material){
  Object.entries(EDITOR_TEXTURE_MAPS).forEach(([type,spec])=>{
    const texture=material?.[spec.property]||null;
    const image=document.getElementById('editorTexturePreview-'+type);
    const empty=document.getElementById('editorTexturePreviewEmpty-'+type);
    const filename=document.getElementById('editorTextureFileName-'+type);
    const remove=document.querySelector('[data-texture-remove="'+type+'"]');
    const source=editorTexturePreviewSource(texture);
    if(image){
      if(source){image.src=source;image.hidden=false;}
      else{image.removeAttribute('src');image.hidden=true;}
    }
    if(empty)empty.hidden=!!source;
    if(filename)filename.textContent=texture?(texture.name||'Карта подключена'):'Карта не назначена';
    if(remove)remove.disabled=!texture;
  });
}
function updateMaterialLibraryWindowControls(){
  const select=document.getElementById('editorMaterialLibrarySelect');
  const selectedId=select?.value||'';
  const items=collectEditorMaterialLibrary();
  const selected=items.find(item=>item.id===selectedId);
  const assign=document.getElementById('materialLibraryAssign');
  const unique=document.getElementById('materialLibraryUnique');
  const status=document.getElementById('materialLibrarySelectionStatus');
  if(assign)assign.disabled=!selected||!selectedEditorMaterial();
  if(unique)unique.disabled=!selectedEditorMaterial()?.material;
  if(status){
    if(selected)status.textContent='Выбран: '+(selected.material.name||'Material')+' · '+selected.targets.length+' связанных slot(s). Для назначения выбери целевой slot во вкладке Materials.';
    else status.textContent='Выбери материал в библиотеке. Целевой material slot выбирается во вкладке Materials.';
  }
}
function renderMaterialLibraryWindow(){
  const grid=document.getElementById('materialLibraryGrid');
  if(!grid)return;
  const items=collectEditorMaterialLibrary();
  const filter=(document.getElementById('materialLibrarySearch')?.value||'').trim().toLowerCase();
  const selectedId=document.getElementById('editorMaterialLibrarySelect')?.value||'';
  const visible=items.filter(item=>{
    const name=item.material.name||'Material';
    const owner=item.firstOwner?.name||'Scene';
    return !filter||(name+' '+owner).toLowerCase().includes(filter);
  });
  const count=document.getElementById('materialLibraryCount');
  if(count)count.textContent=items.length+' MATERIAL'+(items.length===1?'':'S');
  grid.textContent='';
  if(!visible.length){
    const empty=document.createElement('div');
    empty.className='hypershade-empty';
    empty.textContent=items.length?'Нет материалов по этому запросу':'В сцене пока нет материалов';
    grid.appendChild(empty);
  }
  visible.forEach(item=>{
    const material=item.material;
    const card=document.createElement('button');
    card.type='button';
    card.className='hypershade-material-card'+(item.id===selectedId?' active':'');
    const swatch=document.createElement('span');
    swatch.className='hypershade-swatch';
    swatch.style.backgroundColor=material.color?.getStyle?.()||'#8798a7';
    const source=editorTexturePreviewSource(material.map);
    if(source){
      const image=document.createElement('img');
      image.alt='';
      image.src=source;
      swatch.classList.add('has-texture');
      swatch.appendChild(image);
    }
    const name=document.createElement('span');
    name.className='hypershade-material-name';
    name.textContent=material.name||'Material';
    const meta=document.createElement('span');
    meta.className='hypershade-material-meta';
    meta.textContent=item.targets.length+' slot(s) · '+(item.firstOwner?.name||'Scene');
    card.append(swatch,name,meta);
    card.addEventListener('click',()=>{
      const select=document.getElementById('editorMaterialLibrarySelect');
      if(select)select.value=item.id;
      grid.querySelectorAll('.hypershade-material-card').forEach(node=>node.classList.toggle('active',node===card));
      updateEditorMaterialLibraryControls();
      updateMaterialLibraryWindowControls();
    });
    grid.appendChild(card);
  });
  updateMaterialLibraryWindowControls();
}

function updateEditorMaterialLibraryControls(){
  const target=selectedEditorMaterial();
  const librarySelect=document.getElementById('editorMaterialLibrarySelect');
  const assignButton=document.getElementById('assignEditorMaterial');
  const uniqueButton=document.getElementById('makeEditorMaterialUnique');
  const selectedId=librarySelect?.value||'';
  const libraryItem=collectEditorMaterialLibrary().find(item=>item.id===selectedId);
  if(assignButton)assignButton.disabled=!target||!libraryItem;
  if(uniqueButton)uniqueButton.disabled=!target?.material;
}
function refreshEditorMaterialLibrary(preferredId=''){
  const select=document.getElementById('editorMaterialLibrarySelect');
  if(!select)return;
  const previousId=preferredId||select.value||selectedEditorMaterial()?.material?.uuid||'';
  const items=collectEditorMaterialLibrary();
  select.innerHTML='';
  if(!items.length){
    const option=document.createElement('option');
    option.value='';option.textContent='В сцене пока нет материалов';
    select.appendChild(option);
    select.disabled=true;
    updateEditorMaterialLibraryControls();
    renderMaterialLibraryWindow();
    return;
  }
  items.forEach(item=>{
    const materialName=item.material.name||'Material';
    const uses=item.targets.length;
    const context=item.firstOwner?.name||'Scene';
    const option=document.createElement('option');
    option.value=item.id;
    option.textContent=materialName+' · '+uses+' slot(s) · '+context;
    select.appendChild(option);
  });
  select.disabled=false;
  const fallback=selectedEditorMaterial()?.material?.uuid||items[0].id;
  select.value=items.some(item=>item.id===previousId)?previousId:fallback;
  updateEditorMaterialLibraryControls();
  renderMaterialLibraryWindow();
}
function updateEditorMaterialLinkStatus(){
  const status=document.getElementById('editorMaterialLinkStatus');
  if(!status)return;
  const target=selectedEditorMaterial();
  if(!target?.material){status.textContent='Выбери material slot для редактирования.';return;}
  const uses=collectSharedMaterialUseCounts(getAllEditorAssets()).get(target.material.uuid)||1;
  status.textContent=uses>1
    ?'SHARED ×'+uses+' — изменения применяются ко всем слотам с этим экземпляром материала.'
    :'UNIQUE INSTANCE — изменения затрагивают только этот экземпляр материала.';
}
function markEditorMaterialOwnersDirty(material){
  if(!material)return [];
  const affected=[];
  state.importedAssets.forEach(asset=>{
    let usesMaterial=false;
    asset.root.traverse(node=>{
      if(!usesMaterial&&editorNodeMaterialList(node).includes(material))usesMaterial=true;
    });
    if(usesMaterial){
      asset.meta.modelDirty=true;
      affected.push(asset);
    }
  });
  return affected;
}
function replaceEditorMaterialTarget(target,material){
  if(!target||!material)return false;
  const bindings=target.bindings?.length?target.bindings:[target];
  let replaced=0;
  bindings.forEach(binding=>{
    if(!binding?.mesh)return;
    const current=binding.mesh.material;
    if(Array.isArray(current)){
      if(binding.index<0||binding.index>=current.length)return;
      const next=current.slice();
      next[binding.index]=material;
      binding.mesh.material=next;
      replaced++;
    }else if(binding.index===0){
      binding.mesh.material=material;
      replaced++;
    }
  });
  return replaced>0;
}
function assignEditorLibraryMaterial(){
  const target=selectedEditorMaterial();
  const libraryId=document.getElementById('editorMaterialLibrarySelect')?.value||'';
  const libraryItem=collectEditorMaterialLibrary().find(item=>item.id===libraryId);
  if(!target||!libraryItem)return;
  if(target.material===libraryItem.material){
    setEditorStatus('Этот слот уже использует выбранный материал.');
    return;
  }
  if(!replaceEditorMaterialTarget(target,libraryItem.material))return;
  const affected=markEditorMaterialOwnersDirty(libraryItem.material);
  if(target.owner?.sourceType==='imported'&&!affected.includes(target.owner)){
    target.owner.meta.modelDirty=true;
    affected.push(target.owner);
  }
  markClientProjectDirty('назначение общего материала');
  const selectedIndex=Number(editorMaterialSelect.value)||0;
  editorSelectedMaterialKey=editorMaterialKey(target.owner,target.mesh,target.index);
  refreshEditorMaterialList(selectedIndex);
  refreshEditorMaterialLibrary(libraryItem.id);
  renderEditorTree(getAllEditorAssets(),editorSelectionKey());
  affected.forEach(asset=>persistImportedEditorAsset(asset).catch(error=>console.warn('Не удалось сохранить назначение общего материала:',error)));
  setEditorStatus('Материал «'+(libraryItem.material.name||'Material')+'» назначен слоту «'+(target.mesh.name||'Mesh')+'». Теперь он связан как минимум с '+(libraryItem.targets.length+target.bindings.length)+' слотами.');
}
function makeEditorMaterialUnique(){
  const target=selectedEditorMaterial();
  if(!target?.material)return;
  const source=target.material;
  const clone=source.clone();
  clone.name=(source.name||'Material')+' (Unique)';
  clone.userData={...(source.userData||{}),gradeOptimizerClonedFrom:source.uuid};
  const textureProperties=[
    'map','normalMap','roughnessMap','metalnessMap','aoMap','emissiveMap','bumpMap',
    'displacementMap','alphaMap','lightMap','envMap','specularMap','clearcoatMap',
    'clearcoatNormalMap','clearcoatRoughnessMap','transmissionMap','thicknessMap',
    'sheenColorMap','sheenRoughnessMap','iridescenceMap','iridescenceThicknessMap','anisotropyMap'
  ];
  textureProperties.forEach(key=>{
    if(source[key]?.isTexture)clone[key]=source[key].clone();
  });
  if(!replaceEditorMaterialTarget(target,clone)){clone.dispose();return;}
  const affected=target.owner?.sourceType==='imported'?[target.owner]:[];
  affected.forEach(asset=>{asset.meta.modelDirty=true;});
  markClientProjectDirty('создание уникального материала');
  const selectedIndex=Number(editorMaterialSelect.value)||0;
  editorSelectedMaterialKey=editorMaterialKey(target.owner,target.mesh,target.index);
  refreshEditorMaterialList(selectedIndex);
  refreshEditorMaterialLibrary(clone.uuid);
  renderEditorTree(getAllEditorAssets(),editorSelectionKey());
  affected.forEach(asset=>persistImportedEditorAsset(asset).catch(error=>console.warn('Не удалось сохранить уникальный материал:',error)));
  setEditorStatus('Создан независимый материал «'+clone.name+'». Изменения этого слота больше не затронут остальные назначения исходного материала.');
}
function renderEditorTree(assets,selectedKey=editorSelectionKey()){
  if(!editorTreeList)return;
  editorTreeList.innerHTML='';
  const query=(editorTreeSearch?.value||'').trim().toLowerCase();
  const groups=[
    {label:'RESORT SCENE',key:'scene',items:assets.filter(asset=>asset.sourceType==='scene')},
    {label:'IMPORTED MODELS',key:'imported',items:assets.filter(asset=>asset.sourceType!=='scene')}
  ];
  let visibleCount=0;

  function appendMaterialRow(owner,target,depth){
    const material=target.material;
    const key=editorMaterialKey(owner,target.mesh,target.index);
    const row=document.createElement('div');
    row.className='editor-tree-row editor-tree-material-row';
    const spacer=document.createElement('span');
    spacer.className='editor-tree-expander editor-tree-expander-empty';
    spacer.textContent='·';
    const button=document.createElement('button');
    button.type='button';
    button.className='editor-tree-item editor-tree-material'+(key===selectedKey?' selected':'');
    button.style.setProperty('--tree-depth',String(depth));
    button.title=(material?.name||'Material')+' · '+target.meshCount+' meshes · '+target.slotCount+' slots';
    const icon=document.createElement('span');
    icon.className='tree-icon';icon.textContent='◉';
    const label=document.createElement('span');
    label.className='tree-name';label.textContent=target.label;
    const tag=document.createElement('span');
    tag.className='tree-tag';
    tag.textContent=target.meshCount>1?'SHARED ×'+target.meshCount:'MAT';
    button.append(icon,label,tag);
    button.addEventListener('click',()=>{
      // One logical material row represents every binding inside this FBX asset.
      selectEditorNode(owner,owner.root,-1,material);
      pulseEditorSelection(owner.root,material);
    });
    row.append(spacer,button);
    editorTreeList.appendChild(row);
    visibleCount++;
  }

  function appendAssetMaterials(owner,depth){
    const targets=collectEditorMaterials(owner);
    if(!targets.length)return;
    const folderKey=owner.id+'::asset-materials';
    if(!editorTreeInitialized.has(folderKey)){
      editorTreeInitialized.add(folderKey);
      editorTreeExpanded.add(folderKey);
    }
    const filtered=query
      ?targets.filter(target=>(target.material?.name||'Material').toLowerCase().includes(query))
      :targets;
    if(query&&!filtered.length)return;
    const expanded=query?true:editorTreeExpanded.has(folderKey);
    const row=document.createElement('div');
    row.className='editor-tree-row editor-tree-material-folder';
    const expander=document.createElement('button');
    expander.type='button';
    expander.className='editor-tree-expander';
    expander.textContent=expanded?'▾':'▸';
    expander.setAttribute('aria-label',expanded?'Свернуть материалы':'Развернуть материалы');
    expander.setAttribute('aria-expanded',String(expanded));
    expander.addEventListener('click',()=>{
      if(editorTreeExpanded.has(folderKey))editorTreeExpanded.delete(folderKey);
      else editorTreeExpanded.add(folderKey);
      renderEditorTree(assets,selectedKey);
    });
    const labelButton=document.createElement('button');
    labelButton.type='button';
    labelButton.className='editor-tree-item editor-tree-material-folder-label';
    labelButton.style.setProperty('--tree-depth',String(depth));
    labelButton.title='Уникальные материалы выбранного FBX · общие для всех mesh';
    const icon=document.createElement('span');
    icon.className='tree-icon';icon.textContent='◉';
    const label=document.createElement('span');
    label.className='tree-name';label.textContent='MATERIALS';
    const tag=document.createElement('span');
    tag.className='tree-tag';tag.textContent=targets.length+' UNIQUE';
    labelButton.append(icon,label,tag);
    labelButton.addEventListener('click',()=>{
      if(editorTreeExpanded.has(folderKey))editorTreeExpanded.delete(folderKey);
      else editorTreeExpanded.add(folderKey);
      renderEditorTree(assets,selectedKey);
    });
    row.append(expander,labelButton);
    editorTreeList.appendChild(row);
    visibleCount++;
    if(expanded)filtered.forEach(target=>appendMaterialRow(owner,target,depth+1));
  }

  function appendNode(owner,node,depth,isAssetRoot=false){
    if(query&&!editorNodeHasSearchMatch(owner,node,query))return;
    const key=editorNodeKey(owner,node);
    if(isAssetRoot&&!editorTreeInitialized.has(key)){
      editorTreeInitialized.add(key);editorTreeExpanded.add(key);
    }
    const children=node.children||[];
    const materials=isAssetRoot?collectEditorMaterials(owner):[];
    const hasChildren=children.length>0||materials.length>0;
    const expanded=query?true:editorTreeExpanded.has(key);
    const row=document.createElement('div');row.className='editor-tree-row';
    const expander=document.createElement('button');
    expander.type='button';
    expander.className='editor-tree-expander'+(hasChildren?'':' editor-tree-expander-empty');
    expander.textContent=hasChildren?(expanded?'▾':'▸'):'·';
    expander.disabled=!hasChildren;
    expander.setAttribute('aria-label',expanded?'Свернуть':'Развернуть');
    expander.setAttribute('aria-expanded',String(expanded));
    if(hasChildren)expander.addEventListener('click',()=>{
      if(editorTreeExpanded.has(key))editorTreeExpanded.delete(key);
      else editorTreeExpanded.add(key);
      renderEditorTree(assets,selectedKey);
    });
    const button=document.createElement('button');
    button.type='button';
    button.className='editor-tree-item'+(key===selectedKey?' selected':'');
    button.style.setProperty('--tree-depth',String(depth));
    button.title=editorNodeLabel(node)+' · '+node.type;
    const icon=document.createElement('span');
    icon.className='tree-icon';
    icon.textContent=node.isMesh?'▧':(node.type==='Group'||node.type==='Scene'?'▰':'◇');
    const label=document.createElement('span');
    label.className='tree-name';label.textContent=editorNodeLabel(node);
    const tag=document.createElement('span');
    tag.className='tree-tag';
    const nodeRole=node.userData?.gradeOptimizerMetadata?.role||'';
    tag.textContent=isAssetRoot?(owner.sourceType==='scene'?'SCENE':(/\.fbx$/i.test(owner.meta?.sourceFile||owner.sourcePath||'')?'FBX':'GLB')):(nodeRole?String(nodeRole).toUpperCase():(node.isMesh?'MESH':node.type.toUpperCase()));
    button.append(icon,label,tag);
    button.addEventListener('click',()=>{
      if(editorObjectSelect)editorObjectSelect.value=owner.id;
      pulseEditorSelection(node);
      selectEditorNode(owner,node);
    });
    row.append(expander,button);
    editorTreeList.appendChild(row);
    visibleCount++;
    if(!expanded)return;
    const childNodes=query?children.filter(child=>editorNodeHasSearchMatch(owner,child,query)):children;
    childNodes.forEach(child=>appendNode(owner,child,depth+1,false));
    if(isAssetRoot)appendAssetMaterials(owner,depth+1);
  }

  groups.forEach(group=>{
    const items=group.items.filter(asset=>!query||
      editorNodeHasSearchMatch(asset,asset.root,query)||asset.name.toLowerCase().includes(query));
    if(!items.length)return;
    const heading=document.createElement('div');
    heading.className='tree-group-title';
    heading.textContent=group.label+' · '+items.length;
    editorTreeList.appendChild(heading);
    items.forEach(asset=>appendNode(asset,asset.root,0,true));
  });
  if(!visibleCount){
    const empty=document.createElement('div');
    empty.className='tree-empty';
    empty.textContent=query?'Ничего не найдено':'Рельеф загружается…';
    editorTreeList.appendChild(empty);
  }
}
function expandEditorTree(expand){
  const assets=getAllEditorAssets();
  if(!expand)editorTreeExpanded.clear();
  else assets.forEach(asset=>asset.root.traverse(node=>editorTreeExpanded.add(editorNodeKey(asset,node))));
  renderEditorTree(assets);
}


function refreshEditorAssetList(selectId=null){
  const assets=getAllEditorAssets();
  const assetCount=document.getElementById('editorAssetCount');
  if(assetCount)assetCount.textContent=assets.length+' ROOTS';
  const previousId=selectId||editorSelectedAsset?.id||'';
  const previousNode=editorSelectedNode;
  editorObjectSelect.innerHTML='';
  if(!assets.length){
    const option=document.createElement('option');option.value='';option.textContent='Сцена ещё загружается…';
    editorObjectSelect.appendChild(option);
    editorSelectedAsset=null;editorSelectedNode=null;editorSelectedMaterialKey='';
    renderEditorTree([], '');
    const nameLabel=document.getElementById('editorSelectedName');
    if(nameLabel)nameLabel.textContent='Нет выбранного объекта';
    clearEditorSelectionHelper();refreshEditorMaterialList();refreshEditorMaterialLibrary();return;
  }
  assets.forEach(asset=>{
    const option=document.createElement('option');option.value=asset.id;option.textContent=asset.name;
    editorObjectSelect.appendChild(option);
  });
  const chosen=assets.find(asset=>asset.id===previousId)||assets[0];
  const nodeToKeep=chosen.id===editorSelectedAsset?.id&&previousNode&&editorNodeIsInside(chosen.root,previousNode)?previousNode:chosen.root;
  editorObjectSelect.value=chosen.id;
  selectEditorNode(chosen,nodeToKeep);
  refreshEditorMaterialLibrary();
}


function collectEditorMaterials(asset,root=asset?.root){
  const byMaterial=new Map();
  if(!asset||!root)return [];
  root.traverse(object=>{
    if(!object.isMesh||!object.material)return;
    const materials=Array.isArray(object.material)?object.material:[object.material];
    materials.forEach((material,index)=>{
      if(!material)return;
      const id=material.uuid||material;
      let target=byMaterial.get(id);
      if(!target){
        target={owner:asset,mesh:object,material,index,bindings:[],meshes:new Set()};
        byMaterial.set(id,target);
      }
      target.bindings.push({owner:asset,mesh:object,material,index});
      target.meshes.add(object);
    });
  });
  return [...byMaterial.values()].map(target=>{
    const materialName=target.material.name||'Material';
    const meshCount=target.meshes.size;
    const slotCount=target.bindings.length;
    target.meshCount=meshCount;
    target.slotCount=slotCount;
    target.label=materialName+(meshCount>1?' · '+meshCount+' meshes':(slotCount>1?' · '+slotCount+' slots':''));
    return target;
  });
}
function refreshEditorMaterialList(preferredIndex=0,preferredMaterial=null){
  // Stage1 has exactly two authored surface classes. Enforce shared references
  // at the inspector boundary too, including after legacy scene.json restores.
  if(editorSelectedAsset?.root){
    const stageOneIdentity=[
      editorSelectedAsset.name,editorSelectedAsset.root.name,
      editorSelectedAsset.meta?.sourceFile,editorSelectedAsset.sourcePath
    ].filter(Boolean).join(' ');
    if(isMayaStageOneFbx(editorSelectedAsset.root,stageOneIdentity)){
      const stageOneMerge=shareStageOneMaterialsByKind(editorSelectedAsset.root);
      if(stageOneMerge.mergedSlots){
        console.info('[Grade Optimizer] Stage1 inspector re-shared semantic material slots:',{
          assetId:editorSelectedAsset.id,...stageOneMerge
        });
      }
    }
  }
  // The Materials inspector is asset-wide: selecting a mesh must not create a per-mesh material list.
  editorMaterialTargets=collectEditorMaterials(editorSelectedAsset,editorSelectedAsset?.root);
  const materialCount=document.getElementById('editorMaterialCount');
  if(materialCount)materialCount.textContent=editorMaterialTargets.length+' MATERIALS';
  editorMaterialSelect.innerHTML='';
  if(!editorMaterialTargets.length){
    const option=document.createElement('option');
    option.value='';option.textContent='Нет PBR-материалов';
    editorMaterialSelect.appendChild(option);
    setMaterialControlsEnabled(false);
    updateEditorMaterialLinkStatus();
    updateEditorMaterialLibraryControls();
    return;
  }
  editorMaterialTargets.forEach((target,index)=>{
    const option=document.createElement('option');
    option.value=String(index);option.textContent=target.label;
    editorMaterialSelect.appendChild(option);
  });
  let safeIndex=Math.max(0,Math.min(preferredIndex,editorMaterialTargets.length-1));
  if(preferredMaterial){
    const exactIndex=editorMaterialTargets.findIndex(target=>target.material===preferredMaterial);
    const matchingIndex=exactIndex>=0?exactIndex:editorMaterialTargets.findIndex(target=>editorMaterialsEquivalent(target.material,preferredMaterial));
    if(matchingIndex>=0)safeIndex=matchingIndex;
  }
  editorMaterialSelect.value=String(safeIndex);
  loadEditorMaterial(safeIndex);
  updateEditorMaterialLinkStatus();
  updateEditorMaterialLibraryControls();
}
function updateEditorEmissiveControls(materialAvailable=true){
  const toggle=document.getElementById('editorEmissiveEnabled');
  if(toggle)toggle.disabled=!materialAvailable;
  const emissionEnabled=materialAvailable&&!!toggle?.checked;
  ['editorEmissiveColor','editorEmissive'].forEach(id=>{
    const control=document.getElementById(id);
    if(control)control.disabled=!emissionEnabled;
  });
}
function setMaterialControlsEnabled(enabled){
  const ids=['editorBaseColor','editorEmissiveColor','editorRoughness','editorMetalness','editorNormalScale',
    'editorAo','editorEmissive','editorEmissiveEnabled','editorTiling','editorOpacity','editorDoubleSide','editorWireframe',
    'editorPresetSelect','applyEditorPreset','editorTextureType','importEditorTexture','clearEditorTexture','exportSelectedGlb'];
  ids.forEach(id=>{const el=document.getElementById(id);if(el)el.disabled=!enabled;});
  updateEditorEmissiveControls(enabled);
  document.querySelectorAll('[data-texture-import]').forEach(button=>{button.disabled=!enabled;});
  if(!enabled)document.querySelectorAll('[data-texture-remove]').forEach(button=>{button.disabled=true;});
}
function colorHex(color,fallback){
  return color&&color.isColor?'#'+color.getHexString():fallback;
}
function loadEditorMaterial(targetIndex){
  const target=editorMaterialTargets[Number(targetIndex)];
  if(!target){setMaterialControlsEnabled(false);return;}
  const material=target.material;
  setMaterialControlsEnabled(true);
  const set=(id,value)=>{const el=document.getElementById(id);if(el)el.value=String(value);};
  set('editorBaseColor',colorHex(material.color,'#ffffff'));
  set('editorEmissiveColor',colorHex(material.emissive,'#000000'));
  set('editorRoughness',material.roughness??0.85);
  set('editorMetalness',material.metalness??0);
  set('editorNormalScale',material.normalScale?.x??1);
  set('editorAo',material.aoMapIntensity??1);
  const savedEmissiveStrength=material.userData?.gradeOptimizerEmissiveStrength;
  const emissiveStrength=Number.isFinite(savedEmissiveStrength)
    ? savedEmissiveStrength
    : ((material.emissiveIntensity??0)>0?(material.emissiveIntensity??0):1);
  set('editorEmissive',emissiveStrength);
  const savedEmissiveEnabled=material.userData?.gradeOptimizerEmissiveEnabled;
  document.getElementById('editorEmissiveEnabled').checked=typeof savedEmissiveEnabled==='boolean'
    ? savedEmissiveEnabled
    : (material.emissiveIntensity??0)>0.0001;
  updateEditorEmissiveControls(true);
  const maps=[material.map,material.normalMap,material.roughnessMap,material.metalnessMap,material.aoMap,material.emissiveMap,material.bumpMap,material.displacementMap].filter(Boolean);
  set('editorTiling',maps[0]?.repeat?.x??1);
  set('editorOpacity',material.opacity??1);
  document.getElementById('editorDoubleSide').checked=material.side===THREE.DoubleSide;
  document.getElementById('editorWireframe').checked=!!material.wireframe;
  updateEditorMaterialReadouts();
  refreshEditorTexturePreviews(material);
  updateMaterialLibraryWindowControls();
}
function updateEditorMaterialReadouts(){
  const pairs=[
    ['editorRoughness','editorRoughnessValue',2],
    ['editorMetalness','editorMetalnessValue',2],
    ['editorNormalScale','editorNormalScaleValue',2],
    ['editorAo','editorAoValue',2],
    ['editorEmissive','editorEmissiveValue',2],
    ['editorTiling','editorTilingValue',2],
    ['editorOpacity','editorOpacityValue',2]
  ];
  pairs.forEach(([input,output,precision])=>{
    document.getElementById(output).textContent=Number(document.getElementById(input).value).toFixed(precision);
  });
}
function selectedEditorMaterial(){
  const index=Number(editorMaterialSelect.value);
  return editorMaterialTargets[index]||null;
}
function applyEditorMaterial(){
  const target=selectedEditorMaterial();
  if(!target)return;
  const material=target.material;
  const numeric=id=>Number(document.getElementById(id).value);
  if(material.color)material.color.set(document.getElementById('editorBaseColor').value);
  if(material.emissive)material.emissive.set(document.getElementById('editorEmissiveColor').value);
  if('roughness' in material)material.roughness=numeric('editorRoughness');
  if('metalness' in material)material.metalness=numeric('editorMetalness');
  if(material.normalScale)material.normalScale.set(numeric('editorNormalScale'),numeric('editorNormalScale'));
  if('aoMapIntensity' in material)material.aoMapIntensity=numeric('editorAo');
  const emissiveEnabled=document.getElementById('editorEmissiveEnabled').checked;
  const emissiveStrength=Math.max(0,numeric('editorEmissive'));
  material.userData={...(material.userData||{}),
    gradeOptimizerEmissiveEnabled:emissiveEnabled,
    gradeOptimizerEmissiveStrength:emissiveStrength
  };
  if('emissiveIntensity' in material)material.emissiveIntensity=emissiveEnabled?emissiveStrength:0;
  updateEditorEmissiveControls(true);
  const tile=numeric('editorTiling');
  const maps=[material.map,material.normalMap,material.roughnessMap,material.metalnessMap,material.aoMap,material.emissiveMap,material.bumpMap,material.displacementMap].filter(Boolean);
  maps.forEach(map=>{
    map.wrapS=THREE.RepeatWrapping;map.wrapT=THREE.RepeatWrapping;
    map.repeat.set(tile,tile);map.needsUpdate=true;
  });
  material.opacity=numeric('editorOpacity');
  material.transparent=material.opacity<0.999;
  material.depthWrite=material.opacity>=0.999;
  material.side=document.getElementById('editorDoubleSide').checked?THREE.DoubleSide:THREE.FrontSide;
  material.wireframe=document.getElementById('editorWireframe').checked;
  material.needsUpdate=true;
  renderMaterialLibraryWindow();
  markEditorMaterialOwnersDirty(material);
  markClientProjectDirty('параметры и назначения материалов');
  updateEditorMaterialReadouts();
}
function editorObjectPath(owner,node){
  const names=[];let current=node;
  while(current){names.unshift(editorNodeLabel(current));if(current===owner.root)break;current=current.parent;}
  return names.join(' / ');
}
function populateEditorAssetControls(asset,node=asset?.root){
  const root=node;if(!root||!asset)return;
  const isRoot=root===asset.root,meta=asset.meta||{};
  document.getElementById('editorPosX').value=root.position.x.toFixed(3);
  document.getElementById('editorPosY').value=root.position.y.toFixed(3);
  document.getElementById('editorPosZ').value=root.position.z.toFixed(3);
  document.getElementById('editorRotX').value=THREE.MathUtils.radToDeg(root.rotation.x).toFixed(1);
  document.getElementById('editorRotY').value=THREE.MathUtils.radToDeg(root.rotation.y).toFixed(1);
  document.getElementById('editorRotZ').value=THREE.MathUtils.radToDeg(root.rotation.z).toFixed(1);
  document.getElementById('editorScaleX').value=root.scale.x.toFixed(3);
  document.getElementById('editorScaleY').value=root.scale.y.toFixed(3);
  document.getElementById('editorScaleZ').value=root.scale.z.toFixed(3);
  document.getElementById('editorCategory').value=meta.category||'model';
  document.getElementById('editorPhase').value=meta.phase||'always';
  document.getElementById('editorVisible').checked=root.visible;
  document.getElementById('editorCollision').checked=!!meta.collision;
  document.getElementById('editorForestBlocker').checked=!!meta.forestBlocker;
  const nodeMetadata=root.userData?.gradeOptimizerMetadata||{};
  document.getElementById('editorNodeRole').value=String(nodeMetadata.role||'');
  document.getElementById('editorNodeTags').value=Array.isArray(nodeMetadata.tags)?nodeMetadata.tags.join(', '):String(nodeMetadata.tags||'');
  document.getElementById('editorNodeCollision').checked=!!nodeMetadata.collision;
  document.getElementById('editorNodeForestBlocker').checked=!!nodeMetadata.forestBlocker;
  ['editorCategory','editorPhase','editorCollision','editorForestBlocker','activateSelectedTerrain'].forEach(id=>{
    const control=document.getElementById(id);if(control)control.disabled=!isRoot||asset.sourceType==='scene';
  });
  ['editorNodeRole','editorNodeTags','editorNodeCollision','editorNodeForestBlocker'].forEach(id=>{
    const control=document.getElementById(id);if(control)control.disabled=false;
  });
  const selectedName=document.getElementById('editorSelectedName');
  if(selectedName)selectedName.textContent=asset.name+(isRoot?'':' / '+editorObjectPath(asset,root));
  const removeButton=document.getElementById('removeImportedAsset');
  removeButton.disabled=asset.sourceType==='scene';
  removeButton.textContent=asset.sourceType==='scene'
    ?'УДАЛЕНИЕ НЕДОСТУПНО'
    :(isRoot?'УДАЛИТЬ ВЫБРАННУЮ МОДЕЛЬ':'УДАЛИТЬ ВЫБРАННЫЙ КОМПОНЕНТ');
  removeButton.title=asset.sourceType==='scene'
    ?'Встроенные компоненты нельзя удалять без изменения исходной модели. Используй Visibility, чтобы скрыть компонент.'
    :'Удалить выбранную модель или компонент.';
  const terrainButton=document.getElementById('activateSelectedTerrain');
  terrainButton.disabled=asset.sourceType==='scene'||!isRoot||asset.id===state.activeTerrainAssetId;
  terrainButton.textContent=asset.id===state.activeTerrainAssetId?'АКТИВЕН КАК РЕЛЬЕФ':'СДЕЛАТЬ ОСНОВНЫМ РЕЛЬЕФОМ';
  document.getElementById('focusSelectedAsset').disabled=false;
}
function selectEditorNode(owner,node,materialIndex=-1,preferredMaterial=null){
  if(!owner||!node)return;
  editorSelectedAsset=owner;editorSelectedNode=node;
  editorSelectedMaterialKey=materialIndex>=0?editorMaterialKey(owner,node,materialIndex):'';
  let ancestor=node.parent;
  while(ancestor){editorTreeExpanded.add(editorNodeKey(owner,ancestor));if(ancestor===owner.root)break;ancestor=ancestor.parent;}
  populateEditorAssetControls(owner,node);
  refreshEditorMaterialList(Math.max(0,materialIndex),preferredMaterial);
  if(preferredMaterial){
    const selectedTarget=editorMaterialTargets[Number(editorMaterialSelect.value)];
    if(selectedTarget)editorSelectedMaterialKey=editorMaterialKey(owner,selectedTarget.mesh,selectedTarget.index);
  }
  updateEditorSelectionHelper({root:node});
  renderEditorTree(getAllEditorAssets(),editorSelectionKey());
  if(appRoot.classList.contains('editor-open')){
    const label=owner.name+(node===owner.root?'':' / '+editorObjectPath(owner,node));
    setEditorStatus((owner.sourceType==='scene'?'Выбран компонент основной сцены: ':'Выбран компонент модели: ')+label+'. Material slots доступны ниже.');
  }
}
function selectEditorAsset(id){
  const owner=getAllEditorAssets().find(asset=>asset.id===id)||null;
  if(!owner){editorSelectedAsset=null;editorSelectedNode=null;editorSelectedMaterialKey='';clearEditorSelectionHelper();refreshEditorMaterialList();return;}
  selectEditorNode(owner,owner.root);
}
function saveSelectedNodeMetadata(){
  const owner=editorSelectedAsset,node=editorSelectedNode;
  if(!owner||!node)return;
  const role=String(document.getElementById('editorNodeRole').value||'').trim();
  const tags=String(document.getElementById('editorNodeTags').value||'')
    .split(',').map(tag=>tag.trim()).filter(Boolean).slice(0,32);
  const metadata={
    role,tags,
    collision:document.getElementById('editorNodeCollision').checked,
    forestBlocker:document.getElementById('editorNodeForestBlocker').checked
  };
  if(!role&&!tags.length&&!metadata.collision&&!metadata.forestBlocker){
    if(node.userData)delete node.userData.gradeOptimizerMetadata;
  }else{
    node.userData=node.userData||{};
    node.userData.gradeOptimizerMetadata=metadata;
  }
  if(owner.sourceType==='imported'){
    owner.meta.modelDirty=true;
    persistImportedEditorAsset(owner).catch(error=>console.warn('Не удалось сохранить метаданные узла:',error));
  }
  renderEditorTree(getAllEditorAssets(),editorSelectionKey());
  if(currentClientSlug){
    markClientProjectDirty('метки и флаги узла');
    setEditorStatus('Настройки узла изменены: '+editorObjectPath(owner,node)+'. Изменения будут сохранены автоматически.');
  }else{
    setEditorStatus('Метаданные изменены для узла: '+editorObjectPath(owner,node)+'.');
  }
}


function applyEditorTransform(){
  const asset=editorSelectedAsset,root=editorSelectedNode;
  if(!root)return;
  const number=(id,fallback=0)=>{const value=Number(document.getElementById(id).value);return Number.isFinite(value)?value:fallback;};
  root.position.set(number('editorPosX'),number('editorPosY'),number('editorPosZ'));
  root.rotation.set(
    THREE.MathUtils.degToRad(number('editorRotX')),
    THREE.MathUtils.degToRad(number('editorRotY')),
    THREE.MathUtils.degToRad(number('editorRotZ'))
  );
  root.scale.set(
    Math.max(0.001,number('editorScaleX',1)),
    Math.max(0.001,number('editorScaleY',1)),
    Math.max(0.001,number('editorScaleZ',1))
  );
  if(asset&&root===asset.root)syncActiveTerrainTransform(asset,false);
  if(asset&&asset.sourceType==='imported')asset.meta.modelDirty=true;
  markClientProjectDirty('трансформации и масштаб объектов');
}
async function importGlbFiles(files){
  const valid=Array.from(files||[]);
  if(!valid.length)return;
  const categoryInput=document.getElementById('importAssetCategory');
  const category=categoryInput?.value||'model';
  for(const file of valid){
    const extension=file.name.split('.').pop().toLowerCase();
    if(!['glb','fbx'].includes(extension)){
      setEditorStatus('Поддерживаются бинарные GLB и FBX. Для FBX включи Embed Media при экспорте из Maya.',true);
      continue;
    }
    setEditorStatus('Импорт модели: '+file.name+' …');
    try{
      const buffer=await file.arrayBuffer();
      const gltf=await parseSceneModel(buffer,file.name);
      const root=gltf.scene||gltf.scenes?.[0];
      if(!root)throw new Error('В GLB не найдена сцена.');
      captureEditorNodeVisibilityDefaults(root);
      const meshCount=configureImportedShadowMeshes(root,{stageOne:isMayaStageOneFbx(root,file.name)}).meshCount;
      if(!meshCount)throw new Error('GLB не содержит полигональной геометрии.');
      const baseId=slugAssetName(file.name);
      const id=baseId+'_'+Date.now().toString(36)+'_'+(state.importedAssets.length+1);
      root.name=file.name.replace(/\.(glb|fbx)$/i,'');
      root.userData.resortAssetId=id;
      const meta={
        id,name:root.name,category,phase:'stage_1',visible:true,
        collision:category==='terrain',
        forestBlocker:['terrain','slope','infrastructure','building','lift'].includes(category),
        activeTerrain:false,modelDirty:true,sourceFile:file.name
      };
      root.userData.resortAsset={...meta};
      const asset={
        id,name:root.name,root,meta,sourceType:'imported',sourceBuffer:buffer.slice(0),
        sourcePath:currentClientSlug?'models/'+id+'.'+extension:null
      };
      scene.add(root);
      root.updateMatrixWorld(true);
      if(category==='slope'&&isMayaStageOneFbx(root,file.name)){
        applySnowCorduroyToStageOneAsset(root);
      }
      state.importedAssets.push(asset);
      syncStageOneShadowCasterOverrides();
      markClientProjectDirty('импорт новой модели');
      if(category==='slope'){applyImportedSlopeDepthBias(root,-1,-1);forestPlacementCache=null;buildTestForest();}
      if(category==='terrain')activateImportedTerrain(asset,{rebuildForest:true,refreshList:false,persist:!currentClientSlug});
      refreshEditorAssetList(id);
      focusSceneObject(root);
      let persistenceNote='Черновик проекта. Автосохранение в этом браузере включено.';
      if(!currentClientSlug){
        try{await saveSceneAssetLocally(asset);persistenceNote='Сохранено в этом браузере.';}
        catch(storageError){console.warn('Модель загружена, но локальное сохранение не удалось:',storageError);persistenceNote='Не удалось сохранить после перезагрузки.';}
      }else{
        scheduleProjectBrowserAutosave();
      }
      setEditorStatus(
        'Импортировано: '+file.name+' · '+meshCount+' mesh · '+editorMaterialTargets.length+
        ' unique material(s) across the FBX. '+persistenceNote
      );
    }catch(error){
      console.error(error);
      setEditorStatus('Не удалось импортировать '+file.name+': '+(error?.message||String(error)),true);
    }
  }
  glbFileInput.value='';
}

function normalizeClientId(value){
  const slug=String(value||'').trim().toLowerCase();
  return /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$/.test(slug)?slug:'';
}
function setClientWorkspaceStatus(message,isError=false){
  const el=document.getElementById('clientWorkspaceStatus');
  if(el){el.textContent=message;el.classList.toggle('error',isError);}
}
function scheduleProjectBrowserAutosave(){
  if(!currentClientSlug||!clientWorkspaceReady)return;
  projectAutosavePending=true;
  if(projectAutosaveTimer)clearTimeout(projectAutosaveTimer);
  projectAutosaveTimer=setTimeout(()=>{
    projectAutosaveTimer=null;
    autosaveProjectToBrowser().catch(error=>{
      console.error('Browser project autosave failed:',error);
      setClientWorkspaceStatus('Ошибка автосохранения в браузер: '+(error?.message||String(error))+'. Проверь подключение локальной папки и дождись статуса автосохранения.',true);
    });
  },1200);
}
function markClientProjectDirty(reason='изменения Scene Editor'){
  if(!currentClientSlug||!clientWorkspaceReady)return;
  clientProjectDirty=true;
  projectChangeRevision++;
  setClientWorkspaceStatus('Изменения проекта '+currentClientSlug+'. Автосохранение в этом браузере…');
  scheduleProjectBrowserAutosave();
}
window.addEventListener('beforeunload',event=>{
  if(clientWorkspaceReady&&(projectAutosavePending||projectAutosaveTimer||projectAutosavePromise)){
    event.preventDefault();
    event.returnValue='';
  }
});
function clearImportedClientAssets(){
  skiLiftSystem.clear();
  state.skiLiftsData=null;
  if(state.activeTerrainAssetId)resetImportedTerrain({rebuildForest:false,persist:false});
  state.importedAssets.forEach(asset=>{scene.remove(asset.root);disposeObjectTree(asset.root);});
  state.importedAssets=[];
  state.activeTerrainAssetId=null;
  state.terrain=state.baseTerrain;
  state.terrainMats=state.baseTerrainMats.slice();
  if(state.baseTerrain)state.baseTerrain.visible=true;
  droneController.setTerrain(state.terrain);
  clearTestForest();
}
async function loadMoundAnalysisAssets(revision,onReady){
  const definitions=(state.moundAnalysisAssets||[]).filter(item=>
    /^analysis_h_variant_\d+$/i.test(String(item?.id||''))&&
    typeof item.file==='string'&&/^models\/[A-Za-z0-9_.-]+\.(?:glb|fbx)$/i.test(item.file)
  );
  if(!definitions.length)throw new Error('В scene.json не найдено ни одной модели для сравнения вариантов 1 и 2.');
  const results=await Promise.allSettled(definitions.map(async item=>{
      if(state.importedAssets.some(asset=>asset.id===item.id))return onReady(item.id);
      if(!state.moundAnalysisMode||revision!==state.moundAnalysisTransitionId)return false;
      let buffer=null,sourcePath=item.file;
      const stored=state.moundAnalysisAssetBuffers.get(item.id);
      if(stored?.buffer){
        buffer=stored.buffer.slice(0);
        sourcePath=stored.sourcePath||item.file;
      }else{
        for(let attempt=0;attempt<2;attempt++){
          if(!state.moundAnalysisMode||revision!==state.moundAnalysisTransitionId)return false;
          try{
            const response=await fetch('./clients/'+currentClientSlug+'/'+item.file+'?t='+Date.now(),{cache:'no-store',signal:AbortSignal.timeout(20000)});
            if(!response.ok)throw new Error(item.name+' (HTTP '+response.status+')');
            buffer=await response.arrayBuffer();
            break;
          }catch(error){
            if(attempt===1)throw error;
          }
        }
      }
      const parsed=await parseSceneModel(buffer,sourcePath,'./clients/'+currentClientSlug+'/models/');
      const root=parsed?.scene||parsed?.scenes?.[0];
      if(!root)throw new Error('Модель '+item.name+' не содержит 3D-сцену.');
      if(!state.moundAnalysisMode||revision!==state.moundAnalysisTransitionId){
        disposeObjectTree(root);
        return false;
      }
      if(/\.fbx$/i.test(sourcePath)){
        restoreCadBridgeWorkingCoordinates(root,item.mayaExport,item.name||item.id);
        const colors=item.mayaExport?.materialColors||{};
        const proxies=new Map((item.mayaExport?.fbxMaterialConversions||[]).map(m=>[m.exportMaterial,m.sourceMaterial]));
        // Maya's alternating shelf and bank faces otherwise issue thousands of draws.
        root.traverse(mesh=>{
          if(!mesh.isMesh)return;
          for(const material of [mesh.material].flat()){
            const name=material?.name;
            const rgb=colors[proxies.get(name)||name];
            if(!material?.map&&Array.isArray(rgb)&&rgb.length===3&&rgb.every(Number.isFinite)){
              material.color?.setRGB(...rgb);
            }
          }
          if(mesh.geometry?.groups?.length>1)compactStageOneMaterialGroups(THREE,mesh);
        });
      }
      captureEditorNodeVisibilityDefaults(root);
      root.name=item.name||root.name||item.id;
      applyClientAssetTransform(root,item.transform||{});
      applyEditorNodeVisibility(root,item.nodeVisibility||[]);
      applyEditorNodeMetadata(root,item.nodeMetadata||[]);
      const meta={
        id:item.id,name:root.name,category:item.category||'slope',phase:'analysis',
        visible:true,collision:!!item.collision,forestBlocker:!!item.forestBlocker,
        activeTerrain:false,templateOnly:false,modelDirty:false,sourceFile:sourcePath,
        mayaExport:item.mayaExport||null
      };
      let meshCount=0,vertexCount=0,visibleMeshCount=0;
      root.traverse(object=>{
        if(!object.isMesh||!object.geometry?.attributes?.position)return;
        const count=object.geometry.attributes.position.count||0;
        if(count<3)return;
        meshCount++;vertexCount+=count;
        let node=object,visible=true;
        while(node&&node!==root){if(node.visible===false)visible=false;node=node.parent;}
        if(visible)visibleMeshCount++;
      });
      root.updateWorldMatrix(true,true);
      const bounds=new THREE.Box3().setFromObject(root);
      if(!meshCount||!vertexCount||bounds.isEmpty()){
        disposeObjectTree(root);
        throw new Error('Модель '+item.name+' не содержит пригодной геометрии.');
      }
      if(!visibleMeshCount){
        disposeObjectTree(root);
        throw new Error('Все mesh '+item.name+' скрыты флагами видимости Maya.');
      }
      root.userData.resortAssetId=item.id;
      root.userData.resortAsset={...meta};
      root.visible=false;
      configureImportedShadowMeshes(root,{stageOne:false});
      scene.add(root);
      root.updateMatrixWorld(true);
      const asset={id:item.id,name:root.name,root,meta,sourceType:'imported',sourceBuffer:buffer.slice(0),sourcePath};
      state.importedAssets.push(asset);
      if(meta.category==='slope')applyImportedSlopeDepthBias(root,-1,-1);
      syncStageOneShadowCasterOverrides();
      console.info('[Grade Optimizer] Analysis-only model loaded on demand:',{
        id:item.id,sourcePath,meshCount,vertexCount,visibleMeshCount,
        bounds:bounds.getSize(new THREE.Vector3()).toArray()
      });
      await onReady(item.id);
  }));
  if(revision!==state.moundAnalysisTransitionId)return false;
  const failures=results.filter(result=>result.status==='rejected');
  if(failures.length===definitions.length)throw failures[0].reason;
  for(const failure of failures)console.warn('[Analysis] Model unavailable',failure.reason);
  return true;
}

function unloadMoundAnalysisAssets(){
  const ids=new Set((state.moundAnalysisAssets||[]).map(item=>String(item.id)));
  const keep=[];
  for(const asset of state.importedAssets){
    if(!ids.has(String(asset.id||''))){keep.push(asset);continue;}
    scene.remove(asset.root);
    disposeObjectTree(asset.root);
  }
  state.importedAssets=keep;
  syncStageOneShadowCasterOverrides();
}

async function setMoundAnalysisMode(enabled,onReady){
  if(!enabled){
    ++state.moundAnalysisTransitionId;
    state.moundAnalysisMode=false;
    resetMoundAnalysisOverrides();
    unloadMoundAnalysisAssets();
    applySlopeAnalysisLayerVisibility();
    syncGlobalSceneLayerVisibility();
    moundAnalysisTab.refresh();
    updateModeSwitcher();
    return true;
  }
  if(state.moundAnalysisMode&&state.moundAnalysisAssets.every(item=>
    state.importedAssets.some(asset=>asset.id===item.id)
  ))return true;
  const revision=++state.moundAnalysisTransitionId;
  state.moundAnalysisMode=true;
  syncGlobalSceneLayerVisibility();
  applySlopeAnalysisLayerVisibility();
  try{
    const loaded=await loadMoundAnalysisAssets(revision,onReady);
    if(!loaded||!state.moundAnalysisMode||revision!==state.moundAnalysisTransitionId)return false;
    applySlopeAnalysisLayerVisibility();
    syncGlobalSceneLayerVisibility();
    moundAnalysisTab.refresh();
    updateModeSwitcher();
    return true;
  }catch(error){
    if(revision!==state.moundAnalysisTransitionId)return false;
    state.moundAnalysisMode=false;
    ++state.moundAnalysisTransitionId;
    resetMoundAnalysisOverrides();
    unloadMoundAnalysisAssets();
    applySlopeAnalysisLayerVisibility();
    syncGlobalSceneLayerVisibility();
    moundAnalysisTab.refresh();
    updateModeSwitcher();
    throw error;
  }
}

function applyClientAssetTransform(root,transform){
  if(Array.isArray(transform?.position)&&transform.position.length===3)root.position.fromArray(transform.position);
  if(Array.isArray(transform?.rotation)&&transform.rotation.length===3)root.rotation.set(transform.rotation[0],transform.rotation[1],transform.rotation[2]);
  if(Array.isArray(transform?.scale)&&transform.scale.length===3)root.scale.fromArray(transform.scale);
}
function captureEditorNodeVisibilityDefaults(root){
  root?.traverse(node=>{
    if(!editorOriginalVisibility.has(node))editorOriginalVisibility.set(node,!!node.visible);
  });
}
function collectEditorNodeVisibility(root){
  const states=[];
  if(!root)return states;
  captureEditorNodeVisibilityDefaults(root);
  function visit(node,path){
    const defaultVisible=editorOriginalVisibility.has(node)?editorOriginalVisibility.get(node):true;
    if(node.visible!==defaultVisible){
      states.push({path:path.slice(),name:node.name||'',visible:!!node.visible});
    }
    (node.children||[]).forEach((child,index)=>visit(child,path.concat(index)));
  }
  (root.children||[]).forEach((child,index)=>visit(child,[index]));
  return states;
}
function applyEditorNodeVisibility(root,states){
  if(!root)return;
  captureEditorNodeVisibilityDefaults(root);
  root.traverse(node=>{
    if(node===root)return;
    node.visible=editorOriginalVisibility.get(node)!==false;
  });
  (states||[]).forEach(state=>{
    if(!Array.isArray(state.path)||!state.path.length||typeof state.visible!=='boolean')return;
    let node=root;
    for(const index of state.path){
      if(!node?.children||!node.children[index]){node=null;break;}
      node=node.children[index];
    }
    if(node)node.visible=state.visible;
  });
}
function collectEditorNodeMetadata(root){
  const records=[];
  function visit(node,path){
    const metadata=node.userData?.gradeOptimizerMetadata||{};
    const role=String(metadata.role||'').trim();
    const tags=Array.isArray(metadata.tags)
      ?metadata.tags.map(tag=>String(tag).trim()).filter(Boolean)
      :String(metadata.tags||'').split(',').map(tag=>tag.trim()).filter(Boolean);
    const collision=!!metadata.collision;
    const forestBlocker=!!metadata.forestBlocker;
    if(role||tags.length||collision||forestBlocker){
      records.push({
        path:path.slice(),name:node.name||'',type:node.type||'Object3D',
        role,tags,collision,forestBlocker
      });
    }
    (node.children||[]).forEach((child,index)=>visit(child,path.concat(index)));
  }
  if(root)visit(root,[]);
  return records;
}
function findEditorNodeByNamePath(root,namePath){
  if(!root||!Array.isArray(namePath)||!namePath.length)return null;
  const names=namePath.map(name=>String(name));
  if(root.name===names[0])names.shift();
  let candidates=[root];
  for(const name of names){
    candidates=candidates.flatMap(parent=>(parent.children||[]).filter(child=>child.name===name));
    if(!candidates.length)return null;
  }
  return candidates.length===1?candidates[0]:null;
}
function applyEditorNodeMetadata(root,records){
  (records||[]).forEach(record=>{
    let node=null;
    if(Array.isArray(record.path)){
      node=root;
      for(const index of record.path){
        if(!node?.children||!node.children[index]){node=null;break;}
        node=node.children[index];
      }
    }else if(Array.isArray(record.namePath)){
      node=findEditorNodeByNamePath(root,record.namePath);
    }
    if(!node)return;
    node.userData=node.userData||{};
    node.userData.gradeOptimizerMetadata={
      role:String(record.role||''),
      tags:Array.isArray(record.tags)?record.tags.map(tag=>String(tag).trim()).filter(Boolean):[],
      collision:!!record.collision,
      forestBlocker:!!record.forestBlocker
    };
  });
}
function disposeEditorComponent(root){
  const liveMaterials=new Set(),liveTextures=new Set(),liveGeometries=new Set();
  const collectLive=sceneRoot=>sceneRoot?.traverse(object=>{
    if(object.geometry)liveGeometries.add(object.geometry);
    const list=Array.isArray(object.material)?object.material:(object.material?[object.material]:[]);
    list.forEach(material=>{
      if(!material)return;
      liveMaterials.add(material);
      Object.values(material).forEach(value=>{if(value?.isTexture)liveTextures.add(value);});
    });
  });
  collectLive(state.root);
  state.importedAssets.forEach(asset=>collectLive(asset.root));
  const removedMaterials=new Set(),removedTextures=new Set(),removedGeometries=new Set();
  root?.traverse(object=>{
    if(object.geometry&&!liveGeometries.has(object.geometry))removedGeometries.add(object.geometry);
    const list=Array.isArray(object.material)?object.material:(object.material?[object.material]:[]);
    list.forEach(material=>{
      if(!material||liveMaterials.has(material)||removedMaterials.has(material))return;
      removedMaterials.add(material);
      Object.values(material).forEach(value=>{if(value?.isTexture&&!liveTextures.has(value))removedTextures.add(value);});
    });
  });
  removedTextures.forEach(texture=>texture.dispose());
  removedMaterials.forEach(material=>material.dispose());
  removedGeometries.forEach(geometry=>geometry.dispose());
}
const PROJECT_BACKUP_KEY_PREFIX='project-backup:';
const PROJECT_BACKUP_MODEL_PREFIX='project-backup-model:';
function projectBackupKey(slug){return PROJECT_BACKUP_KEY_PREFIX+slug;}
function projectBackupModelKey(slug,id){return PROJECT_BACKUP_MODEL_PREFIX+slug+':'+id;}
async function readProjectBrowserBackup(slug){
  const db=await openLocalAssetDatabase();
  try{
    return await new Promise((resolve,reject)=>{
      const tx=db.transaction('models','readonly');
      const store=tx.objectStore('models');
      const request=store.get(projectBackupKey(slug));
      let backup=null;
      request.onsuccess=()=>{
        const record=request.result;
        if(!record?.manifest)return;
        backup={...record,assetBuffers:new Map(),complete:true};
        const assets=Array.isArray(record.manifest.assets)?record.manifest.assets:[];
        for(const item of assets){
          const modelRequest=store.get(projectBackupModelKey(slug,item.id));
          modelRequest.onsuccess=()=>{
            if(modelRequest.result?.buffer)backup.assetBuffers.set(item.id,modelRequest.result);
            else backup.complete=false;
          };
          modelRequest.onerror=()=>{backup.complete=false;};
        }
      };
      request.onerror=()=>reject(request.error||new Error('Не удалось прочитать браузерный бэкап.'));
      tx.oncomplete=()=>resolve(backup);
      tx.onerror=()=>reject(tx.error||new Error('Ошибка чтения браузерного бэкапа.'));
      tx.onabort=()=>reject(tx.error||new Error('Чтение браузерного бэкапа отменено.'));
    });
  }finally{db.close();}
}
async function writeProjectBrowserBackup(slug,manifest,{unsynced=false,baseUpdatedAt=''}={}){
  const db=await openLocalAssetDatabase();
  const expectedKeys=new Set(state.importedAssets.map(asset=>projectBackupModelKey(slug,asset.id)));
  try{
    await new Promise((resolve,reject)=>{
      const tx=db.transaction('models','readwrite');
      const store=tx.objectStore('models');
      store.put({
        schemaVersion:1,manifest,savedAt:new Date().toISOString(),
        unsynced:!!unsynced,baseUpdatedAt:String(baseUpdatedAt||'')
      },projectBackupKey(slug));
      state.importedAssets.forEach(asset=>{
        if(!asset.sourceBuffer)throw new Error('Нет бинарных данных модели '+asset.name+' для браузерного бэкапа.');
        store.put({
          buffer:asset.sourceBuffer.slice(0),name:asset.name,
          sourcePath:asset.sourcePath||null
        },projectBackupModelKey(slug,asset.id));
      });
      const cursorRequest=store.openCursor();
      cursorRequest.onsuccess=()=>{
        const cursor=cursorRequest.result;
        if(!cursor)return;
        const key=String(cursor.key);
        if(key.startsWith(PROJECT_BACKUP_MODEL_PREFIX+slug+':')&&!expectedKeys.has(key))cursor.delete();
        cursor.continue();
      };
      tx.oncomplete=resolve;
      tx.onerror=()=>reject(tx.error||new Error('Не удалось сохранить браузерный бэкап проекта.'));
      tx.onabort=()=>reject(tx.error||new Error('Автосохранение проекта отменено.'));
    });
  }finally{db.close();}
  return {manifest,savedAt:new Date().toISOString(),unsynced:!!unsynced,baseUpdatedAt:String(baseUpdatedAt||'')};
}
async function autosaveProjectToBrowser({force=false,silent=false}={}){
  if(!currentClientSlug||!clientWorkspaceReady)return null;
  if(projectAutosaveTimer&&force){clearTimeout(projectAutosaveTimer);projectAutosaveTimer=null;}
  if(projectAutosavePromise){
    await projectAutosavePromise;
    if(projectAutosavePending)return autosaveProjectToBrowser({force:false,silent});
    return null;
  }
  const revisionAtStart=projectChangeRevision;
  const operation=(async()=>{
    for(const asset of state.importedAssets){
      if(asset.meta?.modelDirty){
        const buffer=await exportAssetForClientPublish(asset);
        asset.sourceBuffer=buffer;
        if(!asset.sourcePath||/\.fbx$/i.test(asset.sourcePath))asset.sourcePath='models/'+asset.id+'.glb';
        asset.meta.modelDirty=false;
      }
      if(!asset.sourcePath)asset.sourcePath='models/'+asset.id+'.glb';
    }
    const manifest=await collectClientManifest(currentClientSlug);
    if(!clientProjectDirty&&projectDeployedManifestUpdatedAt)manifest.updatedAt=projectDeployedManifestUpdatedAt;
    await writeProjectBrowserBackup(currentClientSlug,manifest,{unsynced:clientProjectDirty,baseUpdatedAt:projectBackupBaseUpdatedAt});
    projectLastBrowserBackupAt=new Date().toISOString();
    if(revisionAtStart===projectChangeRevision)projectAutosavePending=false;
    else projectAutosavePending=true;
    if(!silent)setClientWorkspaceStatus('Черновик сохранён только в браузере. Для записи в папку нажми «Сохранить проект».');
    return {manifest,savedAt:projectLastBrowserBackupAt};
  })();
  projectAutosavePromise=operation;
  try{return await operation;}
  catch(error){projectAutosavePending=true;throw error;}
  finally{
    projectAutosavePromise=null;
    if(projectAutosavePending&&!projectAutosaveTimer){
      projectAutosaveTimer=setTimeout(()=>{
        projectAutosaveTimer=null;
        autosaveProjectToBrowser().catch(error=>{
          console.error('Browser project autosave retry failed:',error);
          setClientWorkspaceStatus('Не удалось завершить автосохранение: '+(error?.message||String(error)),true);
        });
      },1200);
    }
  }
}
async function openClientWorkspace(value,{updateUrl=true}={}){
  const slug=normalizeClientId(value);
  if(!slug){setClientWorkspaceStatus('Project ID: латиница, цифры и дефис; 1–40 символов.',true);return false;}
  const previousSlug=currentClientSlug;
  if(clientWorkspaceReady&&clientProjectDirty){
    const confirmed=window.confirm('В проекте '+(previousSlug||'')+' есть изменения, сохранённые в браузере, но ещё не опубликованные на сайте. Перейти к другому проекту? Локальная копия останется в этом браузере.');
    if(!confirmed)return false;
  }
  if(state.moundAnalysisMode)moundAnalysisTab.close();
  analysisWorkspace.invalidate();
  const parkingCurveLoadSequence=++deferredParkingCurveLoadSequence;
  if(clientWorkspaceReady&&previousSlug&&previousSlug!==slug){
    state.savedOverviewCameras={};
    clearImportedClientAssets();
    await loadSlope(state.slope);
    if(!state.root){
      setClientWorkspaceStatus('Не удалось перезагрузить базовую сцену перед открытием проекта '+slug+'.',true);
      return false;
    }
  }
  if(previousSlug!==slug){state.treeAreas=[];state.forestEdgeDensity=DEFAULT_FOREST_EDGE_DENSITY;state.forestEdgeSpriteCount=0;forestPlacementCache=null;renderTreeAreaOverlays();updateTreeAreaPanel();syncForestEdgeDensityControl();}
  if(previousSlug!==slug){state.treeAreas=[];forestPlacementCache=null;renderTreeAreaOverlays();}
  state.moundAnalysisAssets=[];
  state.moundAnalysisAssetBuffers=new Map();
  moundAnalysisTab.refresh();
  state.slopeCurvesData=null;
  state.slopeOptimizationData=null;
  state.skiLiftsData=null;
  renderParkingCurveOverlays(null);
  renderCadastralBoundaryOverlay(null);
  rebuildPisteCenterlineSpatialIndex([]);
  renderSlopeAnalysisOverlays(null);
  currentClientSlug=slug;
  state.savedOverviewCameras={};
  clientWorkspaceReady=false;
  updateModeSwitcher();
  clientProjectDirty=false;
  projectAutosavePending=false;
  if(projectAutosaveTimer){clearTimeout(projectAutosaveTimer);projectAutosaveTimer=null;}
  const input=document.getElementById('clientWorkspaceId');
  if(input)input.value=slug;
  setClientWorkspaceStatus('Проверяю опубликованный проект и локальную браузерную копию '+slug+' …');
  try{
    let localBackup=null;
    if(!STRAIGHT_SLOPES_DEMO_MODE){
      await restoreProjectFolderHandle();
      if(!FORCE_REMOTE_PROJECT){
        try{localBackup=await readProjectBrowserBackup(slug);}
        catch(storageError){console.warn('Local browser backup could not be read:',storageError);}
      }
    }
    const response=await fetch('./clients/'+slug+'/scene.json?t='+Date.now(),{cache:'no-store'});
    let remoteManifest=null;
    if(response.ok){
      remoteManifest=await response.json();
      if(remoteManifest.schemaVersion!=='1.0'||remoteManifest.clientId!==slug||!Array.isArray(remoteManifest.assets)){
        throw new Error('Неверный формат clients/'+slug+'/scene.json');
      }
    }else if(response.status!==404){
      throw new Error('HTTP '+response.status+' при загрузке scene.json');
    }
    const backupUsable=!!(localBackup?.complete&&localBackup.manifest&&
      localBackup.manifest.schemaVersion==='1.0'&&localBackup.manifest.clientId===slug&&
      Array.isArray(localBackup.manifest.assets));
    let useBrowserBackup=false;
    if(!remoteManifest&&backupUsable){
      useBrowserBackup=true;
    }else if(remoteManifest&&backupUsable&&localBackup.unsynced&&
      Date.parse(localBackup.manifest.updatedAt||'')>Date.parse(remoteManifest.updatedAt||'')){
      useBrowserBackup=true;
    }

    // Preserve an unsynced browser draft without allowing stale scene assets or
    // stale sidecars to remove recently published Queue 2 geometry / ski lifts.
    if(useBrowserBackup&&remoteManifest&&backupUsable){
      // Published Alpine Resort annotations are canonical project content.
      // A newer unsynced IndexedDB draft may still contain old note bodies/IDs,
      // so refresh this part from the remote manifest while keeping the draft's
      // model buffers, local geometry edits and other unsynced settings intact.
      const publishedAnnotations=remoteManifest.projectAnnotations;
      const publishedAnnotationIds=new Set(
        Array.isArray(publishedAnnotations?.annotations)
          ?publishedAnnotations.annotations.map(item=>String(item?.id||''))
          :[]
      );
      const hasPublishedCanonicalQueue1Annotations=[
        'q1-summary-earthworks',
        'q1-summary-slopes',
        'q1-summary-lifts'
      ].every(id=>publishedAnnotationIds.has(id));
      if(hasPublishedCanonicalQueue1Annotations){
        localBackup.manifest.projectAnnotations=publishedAnnotations;
        console.info('[Grade Optimizer] Replaced stale local annotation draft with published canonical Queue 1 annotations.');
      }
      const backupAssets=Array.isArray(localBackup.manifest.assets)?localBackup.manifest.assets:[];
      localBackup.manifest.assets=backupAssets;
      localBackup.manifest.dataFiles={
        ...(localBackup.manifest.dataFiles||{}),
        ...(remoteManifest.dataFiles||{})
      };
      if(remoteManifest.parkingCurves!=null){
        localBackup.manifest.parkingCurves=remoteManifest.parkingCurves;
      }else if(typeof remoteManifest.dataFiles?.parkingCurves==='string'){
        delete localBackup.manifest.parkingCurves;
      }

      // Queue 2 is a separately exported FBX. Replace the whole saved asset
      // record and its cached bytes, not only phase/visibility fields: an older
      // browser draft can contain a previous asset with the same stable ID.
      const remoteQueue2Assets=(remoteManifest.assets||[]).filter(asset=>
        String(asset?.phase||'').trim().toLowerCase()==='stage_2'&&asset?.templateOnly!==true
      );
      for(const remoteAsset of remoteQueue2Assets){
        const index=backupAssets.findIndex(asset=>asset.id===remoteAsset.id);
        if(index>=0)backupAssets[index]={...remoteAsset};
        else backupAssets.push({...remoteAsset});
        const modelResponse=await fetch('./clients/'+slug+'/'+remoteAsset.file+'?t='+Date.now(),{cache:'no-store'});
        if(!modelResponse.ok){
          throw new Error('Не удалось подмешать опубликованную геометрию Queue 2 '+remoteAsset.name+' ('+modelResponse.status+').');
        }
        const buffer=await modelResponse.arrayBuffer();
        localBackup.assetBuffers.set(remoteAsset.id,{buffer,sourcePath:remoteAsset.file});
      }

      // Exporter sidecars are published project data, not user editor state.
      // Refresh them from the same remote manifest so an old local backup
      // cannot load an empty lift route set or stale curve/boundary metadata.
      const remoteSidecars=[
        ['slopeCurves','центральные линии склонов'],
        ['slopeAnalysis','анализ склонов'],
        ['skiLifts','подъёмники'],
        ['cadastralBoundary','кадастровая граница']
      ];
      for(const [key,label] of remoteSidecars){
        if(key==='slopeAnalysis'&&!needsSlopeAnalysisFile(localBackup.manifest)){
          delete localBackup.manifest.slopeAnalysis;
          continue;
        }
        let payload=remoteManifest[key]??null;
        const relative=remoteManifest.dataFiles?.[key];
        if(payload==null&&typeof relative==='string'&&/^data\/[A-Za-z0-9_.-]+\.json$/i.test(relative)){
          payload=await loadJSON('./clients/'+slug+'/'+relative+bust());
        }
        if(payload!=null)localBackup.manifest[key]=payload;
      }
      console.info('[Grade Optimizer] Refreshed published Queue 2 assets and project sidecars in the local browser draft.',{
        queue2Assets:remoteQueue2Assets.map(asset=>asset.id),
        liftRoutes:localBackup.manifest.skiLifts?.routes?.length||0,
        curveCount:localBackup.manifest.slopeCurves?.curves?.length||0,
        analysisCurves:localBackup.manifest.slopeAnalysis?.curves?.length||0
      });
    }

    if(!remoteManifest&&!useBrowserBackup){
      clientWorkspaceReady=true;
      updateModeSwitcher();
      state.treeAreas=[];forestPlacementCache=null;renderTreeAreaOverlays();
      state.treeAreas=[];forestPlacementCache=null;renderTreeAreaOverlays();updateTreeAreaPanel();
      projectBackupBaseUpdatedAt='';
      projectDeployedManifestUpdatedAt='';
      if(updateUrl)window.history.replaceState({},'','?project='+encodeURIComponent(slug));
      refreshEditorAssetList();
      updateTerrainResetControl();
      if(state.terrain)buildTestForest();
      resumeSafetyFenceBuildAfterAssetsReady('local-browser-draft-assets');
      const localDraftCount=state.importedAssets.length;
      clientProjectDirty=localDraftCount>0;
      if(localDraftCount)state.importedAssets.forEach(asset=>{asset.meta.modelDirty=true;});
      setClientWorkspaceStatus(localDraftCount
        ? 'В GitHub пока нет опубликованной сцены '+slug+'. Найдено '+localDraftCount+' старых локальных моделей; включено автосохранение в браузер. Когда закончишь, подключи локальную папку репозитория.'
        : 'Проект '+slug+' пока не опубликован. Изменения будут автоматически сохраняться в этом браузере. Когда закончишь, подключи локальную папку репозитория.');
      try{await autosaveProjectToBrowser({force:true,silent:true});}
      catch(storageError){setClientWorkspaceStatus('Проект открыт, но браузерный бэкап не удалось создать: '+(storageError?.message||String(storageError)),true);}
      return true;
    }

    const manifest=useBrowserBackup?localBackup.manifest:remoteManifest;
    const backupBuffers=useBrowserBackup?localBackup.assetBuffers:null;
    // IDs were reused across releases. Keep published comparisons independent of draft settings.
    state.moundAnalysisAssets=(remoteManifest??manifest).assets
      .filter(item=>/^analysis_h_variant_[12]$/i.test(String(item?.id||'')))
      .map(item=>({...item,phase:'analysis'}));
    state.moundAnalysisAssetBuffers=new Map();
    if(useBrowserBackup){
      for(const item of state.moundAnalysisAssets){
        // These stable IDs previously referred to X and AA. Published models win.
        if(remoteManifest?.assets?.some(a=>a.id===item.id))continue;
        const stored=backupBuffers?.get?.(item.id);
        if(stored?.buffer)state.moundAnalysisAssetBuffers.set(item.id,{buffer:stored.buffer.slice(0),sourcePath:stored.sourcePath||item.file});
      }
    }
    moundAnalysisTab.refresh();
    await loadClientManifestDataFiles(manifest,slug);
    await buildSlopeAnalysisFromManifest(manifest);
    renderParkingCurveOverlays(manifest?.parkingCurves||null);
    renderCadastralBoundaryOverlay(manifest?.cadastralBoundary||null);
    await loadSlopeList();
    state.treeAreas=normalizeTreeAreas(manifest.treeAreas);
    state.forestEdgeDensity=normalizeForestEdgeDensity(manifest.forestEdgeDensity??DEFAULT_FOREST_EDGE_DENSITY);
    syncForestEdgeDensityControl();
    state.skierSpawns=normalizeSkierSpawnMap(manifest.skierSpawns);
    renderSkierSpawnOverlays();
    updateSkierSpawnPanel();
    forestPlacementCache=null;
    renderTreeAreaOverlays();
    updateTreeAreaPanel();
    state.treeAreas=normalizeTreeAreas(manifest.treeAreas);
    forestPlacementCache=null;
    renderTreeAreaOverlays();
    clearImportedClientAssets();
    let activeTerrain=null,loaded=0,totalMeshCount=0,totalVisibleMeshCount=0,totalVertexCount=0;
    for(const item of manifest.assets){
      if(/^analysis_h_variant_\d+$/i.test(String(item?.id||''))||String(item?.phase||'').trim().toLowerCase()==='analysis')continue;
      if(STRAIGHT_SLOPES_DEMO_MODE&&item.id!=='slopes_stage1'&&
        !(item.category==='terrain'&&item.activeTerrain))continue;
      if(typeof item.file!=='string'||!/^models\/[A-Za-z0-9_.-]+\.(glb|fbx)$/i.test(item.file)){
        console.warn('Пропущен файл модели с некорректным путём:',item.file);continue;
      }
      let buffer,sourcePath=item.file;
      const isStageOneAsset=item.id==='slopes_stage1'||
        /slopes[_ -]*stage[_ -]*1/i.test(String(item.name||''));
      if(useBrowserBackup){
        const stored=backupBuffers.get(item.id);
        if(!stored?.buffer)throw new Error('В локальном бэкапе отсутствует бинарный файл модели '+item.name+'.');
        buffer=stored.buffer.slice(0);
        sourcePath=stored.sourcePath||item.file;
        if(isStageOneAsset&&/\.glb$/i.test(sourcePath)){
          console.warn('[Grade Optimizer] Stage1 is loaded from an unsynced browser GLB backup; sync it or open the project with ?remote=1 to use the canonical FBX and compact material groups.',{
            sourcePath,manifestFile:item.file
          });
        }
      }else{
        let modelResponse=null;
        if(isStageOneAsset&&/\.glb$/i.test(item.file)){
          const preferredFbxPath=item.file.replace(/\.glb$/i,'.fbx');
          const fbxResponse=await fetch('./clients/'+slug+'/'+preferredFbxPath+'?t='+Date.now(),{cache:'no-store'});
          if(fbxResponse.ok){
            modelResponse=fbxResponse;
            sourcePath=preferredFbxPath;
            console.info('[Grade Optimizer] Stage1: using the canonical FBX and compacting repeated face-material groups.',{
              manifestFile:item.file,sourcePath
            });
          }else{
            console.warn('[Grade Optimizer] Stage1 canonical FBX unavailable; falling back to manifest GLB.',{
              sourcePath:preferredFbxPath,status:fbxResponse.status
            });
          }
        }
        if(!modelResponse){
          modelResponse=await fetch('./clients/'+slug+'/'+item.file+'?t='+Date.now(),{cache:'no-store'});
          if(!modelResponse.ok)throw new Error('Не удалось загрузить модель '+item.name+' ('+modelResponse.status+').');
        }
        buffer=await modelResponse.arrayBuffer();
      }
      const gltf=await parseSceneModel(buffer,sourcePath,'./clients/'+slug+'/models/');
      const root=gltf.scene||gltf.scenes?.[0];
      if(!root)throw new Error('Модель без сцены: '+item.name);
      if(/\.fbx$/i.test(sourcePath))restoreCadBridgeWorkingCoordinates(root,item.mayaExport,item.name||item.id);
      captureEditorNodeVisibilityDefaults(root);
      root.name=item.templateOnly?(root.name||item.name||'Lift template'):(item.name||root.name||'Project model');
      applyClientAssetTransform(root,item.transform||{});
      applyEditorNodeVisibility(root,item.nodeVisibility||[]);
      applyEditorNodeMetadata(root,item.nodeMetadata||[]);
      const meta={
        id:item.id,name:root.name,category:item.category||'prop',phase:item.phase||'always',
        visible:item.visible!==false,collision:!!item.collision,forestBlocker:!!item.forestBlocker,
        activeTerrain:!!item.activeTerrain,templateOnly:!!item.templateOnly,modelDirty:false,sourceFile:sourcePath,
        mayaExport:item.mayaExport||null
      };
      initializeImportedAssetQueueComponents(root,meta);
      root.visible=meta.visible&&!meta.templateOnly&&state.sceneLayer!=='original'&&
        isImportedAssetInScenePhase(meta,state.sceneLayer);
      syncImportedAssetQueueComponentVisibility(root,state.sceneLayer);

      // Validate the parsed FBX itself, not merely the manifest entry / HTTP response.
      // This catches empty files and meshes whose Maya visibility flags hide every surface.
      let meshCount=0,vertexCount=0,visibleMeshCount=0;
      root.traverse(object=>{
        if(!object.isMesh||!object.geometry?.attributes?.position)return;
        const positions=object.geometry.attributes.position;
        if(positions.count<3)return;
        meshCount++;
        vertexCount+=positions.count;
        let node=object,visible=true;
        // root.visible is the scene-level presentation switch (for example, lift
        // templates are intentionally hidden as standalone assets). It is not a
        // Maya FBX visibility flag, so validate only the imported child hierarchy.
        while(node&&node!==root){
          if(node.visible===false)visible=false;
          node=node.parent;
        }
        if(visible)visibleMeshCount++;
      });
      root.updateWorldMatrix(true,true);
      const stageOneShadowAsset=isStageOneAsset||isMayaStageOneFbx(root,sourcePath);
      if(stageOneShadowAsset){
        const overlapPriority=prioritizeStageOneAngledOverlappingSlopes(THREE,root,{
          maxVerticalGapMeters:0.10
        });
        console.info('[Grade Optimizer] Stage1 black Angled overlap priority applied:',{
          assetId:item.id,...overlapPriority
        });
      }
      const geometryBounds=new THREE.Box3().setFromObject(root);
      if(!meshCount||!vertexCount||geometryBounds.isEmpty()){
        throw new Error('FBX '+item.name+' загружен, но не содержит пригодной 3D-геометрии.');
      }
      if(!visibleMeshCount&&!meta.templateOnly){
        throw new Error('FBX '+item.name+' содержит '+meshCount+' mesh, но все они скрыты флагами visibility из Maya / scene.json.');
      }
      const geometrySize=geometryBounds.getSize(new THREE.Vector3());
      const geometryCenter=geometryBounds.getCenter(new THREE.Vector3());
      totalMeshCount+=meshCount;
      totalVisibleMeshCount+=visibleMeshCount;
      totalVertexCount+=vertexCount;
      console.info('[Grade Optimizer] Imported asset geometry:',{
        id:item.id,file:sourcePath,manifestFile:item.file,meshCount,vertexCount,visibleMeshCount,
        bounds:{min:geometryBounds.min.toArray(),max:geometryBounds.max.toArray()},
        size:geometrySize.toArray(),center:geometryCenter.toArray(),
        normalization:{
          hierarchy:root.userData.gradeOptimizerFbxNormalization||null,
          cadBridge:root.userData.gradeOptimizerCadBridgeRestoration||null
        }
      });

      root.userData.resortAssetId=item.id;
      root.userData.resortAsset={...meta};
      const shadowParticipation=configureImportedShadowMeshes(root,{stageOne:stageOneShadowAsset});
      if(stageOneShadowAsset)console.info('[Grade Optimizer] Stage1 shadow casters configured:',shadowParticipation);
      const asset={id:item.id,name:root.name,root,meta,sourceType:'imported',sourceBuffer:buffer.slice(0),sourcePath};
      scene.add(root);
      root.updateMatrixWorld(true);
      if(stageOneShadowAsset){
        applySnowCorduroyToStageOneAsset(root);
      }
      state.importedAssets.push(asset);
      syncStageOneShadowCasterOverrides();
      if(meta.category==='slope')applyImportedSlopeDepthBias(root,-1,-1);
      if(stageOneShadowAsset){
        const renderPriority=enforceStageOneSurfaceRenderPriority(THREE,root);
        console.info('[Grade Optimizer] Stage1 two-sided material and black depth priority applied:',renderPriority);
      }
      if(meta.category==='terrain'&&meta.activeTerrain)activeTerrain=asset;
      loaded++;
    }
    if(activeTerrain)activateImportedTerrain(activeTerrain,{rebuildForest:false,refreshList:false,persist:false});
    else{
      state.terrain=state.baseTerrain;
      state.terrainMats=state.baseTerrainMats.slice();
      if(state.baseTerrain)state.baseTerrain.visible=true;
      droneController.setTerrain(state.terrain);
    }
    state.skiLiftsData=manifest.skiLifts||null;
    projectAnnotationSystem.setProjectConfig(manifest.projectAnnotations||null);
    projectAnnotationSystem.refreshAnalytics();
    // Lift bases may be authored against either the visible Stage 1 piste
    // mesh or the canonical Original Terrain. Sample the combined visible
    // skiing surface so a tower on Stage 1 is not snapped ~20 m down to the
    // lower terrain underneath it.
    const liftGroundTerrain=resolveSkierTerrain()||state.terrain||state.baseTerrain;
    skiLiftSystem.load(state.skiLiftsData,{assets:state.importedAssets,terrain:liftGroundTerrain});
    if(liftGroundTerrain?.userData?.isSkierPhysicsComposite){
      dbg('Подъёмники: grounding использует объединённую поверхность Stage 1 + активный Original Terrain.');
    }
    skierController.setStaticObstacleBoxes(getSkierStaticObstacleBoxes());
    if(manifest.editorSettings&&(
      (Array.isArray(manifest.editorSettings.assets)&&manifest.editorSettings.assets.length)||
      manifest.editorSettings.visualSettings||manifest.editorSettings.weatherSettings
    )){
      await applySceneEditorConfig(manifest.editorSettings,{quiet:true});
    }
    // The manifest asset phase is the source of truth for queue membership.
    // Older editorSettings snapshots may contain stale copies of phase and
    // must not silently turn the dedicated STAGE_2 asset back into Queue 1.
    const manifestAssetById=new Map((manifest.assets||[]).map(item=>[String(item.id||''),item]));
    for(const asset of state.importedAssets){
      const source=manifestAssetById.get(String(asset.id||''));
      if(!source?.phase)continue;
      asset.meta.phase=String(source.phase).trim().toLowerCase();
      if(asset.root?.userData?.resortAsset){
        asset.root.userData.resortAsset={
          ...asset.root.userData.resortAsset,
          phase:asset.meta.phase
        };
      }
    }
    console.info('[Grade Optimizer] Canonical queue phases restored from scene.json:',{
      queue1:state.importedAssets.filter(asset=>asset.meta.phase==='stage_1').map(asset=>asset.id),
      queue2:state.importedAssets.filter(asset=>asset.meta.phase==='stage_2').map(asset=>asset.id)
    });
    // The saved Scene Editor material settings restore the authored baseColor.
    // Re-apply the Queue 1 presentation tint afterwards so scene.json cannot
    // silently turn the demo terrain back to white/grey.
    if(QUEUE1_DEMO_MODE)applyTerrainLook();
    syncStageOneShadowCasterOverrides();
    if(state.optimizeMode)applyStageGeometryOpacity();
    clearTestForest();
    renderTreeAreaOverlays();
    if(state.baseTerrain)buildTestForest();
    syncGlobalSceneLayerVisibility();
    refreshEditorAssetList();
    updateTerrainResetControl();
    clientWorkspaceReady=true;
    moundAnalysisTab.refresh();
    window.dispatchEvent(new Event('grade-optimizer-mound-analysis-updated'));
    resumeSafetyFenceBuildAfterAssetsReady('client-workspace-assets');
    state.savedOverviewCameras=normalizeOverviewCameraMap(manifest.overviewCameras);
    if(updateUrl)window.history.replaceState({},'','?project='+encodeURIComponent(slug));
    const focus=activeTerrain?.root||state.importedAssets[0]?.root||state.root;
    // Restore the saved overview first; a forced remote verification must then
    // frame the freshly published model instead of leaving the camera on an old pose.
    const restoredSavedCamera=restoreSavedOverviewCameraForCurrentSlope();
    if(focus&&(!restoredSavedCamera||FORCE_REMOTE_PROJECT))focusSceneObject(focus);
    updateModeSwitcher();
    projectBackupBaseUpdatedAt=String(useBrowserBackup?localBackup.baseUpdatedAt||'':remoteManifest.updatedAt||'');
    projectDeployedManifestUpdatedAt=String(remoteManifest?.updatedAt||'');
    clientProjectDirty=useBrowserBackup?!!localBackup.unsynced:false;
    if(!FORCE_REMOTE_PROJECT&&clientProjectDirty){
      try{await autosaveProjectToBrowser({force:true,silent:true});}
      catch(storageError){setClientWorkspaceStatus('Проект открыт, но браузерный бэкап не удался: '+(storageError?.message||String(storageError)),true);}
    }
    if(FORCE_REMOTE_PROJECT){
      setClientWorkspaceStatus('Загружена опубликованная версия GitHub ('+loaded+' моделей; '+totalVisibleMeshCount+'/'+totalMeshCount+' видимых mesh; '+totalVertexCount.toLocaleString('ru-RU')+' вершин). Камера наведена на модель. Локальный черновик браузера оставлен без изменений.');
    }else if(useBrowserBackup&&clientProjectDirty){
      setClientWorkspaceStatus('Восстановлен более свежий черновик из браузера ('+loaded+' моделей). Автосохранение включено.');
    }else{
      const folderNote=projectFolderHandle
        ? ' Папка '+(savedProjectFolderHandle?.name||'Grade_Optimizer')+' подключена; изменения также записываются прямо в неё.'
        : savedProjectFolderHandle
          ? ' Папка '+(savedProjectFolderHandle.name||'репозитория')+' сохранена; Chrome просит повторно разрешить запись кнопкой CONNECT LOCAL PROJECT FOLDER.'
          : ' Для прямой записи в GitHub Desktop подключи корень репозитория кнопкой CONNECT LOCAL PROJECT FOLDER.';
      setClientWorkspaceStatus('Проект '+slug+' готов ('+loaded+' моделей). Автосохранение в браузере включено.'+folderNote);
    }
    scheduleDeferredParkingCurvesLoad(manifest,slug,parkingCurveLoadSequence);
    return true;
  }catch(error){
    console.error(error);
    clientWorkspaceReady=false;
    setClientWorkspaceStatus('Ошибка загрузки проекта '+slug+': '+(error?.message||String(error)),true);
    return false;
  }
}
async function editorTextureToDataUrl(texture){
  if(!texture?.userData?.editorOwnedTexture)return null;
  if(texture.userData.editorTextureDataUrl)return texture.userData.editorTextureDataUrl;
  if(texture.userData.editorTextureDataUrlPromise){
    const pending=texture.userData.editorTextureDataUrlPromise;
    const value=await pending;
    delete texture.userData.editorTextureDataUrlPromise;
    if(value){texture.userData.editorTextureDataUrl=value;return value;}
  }
  const image=texture.image;
  const width=image?.naturalWidth||image?.videoWidth||image?.width||0;
  const height=image?.naturalHeight||image?.videoHeight||image?.height||0;
  if(!image||!width||!height)throw new Error('Не удалось сохранить изображение пользовательской текстуры.');
  const canvas=document.createElement('canvas');
  canvas.width=width;canvas.height=height;
  const context=canvas.getContext('2d');
  if(!context)throw new Error('Canvas недоступен для сохранения пользовательской текстуры.');
  context.drawImage(image,0,0,width,height);
  const dataUrl=canvas.toDataURL('image/png');
  texture.userData.editorTextureDataUrl=dataUrl;
  return dataUrl;
}

async function collectEditorAssetConfig(asset,textureCache=new Map(),materialIds=new Map()){
  const root=asset.root;
  const materials=[];
  for(const target of collectEditorMaterials(asset)){
    const material=target.material;
    const textures={};
    for(const property of ['map','normalMap','roughnessMap','metalnessMap','aoMap','emissiveMap']){
      const texture=material[property];
      if(!texture?.userData?.editorOwnedTexture)continue;
      const key=texture.uuid||property;
      if(!textureCache.has(key))textureCache.set(key,await editorTextureToDataUrl(texture));
      textures[property]=textureCache.get(key);
    }
    if(!materialIds.has(material))materialIds.set(material,'scene-material-'+(materialIds.size+1));
    materials.push({
      materialId:materialIds.get(material),
      nodeName:target.mesh.name||target.mesh.type,
      materialName:material.name||'',
      baseColor:material.color?.getHexString?('#'+material.color.getHexString()):null,
      roughness:material.roughness??null,metalness:material.metalness??null,
      normalScale:material.normalScale?.x??null,aoMapIntensity:material.aoMapIntensity??null,
      emissive:material.emissive?.getHexString?('#'+material.emissive.getHexString()):null,
      emissiveIntensity:material.emissiveIntensity??null,
      emissiveEnabled:typeof material.userData?.gradeOptimizerEmissiveEnabled==='boolean'
        ? material.userData.gradeOptimizerEmissiveEnabled : (material.emissiveIntensity??0)>0.0001,
      emissiveStrength:Number.isFinite(material.userData?.gradeOptimizerEmissiveStrength)
        ? material.userData.gradeOptimizerEmissiveStrength : (material.emissiveIntensity??0),
      opacity:material.opacity??1,
      textureRepeat:material.map?.repeat?.x??1,transparent:!!material.transparent,
      maps:{
        baseColor:!!material.map,normal:!!material.normalMap,roughness:!!material.roughnessMap,
        metalness:!!material.metalnessMap,ao:!!material.aoMap,emissive:!!material.emissiveMap
      },
      textures,
      doubleSided:material.side===THREE.DoubleSide,wireframe:!!material.wireframe
    });
  }
  return {
    id:asset.id,name:asset.name,sourceFile:asset.meta.sourceFile||null,sourceType:asset.sourceType,
    category:asset.meta.category,phase:asset.meta.phase,visible:root.visible,
    collision:!!asset.meta.collision,forestBlocker:!!asset.meta.forestBlocker,
    transform:{position:root.position.toArray(),rotation:[root.rotation.x,root.rotation.y,root.rotation.z],scale:root.scale.toArray()},
    nodeVisibility:collectEditorNodeVisibility(root),
    nodeMetadata:collectEditorNodeMetadata(root),
    materials
  };
}

async function collectProjectEditorSettings(){
  const textureCache=new Map(),materialIds=new Map();
  const assets=[];
  for(const asset of getAllEditorAssets().filter(item=>item.sourceType==='scene')){
    assets.push(await collectEditorAssetConfig(asset,textureCache,materialIds));
  }
  return {
    schemaVersion:'1.0',savedAt:new Date().toISOString(),units:'meters',assets,
    visualSettings:{...opticsSettings},
    weatherSettings:weatherSystem.getSettings()
  };
}

async function collectClientManifest(slug){
  const assets=state.importedAssets.map(asset=>{
    if(!asset.sourcePath){
      if(!asset.sourceBuffer)throw new Error('У модели '+asset.name+' нет исходного GLB-файла для публикации.');
      asset.sourcePath='models/'+asset.id+'.glb';
    }
    if(!/^models\/[A-Za-z0-9_.-]+\.(glb|fbx)$/i.test(asset.sourcePath))throw new Error('Некорректный путь модели у '+asset.name);
    const root=asset.root;
    return {
      id:asset.id,name:asset.name,file:asset.sourcePath,
      category:asset.meta.category||'prop',phase:asset.meta.phase||'always',
      visible:root.visible,collision:!!asset.meta.collision,forestBlocker:!!asset.meta.forestBlocker,
      activeTerrain:asset.id===state.activeTerrainAssetId,templateOnly:!!asset.meta.templateOnly,
      mayaExport:asset.meta.mayaExport||undefined,
      transform:{position:root.position.toArray(),rotation:[root.rotation.x,root.rotation.y,root.rotation.z],scale:root.scale.toArray()},
      nodeVisibility:collectEditorNodeVisibility(root),
      nodeMetadata:collectEditorNodeMetadata(root)
    };
  });
  const editorSettings=await collectProjectEditorSettings();
  return {schemaVersion:'1.0',clientId:slug,updatedAt:new Date().toISOString(),assets,editorSettings,overviewCameras:normalizeOverviewCameraMap(state.savedOverviewCameras),projectAnnotations:projectAnnotationSystem.exportConfig(),treeAreas:normalizeTreeAreas(state.treeAreas),forestEdgeDensity:normalizeForestEdgeDensity(state.forestEdgeDensity),skierSpawns:normalizeSkierSpawnMap(state.skierSpawns),slopeAnalysis:state.slopeAnalysisData||undefined,slopeCurves:state.slopeCurvesData||undefined,slopeOptimization:state.slopeOptimizationData||undefined,skiLifts:state.skiLiftsData||undefined,parkingCurves:state.parkingCurvesData||undefined,cadastralBoundary:state.cadastralBoundaryData||undefined};
}

async function exportAssetForClientPublish(asset){
  const exportRoot=asset.root.clone(true);
  exportRoot.position.set(0,0,0);
  exportRoot.rotation.set(0,0,0);
  exportRoot.scale.set(1,1,1);
  exportRoot.updateMatrixWorld(true);
  const exporter=new GLTFExporter();
  const result=await new Promise((resolve,reject)=>{
    exporter.parse(exportRoot,resolve,reject,{binary:true,trs:true,onlyVisible:false});
  });
  if(!(result instanceof ArrayBuffer))throw new Error('GLTFExporter не вернул бинарный GLB для '+asset.name);
  return result;
}
const PROJECT_FOLDER_HANDLE_KEY='project-folder-root';
async function readSavedProjectFolderHandle(){
  const db=await openLocalAssetDatabase();
  try{return await new Promise((resolve,reject)=>{
    const tx=db.transaction('models','readonly');
    const request=tx.objectStore('models').get(PROJECT_FOLDER_HANDLE_KEY);
    request.onsuccess=()=>resolve(request.result?.handle||null);
    request.onerror=()=>reject(request.error||new Error('Не удалось прочитать привязку локальной папки.'));
    tx.onerror=()=>reject(tx.error||new Error('Ошибка чтения привязки локальной папки.'));
  });}finally{db.close();}
}
async function saveProjectFolderHandle(handle){
  const db=await openLocalAssetDatabase();
  try{await new Promise((resolve,reject)=>{
    const tx=db.transaction('models','readwrite');
    tx.objectStore('models').put({handle,name:handle.name||'Grade_Optimizer',savedAt:new Date().toISOString()},PROJECT_FOLDER_HANDLE_KEY);
    tx.oncomplete=resolve;
    tx.onerror=()=>reject(tx.error||new Error('Не удалось сохранить привязку папки.'));
    tx.onabort=()=>reject(tx.error||new Error('Сохранение привязки папки отменено.'));
  });}finally{db.close();}
}
async function restoreProjectFolderHandle(){
  projectFolderHandle=null;savedProjectFolderHandle=null;projectFolderPermissionState='missing';projectFolderSyncError='';
  projectFolderWrittenModels.clear();projectFolderWrittenSidecars.clear();
  try{
    const handle=await readSavedProjectFolderHandle();
    if(!handle)return;
    savedProjectFolderHandle=handle;
    projectFolderPermissionState=await handle.queryPermission({mode:'readwrite'});
    if(projectFolderPermissionState==='granted')projectFolderHandle=handle;
  }catch(error){console.warn('Saved local project folder is unavailable:',error);projectFolderPermissionState='prompt';}
}
async function verifyProjectRepositoryFolder(handle){
  if(!handle||handle.kind!=='directory')throw new Error('Выбери корень репозитория Grade_Optimizer.');
  await handle.getFileHandle('index.html');
  const readmeHandle=await handle.getFileHandle('README.md');
  await handle.getDirectoryHandle('maya');
  const readmeText=await (await readmeHandle.getFile()).text();
  if(!readmeText.includes('Grade Optimizer'))throw new Error('В выбранной папке не найден README проекта Grade Optimizer.');
}
async function requestProjectFolderWritePermission(handle){
  const state=await handle.queryPermission({mode:'readwrite'});
  return state==='granted'?state:await handle.requestPermission({mode:'readwrite'});
}
async function connectProjectFolder(){
  if(typeof window.showDirectoryPicker!=='function'){
    setClientWorkspaceStatus('Прямая запись в папку поддерживается в Chrome / Edge. Открой Grade Optimizer по HTTPS в Chrome.',true);return;
  }
  const button=document.getElementById('connectProjectFolderButton');
  if(button)button.disabled=true;
  try{
    let handle=null;
    if(savedProjectFolderHandle&&projectFolderPermissionState!=='denied'){
      const permission=await requestProjectFolderWritePermission(savedProjectFolderHandle);
      if(permission==='granted')handle=savedProjectFolderHandle;
      else{
        projectFolderPermissionState='denied';
        setClientWorkspaceStatus('Chrome не разрешил запись в ранее выбранную папку. Нажми кнопку ещё раз, чтобы выбрать папку репозитория заново.',true);return;
      }
    }else{
      handle=await window.showDirectoryPicker({id:'grade-optimizer-repository',mode:'readwrite'});
      await verifyProjectRepositoryFolder(handle);
      const permission=await requestProjectFolderWritePermission(handle);
      if(permission!=='granted')throw new Error('Chrome не выдал разрешение на запись в выбранную папку.');
      await saveProjectFolderHandle(handle);
    }
    await verifyProjectRepositoryFolder(handle);
    savedProjectFolderHandle=handle;projectFolderHandle=handle;projectFolderPermissionState='granted';projectFolderSyncError='';
    projectFolderWrittenModels.clear();projectFolderWrittenSidecars.clear();
    if(button)button.textContent='LOCAL FOLDER CONNECTED · '+(handle.name||'REPOSITORY');
    setClientWorkspaceStatus('Папка подключена. Файлы изменятся только по кнопке «Сохранить проект».');
  }catch(error){
    if(error?.name==='AbortError')setClientWorkspaceStatus('Выбор папки отменён.');
    else{console.error(error);setClientWorkspaceStatus('Не удалось подключить папку проекта: '+(error?.message||String(error)),true);}
  }finally{if(button)button.disabled=false;}
}
// Only a click on the save button can invoke the repository writer.
// Never pass a disk-write flag through the debounced browser draft queue.
async function saveProjectToFolder(){
  const button=document.getElementById('saveProjectToFolderButton');
  if(button.disabled)return;
  const slug=currentClientSlug;
  if(!clientWorkspaceReady||!slug){
    setClientWorkspaceStatus('Сначала открой проект.',true);return;
  }
  if(!projectFolderHandle){
    setClientWorkspaceStatus('Сначала подключи папку проекта кнопкой CONNECT FOLDER.',true);return;
  }
  const folder=projectFolderHandle;
  const connect=document.getElementById('connectProjectFolderButton');
  const open=document.getElementById('openClientWorkspaceButton');
  button.disabled=connect.disabled=open.disabled=true;
  try{
    if(projectAutosavePromise)await projectAutosavePromise;
    const revision=projectChangeRevision;
    const draft=await autosaveProjectToBrowser({force:true,silent:true});
    if(!draft?.manifest||slug!==currentClientSlug||folder!==projectFolderHandle||revision!==projectChangeRevision){
      throw new Error('Проект изменился во время подготовки. Проверь черновик и повтори сохранение.');
    }
    const written=await writeProjectSnapshotToFolder(slug,draft.manifest);
    if(!written)throw new Error('Нет доступа к папке проекта.');
    setClientWorkspaceStatus('Проект сохранён в clients/'+slug+'/. Проверь изменения в GitHub Desktop.');
  }catch(error){
    setClientWorkspaceStatus('Не удалось сохранить проект в папку. '+error.message,true);
  }finally{
    button.disabled=connect.disabled=open.disabled=false;
  }
}
async function writeProjectFileToFolder(rootHandle,relativePath,data){
  const parts=String(relativePath||'').split('/');
  if(!parts.length||parts.some(part=>!part||part==='.'||part==='..'||! /^[A-Za-z0-9_.-]+$/.test(part)))throw new Error('Недопустимый относительный путь: '+relativePath);
  const fileName=parts.pop();let directory=rootHandle;
  for(const part of parts)directory=await directory.getDirectoryHandle(part,{create:true});
  const fileHandle=await directory.getFileHandle(fileName,{create:true});
  const writable=await fileHandle.createWritable();
  try{await writable.write(data);await writable.close();}
  catch(error){try{await writable.abort();}catch(abortError){}throw error;}
}
async function removeProjectFileFromFolder(rootHandle,relativePath){
  const parts=String(relativePath||'').split('/');
  if(!parts.length||parts.some(part=>!part||part==='.'||part==='..'||! /^[A-Za-z0-9_.-]+$/.test(part)))return;
  const fileName=parts.pop();let directory=rootHandle;
  try{for(const part of parts)directory=await directory.getDirectoryHandle(part);await directory.removeEntry(fileName);}
  catch(error){if(error?.name!=='NotFoundError')throw error;}
}
function projectDataFileFingerprint(value){
  let hash=2166136261;
  for(let i=0;i<value.length;i++){
    hash^=value.charCodeAt(i);
    hash=Math.imul(hash,16777619);
  }
  return value.length+':'+(hash>>>0).toString(16);
}
async function writeProjectSnapshotToFolder(slug,manifest){
  if(!projectFolderHandle)return false;
  const sidecarSpecs=[
    {key:'slopeCurves',file:'data/slope-curves.json'},
    {key:'slopeAnalysis',file:'data/slope-analysis.json'},
    {key:'skiLifts',file:'data/ski-lifts.json'},
    {key:'parkingCurves',file:'data/parking-curves.json'},
    {key:'cadastralBoundary',file:'data/cadastral-boundary.json'}
  ];
  // Maya owns on-demand variants. Their absence from the current render
  // scene is not a deletion request. Read the disk index before any writes.
  let oldManifest=null;
  try{
    const handle=await projectFolderHandle.getDirectoryHandle('clients')
      .then(dir=>dir.getDirectoryHandle(slug)).then(dir=>dir.getFileHandle('scene.json'));
    oldManifest=JSON.parse(await (await handle.getFile()).text());
    if(oldManifest.clientId!==slug||!Array.isArray(oldManifest.assets))throw new Error('Неверный проект на диске');
  }catch(error){if(error?.name!=='NotFoundError')throw error;}
  const isAnalysis=item=>item.phase==='analysis'||/^analysis_h_variant_\d+$/i.test(item.id);
  const retained=(oldManifest?.assets||[]).filter(isAnalysis);
  const retainedIds=new Set(retained.map(item=>item.id));
  const writable=manifest.assets.filter(item=>!retainedIds.has(item.id));
  const diskManifest={...manifest,assets:[...writable,...retained]};
  const dataFiles={};
  const sidecarWrites=[];
  for(const spec of sidecarSpecs){
    const payload=manifest[spec.key];
    if(payload!==undefined&&payload!==null){
      const content=JSON.stringify(payload);
      const bytes=new Blob([content],{type:'application/json'}).size;
      if(bytes>90*1024*1024){
        throw new Error(spec.file+' весит '+(bytes/1024/1024).toFixed(1)+' MiB. Файл данных должен оставаться меньше 90 MiB; раздели этот набор данных на несколько файлов.');
      }
      dataFiles[spec.key]=spec.file;
      sidecarWrites.push({
        path:'clients/'+slug+'/'+spec.file,
        relative:spec.file,
        content,
        fingerprint:projectDataFileFingerprint(content)
      });
    }
    delete diskManifest[spec.key];
  }
  if(manifest.parkingCurves==null){
    if(oldManifest?.dataFiles?.parkingCurves)dataFiles.parkingCurves=oldManifest.dataFiles.parkingCurves;
    else if(oldManifest?.parkingCurves)diskManifest.parkingCurves=oldManifest.parkingCurves;
  }
  if(Object.keys(dataFiles).length)diskManifest.dataFiles=dataFiles;
  else delete diskManifest.dataFiles;

  // scene.json is an index. Dense datasets are stored separately under data/.
  const sceneJson=JSON.stringify(diskManifest);
  const sceneJsonBytes=new Blob([sceneJson],{type:'application/json'}).size;
  const maxSceneJsonBytes=10*1024*1024;
  if(sceneJsonBytes>maxSceneJsonBytes){
    throw new Error('scene.json весит '+(sceneJsonBytes/1024/1024).toFixed(1)+' MiB после выноса больших данных. Лимит основного манифеста — 10 MiB.');
  }
  const permission=await projectFolderHandle.queryPermission({mode:'readwrite'});
  if(permission!=='granted')throw new Error('Доступ к локальной папке нужно подтвердить кнопкой CONNECT LOCAL PROJECT FOLDER.');
  const byId=new Map(state.importedAssets.map(asset=>[asset.id,asset]));
  const currentFiles=new Set();
  for(const item of writable){
    if(!/^models\/[A-Za-z0-9_.-]+\.(glb|fbx)$/i.test(item.file||''))throw new Error('Некорректный путь модели: '+item.file);
    const asset=byId.get(item.id);
    if(!asset?.sourceBuffer)throw new Error('Нет бинарных данных модели '+item.name+'.');
    if(asset.sourceBuffer.byteLength>90*1024*1024)throw new Error(asset.name+' больше 90 MiB. GitHub не примет такой файл обычным Git push без Git LFS.');
    currentFiles.add(item.file);
  }
  for(const item of writable){
    const asset=byId.get(item.id);
    const previous=projectFolderWrittenModels.get(item.id);
    if(previous&&previous.path===item.file&&previous.buffer===asset.sourceBuffer)continue;
    await writeProjectFileToFolder(projectFolderHandle,'clients/'+slug+'/'+item.file,asset.sourceBuffer);
    projectFolderWrittenModels.set(item.id,{path:item.file,buffer:asset.sourceBuffer});
  }

  // Write sidecars before the index so a failed write cannot publish dangling references.
  for(const sidecar of sidecarWrites){
    const previous=projectFolderWrittenSidecars.get(sidecar.relative);
    if(previous===sidecar.fingerprint)continue;
    await writeProjectFileToFolder(projectFolderHandle,sidecar.path,sidecar.content);
    projectFolderWrittenSidecars.set(sidecar.relative,sidecar.fingerprint);
  }

  if(oldManifest){
    const currentIds=new Set(diskManifest.assets.map(item=>item.id));
    for(const oldAsset of oldManifest.assets||[]){
      if(oldAsset?.file&&/^models\/[A-Za-z0-9_.-]+\.(glb|fbx)$/i.test(oldAsset.file)&&
        !currentIds.has(oldAsset.id)&&!currentFiles.has(oldAsset.file)){
        await removeProjectFileFromFolder(projectFolderHandle,'clients/'+slug+'/'+oldAsset.file);
      }
    }
    for(const spec of sidecarSpecs){
      const oldPath=oldManifest.dataFiles?.[spec.key];
      const newPath=dataFiles[spec.key];
      if(oldPath&&oldPath!==newPath){
        await removeProjectFileFromFolder(projectFolderHandle,'clients/'+slug+'/'+oldPath);
        projectFolderWrittenSidecars.delete(oldPath);
      }
    }
  }
  await writeProjectFileToFolder(projectFolderHandle,'clients/'+slug+'/scene.json',sceneJson);
  return true;
}
function shareClientWorkspace(){
  const slug=normalizeClientId(currentClientSlug||document.getElementById('clientWorkspaceId').value);
  if(!slug){setClientWorkspaceStatus('Сначала укажи Project ID.',true);return;}
  // Public viewer links must load the published GitHub snapshot, not an unsynced local editor draft.
  const url=window.location.origin+window.location.pathname+'?project='+encodeURIComponent(slug)+'&remote=1';
  const output=document.getElementById('clientShareLink');
  output.value=url;output.select();
  if(navigator.clipboard?.writeText)navigator.clipboard.writeText(url).then(
    ()=>setClientWorkspaceStatus('Ссылка для просмотра проекта скопирована.'),
    ()=>setClientWorkspaceStatus('Ссылка для просмотра готова — скопируй её из поля ниже.')
  );
  else setClientWorkspaceStatus('Ссылка для просмотра готова — скопируй её из поля ниже.');
}

async function exportSceneEditorConfig(){
  try{
    const textureCache=new Map(),materialIds=new Map(),assets=[];
    for(const asset of getAllEditorAssets())assets.push(await collectEditorAssetConfig(asset,textureCache,materialIds));
    const payload={
      schemaVersion:'1.0',savedAt:new Date().toISOString(),units:'meters',assets,
      visualSettings:{...opticsSettings},weatherSettings:weatherSystem.getSettings()
    };
    const blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json'});
    const url=URL.createObjectURL(blob);
    const anchor=document.createElement('a');anchor.href=url;
    anchor.download='resort-scene-config.json';anchor.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
    setEditorStatus('Резервная копия настроек экспортирована: resort-scene-config.json');
  }catch(error){
    console.error(error);
    setEditorStatus('Не удалось собрать настройки сцены: '+(error?.message||String(error)),true);
  }
}

const EDITOR_MATERIAL_PRESETS = {
  snow_groomed: {label:'Snow · Groomed',color:'#e9f1f7',roughness:0.96,metalness:0,emissive:'#000000',emissiveIntensity:0,opacity:1,doubleSide:false},
  snow_fresh: {label:'Snow · Fresh',color:'#f8fbff',roughness:0.99,metalness:0,emissive:'#000000',emissiveIntensity:0,opacity:1,doubleSide:false},
  pine_needles: {label:'Pine · Needles',color:'#527b59',roughness:0.94,metalness:0,emissive:'#000000',emissiveIntensity:0,opacity:1,doubleSide:true},
  bark_wood: {label:'Wood · Bark',color:'#76583f',roughness:0.88,metalness:0,emissive:'#000000',emissiveIntensity:0,opacity:1,doubleSide:false},
  concrete: {label:'Concrete',color:'#9b9da0',roughness:0.92,metalness:0,emissive:'#000000',emissiveIntensity:0,opacity:1,doubleSide:false},
  asphalt: {label:'Asphalt',color:'#363b40',roughness:0.9,metalness:0,emissive:'#000000',emissiveIntensity:0,opacity:1,doubleSide:false},
  painted_metal: {label:'Metal · Painted',color:'#aab5bf',roughness:0.42,metalness:0.62,emissive:'#000000',emissiveIntensity:0,opacity:1,doubleSide:false},
  glass: {label:'Glass · Simple',color:'#d8edf5',roughness:0.08,metalness:0,emissive:'#000000',emissiveIntensity:0,opacity:0.32,doubleSide:true}
};

const EDITOR_TEXTURE_MAPS = {
  map:{label:'Base Color',property:'map',colorSpace:THREE.SRGBColorSpace},
  normalMap:{label:'Normal',property:'normalMap',colorSpace:THREE.NoColorSpace},
  roughnessMap:{label:'Roughness',property:'roughnessMap',colorSpace:THREE.NoColorSpace},
  metalnessMap:{label:'Metalness',property:'metalnessMap',colorSpace:THREE.NoColorSpace},
  aoMap:{label:'Ambient Occlusion',property:'aoMap',colorSpace:THREE.NoColorSpace},
  emissiveMap:{label:'Emissive',property:'emissiveMap',colorSpace:THREE.SRGBColorSpace}
};

function applyEditorMaterialPreset(){
  const target=selectedEditorMaterial();
  const preset=EDITOR_MATERIAL_PRESETS[document.getElementById('editorPresetSelect').value];
  if(!target||!preset){setEditorStatus('Сначала выберите материал и пресет.',true);return;}
  document.getElementById('editorBaseColor').value=preset.color;
  document.getElementById('editorEmissiveColor').value=preset.emissive;
  document.getElementById('editorRoughness').value=String(preset.roughness);
  document.getElementById('editorMetalness').value=String(preset.metalness);
  document.getElementById('editorEmissive').value=String(preset.emissiveIntensity);
  document.getElementById('editorEmissiveEnabled').checked=Number(preset.emissiveIntensity)>0;
  updateEditorEmissiveControls(true);
  document.getElementById('editorOpacity').value=String(preset.opacity);
  document.getElementById('editorDoubleSide').checked=!!preset.doubleSide;
  document.getElementById('editorWireframe').checked=false;
  applyEditorMaterial();
  const affected=markEditorMaterialOwnersDirty(target.material);
  affected.forEach(asset=>persistImportedEditorAsset(asset).catch(error=>console.warn('Не удалось сохранить материал после применения пресета:',error)));
  setEditorStatus('Применён профиль: '+preset.label+'. Карты текстур сохранены.');
}

function ensureEditorAoUv(mesh){
  const geometry=mesh?.geometry;
  if(geometry?.attributes?.uv&&!geometry.attributes.uv2){
    geometry.setAttribute('uv2',geometry.attributes.uv.clone());
  }
}

function importEditorTextureFile(file){
  const target=selectedEditorMaterial();
  if(!target){setEditorStatus('Сначала выберите mesh / material slot.',true);return;}
  const type=document.getElementById('editorTextureType').value;
  const spec=EDITOR_TEXTURE_MAPS[type];
  if(!spec){setEditorStatus('Неизвестный тип карты текстуры.',true);return;}
  if(!file||!file.type.startsWith('image/')){setEditorStatus('Выберите файл изображения.',true);return;}
  const url=URL.createObjectURL(file);
  const material=target.material;
  setEditorStatus('Загрузка '+spec.label+': '+file.name+' …');
  new THREE.TextureLoader().load(url,texture=>{
    texture.colorSpace=spec.colorSpace;
    texture.flipY=false;
    texture.wrapS=THREE.RepeatWrapping;
    texture.wrapT=THREE.RepeatWrapping;
    const tile=Math.max(0.1,Number(document.getElementById('editorTiling').value)||1);
    texture.repeat.set(tile,tile);
    texture.anisotropy=Math.min(8,getRendererMaxAnisotropy());
    texture.needsUpdate=true;

    const previous=material[spec.property];
    if(previous?.userData?.editorObjectUrl)URL.revokeObjectURL(previous.userData.editorObjectUrl);
    if(previous?.userData?.editorOwnedTexture)previous.dispose();
    texture.userData.editorOwnedTexture=true;
    texture.name=file.name;
    texture.userData.editorObjectUrl=url;
    const textureDataUrlPromise=new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(String(reader.result||""));
      reader.onerror=()=>reject(reader.error||new Error("Не удалось прочитать файл текстуры."));
      reader.readAsDataURL(file);
    });
    textureDataUrlPromise.catch(()=>{});
    texture.userData.editorTextureDataUrlPromise=textureDataUrlPromise;
    material[spec.property]=texture;

    if(spec.property==='aoMap')ensureEditorAoUv(target.mesh);
    if(spec.property==='emissiveMap'&&material.emissive&&material.emissive.getHex()===0){
      material.emissive.set(0xffffff);
      material.emissiveIntensity=Math.max(1,material.emissiveIntensity||0);
      document.getElementById('editorEmissiveEnabled').checked=true;
      material.userData={...(material.userData||{}),gradeOptimizerEmissiveEnabled:true,gradeOptimizerEmissiveStrength:material.emissiveIntensity};
    }
    material.needsUpdate=true;
    const affected=markEditorMaterialOwnersDirty(material);
    markClientProjectDirty('пользовательская текстура');
    affected.forEach(asset=>persistImportedEditorAsset(asset).catch(error=>console.warn('Не удалось сохранить общую текстуру:',error)));
    refreshEditorMaterialLibrary(material.uuid);
    loadEditorMaterial(Number(editorMaterialSelect.value));
    updateEditorMaterialLinkStatus();
    setEditorStatus(spec.label+' подключена к '+(material.name||target.mesh.name||'материалу')+'. Общий материал обновлён во всех связанных слотах.');
  },undefined,error=>{
    URL.revokeObjectURL(url);
    console.error(error);
    setEditorStatus('Не удалось загрузить текстуру: '+(error?.message||String(error)),true);
  });
}

function clearEditorTextureMap(){
  const target=selectedEditorMaterial();
  if(!target){setEditorStatus('Сначала выберите материал.',true);return;}
  const spec=EDITOR_TEXTURE_MAPS[document.getElementById('editorTextureType').value];
  if(!spec)return;
  const material=target.material;
  const texture=material[spec.property];
  if(!texture){setEditorStatus('У выбранного материала нет карты '+spec.label+'.');return;}
  if(texture.userData?.editorObjectUrl)URL.revokeObjectURL(texture.userData.editorObjectUrl);
  if(texture.userData?.editorOwnedTexture)texture.dispose();
  material[spec.property]=null;
  material.needsUpdate=true;
  const affected=markEditorMaterialOwnersDirty(material);
  markClientProjectDirty('удаление карты текстуры');
  affected.forEach(asset=>persistImportedEditorAsset(asset).catch(error=>console.warn('Не удалось сохранить удаление общей текстуры:',error)));
  refreshEditorTexturePreviews(material);
  renderMaterialLibraryWindow();
  setEditorStatus('Карта '+spec.label+' удалена во всех слотах, использующих этот материал.');
}

async function loadEditorTextureDataUrl(dataUrl,property,repeat){
  return new Promise((resolve,reject)=>{
    const spec=EDITOR_TEXTURE_MAPS[property];
    const loader=new THREE.TextureLoader();
    loader.load(dataUrl,texture=>{
      texture.colorSpace=spec?.colorSpace||THREE.NoColorSpace;
      texture.flipY=false;
      texture.wrapS=THREE.RepeatWrapping;texture.wrapT=THREE.RepeatWrapping;
      texture.repeat.set(repeat,repeat);
      texture.userData.editorOwnedTexture=true;
      texture.userData.editorTextureDataUrl=dataUrl;
      resolve(texture);
    },undefined,reject);
  });
}

async function applySceneEditorConfig(payload,{quiet=false}={}){
  if(!payload||!Array.isArray(payload.assets))throw new Error('JSON не содержит массива assets.');
  let matchedAssets=0,matchedMaterials=0,skippedAssets=0;
  const sharedEditorMaterials=new Map(),editorMaterialSavedIds=new WeakMap();
  for(const savedAsset of payload.assets){
    const asset=getAllEditorAssets().find(item=>
      item.id===savedAsset.id||
      (savedAsset.sourceType===item.sourceType&&item.name.replace(/^SCENE · /,'')===savedAsset.name.replace(/^SCENE · /,''))||
      (savedAsset.sourceFile&&item.meta.sourceFile===savedAsset.sourceFile&&item.name===savedAsset.name)
    );
    if(!asset){skippedAssets++;continue;}
    matchedAssets++;
    const root=asset.root;
    const tr=savedAsset.transform||{};
    if(Array.isArray(tr.position)&&tr.position.length===3)root.position.fromArray(tr.position);
    if(Array.isArray(tr.rotation)&&tr.rotation.length===3)root.rotation.set(tr.rotation[0],tr.rotation[1],tr.rotation[2]);
    if(Array.isArray(tr.scale)&&tr.scale.length===3)root.scale.fromArray(tr.scale);
    if(savedAsset.visible!==undefined)root.visible=!!savedAsset.visible;
    if(Array.isArray(savedAsset.nodeVisibility))applyEditorNodeVisibility(root,savedAsset.nodeVisibility);

    asset.meta.category=savedAsset.category||asset.meta.category||'prop';
    asset.meta.phase=savedAsset.phase||asset.meta.phase||'stage_1';
    asset.meta.collision=!!savedAsset.collision;
    asset.meta.forestBlocker=!!savedAsset.forestBlocker;
    root.userData.resortAsset={...(root.userData.resortAsset||{}),id:asset.id,name:asset.name,...asset.meta};
    root.traverse(node=>{if(node.userData)delete node.userData.gradeOptimizerMetadata;});
    applyEditorNodeMetadata(root,savedAsset.nodeMetadata||[]);

    const targets=collectEditorMaterials(asset);
    const used=new Set();
    for(const savedMaterial of (savedAsset.materials||[])){
      let index=targets.findIndex((target,i)=>!used.has(i)&&
        target.mesh.name===(savedMaterial.nodeName||'')&&
        target.material.name===(savedMaterial.materialName||''));
      if(index<0)index=targets.findIndex((target,i)=>!used.has(i)&&target.mesh.name===(savedMaterial.nodeName||''));
      if(index<0)continue;
      used.add(index);
      const target=targets[index];
      let material=target.material;
      if(savedMaterial.materialId){
        if(sharedEditorMaterials.has(savedMaterial.materialId)){
          material=sharedEditorMaterials.get(savedMaterial.materialId);
          if(target.material!==material)replaceEditorMaterialTarget(target,material);
        }else{
          if(editorMaterialSavedIds.has(material)&&editorMaterialSavedIds.get(material)!==savedMaterial.materialId){
            const clone=material.clone();
            const textureProperties=['map','normalMap','roughnessMap','metalnessMap','aoMap','emissiveMap','bumpMap',
              'displacementMap','alphaMap','lightMap','envMap','specularMap','clearcoatMap','clearcoatNormalMap',
              'clearcoatRoughnessMap','transmissionMap','thicknessMap','sheenColorMap','sheenRoughnessMap',
              'iridescenceMap','iridescenceThicknessMap','anisotropyMap'];
            textureProperties.forEach(property=>{if(material[property]?.isTexture)clone[property]=material[property].clone();});
            material=clone;
            replaceEditorMaterialTarget(target,material);
          }
          sharedEditorMaterials.set(savedMaterial.materialId,material);
          editorMaterialSavedIds.set(material,savedMaterial.materialId);
        }
      }
      if(savedMaterial.baseColor&&material.color)material.color.set(savedMaterial.baseColor);
      if(Number.isFinite(savedMaterial.roughness)&&'roughness' in material)material.roughness=savedMaterial.roughness;
      if(Number.isFinite(savedMaterial.metalness)&&'metalness' in material)material.metalness=savedMaterial.metalness;
      if(Number.isFinite(savedMaterial.normalScale)&&material.normalScale)material.normalScale.set(savedMaterial.normalScale,savedMaterial.normalScale);
      if(Number.isFinite(savedMaterial.aoMapIntensity)&&'aoMapIntensity' in material)material.aoMapIntensity=savedMaterial.aoMapIntensity;
      if(savedMaterial.emissive&&material.emissive)material.emissive.set(savedMaterial.emissive);
      if(typeof savedMaterial.emissiveEnabled==='boolean'){
        const emissiveStrength=Number.isFinite(savedMaterial.emissiveStrength)
          ? savedMaterial.emissiveStrength
          : (Number.isFinite(savedMaterial.emissiveIntensity)?savedMaterial.emissiveIntensity:(material.emissiveIntensity??1));
        material.userData={...(material.userData||{}),
          gradeOptimizerEmissiveEnabled:savedMaterial.emissiveEnabled,
          gradeOptimizerEmissiveStrength:emissiveStrength
        };
        if('emissiveIntensity' in material)material.emissiveIntensity=savedMaterial.emissiveEnabled?emissiveStrength:0;
      }else{
        const emissiveStrength=Number.isFinite(savedMaterial.emissiveStrength)
          ?Math.max(0,savedMaterial.emissiveStrength)
          :(Number.isFinite(savedMaterial.emissiveIntensity)
            ?Math.max(0,savedMaterial.emissiveIntensity)
            :Math.max(0,material.emissiveIntensity??1));
        material.userData={...(material.userData||{}),
          gradeOptimizerEmissiveEnabled:false,
          gradeOptimizerEmissiveStrength:emissiveStrength
        };
        if('emissiveIntensity' in material)material.emissiveIntensity=0;
      }
      if(Number.isFinite(savedMaterial.opacity))material.opacity=savedMaterial.opacity;
      material.transparent=!!savedMaterial.transparent;
      material.depthWrite=!material.transparent;
      material.side=savedMaterial.doubleSided?THREE.DoubleSide:THREE.FrontSide;
      material.wireframe=!!savedMaterial.wireframe;
      const repeat=Number.isFinite(savedMaterial.textureRepeat)?savedMaterial.textureRepeat:1;
      const textureProps=['map','normalMap','roughnessMap','metalnessMap','aoMap','emissiveMap'];
      for(const property of textureProps){
        const dataUrl=savedMaterial.textures?.[property];
        const mapsKey=property==='map'?'baseColor':property==='normalMap'?'normal':property==='roughnessMap'?'roughness':property==='metalnessMap'?'metalness':property==='aoMap'?'ao':'emissive';
        if(dataUrl){
          const nextTexture=await loadEditorTextureDataUrl(dataUrl,property,repeat);
          const previous=material[property];
          if(previous?.userData?.editorOwnedTexture)previous.dispose();
          material[property]=nextTexture;
        }else if(savedMaterial.maps&&savedMaterial.maps[mapsKey]===false){
          const previous=material[property];
          if(previous?.userData?.editorOwnedTexture)previous.dispose();
          material[property]=null;
        }else if(material[property]){
          material[property].wrapS=THREE.RepeatWrapping;
          material[property].wrapT=THREE.RepeatWrapping;
          material[property].repeat.set(repeat,repeat);
        }
      }
      material.needsUpdate=true;
      matchedMaterials++;
    }
    if(asset.sourceType==='imported'){
      // Older scene.json files saved one materialId per mesh even when the
      // slots had the same authored material name. Applying that legacy
      // config may clone those instances again; re-share them after restore.
      const restoredMaterialMerge=mergeImportedMaterialsByName(root);
      if(restoredMaterialMerge.mergedSlots){
        console.info('[Grade Optimizer] Re-shared imported materials after restoring saved editor settings:',{
          assetId:asset.id,...restoredMaterialMerge
        });
      }
      const stageOneIdentity=[asset.name,root.name,asset.meta?.sourceFile,asset.sourcePath].filter(Boolean).join(' ');
      if(isMayaStageOneFbx(root,stageOneIdentity)){
        const stageOneMerge=shareStageOneMaterialsByKind(root);
        if(stageOneMerge.mergedSlots){
          console.info('[Grade Optimizer] Re-shared Stage1 surface materials after restoring scene.json:',{
            assetId:asset.id,...stageOneMerge
          });
        }
      }
      // Saved material colors may come from an older white Angled profile.
      // Enforce the semantic black profile on any imported Angled slots,
      // including Queue 2 assets which do not contain the full Stage 1 pair.
      configureWebGpuStageOneMaterialProfiles(root);
      asset.meta.modelDirty=true;
      persistImportedEditorAsset(asset).catch(error=>console.warn('Не удалось сохранить импортированную JSON-конфигурацию модели:',error));
    }
  }
  if(payload.visualSettings)applyOpticsSettingsFromProject(payload.visualSettings);
  if(payload.weatherSettings)applyWeatherSettingsFromProject(payload.weatherSettings);
  if(editorSelectedAsset)populateEditorAssetControls(editorSelectedAsset,editorSelectedNode||editorSelectedAsset.root);
  refreshEditorMaterialList(Number(editorMaterialSelect.value)||0);
  if(!quiet){
    setEditorStatus('Конфигурация загружена: объектов '+matchedAssets+', материалов '+matchedMaterials+', не найдены объекты '+skippedAssets+'.');
    if(matchedAssets||matchedMaterials||payload.visualSettings||payload.weatherSettings)markClientProjectDirty('импорт JSON-конфигурации');
  }
  return {matchedAssets,matchedMaterials,skippedAssets};
}

async function loadSceneEditorConfigFile(file){
  if(!file)return;
  if(!getAllEditorAssets().length){
    setEditorStatus('Сначала дождись загрузки сцены, затем загрузи JSON.',true);
    return;
  }
  try{
    const payload=JSON.parse(await file.text());
    await applySceneEditorConfig(payload);
  }catch(error){
    console.error(error);
    setEditorStatus('Ошибка загрузки конфигурации: '+(error?.message||String(error)),true);
  }
}

async function exportSelectedAssetGlb(){
  if(!editorSelectedAsset||!editorSelectedNode){setEditorStatus('Сначала выбери объект в иерархии.',true);return;}
  setEditorStatus('Экспорт GLB: '+editorNodeLabel(editorSelectedNode)+' …');
  try{
    const exporter=new GLTFExporter();
    const result=await new Promise((resolve,reject)=>{
      exporter.parse(editorSelectedNode,resolve,reject,{binary:true,trs:true,onlyVisible:false});
    });
    if(!(result instanceof ArrayBuffer))throw new Error('Экспортёр не вернул бинарный GLB.');
    const blob=new Blob([result],{type:'model/gltf-binary'});
    const url=URL.createObjectURL(blob);
    const anchor=document.createElement('a');
    anchor.href=url;
    anchor.download=slugAssetName(editorNodeLabel(editorSelectedNode))+'_edited.glb';
    anchor.click();
    setTimeout(()=>URL.revokeObjectURL(url),1500);
    setEditorStatus('GLB экспортирован: '+anchor.download+'. Материалы и загруженные карты запечены в файл.');
  }catch(error){
    console.error(error);
    setEditorStatus('Не удалось экспортировать GLB: '+(error?.message||String(error)),true);
  }
}

const SCENE_EDITOR_PIN_STORAGE_KEY='grade_optimizer_scene_editor_pin_verified_v1';
editorToggleButton.addEventListener('click',()=>{
  const open=!appRoot.classList.contains('editor-open');
  if(open){
    let pinAlreadyVerified=false;
    try{pinAlreadyVerified=localStorage.getItem('preview219:' + SCENE_EDITOR_PIN_STORAGE_KEY)==='true';}
    catch(error){console.warn('Не удалось прочитать статус доступа к Scene Editor:',error);}
    if(!pinAlreadyVerified){
      const enteredPassword=window.prompt('Пароль для доступа к настройкам:');
      if(enteredPassword !== '1111')return;
      try{localStorage.setItem('preview219:' + SCENE_EDITOR_PIN_STORAGE_KEY,'true');}
      catch(error){console.warn('Не удалось запомнить доступ к Scene Editor:',error);}
    }
  }
  if(open&&state.mode!=='overview'){
    if(document.pointerLockElement===renderer.domElement)document.exitPointerLock?.();
    setSceneMode('overview');
  }
  if(open&&state.optimizeMode)setOptimizerOpen(false);
  appRoot.classList.toggle('editor-open',open);
  if(!open)materialLibraryWindow.classList.remove('open');
  syncSlopeAnalysisLabelRendererVisibility();
  editorToggleButton.classList.toggle('active',open);
  editorToggleButton.setAttribute('aria-expanded',String(open));
  if(open){
    if(editorSelectionHelper)editorSelectionHelper.visible=true;
    setEditorStatus(getAllEditorAssets().length+' корневых моделей доступны. Раскрывай группы до mesh и material slots.');
  }else if(editorSelectionHelper){editorSelectionHelper.visible=false;}
  if(!open&&treeAreaDrawing)stopTreeAreaDrawing();
  updateTreeAreaOverlayVisibility();
  updateSkierSpawnOverlayVisibility();
  updateSkierSpawnPanel();
  resizeSceneAfterModeChange();
});
document.getElementById('closeEditor').addEventListener('click',()=>{
  if(treeAreaDrawing)stopTreeAreaDrawing();
  if(skierSpawnPlacementStep)cancelSkierSpawnPlacement();
  materialLibraryWindow.classList.remove('open');
  if(editorSelectionHelper)editorSelectionHelper.visible=false;
  appRoot.classList.remove('editor-open');
  syncSlopeAnalysisLabelRendererVisibility();
  editorToggleButton.classList.remove('active');
  editorToggleButton.setAttribute('aria-expanded','false');
  updateSkierSpawnOverlayVisibility();
});
document.getElementById('importGlbButton').addEventListener('click',()=>glbFileInput.click());
document.getElementById('openClientWorkspaceButton').addEventListener('click',()=>{
  openClientWorkspace(document.getElementById('clientWorkspaceId').value);
});
document.getElementById('connectProjectFolderButton').addEventListener('click',connectProjectFolder);
document.getElementById('saveProjectToFolderButton').addEventListener('click',saveProjectToFolder);
document.getElementById('shareClientWorkspaceButton').addEventListener('click',shareClientWorkspace);

glbFileInput.addEventListener('change',event=>importGlbFiles(event.target.files));

[editorPanel,sceneHierarchyPanel].forEach(dropTarget=>{
  dropTarget.addEventListener('dragover',event=>{
    const hasFiles=Array.from(event.dataTransfer?.items||[]).some(item=>item.kind==='file');
    if(!hasFiles)return;
    event.preventDefault();dropTarget.classList.add('drag-over');
  });
  dropTarget.addEventListener('dragleave',event=>{
    if(!dropTarget.contains(event.relatedTarget))dropTarget.classList.remove('drag-over');
  });
  dropTarget.addEventListener('drop',event=>{
    event.preventDefault();dropTarget.classList.remove('drag-over');
    const files=Array.from(event.dataTransfer?.files||[]);
    const modelFiles=files.filter(file=>/\.(glb|fbx)$/i.test(file.name));
    if(modelFiles.length)importGlbFiles(modelFiles);
    else if(files.length)setEditorStatus('Перетащите сюда бинарную модель .glb или .fbx. Тип модели задаётся в списке SCENE.',true);
  });
});

editorObjectSelect.addEventListener('change',event=>{
  const asset=getAllEditorAssets().find(item=>item.id===event.target.value);
  if(asset)pulseEditorSelection(asset.root);
  selectEditorAsset(event.target.value);
});
document.getElementById('editorTreeExpandAll').addEventListener('click',()=>expandEditorTree(true));
document.getElementById('editorTreeCollapseAll').addEventListener('click',()=>expandEditorTree(false));
editorTreeSearch.addEventListener('input',()=>renderEditorTree(getAllEditorAssets(),editorSelectionKey()));
editorMaterialSelect.addEventListener('change',event=>{
  loadEditorMaterial(event.target.value);
  const target=editorMaterialTargets[Number(event.target.value)];
  if(target){
    if(editorSelectedAsset){
      editorSelectedMaterialKey=editorMaterialKey(editorSelectedAsset,target.mesh,target.index);
      renderEditorTree(getAllEditorAssets(),editorSelectionKey());
    }
    pulseEditorSelection(editorSelectedAsset?.root||target.mesh,target.material);
  }
  updateEditorMaterialLinkStatus();
  updateEditorMaterialLibraryControls();
});
document.getElementById('editorMaterialLibrarySelect').addEventListener('change',updateEditorMaterialLibraryControls);
document.getElementById('assignEditorMaterial').addEventListener('click',assignEditorLibraryMaterial);
document.getElementById('makeEditorMaterialUnique').addEventListener('click',makeEditorMaterialUnique);

const materialLibraryWindow=document.getElementById('materialLibraryWindow');
document.getElementById('openMaterialLibrary').addEventListener('click',()=>{
  materialLibraryWindow.classList.add('open');
  syncSlopeAnalysisLabelRendererVisibility();
  renderMaterialLibraryWindow();
});
document.getElementById('closeMaterialLibrary').addEventListener('click',()=>{materialLibraryWindow.classList.remove('open');syncSlopeAnalysisLabelRendererVisibility();});
document.getElementById('materialLibrarySearch').addEventListener('input',renderMaterialLibraryWindow);
document.getElementById('materialLibraryAssign').addEventListener('click',assignEditorLibraryMaterial);
document.getElementById('materialLibraryUnique').addEventListener('click',makeEditorMaterialUnique);


['editorPosX','editorPosY','editorPosZ','editorRotX','editorRotY','editorRotZ','editorScaleX','editorScaleY','editorScaleZ'].forEach(id=>{
  const field=document.getElementById(id);
  field.addEventListener('input',applyEditorTransform);
  field.addEventListener('change',()=>{
    if(editorSelectedAsset&&editorSelectedNode===editorSelectedAsset.root)syncActiveTerrainTransform(editorSelectedAsset,true);
    persistImportedEditorAsset(editorSelectedAsset).catch(error=>console.warn('Не удалось сохранить трансформацию модели:',error));
  });
});
document.getElementById('focusSelectedAsset').addEventListener('click',()=>{
  if(editorSelectedNode)focusSceneObject(editorSelectedNode);
});
document.getElementById('activateSelectedTerrain').addEventListener('click',()=>{
  if(editorSelectedAsset?.sourceType==='imported'&&editorSelectedNode===editorSelectedAsset.root){
    if(activateImportedTerrain(editorSelectedAsset)){
      markClientProjectDirty('смена активного рельефа');
      focusSceneObject(editorSelectedNode);
      setEditorStatus('Модель назначена активным рельефом. Лыжник, дрон и лес теперь используют её геометрию.');
    }
  }
});
document.getElementById('resetTerrainButton').addEventListener('click',()=>{
  const hadActiveTerrain=!!state.activeTerrainAssetId;
  resetImportedTerrain();
  if(hadActiveTerrain)markClientProjectDirty('возврат исходного рельефа');
});
document.getElementById('editorCategory').addEventListener('change',event=>{
  const asset=editorSelectedAsset;
  if(!asset||editorSelectedNode!==asset.root)return;
  const previousCategory=asset.meta.category;
  const next=event.target.value;
  asset.meta.category=next;
  asset.root.userData.resortAsset.category=next;
  markClientProjectDirty('категория объекта');
  if(asset.sourceType==='imported'){
    if(next==='terrain')activateImportedTerrain(asset);
    else if(asset.id===state.activeTerrainAssetId){
      resetImportedTerrain();
      asset.root.visible=true;
      asset.meta.visible=true;
    }
    persistImportedEditorAsset(asset).catch(error=>console.warn('Не удалось сохранить категорию модели:',error));
  }
  if(asset.sourceType==='imported'&&(previousCategory==='slope'||next==='slope')){forestPlacementCache=null;buildTestForest();}
});
document.getElementById('editorPhase').addEventListener('change',event=>{
  if(editorSelectedAsset&&editorSelectedNode===editorSelectedAsset.root){
    editorSelectedAsset.meta.phase=event.target.value;
    editorSelectedAsset.root.userData.resortAsset.phase=event.target.value;
    markClientProjectDirty('фаза объекта');
    persistImportedEditorAsset(editorSelectedAsset).catch(error=>console.warn('Не удалось сохранить очередь объекта:',error));
  }
});
document.getElementById('editorVisible').addEventListener('change',event=>{
  if(editorSelectedAsset&&editorSelectedNode){
    editorSelectedNode.visible=event.target.checked;
    if(editorSelectedNode===editorSelectedAsset.root){
      editorSelectedAsset.meta.visible=event.target.checked;
      if(editorSelectedAsset.id===state.activeTerrainAssetId)state.terrainVisible=event.target.checked;
    }
    markClientProjectDirty('видимость объекта или узла');
    if(editorSelectedAsset.sourceType==='imported')editorSelectedAsset.meta.modelDirty=true;
    persistImportedEditorAsset(editorSelectedAsset).catch(error=>console.warn('Не удалось сохранить видимость модели:',error));
    if(editorSelectedAsset.sourceType==='imported'&&editorSelectedAsset.meta.category==='slope'){forestPlacementCache=null;buildTestForest();}
  }
});
document.getElementById('editorCollision').addEventListener('change',event=>{
  if(editorSelectedAsset&&editorSelectedNode===editorSelectedAsset.root){
    editorSelectedAsset.meta.collision=event.target.checked;
    editorSelectedAsset.root.userData.resortAsset.collision=event.target.checked;
    markClientProjectDirty('Collision модели');
    persistImportedEditorAsset(editorSelectedAsset).catch(error=>console.warn('Не удалось сохранить флаг коллизии:',error));
  }
});
document.getElementById('editorForestBlocker').addEventListener('change',event=>{
  if(editorSelectedAsset&&editorSelectedNode===editorSelectedAsset.root){
    editorSelectedAsset.meta.forestBlocker=event.target.checked;
    editorSelectedAsset.root.userData.resortAsset.forestBlocker=event.target.checked;
    markClientProjectDirty('Forest blocker модели');
    persistImportedEditorAsset(editorSelectedAsset).catch(error=>console.warn('Не удалось сохранить блокировку леса:',error));
  }
});
['editorNodeRole','editorNodeTags','editorNodeCollision','editorNodeForestBlocker'].forEach(id=>{
  document.getElementById(id).addEventListener('change',saveSelectedNodeMetadata);
});
['editorBaseColor','editorEmissiveColor','editorRoughness','editorMetalness','editorNormalScale','editorAo',
 'editorEmissive','editorEmissiveEnabled','editorTiling','editorOpacity','editorDoubleSide','editorWireframe'].forEach(id=>{
  document.getElementById(id).addEventListener('input',applyEditorMaterial);
  document.getElementById(id).addEventListener('change',()=>{
    const target=selectedEditorMaterial();
    applyEditorMaterial();
    const affected=target?markEditorMaterialOwnersDirty(target.material):[];
    if(!affected.length&&editorSelectedAsset?.sourceType==='imported')affected.push(editorSelectedAsset);
    [...new Set(affected)].forEach(asset=>persistImportedEditorAsset(asset).catch(error=>console.warn('Не удалось сохранить материал:',error)));
  });
});
document.getElementById('removeImportedAsset').addEventListener('click',()=>{
  if(!editorSelectedAsset||!editorSelectedNode)return;
  const owner=editorSelectedAsset,node=editorSelectedNode;
  if(owner.sourceType==='scene'&&node===owner.root)return;
  if(node!==owner.root){
    if(owner.sourceType==='scene'){
      setEditorStatus('Встроенный компонент нельзя удалить отдельно: скрой его через Visibility или измени исходную модель.',true);
      return;
    }
    if(node.parent)node.parent.remove(node);
    disposeEditorComponent(node);
    owner.meta.modelDirty=true;
    markClientProjectDirty('удаление компонента модели');
    persistImportedEditorAsset(owner).catch(error=>console.warn('Не удалось сохранить удаление компонента:',error));
    refreshEditorAssetList(owner.id);
    setEditorStatus('Удалён компонент: '+editorNodeLabel(node));
    return;
  }
  if(owner.sourceType==='scene')return;
  if(owner.id===state.activeTerrainAssetId)resetImportedTerrain({rebuildForest:false});
  scene.remove(owner.root);disposeObjectTree(owner.root);
  state.importedAssets=state.importedAssets.filter(asset=>asset!==owner);
  markClientProjectDirty('удаление модели');
  deleteSceneAssetLocally(owner.id).catch(error=>console.warn('Не удалось удалить модель из локального хранилища:',error));
  refreshEditorAssetList();setEditorStatus('Удалена модель: '+owner.name);
});
document.getElementById('saveSceneConfig').addEventListener('click',exportSceneEditorConfig);
document.getElementById('applyEditorPreset').addEventListener('click',applyEditorMaterialPreset);
document.getElementById('importEditorTexture').addEventListener('click',()=>document.getElementById('editorTextureFileInput').click());
document.getElementById('editorTextureFileInput').addEventListener('change',event=>{
  const file=event.target.files?.[0];if(file)importEditorTextureFile(file);event.target.value='';
});
document.getElementById('clearEditorTexture').addEventListener('click',clearEditorTextureMap);
document.querySelectorAll('[data-texture-import]').forEach(button=>{
  button.addEventListener('click',()=>{
    document.getElementById('editorTextureType').value=button.dataset.textureImport;
    document.getElementById('editorTextureFileInput').click();
  });
});
document.querySelectorAll('[data-texture-remove]').forEach(button=>{
  button.addEventListener('click',()=>{
    document.getElementById('editorTextureType').value=button.dataset.textureRemove;
    clearEditorTextureMap();
  });
});
document.getElementById('exportSelectedGlb').addEventListener('click',exportSelectedAssetGlb);
const sceneConfigFileInput=document.getElementById('sceneConfigFileInput');
document.getElementById('loadSceneConfig').addEventListener('click',()=>sceneConfigFileInput.click());
sceneConfigFileInput.addEventListener('change',event=>{
  const file=event.target.files?.[0];if(file)loadSceneEditorConfigFile(file);event.target.value='';
});
const editorPickRaycaster=new THREE.Raycaster();
const editorPickNdc=new THREE.Vector2();
renderer.domElement.addEventListener('click',event=>{
  // The follow-up click event is for the spawn tool, not an Inspector pick.
  if(performance.now()-lastSkierSpawnPlacementPointerAt<700){
    lastSkierSpawnPlacementPointerAt=0;
    return;
  }
  if(!appRoot.classList.contains('editor-open')||state.mode!=='overview'||event.button!==0)return;
  const rect=renderer.domElement.getBoundingClientRect();
  if(!rect.width||!rect.height)return;
  editorPickNdc.x=((event.clientX-rect.left)/rect.width)*2-1;
  editorPickNdc.y=-((event.clientY-rect.top)/rect.height)*2+1;
  editorPickRaycaster.setFromCamera(editorPickNdc,camera);
  const roots=[state.root,...state.importedAssets.map(asset=>asset.root)].filter(Boolean);
  const hit=editorPickRaycaster.intersectObjects(roots,true).find(entry=>entry.object.isMesh);
  if(!hit){
    setEditorStatus('Объект не найден под курсором. Кликни по видимой поверхности или выбери объект из списка.',true);
    return;
  }
  const hitMaterials=editorNodeMaterialList(hit.object);
  const hitMaterialIndex=Number.isInteger(hit.face?.materialIndex)?hit.face.materialIndex:0;
  const hitMaterial=hitMaterials[hitMaterialIndex]||hitMaterials[0]||null;
  let picked=null;
  const imported=state.importedAssets.find(asset=>asset.root===hit.object||asset.root.getObjectById(hit.object.id));
  if(imported)picked=getAllEditorAssets().find(asset=>asset.id===imported.id);
  if(!picked){
    let node=hit.object;
    while(node&&node!==state.root&&!node.isMesh)node=node.parent;
    if(node?.isMesh)picked=getAllEditorAssets().find(asset=>asset.sourceType==='scene'&&asset.root===node);
  }
  if(picked){
    editorObjectSelect.value=picked.id;
    if(hitMaterial){
      // Select the whole asset as the editing context, then isolate the hit material's faces.
      selectEditorNode(picked,picked.root,-1,hitMaterial);
      pulseEditorSelection(picked.root,hitMaterial);
    }else if(imported){
      selectEditorNode(picked,hit.object);
      pulseEditorSelection(hit.object);
    }else{
      selectEditorAsset(picked.id);
      pulseEditorSelection(picked.root);
    }
  }
});
refreshEditorAssetList();

const skierModeButton = document.getElementById('skierMode');
const modeSwitchIcon=skierModeButton.querySelector('.mode-switch-icon');
const droneModeButton=document.getElementById('droneModeButton');
const speedValueEl = document.getElementById('speedValue');
const slopeValueEl = document.getElementById('slopeValue');
const accelerationValueEl = document.getElementById('accelerationValue');
const snowFrictionInput = document.getElementById('snowFriction');
const snowFrictionValueEl = document.getElementById('snowFrictionValue');
const groundStateEl = document.getElementById('groundState');
const skierViewStatusEl = document.getElementById('skierViewStatus');
const outsideSkiLoadValueEl=document.getElementById('outsideSkiLoadValue');
const insideSkiLoadValueEl=document.getElementById('insideSkiLoadValue');
const outsideSkiLoadBarEl=document.getElementById('outsideSkiLoadBar');
const totalSkiLoadValueEl=document.getElementById('totalSkiLoadValue');
const skierLockHintEl = document.getElementById('skierLockHint');
const skierRouteAssistPanelEl=document.getElementById('skierRouteAssistPanel');
const skierRouteAssistRouteButtonsEl=document.getElementById('skierRouteAssistRouteButtons');
const skierRouteAssistStatusEl=document.getElementById('skierRouteAssistStatus');
let skierRouteAssistSelectedPiste='';
let skierDroneHandoffState=null;
const SKIER_AUTO_ROUTE_PICKER_ALTITUDE_METERS=28;
const SKIER_AUTO_ROUTE_PICKER_REARM_METERS=32;
let skierLowAltitudePickerLastY=null;
let skierLowAltitudePickerOpenedForDescent=false;
let skierLowAltitudePickerRetryAt=0;
const droneLockHintEl=document.getElementById('droneLockHint'),droneSpeedValueEl=document.getElementById('droneSpeedValue');
let overviewSnapshot = null;
let skierPhysicsSurfaceCache={key:'',root:null};
let skierPerformanceRestore=null;
let pendingSceneMode = null;
let skierModePreparing = false;
let modeCameraTransition = null;
const runtimePerformance={
  fps:0,fpsLastCompletedWindow:0,rafIntervalMs:0,rafSampleCount:0,fpsHudLastUpdate:0,
  frameMs:0,skierUpdateMs:0,weatherUpdateMs:0,forestUpdateMs:0,opticsMs:0,labelsMs:0,renderMs:0,
  drawCalls:0,renderCallsThisFrame:0,renderCallsTotal:0,triangles:0,points:0,geometries:0,textures:0,
  skiTrailsUpdateMs:0,
  frameCount:0,fpsWindowStarted:performance.now(),fpsWindowFrames:0,
  callbacksSkippedByCap:0
};

function summarizeFramePerformance(){
  if(!framePerformanceSamples.length)return {sampleCount:0,windowSeconds:0,metrics:{}};
  const keys=['frameMs','unaccountedMs','skierUpdateMs','skiTrailsUpdateMs','weatherUpdateMs','forestUpdateMs','opticsMs','labelsMs'];
  const metrics={};
  for(const key of keys){
    const values=framePerformanceSamples.map(sample=>Number(sample[key])||0).sort((a,b)=>a-b);
    const total=values.reduce((sum,value)=>sum+value,0);
    metrics[key]={
      averageMs:total/values.length,
      p95Ms:values[Math.min(values.length-1,Math.ceil(values.length*0.95)-1)],
      maxMs:values[values.length-1]
    };
  }
  return {
    sampleCount:framePerformanceSamples.length,
    windowSeconds:framePerformanceSamples.length/RENDER_FPS_LIMIT,
    metrics
  };
}

function beginModeCameraTransition(fromPosition,fromQuaternion){
  if(!fromPosition||!fromQuaternion)return;
  const destinationPosition=camera.position.clone();
  const destinationQuaternion=camera.quaternion.clone();
  const distance=fromPosition.distanceTo(destinationPosition);
  const angle=fromQuaternion.angleTo(destinationQuaternion);
  if(distance<0.08&&angle<0.012){modeCameraTransition=null;return;}
  modeCameraTransition={
    fromPosition:fromPosition.clone(),
    fromQuaternion:fromQuaternion.clone(),
    targetPosition:destinationPosition,
    targetQuaternion:destinationQuaternion,
    elapsed:0,
    duration:THREE.MathUtils.clamp(0.48+Math.sqrt(distance)*0.095,0.48,1.08)
  };
}

function prepareModeCameraTransitionFrame(){
  const transition=modeCameraTransition;
  if(!transition)return;
  // Let the active controller update from its unblended camera state.
  camera.position.copy(transition.targetPosition);
  camera.quaternion.copy(transition.targetQuaternion);
  camera.updateMatrixWorld(true);
}

function advanceModeCameraTransition(dt){
  const transition=modeCameraTransition;
  if(!transition)return;
  // Track the live camera produced by the destination controller this frame.
  transition.targetPosition.copy(camera.position);
  transition.targetQuaternion.copy(camera.quaternion);
  transition.elapsed+=dt;
  const linear=THREE.MathUtils.clamp(transition.elapsed/transition.duration,0,1);
  const eased=linear*linear*(3-2*linear);
  camera.position.lerpVectors(transition.fromPosition,transition.targetPosition,eased);
  camera.quaternion.copy(transition.fromQuaternion).slerp(transition.targetQuaternion,eased);
  camera.updateMatrixWorld(true);
  if(linear>=1){
    camera.position.copy(transition.targetPosition);
    camera.quaternion.copy(transition.targetQuaternion);
    camera.updateMatrixWorld(true);
    modeCameraTransition=null;
  }
}

// The controller constructor calls onHud synchronously, so its HUD state must exist first.
let skierRouteAssistHudStateKey='';

const skierController = new SkierController({
  camera,
  domElement: renderer.domElement,
  scene,
  getNearestPiste:(position,maxDistance=100)=>findNearestPiste(position,maxDistance),
  onHud: ({speed,slope,grounded,airborne=false,acceleration=0,snowMu=0.045,pushing=false,tuck=false,cameraView='first',outsideSkiLoadN=0,insideSkiLoadN=0,totalSkiLoadN=0,outsideLoadShare=0.5,massKg=75,liftRide=false}) => {
    appRoot.classList.toggle('tuck-mode',tuck);
    const windIntensity=Math.max(0.18,Math.min(0.92,0.18+speed/48));
    skiWindFx?.style.setProperty('--ski-wind-opacity',String(tuck?windIntensity:0));
    skiWindFx?.style.setProperty('--ski-wind-duration',Math.max(0.34,1.05-speed*0.018)+'s');
    skierViewStatusEl.textContent=cameraView==='isometric'?'ИЗОМЕТРИЯ':cameraView==='third'?'3-Е ЛИЦО':'1-Е ЛИЦО';
    const mobileIsometricToggle=document.getElementById('mobileSkierIsometricToggle');
    if(mobileIsometricToggle){
      const isometricActive=cameraView==='isometric';
      mobileIsometricToggle.setAttribute('aria-pressed',String(isometricActive));
      mobileIsometricToggle.textContent=isometricActive?'ИЗО ✓':'ИЗО';
      mobileIsometricToggle.title=isometricActive
        ?'Выключить изометрическую камеру'
        :'Включить изометрическую камеру';
    }
    updateSkierRouteAssistHud();
    maybeOpenSkierRoutePickerAtLowAltitude();
    updateSkierSteeringCursor();
    speedValueEl.textContent = String(Math.round(speed*3.6));
    const mobileSpeed=document.getElementById('mobileSpeedValue');if(mobileSpeed)mobileSpeed.textContent=String(Math.round(speed*3.6));
    slopeValueEl.textContent = Number(slope).toFixed(1);
    accelerationValueEl.textContent = Number(acceleration).toFixed(2);
    snowFrictionValueEl.textContent = Number(snowMu).toFixed(3);
    const outsideShare=Math.max(0,Math.min(1,Number(outsideLoadShare)||0.5));
    const insideShare=1-outsideShare;
    outsideSkiLoadValueEl.textContent='Внешняя '+Math.round(outsideShare*100)+'% · '+Math.round(outsideSkiLoadN)+' N';
    insideSkiLoadValueEl.textContent='Внутренняя '+Math.round(insideShare*100)+'% · '+Math.round(insideSkiLoadN)+' N';
    outsideSkiLoadBarEl.style.width=(outsideShare*100).toFixed(1)+'%';
    totalSkiLoadValueEl.textContent='Суммарная нагрузка '+Math.round(totalSkiLoadN)+' N · масса '+Number(massKg).toFixed(0)+' кг';
    groundStateEl.textContent = liftRide?'НА ПОДЪЁМНИКЕ':(airborne?'ПРЫЖОК':(pushing?'ТОЛЧОК':(grounded?(tuck?'Скоростная стойка':'Обычная езда'):'НЕТ КОНТАКТА')));
    groundStateEl.style.color = liftRide?'#a8d8ff':(airborne?'#a8d8ff':(pushing?'#f3cf79':(grounded?(tuck?'#a8d8ff':'#82d6a6'):'#f3cf79')));
  },
  onPointerLock: locked => {
    if(skierController?.mouseSteeringEnabled){
      const label=skierController.routeAssist?.label||skierRouteAssistSelectedPiste||'Трасса';
      skierLockHintEl.textContent=skierController.isMouseRoutePresentationActive?.()
        ?label+' · курсор свободен · влево/вправо — поворот · F — камера'
        :(locked
          ?label+' · мышь захвачена для обзора · A/D — поворот · не дальше 20 м от ближайшей трассы'
          :label+' · кликни по сцене для обзора мышью · A/D — поворот · не дальше 20 м от ближайшей трассы');
      return;
    }
    skierLockHintEl.textContent = locked
      ? 'Мышь захвачена · E — сесть/высадиться · ESC освобождает курсор'
      : 'Кликни по сцене · E — сесть/высадиться у станции';
  },
  onLiftInteract: () => handleSkierLiftInteraction()
});
const skierSnowTrails = new SkiSnowTrailSystem(scene, { sampleSpacingMeters:0.30, maxLengthMeters:200, fadeStartMeters:155, leadMeters:1.0 });
function handleSkierLiftInteraction(){
  if(state.mode!=='skier'||!skierController.active||skierModePreparing)return;
  if(skierController.liftRide){
    const pose=skiLiftSystem.getPassengerPose(skierController.liftRide)||skierController.liftRide.lastPose;
    const hit=skierController.disembarkFromLiftChair(pose);
    if(!hit){
      const message='ПОДЪЁМНИК: под креслом не найдена поверхность рельефа — продолжай движение до подходящего места.';
      skierLockHintEl.textContent=message;showModeSwitchFeedback(message);dbg(message);
      return;
    }
    const message='Высадка с кресла · E — снова сесть у станции';
    skierLockHintEl.textContent=message;clearModeSwitchFeedback();
    dbg('ЛЫЖНИК: высадка с кресла на рельеф · '+JSON.stringify(hit.point.toArray().map(value=>Number(value.toFixed(2)))));
    return;
  }
  const candidate=skiLiftSystem.findStationBoardingCandidate(skierController.position,{
    stationRadiusMeters:10,maxChairDistanceMeters:70
  });
  if(!candidate){
    const message='ПОДЪЁМНИК: подойди к нижней или верхней станции ближе чем на 10 м.';
    skierLockHintEl.textContent=message;showModeSwitchFeedback(message);
    return;
  }
  const pose=skiLiftSystem.getPassengerPose(candidate);
  if(!pose||!skierController.boardLiftChair(pose,candidate)){
    const message='ПОДЪЁМНИК: не удалось занять кресло — попробуй ещё раз.';
    skierLockHintEl.textContent=message;showModeSwitchFeedback(message);
    return;
  }
  const stationLabel=candidate.stationSide==='upper'?'верхней':'нижней';
  const message='Кресло занято · '+stationLabel+' станция · E — высадиться на рельеф';
  skierLockHintEl.textContent=message;clearModeSwitchFeedback();
  dbg('ЛЫЖНИК: посадка в кресло '+candidate.routeName+' · '+candidate.stationSide+
    ' · seat '+candidate.chairIndex+' · '+Number(candidate.chairDistanceMeters).toFixed(1)+' м до станции');
}
const droneController=new DroneController({
  camera,domElement:renderer.domElement,terrainProvider:()=>state.terrain,
  onPointerLock:locked=>{droneLockHintEl.textContent=locked?'Мышь захвачена · ESC освобождает курсор':'Кликни по сцене, чтобы снова захватить мышь';},
  onHud:({speed})=>{droneSpeedValueEl.textContent=String(Math.round(speed*3.6));const mobileSpeed=document.getElementById('mobileSpeedValue');if(mobileSpeed)mobileSpeed.textContent=String(Math.round(speed*3.6));}
});

const multiplayerStatusElement=document.getElementById('multiplayerStatus');
const multiplayerStatusTextElement=document.getElementById('multiplayerStatusText');
function getMultiplayerName(){
  const key='gradeOptimizerMultiplayerName';
  try{
    const saved=String(localStorage.getItem('preview219:' + key)||'').trim();
    if(saved){
      const clean=Array.from(saved.replace(/[\u0000-\u001f\u007f<>&"']/g,'')).slice(0,20).join('');
      return clean||'Лыжник';
    }
    const generated='Лыжник '+String(Math.floor(1000+Math.random()*9000));
    localStorage.setItem('preview219:' + key,generated);
    return generated;
  }catch(error){return 'Лыжник';}
}
let multiplayerPoseCacheRoot=null,multiplayerPoseNodes=[];
const REMOTE_SKIER_POSE_NODES=[
  'Skier_Pelvis_Pivot','Skier_Upper_Body',
  'Skier_Leg_Left','Skier_Knee_Left','Skier_Leg_Right','Skier_Knee_Right',
  'Skier_Arm_Left','Skier_Elbow_Left','Ski_Pole_Left',
  'Skier_Arm_Right','Skier_Elbow_Right','Ski_Pole_Right'
];
function buildMultiplayerState(){
  let mode='overview',position=camera.position,quaternion=camera.quaternion;
  let velocity=new THREE.Vector3(),pose=[];
  if(state.mode==='skier'&&skierController.active&&skierController.skiRig){
    mode='skier';
    position=skierController.skiRig.position;
    quaternion=skierController.skiRig.quaternion;
    velocity=skierController.velocity.clone();
    if(skierController.airborneWorldY!==null)velocity.y=skierController.airborneVelocityY;
    const avatar=skierController.skierAvatar;
    if(multiplayerPoseCacheRoot!==avatar){
      multiplayerPoseCacheRoot=avatar;
      multiplayerPoseNodes=REMOTE_SKIER_POSE_NODES.map(name=>avatar?.getObjectByName(name)||null);
    }
    for(const node of multiplayerPoseNodes){
      if(node)pose.push(node.position.x,node.position.y,node.position.z,node.rotation.x,node.rotation.y,node.rotation.z);
      else pose.push(0,0,0,0,0,0);
    }
  }else if(state.mode==='drone'&&droneController.active){
    mode='drone';
    position=camera.position;
    quaternion=camera.quaternion;
    velocity=droneController.velocity;
  }
  return {mode,p:position.toArray(),q:quaternion.toArray(),v:velocity.toArray(),pose};
}
const createDisabledMultiplayerClient=()=>({
  markers:new Map(),
  ownedMarkers:new Set(),
  connect(){},
  publishMeasurement(){},
  clearMeasurement(){},
  addMarker(){},
  removeOwnedMarker(){},
  clearOwnedMarkers(){},
  publish(){},
  update(){},
  dispose(){},
  diagnostics(){return {enabled:false,connected:false,disabledForDemo:true};}
});
const multiplayerClient=MULTIPLAYER_DISABLED_DEMO_MODE
  ?createDisabledMultiplayerClient()
  :new ResortMultiplayer({
    scene,endpoint:MULTIPLAYER_SERVER_URL,name:getMultiplayerName(),
    statusElement:multiplayerStatusElement,statusTextElement:multiplayerStatusTextElement,
    templateProvider:()=>({skierAvatar:skierController.skierAvatar,skiRig:skierController.skiRig}),
    poseNodeNames:REMOTE_SKIER_POSE_NODES
  });
if(!MULTIPLAYER_DISABLED_DEMO_MODE){
  multiplayerClient.connect();
  multiplayerStatusElement.title='В обзоре: двойной клик по земле ставит пронумерованный флажок; двойной клик по своему флажку удаляет его. Номер отображается над флажком. Линейка синхронизируется со всеми участниками.';
}
const sharedFlagRaycaster=new THREE.Raycaster();
const sharedFlagPointer=new THREE.Vector2();
const sharedFlagNormalMatrix=new THREE.Matrix3();
function placeSharedFlagFromOverviewClick(event){
  if(MULTIPLAYER_DISABLED_DEMO_MODE)return;
  if(state.mode!=='overview'||event.button!==0||event.target!==renderer.domElement)return;
  if(appRoot.classList.contains('editor-open')||appRoot.classList.contains('optimizer-open'))return;
  if(document.getElementById('measureBtn')?.classList.contains('active'))return;
  const rect=renderer.domElement.getBoundingClientRect();
  if(rect.width<2||rect.height<2)return;
  sharedFlagPointer.set(
    ((event.clientX-rect.left)/rect.width)*2-1,
    -((event.clientY-rect.top)/rect.height)*2+1
  );
  camera.updateMatrixWorld(true);
  sharedFlagRaycaster.setFromCamera(sharedFlagPointer,camera);
  // Double-clicking a shared flag removes it instead of planting another flag underneath.
  const markerEntries=[...multiplayerClient.markers.entries()];
  const markerTargets=markerEntries.map(([,marker])=>marker.group);
  const markerHit=sharedFlagRaycaster.intersectObjects(markerTargets,true)[0];
  if(markerHit){
    let markerRoot=markerHit.object;
    while(markerRoot&&!markerRoot.userData?.gradeOptimizerSharedMarkerId)markerRoot=markerRoot.parent;
    const markerId=String(markerRoot?.userData?.gradeOptimizerSharedMarkerId||'');
    if(markerId&&multiplayerClient.ownedMarkers.has(markerId))multiplayerClient.removeOwnedMarker(markerId);
    return;
  }
  // Use the same complete visible geometry inventory as Overview focus and the measuring tool.
  const pickTargets=getOverviewGeometryTargets();
  if(!pickTargets.length)return;
  const hits=sharedFlagRaycaster.intersectObjects(pickTargets,false);
  const hit=hits.find(item=>item.object?.isMesh&&item.face&&item.distance>0.2&&item.distance<1800);
  if(!hit)return;
  const normal=hit.face.normal.clone().applyMatrix3(
    sharedFlagNormalMatrix.getNormalMatrix(hit.object.matrixWorld)
  ).normalize();
  const point=hit.point.clone().addScaledVector(normal,0.12);
  multiplayerClient.addMarker(point);
}
// Bottom-right trash clears the user's own flags and the current ruler.
// In standalone demo pages multiplayer flags are disabled, but ruler clearing remains available.
const clearMyFlagsButton=document.getElementById('clearMyFlags');
if(clearMyFlagsButton){
  const updateClearMyFlagsButton=()=>{
    const hasOwnedFlags=!MULTIPLAYER_DISABLED_DEMO_MODE&&multiplayerClient.ownedMarkers.size>0;
    const hasMeasurement=!!(measureGroup||measurePts.length);
    clearMyFlagsButton.disabled=!hasOwnedFlags&&!hasMeasurement;
  };
  syncClearTrashButton=updateClearMyFlagsButton;
  clearMyFlagsButton.title='Удалить мои флажки и линейку';
  clearMyFlagsButton.setAttribute('aria-label','Удалить мои флажки и линейку');
  clearMyFlagsButton.addEventListener('click',()=>{
    if(!MULTIPLAYER_DISABLED_DEMO_MODE)multiplayerClient.clearOwnedMarkers();
    if(measureGroup||measurePts.length)clearMeasure();
    updateClearMyFlagsButton();
  });
  if(!MULTIPLAYER_DISABLED_DEMO_MODE)multiplayerClient.onMarkersChanged=updateClearMyFlagsButton;
  updateClearMyFlagsButton();
}
if(!MULTIPLAYER_DISABLED_DEMO_MODE){
  const multiplayerPublishTimer=window.setInterval(()=>multiplayerClient.publish(buildMultiplayerState()),40);
  window.addEventListener('pagehide',()=>{
    window.clearInterval(multiplayerPublishTimer);
    multiplayerClient.dispose();
  },{once:true});
}

const mobileControlsLayer=document.getElementById('mobileControls');
const mobileModeHint=document.getElementById('mobileModeHint');
const mobileSpeedBox=document.getElementById('mobileSpeedBox');
const mobileMoveStick=document.getElementById('mobileMoveStick');
const mobileLookStick=document.getElementById('mobileLookStick');
const mobileTouchQuery=window.matchMedia('(pointer: coarse) and (max-width: 900px), (pointer: coarse) and (max-height: 520px)');
const mobileTouch={enabled:false,moveX:0,moveY:0,lookX:0,lookY:0};
const mobileHeldKeys=new Set();

function setMobileControllerKey(key,pressed){
  const controller=state.mode==='skier'?skierController:state.mode==='drone'?droneController:null;
  if(!controller)return;
  if(pressed)controller.keys.add(key);else controller.keys.delete(key);
  if(pressed)mobileHeldKeys.add(key);else mobileHeldKeys.delete(key);
}
function clearMobileTouchInput(){
  [...mobileHeldKeys].forEach(key=>{skierController.keys.delete(key);droneController.keys.delete(key);});
  mobileHeldKeys.clear();
  mobileTouch.moveX=mobileTouch.moveY=mobileTouch.lookX=mobileTouch.lookY=0;
  [mobileMoveStick,mobileLookStick].forEach(stick=>{
    if(stick){stick.style.setProperty('--stick-x','0px');stick.style.setProperty('--stick-y','0px');}
  });
  mobileControlsLayer?.querySelectorAll('.mobile-actions button.is-pressed').forEach(button=>button.classList.remove('is-pressed'));
}
function updateMobileMoveKeys(x,y){
  mobileTouch.moveX=x;mobileTouch.moveY=y;
  const enterThreshold=0.36,exitThreshold=0.27;
  const desired={
    a:x<(mobileHeldKeys.has('a')?-exitThreshold:-enterThreshold),
    d:x>(mobileHeldKeys.has('d')?exitThreshold:enterThreshold),
    w:y<-(mobileHeldKeys.has('w')?exitThreshold:enterThreshold),
    s:y>(mobileHeldKeys.has('s')?exitThreshold:enterThreshold)
  };
  Object.entries(desired).forEach(([key,pressed])=>{
    const previous=mobileHeldKeys.has(key);
    if(pressed&&!previous)setMobileControllerKey(key,true);
    else if(!pressed&&previous)setMobileControllerKey(key,false);
  });
}
function bindMobileStick(element,kind){
  if(!element)return;
  let pointerId=null;
  const reset=()=>{
    pointerId=null;
    element.style.setProperty('--stick-x','0px');element.style.setProperty('--stick-y','0px');
    if(kind==='move')updateMobileMoveKeys(0,0);
    else{mobileTouch.lookX=0;mobileTouch.lookY=0;}
  };
  const update=event=>{
    const rect=element.getBoundingClientRect();
    const cx=rect.left+rect.width/2,cy=rect.top+rect.height/2;
    const radius=Math.max(22,rect.width*0.29);
    let dx=(event.clientX-cx)/radius,dy=(event.clientY-cy)/radius;
    const length=Math.hypot(dx,dy);
    if(length>1){dx/=length;dy/=length;}
    element.style.setProperty('--stick-x',(dx*radius).toFixed(1)+'px');
    element.style.setProperty('--stick-y',(dy*radius).toFixed(1)+'px');
    if(kind==='move')updateMobileMoveKeys(dx,dy);
    else{
      const lookDeadzone=0.18;
      const lookLength=Math.hypot(dx,dy);
      const normalized=lookLength>lookDeadzone?Math.min(1,(lookLength-lookDeadzone)/(1-lookDeadzone)):0;
      const response=normalized*normalized;
      const scale=lookLength>1e-6?response/lookLength:0;
      mobileTouch.lookX=dx*scale;mobileTouch.lookY=dy*scale;
    }
  };
  element.addEventListener('pointerdown',event=>{
    if(!mobileTouch.enabled||pointerId!==null)return;
    event.preventDefault();pointerId=event.pointerId;
    try{element.setPointerCapture(pointerId);}catch(error){}
    update(event);
  });
  element.addEventListener('pointermove',event=>{
    if(event.pointerId!==pointerId)return;
    event.preventDefault();update(event);
  });
  const finish=event=>{
    if(event.pointerId!==pointerId)return;
    event.preventDefault();reset();
  };
  element.addEventListener('pointerup',finish);
  element.addEventListener('pointercancel',finish);
  element.addEventListener('lostpointercapture',()=>{if(pointerId!==null)reset();});
}
bindMobileStick(mobileMoveStick,'move');
bindMobileStick(mobileLookStick,'look');

let mobileActionPointerId=null,mobileActionPointerButton=null;
const finishMobileActionPointer=event=>{
  if(mobileActionPointerId===null||
     (event&&event.pointerId!==undefined&&event.pointerId!==mobileActionPointerId))return;
  const button=mobileActionPointerButton;
  const key=button?.dataset.mobileKey;
  const action=button?.dataset.mobileAction;
  const activateAction=event?.type==='pointerup'&&action!==undefined&&mobileTouch.enabled;
  if(key!==undefined&&mobileHeldKeys.has(key))setMobileControllerKey(key,false);
  button?.classList.remove('is-pressed');
  mobileActionPointerId=null;mobileActionPointerButton=null;
  if(!activateAction||state.mode!=='skier'||!skierController.active)return;
  if(action==='jump')skierController._tryManualJump();
  if(action==='camera')skierController.cycleCameraPresentation();
  if(action==='isometric')skierController.toggleIsometricCamera();
};
mobileControlsLayer?.querySelectorAll('[data-mobile-key],[data-mobile-action]').forEach(button=>{
  button.addEventListener('pointerdown',event=>{
    if(!mobileTouch.enabled||mobileActionPointerId!==null)return;
    event.preventDefault();event.stopPropagation();
    mobileActionPointerId=event.pointerId;mobileActionPointerButton=button;
    button.classList.add('is-pressed');
    const key=button.dataset.mobileKey;
    if(key!==undefined){
      setMobileControllerKey(key,true);
      // Capturing held-key controls keeps Shift and movement keys released even
      // when the finger slides off the button. Tap actions use window-level
      // pointerup so they cannot become stuck after a lost pointer capture.
      try{button.setPointerCapture(mobileActionPointerId);}catch(error){}
    }
  });
  button.addEventListener('lostpointercapture',event=>{
    if(mobileActionPointerId===event.pointerId){
      finishMobileActionPointer({pointerId:event.pointerId,type:'pointercancel'});
    }
  });
});
window.addEventListener('pointerup',finishMobileActionPointer,true);
window.addEventListener('pointercancel',finishMobileActionPointer,true);
window.addEventListener('blur',()=>finishMobileActionPointer({type:'pointercancel'}));

function updateMobileDeviceMode(){
  const enabled=mobileTouchQuery.matches;
  if(mobileTouch.enabled!==enabled)clearMobileTouchInput();
  mobileTouch.enabled=enabled;
  appRoot.classList.toggle('mobile-mode',enabled);
  skierController.touchMode=enabled;droneController.touchMode=enabled;
  controls.enableZoom=enabled;controls.enablePan=true;
  controls.touches={ONE:THREE.TOUCH.ROTATE,TWO:THREE.TOUCH.DOLLY_PAN};
  if(enabled){
    controls.zoomSpeed=0.85;renderer.domElement.style.touchAction='none';
    skierLockHintEl.textContent='Управляй стиками на экране · справа — поворот камеры';
    droneLockHintEl.textContent='Левый стик — полёт · правый — направление камеры';
  }else{
    renderer.domElement.style.touchAction='';controls.zoomSpeed=1;
  }
}
function updateMobileModeHint(){
  if(!mobileModeHint)return;
  const labels={
    overview:'ОБЗОР · 1 палец — вращение · 2 пальца — масштаб',
    drone:'ЛЕВЫЙ СТИК — полёт · ПРАВЫЙ — поворот камеры'
  };
  // Keep the skier view clean: its stick controls are already visible at the
  // bottom of the screen, so do not repeat their instructions in the top HUD.
  mobileModeHint.hidden=state.mode==='skier';
  mobileModeHint.textContent=labels[state.mode]||labels.overview;
  if(mobileSpeedBox)mobileSpeedBox.hidden=state.mode==='overview';
}
updateMobileDeviceMode();
window.addEventListener('resize',updateMobileDeviceMode,{passive:true});
window.addEventListener('orientationchange',()=>requestAnimationFrame(updateMobileDeviceMode),{passive:true});
mobileTouchQuery.addEventListener?.('change',updateMobileDeviceMode);


const LOCAL_ASSET_DB_NAME='grade-optimizer-local-assets';
function openLocalAssetDatabase(){
  if(!window.indexedDB)return Promise.reject(new Error('Локальное хранилище браузера недоступно.'));
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open('preview219:' + LOCAL_ASSET_DB_NAME,1);
    request.onupgradeneeded=()=>{
      const db=request.result;
      if(!db.objectStoreNames.contains('models'))db.createObjectStore('models');
    };
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error||new Error('Не удалось открыть локальное хранилище.'));
  });
}
async function saveSceneAssetLocally(asset){
  if(!asset?.sourceBuffer)return;
  const db=await openLocalAssetDatabase();
  try{
    await new Promise((resolve,reject)=>{
      const tx=db.transaction('models','readwrite');
      const record={
        buffer:asset.sourceBuffer.slice(0),
        name:asset.name,
        meta:{...asset.meta},
        sourcePath:asset.sourcePath||null,
        nodeVisibility:collectEditorNodeVisibility(asset.root),
        nodeMetadata:collectEditorNodeMetadata(asset.root),
        visible:asset.root.visible,
        transform:{
          position:asset.root.position.toArray(),
          rotation:[asset.root.rotation.x,asset.root.rotation.y,asset.root.rotation.z],
          scale:asset.root.scale.toArray()
        }
      };
      tx.objectStore('models').put(record,'scene-asset:'+asset.id);
      tx.oncomplete=resolve;
      tx.onerror=()=>reject(tx.error||new Error('Не удалось сохранить GLB-модель.'));
      tx.onabort=()=>reject(tx.error||new Error('Сохранение GLB-модели отменено.'));
    });
  }finally{db.close();}
}
async function persistImportedEditorAsset(asset){
  if(!asset||asset.sourceType==='scene'||!asset.sourceBuffer)return;
  if(currentClientSlug&&clientWorkspaceReady){
    markClientProjectDirty('изменения импортированной модели');
    return;
  }
  if(asset.meta?.modelDirty){
    asset.sourceBuffer=await exportAssetForClientPublish(asset);
    asset.meta.sourceFile=slugAssetName(asset.name)+'.glb';
    asset.meta.modelDirty=false;
  }
  await saveSceneAssetLocally(asset);
}
async function deleteSceneAssetLocally(id){
  const db=await openLocalAssetDatabase();
  try{
    await new Promise((resolve,reject)=>{
      const tx=db.transaction('models','readwrite');
      tx.objectStore('models').delete('scene-asset:'+id);
      tx.oncomplete=resolve;
      tx.onerror=()=>reject(tx.error||new Error('Не удалось удалить GLB-модель.'));
      tx.onabort=()=>reject(tx.error||new Error('Удаление GLB-модели отменено.'));
    });
  }finally{db.close();}
}
async function restoreSceneAssetsLocally(){
  const db=await openLocalAssetDatabase();
  let records=[];
  try{
    records=await new Promise((resolve,reject)=>{
      const tx=db.transaction('models','readonly');
      const request=tx.objectStore('models').openCursor();
      const found=[];
      request.onsuccess=()=>{
        const cursor=request.result;
        if(!cursor){resolve(found);return;}
        if(String(cursor.key).startsWith('scene-asset:'))found.push({key:String(cursor.key),record:cursor.value});
        cursor.continue();
      };
      request.onerror=()=>reject(request.error||new Error('Не удалось прочитать локальные модели.'));
      tx.onabort=()=>reject(tx.error||new Error('Чтение локальных моделей отменено.'));
    });
  }finally{db.close();}
  let restored=0;
  for(const entry of records){
    const record=entry.record;
    if(!record?.buffer)continue;
    try{
      const buffer=record.buffer.slice(0);
      const model=await parseSceneModel(buffer,record.meta?.sourceFile||'model.glb');
      const root=model.scene||model.scenes?.[0];
      if(!root)throw new Error('Модель не содержит сцены.');
      captureEditorNodeVisibilityDefaults(root);
      const id=entry.key.slice('scene-asset:'.length);
      const meta={...(record.meta||{}),id,name:record.name||root.name||id};
      if(record.transform?.position)root.position.fromArray(record.transform.position);
      if(record.transform?.rotation)root.rotation.set(...record.transform.rotation);
      if(record.transform?.scale)root.scale.fromArray(record.transform.scale);
      root.visible=record.visible!==false;
      applyEditorNodeVisibility(root,record.nodeVisibility||[]);
      applyEditorNodeMetadata(root,record.nodeMetadata||[]);
      root.name=meta.name;
      root.userData.resortAssetId=id;
      root.userData.resortAsset={...meta};
      configureImportedShadowMeshes(root,{stageOne:isMayaStageOneFbx(root,record.meta?.sourceFile||meta.name)});
      scene.add(root);
      state.importedAssets.push({id,name:meta.name,root,meta,sourceType:'imported',sourceBuffer:buffer,sourcePath:record.sourcePath||null});
      syncStageOneShadowCasterOverrides();
      restored++;
    }catch(error){
      console.warn('Не удалось восстановить '+(record.name||entry.key)+':',error);
    }
  }
  refreshEditorAssetList();
  updateTerrainResetControl();
  if(restored)setEditorStatus('Восстановлено из этого браузера: '+restored+' GLB-моделей.');
  return restored;
}
const modeHudElements={
  skier:document.getElementById('skierHud'),
  drone:document.getElementById('droneHud')
};
let modeHudFitFrame=0;
function fitModeHudToViewport(){
  const hud=modeHudElements[state.mode];
  if(!hud||!view.clientHeight||hud.offsetParent===null)return;
  hud.style.transform='none';
  const naturalHeight=hud.offsetHeight;
  if(!naturalHeight)return;
  const compactViewport=window.matchMedia('(max-width:720px)').matches;
  const bottomOffset=compactViewport?8:16;
  const availableHeight=Math.max(1,view.clientHeight-bottomOffset-12);
  const scale=Math.min(1,availableHeight/naturalHeight);
  hud.style.transformOrigin='bottom left';
  hud.style.transform=scale<0.999?'scale('+scale.toFixed(4)+')':'none';
}
function scheduleModeHudFit(){
  if(modeHudFitFrame)cancelAnimationFrame(modeHudFitFrame);
  modeHudFitFrame=requestAnimationFrame(()=>{
    modeHudFitFrame=0;
    fitModeHudToViewport();
  });
}
if(typeof ResizeObserver!=='undefined'){
  const modeHudResizeObserver=new ResizeObserver(scheduleModeHudFit);
  modeHudResizeObserver.observe(view);
  Object.values(modeHudElements).forEach(hud=>modeHudResizeObserver.observe(hud));
}
window.addEventListener('resize',scheduleModeHudFit,{passive:true});
snowFrictionInput.addEventListener('input',e=>{
  skierController.setSnowFriction(parseFloat(e.target.value));
});
// Apply the configured default immediately, before the first skier-mode entry.
skierController.setSnowFriction(parseFloat(snowFrictionInput.value));

function resizeSceneAfterModeChange() {
  scheduleViewportResize();
  requestAnimationFrame(() => {
    scheduleViewportResize();
    scheduleModeHudFit();
  });
}

function captureOverviewSnapshot(){
  if(overviewSnapshot)return;
  overviewSnapshot={
    position:camera.position.clone(),quaternion:camera.quaternion.clone(),target:controls.target.clone(),
    terrainVisible:state.terrain?.visible??true,
    materials:state.terrainMats.map(m=>[m,m.opacity,m.transparent]),
    groups:[state.designGroup,state.labelsGroup,state.terrainLabelsGroup,measureGroup].filter(Boolean).map(g=>[g,g.visible])
  };
}
function getCameraOpticsPassHandle(name,defaultEnabled){
  let handle=cameraOptics?.[name];
  if(!handle||typeof handle!=='object'){
    handle={enabled:defaultEnabled};
    if(cameraOptics)cameraOptics[name]=handle;
    console.error('[Grade Optimizer WebGPU] Restored missing CameraOptics pass handle:',name);
  }
  if(typeof handle.enabled!=='boolean')handle.enabled=defaultEnabled;
  return handle;
}
function applySkierPerformanceProfile(){
  if(skierPerformanceRestore)return;
  const bloomPass=getCameraOpticsPassHandle('bloomPass',true);
  const bokehPass=getCameraOpticsPassHandle('bokehPass',false);
  const lensPass=getCameraOpticsPassHandle('lensPass',false);
  skierPerformanceRestore={
    cameraOpticsEnabled:cameraOptics.enabled,
    bloomPassEnabled:bloomPass.enabled,
    bokehPassEnabled:bokehPass.enabled,
    lensPassEnabled:lensPass.enabled,
    shadowMapEnabled:renderer.shadowMap.enabled,
    volumetricsVisible:weatherSystem.volumetricsVisible,
    pixelRatio:renderer.getPixelRatio()
  };
  // CameraOptics v5 keeps the base tone/color grade while using a single-output
  // scene pass in Skier mode: no velocity MRT, overlay mask, motion blur or lens FX.
  if(skierPerformanceRestore.cameraOpticsEnabled){
    if(typeof cameraOptics.setPerformanceProfile==='function')cameraOptics.setPerformanceProfile('skier');
    else{
      bloomPass.enabled=false;
      bokehPass.enabled=false;
      lensPass.enabled=skierPerformanceRestore.lensPassEnabled;
    }
  }
  renderer.shadowMap.enabled=false;
  // Keep the ordinary cloud sprites, but bypass the expensive volumetric cloud pass while skiing.
  weatherSystem.setVolumetricsVisible(false);
  const performanceRatio=Math.min(skierPerformanceRestore.pixelRatio,resolveViewportPixelRatio(view.clientWidth,view.clientHeight,true));
  if(Math.abs(performanceRatio-skierPerformanceRestore.pixelRatio)>0.001){
    renderer.setPixelRatio(performanceRatio);
    renderer.setSize(view.clientWidth,view.clientHeight,false);
  }
}
function restoreSkierPerformanceProfile(){
  if(!skierPerformanceRestore)return;
  cameraOptics.setPerformanceProfile?.('default');
  cameraOptics.enabled=skierPerformanceRestore.cameraOpticsEnabled;
  getCameraOpticsPassHandle('bloomPass',true).enabled=skierPerformanceRestore.bloomPassEnabled;
  getCameraOpticsPassHandle('bokehPass',false).enabled=skierPerformanceRestore.bokehPassEnabled;
  getCameraOpticsPassHandle('lensPass',false).enabled=skierPerformanceRestore.lensPassEnabled;
  renderer.shadowMap.enabled=skierPerformanceRestore.shadowMapEnabled;
  weatherSystem.setVolumetricsVisible(skierPerformanceRestore.volumetricsVisible);
  renderer.setPixelRatio(resolveViewportPixelRatio(view.clientWidth,view.clientHeight,false));
  renderer.setSize(view.clientWidth,view.clientHeight,false);
  skierPerformanceRestore=null;
}
function restoreOverviewPresentation(){
  restoreSkierPerformanceProfile();
  if(!overviewSnapshot)return;
  state.terrainVisible=overviewSnapshot.terrainVisible;
  if(state.terrain)state.terrain.visible=overviewSnapshot.terrainVisible;
  (overviewSnapshot.materials||[]).forEach(([m,opacity,transparent])=>{m.opacity=opacity;m.transparent=transparent;});
  (overviewSnapshot.groups||[]).forEach(([group,visible])=>{group.visible=visible;});
  // Reassert the opaque terrain state after restoring a potentially stale snapshot.
  applyTerrainLook();
}
function applySkierPresentation(){
  captureOverviewSnapshot();
  (overviewSnapshot.groups||[]).forEach(([group])=>{group.visible=false;});
  applyTerrainLook();
  // Skier physics always needs its ground, even if the Overview layer was hidden.
  if(state.terrain)state.terrain.visible=true;
  applySkierPerformanceProfile();
}
function updateModeSwitcher(){
  syncSafetyFenceModeVisibility();
  const isDrone=state.mode==='drone';
  const isSkier=state.mode==='skier';
  modeSwitchIcon.innerHTML=isDrone?'<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 10h8l2 4H6l2-4Z"/><path d="M12 10V6M9 6h6M6 8 3 6M18 8l3-2M6 15l-2 2M18 15l2 2"/><circle cx="3" cy="5" r="1.8"/><circle cx="21" cy="5" r="1.8"/><circle cx="4" cy="18" r="1.8"/><circle cx="20" cy="18" r="1.8"/></svg>':'⛷';
  skierModeButton.setAttribute('aria-label',isSkier?'Выбрать другой склон':'Выбрать склон');
  skierModeButton.title=isSkier?'Открыть список склонов для повторного спауна':'Открыть список склонов';
  skierModeButton.classList.toggle('active',state.mode==='skier');
  droneModeButton.classList.toggle('active',state.mode==='drone');
  overviewModeButton.classList.toggle('active',state.mode==='overview'&&!state.moundAnalysisMode);
  document.getElementById('moundAnalysisToggle')?.classList.toggle('active',!!state.moundAnalysisMode);
  const originalTerrainLayer=state.sceneLayer==='original';
  const queue2Layer=state.sceneLayer==='queue2';
  skierModeButton.disabled=originalTerrainLayer||queue2Layer;
  skierModeButton.title=queue2Layer
    ?'Лыжник для Queue 2 станет доступен после экспорта центральных линий и physics setup'
    :'Открыть режим лыжника';
  droneModeButton.disabled=originalTerrainLayer;
  optimizerToggleButton.disabled=originalTerrainLayer;
  optimizerToggleButton.title=originalTerrainLayer
    ?'Оптимизация доступна после выбора очереди 1 или 2'
    :queue2Layer
      ?'Оптимизация склонов · Queue 2'
      :'Оптимизация склонов · Queue 1';
  const sceneEditorButton=document.getElementById('editorToggle');
  if(sceneEditorButton)sceneEditorButton.disabled=originalTerrainLayer;
  const cameraSaveButton=document.getElementById('saveOverviewCamera');
  if(cameraSaveButton){
    const canSave=state.mode==='overview'&&!!state.root&&clientWorkspaceReady;
    cameraSaveButton.disabled=!canSave;
    cameraSaveButton.classList.toggle('saved',!!state.savedOverviewCameras?.[String(state.slope)]);
    cameraSaveButton.title=canSave?'Сохранить стартовый ракурс обзора':'Доступно после загрузки сцены и проекта в режиме «Обзор»';
  }
  updateSceneLayerSwitcher();
  updateMobileModeHint();
  applySlopeAnalysisLayerVisibility();
  updateSkierSpawnOverlayVisibility();
  updateSkierSpawnPanel();
}

function syncSkiLiftLayerControl(){
  const input=document.getElementById('layerSkiLiftsVisible');
  if(input)input.checked=state.skiLiftsLayerVisible!==false;
}
function syncSkiLiftLayerVisibility(){
  // Existing lift routes are shared infrastructure and remain visible in both
  // queue previews until separate Queue 2 lift routes are published.
  const shouldShow=(state.sceneLayer==='queue1'||state.sceneLayer==='queue2')&&!state.optimizeMode&&state.skiLiftsLayerVisible!==false;
  skiLiftSystem.setDisplayEnabled(shouldShow);
  syncSkiLiftLayerControl();
}

function syncQueueGeometryOpacityControl(queue1Active,queue2Active){
  const switcher=document.getElementById('sceneLayerSwitcher');
  if(!switcher)return;
  let panel=document.getElementById('sceneQueueGeometryOpacityPanel');
  if(!panel){
    if(!document.getElementById('sceneQueueGeometryOpacityStyles')){
      const style=document.createElement('style');
      style.id='sceneQueueGeometryOpacityStyles';
      style.textContent=`
        #sceneLayerSwitcher .scene-queue-opacity-panel{position:absolute;right:52px;width:148px;box-sizing:border-box;display:grid;gap:6px;padding:8px 10px 7px;border:1px solid rgba(130,199,164,.32);border-radius:9px;background:rgba(15,25,33,.96);box-shadow:0 7px 22px rgba(0,0,0,.35);backdrop-filter:blur(12px);pointer-events:auto;transform:translateY(-50%);z-index:12}
        #sceneLayerSwitcher .scene-queue-opacity-panel[hidden]{display:none!important}
        #sceneLayerSwitcher .scene-queue-opacity-head{display:flex;align-items:center;justify-content:space-between;gap:8px;color:#a8c0b3;font:800 8px/1.2 system-ui,sans-serif;letter-spacing:.65px;white-space:nowrap}
        #sceneLayerSwitcher .scene-queue-opacity-head strong{color:#eafff1;font:850 10px/1 system-ui,sans-serif;font-variant-numeric:tabular-nums}
        #sceneLayerSwitcher .scene-queue-opacity-panel input[type=range]{display:block;width:100%;height:14px;margin:0;accent-color:#75d6a1;cursor:pointer}
        @media(max-width:620px){#sceneLayerSwitcher .scene-queue-opacity-panel{right:48px;width:132px;padding:7px 8px 6px;gap:5px}#sceneLayerSwitcher .scene-queue-opacity-head{font-size:7px}}
      `;
      document.head.appendChild(style);
    }
    panel=document.createElement('div');
    panel.id='sceneQueueGeometryOpacityPanel';
    panel.className='scene-queue-opacity-panel';
    panel.hidden=true;
    panel.innerHTML='<div class="scene-queue-opacity-head"><span>ПРОЗРАЧНОСТЬ</span><strong id="sceneQueueGeometryOpacityValue">100%</strong></div><input id="sceneQueueGeometryOpacitySlider" type="range" min="0" max="100" step="1" value="100" aria-label="Прозрачность активной очереди">';
    switcher.appendChild(panel);
    const slider=panel.querySelector('#sceneQueueGeometryOpacitySlider');
    slider.addEventListener('input',()=>{
      const queue=state.sceneLayer==='queue2'?'queue2':state.sceneLayer==='queue1'?'queue1':null;
      if(!queue)return;
      const opacity=THREE.MathUtils.clamp(Number(slider.value)/100,0,1);
      state.queueGeometryOpacity[queue]=opacity;
      const value=panel.querySelector('#sceneQueueGeometryOpacityValue');
      if(value)value.textContent=Math.round(opacity*100)+'%';
      try{localStorage.setItem('preview219:' + QUEUE_GEOMETRY_OPACITY_STORAGE_KEY,JSON.stringify(state.queueGeometryOpacity));}
      catch(error){console.warn('Не удалось сохранить прозрачность очередей:',error);}
      applyStageGeometryOpacity();
    });
  }
  const queue=queue1Active?'queue1':queue2Active?'queue2':null;
  const visible=state.mode==='overview'&&!!queue;
  panel.hidden=!visible;
  if(!visible)return;
  const button=document.getElementById(queue==='queue1'?'sceneLayerQueue1':'sceneLayerQueue2');
  const slider=panel.querySelector('#sceneQueueGeometryOpacitySlider');
  const value=panel.querySelector('#sceneQueueGeometryOpacityValue');
  const percent=Math.round(THREE.MathUtils.clamp(Number(state.queueGeometryOpacity?.[queue]??1),0,1)*100);
  if(slider&&document.activeElement!==slider)slider.value=String(percent);
  if(value)value.textContent=percent+'%';
  if(button)panel.style.top=(button.offsetTop+button.offsetHeight/2)+'px';
  panel.title='Прозрачность геометрии '+(queue==='queue1'?'Очереди 1':'Очереди 2');
}

function updateSceneLayerSwitcher(){
  const originalButton=document.getElementById('sceneLayerOriginal');
  const queue1Button=document.getElementById('sceneLayerQueue1');
  const queue2Button=document.getElementById('sceneLayerQueue2');
  const original=state.sceneLayer==='original';
  const queue1=state.sceneLayer==='queue1';
  const queue2=state.sceneLayer==='queue2';
  const queue2Available=hasQueue2SceneAssets();
  if(originalButton){
    originalButton.classList.toggle('active',original);
    originalButton.setAttribute('aria-pressed',String(original));
    originalButton.disabled=!state.canonicalTerrainLoaded||!state.baseTerrain;
    originalButton.title=original
      ?'Оригинальный рельеф · активен'
      :'Показать исходный рельеф и деревья';
  }
  if(queue1Button){
    queue1Button.classList.toggle('active',queue1);
    queue1Button.setAttribute('aria-pressed',String(queue1));
    queue1Button.disabled=false;
    queue1Button.title=QUEUE1_DEMO_MODE
      ?'Очередь 1 · режим демонстрации'
      :'Очередь 1 · Ctrl+клик — открыть отдельное демо';
  }
  if(queue2Button){
    queue2Button.classList.toggle('active',queue2);
    queue2Button.setAttribute('aria-pressed',String(queue2));
    queue2Button.disabled=!queue2Available||QUEUE1_DEMO_MODE;
    queue2Button.title=queue2Available
      ?(queue2?'Очередь 2 · активна':'Показать геометрию второй очереди')
      :'Очередь 2 · ожидает FBX-геометрию с phase=stage_2';
  }
  syncQueueGeometryOpacityControl(queue1,queue2);
  syncSkiLiftLayerControl();
}
function syncGlobalSceneLayerVisibility(){
  const original=state.sceneLayer==='original';
  const activeImportedTerrain=state.importedAssets.find(asset=>
    asset.id===state.activeTerrainAssetId&&asset.meta?.category==='terrain'&&
    isImportedAssetInScenePhase(asset.meta,state.sceneLayer)&&asset.meta.visible!==false
  );
  if(state.root)state.root.visible=true;
  // Original Terrain remains the common base wherever the selected phase has
  // no active imported Terrain of its own.
  if(state.baseTerrain)state.baseTerrain.visible=original||!activeImportedTerrain;
  state.importedAssets.forEach(asset=>{
    const meta=asset.meta||{};
    const phase=String(meta.phase||'always').trim().toLowerCase();
    const isStageTwoQueueAsset=state.sceneLayer==='queue2'&&phase==='stage_2';
    const isActiveTerrain=meta.category==='terrain'&&meta.activeTerrain===true;
    const isMoundAnalysisVariant=/^analysis_h_variant_\d+$/i.test(String(asset.id||''));
    // Optimizer is a combined comparison view and temporarily includes Queue 2
    // even while the global scene layer remains on Queue 1.
    const analysisVisibility=moundAnalysisVisibilityOverrides.get(asset.id);
    const baseVisibility=analysisVisibility===undefined
      ?(isStageTwoQueueAsset||meta.visible!==false)
      :analysisVisibility;
    const hideBaseSlopeForAnalysis=state.moundAnalysisMode&&meta.category==='slope'&&!isMoundAnalysisVariant&&
      !(asset.id==='slopes_stage1'&&(!moundAnalysisTab.getSelectedVariantId()||moundAnalysisTab.getSelectedVariantId()==='slopes_stage1'));
    const hideBuildingForAnalysis=state.moundAnalysisMode&&String(asset.id||'')==='spa';
    const visible=(!isMoundAnalysisVariant||asset.root.userData.moundAnalysisPreviewSelected===true)&&!original&&baseVisibility&&!meta.templateOnly&&!hideBaseSlopeForAnalysis&&!hideBuildingForAnalysis&&
      (isStageTwoQueueAsset||isImportedAssetInScenePhase(meta,state.sceneLayer))&&
      (meta.category!=='terrain'||isActiveTerrain);
    asset.root.visible=visible;
    syncImportedAssetQueueComponentVisibility(asset.root,state.sceneLayer);
  });
  syncSkiLiftLayerVisibility();
  if(original){
    if(state.designGroup)state.designGroup.visible=false;
    if(state.labelsGroup)state.labelsGroup.visible=false;
    if(state.terrainLabelsGroup)state.terrainLabelsGroup.visible=false;
    if(state.skierSpawnGroup)state.skierSpawnGroup.visible=false;
    if(state.treeAreaGroup)state.treeAreaGroup.visible=false;
    if(state.slopeAnalysisGroup)state.slopeAnalysisGroup.visible=false;
    if(state.slopeBoundaryPreviewGroup)state.slopeBoundaryPreviewGroup.visible=false;
    if(state.safetyFenceGroup)state.safetyFenceGroup.visible=false;
  }
  syncTreesVisibility();
  syncSafetyFenceModeVisibility();
  applySlopeAnalysisLayerVisibility();
  syncParkingCurvesLayerVisibility();
  syncSlopeBoundaryPreviewVisibility();
  updateSkierSpawnOverlayVisibility();
  updateTreeAreaOverlayVisibility();
  applyStageGeometryOpacity();
}
async function setGlobalSceneLayer(layer,{preserveEditor=false}={}){
  if(state.moundAnalysisMode&&layer!==state.sceneLayer)moundAnalysisTab.close();
  if(QUEUE1_DEMO_MODE&&layer!=='queue1')return false;
  if(!['original','queue1','queue2'].includes(layer))return false;
  if(layer==='queue2'&&!hasQueue2SceneAssets()){
    showModeSwitchFeedback('Очередь 2 пока пуста. Сначала экспортируй FBX-геометрию с phase=stage_2 из Maya.');
    updateSceneLayerSwitcher();
    return false;
  }
  if(layer==='original'&&(!state.canonicalTerrainLoaded||!state.baseTerrain)){
    showModeSwitchFeedback('Канонический Original Terrain ещё не загружен.');
    return false;
  }

  const optimizerWasOpen=state.optimizeMode;
  if(state.mode!=='overview'){
    await setSceneMode('overview');
    if(state.mode!=='overview')return false;
  }
  if(optimizerWasOpen&&layer==='original')await setOptimizerOpen(false);
  if(treeAreaDrawing)stopTreeAreaDrawing();
  if(skierSpawnPlacementStep)cancelSkierSpawnPlacement();
  clearMobileTouchInput();
  if(!preserveEditor&&appRoot.classList.contains('editor-open')){
    appRoot.classList.remove('editor-open');
    const editorButton=document.getElementById('editorToggle');
    editorButton?.classList.remove('active');
    editorButton?.setAttribute('aria-expanded','false');
    if(editorSelectionHelper)editorSelectionHelper.visible=false;
  }
  if(document.pointerLockElement===renderer.domElement)document.exitPointerLock?.();

  const previousLayer=state.sceneLayer;
  state.sceneLayer=layer;
  const queueChanged=previousLayer!==layer;
  if(queueChanged){
    state.curves=null;
    state.optimizerQueue=null;
    state.optimizerSlope=null;
    state.designGroup=clearGroup(state.designGroup);
    state.labelsGroup=clearGroup(state.labelsGroup);
    state.terrainLabelsGroup=clearGroup(state.terrainLabelsGroup);
    clearSlopeBoundaryPreview();
  }

  appRoot.classList.toggle('original-terrain-layer',layer==='original');
  applyTerrainLook();
  applyDesignLook();
  syncGlobalSceneLayerVisibility();
  updateSlopeAnalysisAngleLabelVisibility(true);
  updateSceneLayerSwitcher();
  updateModeSwitcher();
  clearModeSwitchFeedback();

  if(optimizerWasOpen&&queueChanged&&layer!=='original'){
    const selectedSlope=await loadSlopeList();
    if(selectedSlope){
      await switchSlopeWithoutReload(selectedSlope);
    }else{
      loadingEl.style.display='none';
      document.getElementById('stats').textContent=layer==='queue2'
        ?'Для индивидуальных склонов Queue 2 пока нет пар Left / Right. Выбери общий склон из списка после экспорта его границ.'
        :'Для выбранной очереди нет готовых пар Left / Right.';
      document.getElementById('mayaLabels').textContent='Нет данных Left / Right для выбранной очереди.';
    }
  }

  return true;
}
function applyModeWeatherDefault(){
  // Clouds and volumetric rendering are hidden only while the slope optimizer is open.
  // Restore their presentation in Overview / Skier / Drone without changing the
  // user's selected preset or the separate volumetrics preference.
  const weatherVisible=!state.optimizeMode;
  weatherSystem.setCloudsVisible(weatherVisible);
  weatherSystem.setVolumetricsVisible(weatherVisible);
  updateDaylight(state.dayTime);
  updateWeatherControls();
}
function isPreferredStageOneSkierSlopeAsset(asset){
  if(!asset?.root||asset.root.visible===false||asset.meta?.visible===false)return false;
  // scene.json uses the stable asset id even when the friendly name and the
  // binary filename omit the Slopes_Stage1 token.
  const names=[
    asset.id,asset.name,asset.root.name,asset.meta?.id,asset.meta?.name,
    asset.meta?.sourceFile,asset.root.userData?.resortAssetId,
    asset.root.userData?.resortAsset?.id
  ];
  return names.some(value=>{
    const normalized=String(value||'').toLowerCase().replace(/[^a-z0-9]+/g,'_');
    return normalized.includes('slopes_stage1')||normalized.includes('slopes_stage_1');
  });
}
function isVisibleSkierPhysicsObject(object){
  let node=object;
  while(node){
    if(node.visible===false||node.userData?.physicsCollision===false)return false;
    node=node.parent;
  }
  return true;
}
function createSkierPhysicsSurface(roots){
  const unique=[...new Set(roots.filter(Boolean))];
  if(!unique.length)return null;
  unique.forEach(root=>root.updateWorldMatrix(true,true));
  if(unique.length===1&&unique[0].isMesh&&isVisibleSkierPhysicsObject(unique[0]))return unique[0];

  const descriptors=unique.map(root=>{
    const meshes=[];
    root.traverse(object=>{
      if(object.isMesh){
        meshes.push([
          object.uuid,object.geometry?.uuid||'',object.geometry?.attributes?.position?.version||0,
          isVisibleSkierPhysicsObject(object)?1:0
        ].join(':'));
      }
    });
    return root.uuid+'|'+root.matrixWorld.elements.map(value=>Number(value.toFixed(5))).join(',')+'|'+meshes.join(',');
  });
  const key=descriptors.join(';');
  if(skierPhysicsSurfaceCache.key===key&&skierPhysicsSurfaceCache.root)return skierPhysicsSurfaceCache.root;

  const composite=new THREE.Group();
  composite.name='GO_SkierPhysicsTerrainComposite';
  composite.userData.isSkierPhysicsComposite=true;
  for(const source of unique){
    if(!isVisibleSkierPhysicsObject(source))continue;
    const copy=source.clone(true);
    copy.matrixAutoUpdate=false;
    copy.matrix.copy(source.matrixWorld);
    copy.matrixWorldNeedsUpdate=true;
    const remove=[];
    copy.traverse(object=>{
      if(!object.isMesh)return;
      if(!object.geometry?.attributes?.position||!isVisibleSkierPhysicsObject(object))remove.push(object);
    });
    remove.forEach(object=>object.parent?.remove(object));
    if(copy.isMesh&&remove.includes(copy))continue;
    let hasMesh=false;
    copy.traverse(object=>{if(object.isMesh&&object.geometry?.attributes?.position)hasMesh=true;});
    if(hasMesh)composite.add(copy);
  }
  composite.updateMatrixWorld(true);
  skierPhysicsSurfaceCache={key,root:composite};
  return composite.children.length?composite:null;
}
function resolveSkierTerrain(){
  const hasGeometry=root=>{
    if(!root||typeof root.traverse!=='function'||!isVisibleSkierPhysicsObject(root))return false;
    let found=false;
    root.traverse(object=>{
      if(object.isMesh&&object.geometry?.attributes?.position&&isVisibleSkierPhysicsObject(object))found=true;
    });
    if(!found)return false;
    root.updateWorldMatrix(true,true);
    return !new THREE.Box3().setFromObject(root).isEmpty();
  };

  const roots=[];
  const preferredSlope=state.importedAssets.find(asset=>
    isPreferredStageOneSkierSlopeAsset(asset)&&hasGeometry(asset.root)
  );
  if(preferredSlope)roots.push(preferredSlope.root);

  // An active imported Terrain replaces the hidden base terrain. Do not add
  // that previous hidden mesh as a competing collision surface.
  const activeAsset=state.importedAssets.find(asset=>asset.id===state.activeTerrainAssetId);
  if(activeAsset&&hasGeometry(activeAsset.root)){
    roots.push(activeAsset.root);
  }else{
    if(hasGeometry(state.terrain))roots.push(state.terrain);
    if(state.baseTerrain&&state.baseTerrain!==state.terrain&&hasGeometry(state.baseTerrain)){
      roots.push(state.baseTerrain);
    }
  }

  if(!roots.length&&state.root){
    state.root.updateMatrixWorld(true);
    const named=[],meshes=[];
    state.root.traverse(object=>{
      if(!object.isMesh||!object.geometry?.attributes?.position||!isVisibleSkierPhysicsObject(object))return;
      const name=(object.name||'').toLowerCase();
      if(name.includes('terrain'))named.push(object);
      else meshes.push(object);
    });
    const terrain=[...named,...meshes].find(hasGeometry)||null;
    if(terrain){
      state.terrain=terrain;
      if(!state.baseTerrain)state.baseTerrain=terrain;
      droneController.setTerrain(terrain);
      roots.push(terrain);
    }
  }
  return createSkierPhysicsSurface(roots);
}

const droneSpawnSurfaceRaycaster=new THREE.Raycaster();
const droneSpawnSurfaceDown=new THREE.Vector3(0,-1,0);
const droneSpawnSurfaceOrigin=new THREE.Vector3();
function hasTerrainSurfaceAtWorldXZ(terrain,position){
  if(!terrain||!position)return false;
  terrain.updateWorldMatrix(true,true);
  const bounds=new THREE.Box3().setFromObject(terrain);
  if(bounds.isEmpty())return false;
  const x=Number(position.x),z=Number(position.z);
  if(!Number.isFinite(x)||!Number.isFinite(z)||
     x<bounds.min.x||x>bounds.max.x||z<bounds.min.z||z>bounds.max.z)return false;
  const size=bounds.getSize(new THREE.Vector3());
  const rayTop=Math.max(bounds.max.y+Math.max(100,size.y*0.1),Number(position.y||0)+10);
  droneSpawnSurfaceOrigin.set(x,rayTop,z);
  droneSpawnSurfaceRaycaster.set(droneSpawnSurfaceOrigin,droneSpawnSurfaceDown);
  droneSpawnSurfaceRaycaster.near=0;
  droneSpawnSurfaceRaycaster.far=Math.max(1000,rayTop-bounds.min.y+100);
  return droneSpawnSurfaceRaycaster.intersectObject(terrain,true).some(hit=>hit.object?.isMesh);
}
function resolveSkierTerrainForDroneSpawn(position){
  const preferred=resolveSkierTerrain();
  if(!preferred)return null;
  if(hasTerrainSurfaceAtWorldXZ(preferred,position))return preferred;
  const originalTerrain=state.baseTerrain;
  if(originalTerrain&&originalTerrain!==preferred&&hasTerrainSurfaceAtWorldXZ(originalTerrain,position)){
    dbg('ЛЫЖНИК: вне Slopes_Stage1 — использую исходный Terrain под дроном.');
    return originalTerrain;
  }
  return preferred;
}
function captureSkierDroneHandoffState(){
  const route=skierController?.routeAssist||null;
  const routePoints=Array.isArray(route?.points)
    ?route.points.map(point=>[
      Number(Array.isArray(point)?point[0]:point?.x),
      Number(Array.isArray(point)?point[1]:point?.y),
      Number(Array.isArray(point)?point[2]:point?.z)
    ]).filter(point=>point.every(Number.isFinite))
    :[];
  skierDroneHandoffState={
    cameraPresentation:['first','third','isometric'].includes(skierController?.cameraPresentation)
      ?skierController.cameraPresentation:'isometric',
    previousNonIsometricCamera:skierController?.previousNonIsometricCamera==='third'?'third':'first',
    isometricCameraOrbitYaw:Number(skierController?.isometricCameraOrbitYaw)||0,
    isometricCameraOrbitPitch:Number(skierController?.isometricCameraOrbitPitch)||0,
    selectedPiste:String(skierRouteAssistSelectedPiste||route?.label||''),
    trackedPisteName:String(trackedPisteName||''),
    routeAssist:routePoints.length>=2?{
      points:routePoints,label:String(route?.label||skierRouteAssistSelectedPiste||''),
      corridorHalfWidthMeters:Number(route?.corridorHalfWidthMeters)||20,
      sampleSpacingMeters:Number(route?.sampleSpacingMeters)||3
    }:null
  };
  return skierDroneHandoffState;
}

function restoreSkierDroneHandoffState(){
  const saved=skierDroneHandoffState;
  if(!saved||!skierController?.active)return false;
  let routeRestored=false;
  if(saved.routeAssist?.points?.length>=2){
    const route=skierController.setRouteAssist(saved.routeAssist.points,{
      label:saved.routeAssist.label,
      corridorHalfWidthMeters:saved.routeAssist.corridorHalfWidthMeters,
      sampleSpacingMeters:saved.routeAssist.sampleSpacingMeters
    });
    routeRestored=!!route;
    if(routeRestored){
      skierRouteAssistSelectedPiste=saved.selectedPiste||saved.routeAssist.label;
      trackedPisteName=saved.trackedPisteName||skierRouteAssistSelectedPiste||null;
      pendingPisteName=null;pendingPisteNameSamples=0;
    }else{
      dbg('ЛЫЖНИК: не удалось восстановить прежнюю линию управления после дрона.');
    }
  }else{
    skierRouteAssistSelectedPiste=saved.selectedPiste||'';
    trackedPisteName=saved.trackedPisteName||null;
  }

  const cameraView=['first','third','isometric'].includes(saved.cameraPresentation)
    ?saved.cameraPresentation:'isometric';
  skierController.setCameraPresentation(cameraView);
  skierController.previousNonIsometricCamera=saved.previousNonIsometricCamera;
  if(cameraView==='isometric'){
    skierController.isometricCameraOrbitYaw=saved.isometricCameraOrbitYaw;
    skierController.isometricCameraOrbitPitch=saved.isometricCameraOrbitPitch;
    skierController._syncCamera?.(0);
  }
  skierController.setMouseSteeringPaused(false);
  skierDroneHandoffState=null;
  updateSkierRouteAssistHud();
  updateSkierSteeringCursor();
  dbg('ЛЫЖНИК: восстановлен предыдущий вид камеры'+(routeRestored?' и управление по выбранной трассе':'')+'.');
  return true;
}

async function setSceneMode(mode,{skierSpawnHint=null}={}){
  if(state.moundAnalysisMode)moundAnalysisTab.close();
  if(mode!=='skier'&&renderer?.domElement)renderer.domElement.style.cursor='default';
  if(QUEUE1_DEMO_MODE&&mode!=='overview')return;
  if(state.sceneLayer==='original'&&mode!=='overview'){
    const message='Режимы лыжника и дрона доступны только в Очереди 1.';
    showModeSwitchFeedback(message);
    return;
  }
  if(state.sceneLayer==='queue2'&&mode==='skier'){
    showModeSwitchFeedback('Режим лыжника для Queue 2 будет включён после экспорта центральных линий и настройки физики.');
    return;
  }
  if(!['overview','skier','drone'].includes(mode)||state.mode==='loading'||skierModePreparing)return;
  if(mode!=='skier'&&skierRouteAssistPanelEl&&!skierRouteAssistPanelEl.hidden)closeSkierRouteAssistPicker();
  if(mode!=='overview'&&treeAreaDrawing)stopTreeAreaDrawing();
  if(mode!=='overview'&&skierSpawnPlacementStep)cancelSkierSpawnPlacement();
  clearMobileTouchInput();
  if(mode===state.mode&&(mode==='overview'||(mode==='skier'&&skierController.active)||(mode==='drone'&&droneController.active)))return;
  const previousMode=state.mode;
  if(previousMode==='skier'&&mode==='drone'){
    captureSkierDroneHandoffState();
  }else if(mode==='overview'||(mode==='drone'&&previousMode!=='skier')){
    skierDroneHandoffState=null;
  }
  // Preserve the current overview camera pose too, so Overview -> Skier
  // uses the same eased camera handoff as Drone -> Skier.
  const handoffCameraPose=(previousMode!==mode&&(
    (previousMode==='overview'&&mode==='skier')||
    (['skier','drone'].includes(previousMode)&&['skier','drone'].includes(mode))
  ))
    ?{position:camera.position.clone(),quaternion:camera.quaternion.clone()}
    :null;
  const dronePose=previousMode==='drone'?{
    position:camera.position.clone(),yaw:camera.rotation.y,pitch:camera.rotation.x,
    velocity:droneController.velocity.clone()
  }:null;
  const requestedTerrain=mode==='skier'
    ?(dronePose&&!skierSpawnHint?resolveSkierTerrainForDroneSpawn(dronePose.position):resolveSkierTerrain())
    :null;
  if(mode==='skier'&&!requestedTerrain){
    if(sceneLoadingEl.getClientRects().length>0){
      pendingSceneMode='skier';
      dbg('ЛЫЖНИК: сцена ещё загружается — запрос сохранён до появления mesh.');
    }else{
      const rootInfo=state.root?'{root loaded, but no valid terrain mesh}':'{scene root not loaded}';
      const message='ЛЫЖНИК: не найден mesh рельефа '+rootInfo+'.';
      dbg(message);skierLockHintEl.textContent=message;showModeSwitchFeedback(message);
    }
    return;
  }
  if(mode!=='overview'){
    if(appRoot.classList.contains('editor-open')){
      appRoot.classList.remove('editor-open');editorToggleButton.classList.remove('active');
      editorToggleButton.setAttribute('aria-expanded','false');if(editorSelectionHelper)editorSelectionHelper.visible=false;
    }
    appRoot.classList.remove('optimizer-open');optimizerToggleButton.classList.remove('active');state.optimizeMode=false;
    syncEffectiveSunIntensityControls();
    updateDaylight(state.dayTime);
    syncStageOneShadowCasterOverrides();
    syncSlopeBoundaryPreviewVisibility();
    restoreStageGeometryOpacityOverrides();
    applyTerrainLook();
    applyDesignLook();
    syncTreesVisibility();
    syncSafetyFenceModeVisibility();
    captureOverviewSnapshot();
    syncSkiLiftLayerVisibility();
  }

  if(previousMode==='skier'){
    if(mode==='drone')skierController.showForDrone();
    restoreSkierPerformanceProfile();
    skierController.stop({keepSceneModel:mode==='drone'||mode==='overview'});
  }
  if(previousMode==='drone'){
    droneController.stop();
  }

  if(mode==='skier'){
    const terrain=requestedTerrain;
    if(!terrain){
      const message='ЛЫЖНИК: рельеф ещё не загружен.';
      dbg(message);skierLockHintEl.textContent=message;
      if(previousMode==='drone'&&dronePose){
        camera.position.copy(dronePose.position);camera.rotation.order='YXZ';
        camera.rotation.set(dronePose.pitch,dronePose.yaw,0,'YXZ');
        droneController.start();controls.enabled=false;syncSlopeAnalysisLabelRendererVisibility();
        appRoot.classList.add('drone-mode');appRoot.classList.remove('skier-mode');
        state.mode='drone';updateModeSwitcher();resizeSceneAfterModeChange();return;
      }
      if(overviewSnapshot){
        restoreOverviewPresentation();
        camera.position.copy(overviewSnapshot.position);camera.quaternion.copy(overviewSnapshot.quaternion);
        controls.target.copy(overviewSnapshot.target);overviewSnapshot=null;
      }
      state.mode='overview';controls.enabled=true;syncSlopeAnalysisLabelRendererVisibility();
      appRoot.classList.remove('skier-mode','drone-mode');updateModeSwitcher();resizeSceneAfterModeChange();return;
    }

    if(!state.terrain&&!terrain.userData?.isSkierPhysicsComposite)state.terrain=terrain;
    // Safety nets must always be available while skiing, even when the user
    // previously hid the layer in Overview or started with a fresh profile.
    applySafetyFencesVisibility(true);
    applySkierPresentation();
    skierModePreparing=true;
    let skierStarted=false;
    const spawnHint=skierSpawnHint||(dronePose?{
      position:dronePose.position,yaw:dronePose.yaw,velocity:dronePose.velocity,fromDrone:true
    }:null);
    try{
      // A piste selected in the route picker is the explicit first spawn.
      // Only deliberate legacy spawn shortcuts may use the default Stage 1 start.
      // Collision bounds are static between scene edits; build them once when entering Skier,
      // not inside the 60 Hz animation loop.
      skierController.setStaticObstacleBoxes(getSkierStaticObstacleBoxes());
      skierStarted=await skierController.start(terrain,spawnHint,{requestPointerLock:false});
    }catch(error){
      console.error('Не удалось запустить физику лыжника:',error);
      skierController.lastStartError='START_EXCEPTION';
      skierController.lastStartDiagnostics={message:error?.message||String(error),stack:error?.stack||''};
      const message='ЛЫЖНИК: ошибка запуска — '+(error?.message||String(error));
      dbg(message);showModeSwitchFeedback(message);
    }finally{
      skierModePreparing=false;
    }

    // Keep the legacy slot-1 placement only for explicit mode transitions
    // without a selected piste. The skier toolbar now opens the piste picker first.
    if(skierStarted&&!spawnHint&&!dronePose&&state.skierSpawns?.['1']){
      const slotOneSpawned=skierController.respawnAtCustomSpawn({
        ...state.skierSpawns['1'],slot:'1'
      });
      if(slotOneSpawned){
        dbg('ЛЫЖНИК: начальный спаун совпадает с клавишей 1 · '+
          JSON.stringify(skierController.lastSpawnInfo?.position||[]));
      }else{
        const reason=skierController.lastCustomSpawnError?.message||'неизвестная причина';
        dbg('ЛЫЖНИК: сохранённый слот 1 не применён при первом запуске ('+reason+'). Оставлен спаун Stage 1.');
      }
    }

    if(!skierStarted){
      skierController.stop();
      restoreOverviewPresentation();
      const reason=skierController.lastStartError||'UNKNOWN';
      const detail=skierController.lastStartDiagnostics?JSON.stringify(skierController.lastStartDiagnostics):'нет данных';
      const message='ЛЫЖНИК: запуск отклонён ('+reason+'). Диагностика: '+detail;
      dbg(message);skierLockHintEl.textContent=message;showModeSwitchFeedback(message);
      if(previousMode==='drone'&&dronePose){
        camera.position.copy(dronePose.position);camera.rotation.order='YXZ';
        camera.rotation.set(dronePose.pitch,dronePose.yaw,0,'YXZ');
        droneController.start();controls.enabled=false;syncSlopeAnalysisLabelRendererVisibility();
        appRoot.classList.add('drone-mode');appRoot.classList.remove('skier-mode');
        state.mode='drone';updateModeSwitcher();resizeSceneAfterModeChange();return;
      }
      if(overviewSnapshot){
        camera.position.copy(overviewSnapshot.position);camera.quaternion.copy(overviewSnapshot.quaternion);
        controls.target.copy(overviewSnapshot.target);overviewSnapshot=null;
      }
      state.mode='overview';controls.enabled=true;syncSlopeAnalysisLabelRendererVisibility();
      appRoot.classList.remove('skier-mode','drone-mode');updateModeSwitcher();resizeSceneAfterModeChange();return;
    }

    if(previousMode==='drone'&&!skierSpawnHint&&skierDroneHandoffState){
      restoreSkierDroneHandoffState();
    }
    controls.enabled=false;syncSlopeAnalysisLabelRendererVisibility();
    appRoot.classList.add('skier-mode');appRoot.classList.remove('drone-mode');
  }else if(mode==='drone'){
    if(previousMode==='skier'){
      restoreOverviewPresentation();
      camera.position.y+=3;
    }
    droneController.start();controls.enabled=false;syncSlopeAnalysisLabelRendererVisibility();
    appRoot.classList.add('drone-mode');appRoot.classList.remove('skier-mode');
  }else{
    if(overviewSnapshot){
      restoreOverviewPresentation();
      camera.position.copy(overviewSnapshot.position);camera.quaternion.copy(overviewSnapshot.quaternion);
      controls.target.copy(overviewSnapshot.target);overviewSnapshot=null;
    }
    controls.enabled=true;syncSlopeAnalysisLabelRendererVisibility();
    appRoot.classList.remove('skier-mode','drone-mode');controls.update();
  }

  state.mode=mode;
  applyStageGeometryOpacity();
  updateSceneLayerSwitcher();
  if(mode!=='skier'){
    skierLowAltitudePickerLastY=null;
    skierLowAltitudePickerOpenedForDescent=false;
    skierLowAltitudePickerRetryAt=0;
  }
  syncSlopeBoundaryPreviewVisibility();
  applyTerrainLook();
  if(mode==='skier'&&state.terrain)state.terrain.visible=true;
  if(previousMode!==mode&&(mode==='skier'||mode==='drone'))autoExpandTutorialOnModeEntry(mode);
  applySlopeAnalysisLayerVisibility();
  syncParkingCurvesLayerVisibility();
  syncSlopeAnalysisLabelRendererVisibility();
  if(handoffCameraPose)beginModeCameraTransition(handoffCameraPose.position,handoffCameraPose.quaternion);
  if(mode==='skier'){
    if(skierSpawnHotkeyTransitionPending){
      const nearest=findNearestPiste(skierController.position,PISTE_TRACK_MAX_DISTANCE);
      trackedPisteName=nearest?.label||null;pendingPisteName=null;pendingPisteNameSamples=0;
    }else announceCurrentSkierZone();
  }else resetPisteTitleTracker();
  applyModeWeatherDefault(mode);updateModeSwitcher();resizeSceneAfterModeChange();clearModeSwitchFeedback();
  updateSkierRouteAssistHud();
  updateTreeAreaOverlayVisibility();
  if(mode==='skier'&&window.__GRADE_OPTIMIZER_OPEN_SKIER_ROUTE_PICKER_ON_READY){
    window.__GRADE_OPTIMIZER_OPEN_SKIER_ROUTE_PICKER_ON_READY=false;
    openSkierRouteAssistPicker();
  }
}
function ensureSkierThirdPersonView(){
  if(Number(skierController.viewBlendTarget||0)<=0.5)skierController.toggleCameraView();
}

function getSkierRouteAssistOptions(group){
  const routeGroup=String(group||'').trim().toUpperCase();
  const curves=state.slopeCurvesData?.curves;
  if(!routeGroup||!Array.isArray(curves))return [];
  const spawnEntries=Object.entries(state.skierSpawns||{}).filter(([,spawn])=>
    Array.isArray(spawn?.position)&&
    Number.isFinite(Number(spawn.position[0]))&&
    Number.isFinite(Number(spawn.position[2]))
  );
  if(!spawnEntries.length)return [];
  const options=[];
  for(const curve of curves){
    if(!isSkierRouteCurveAllowedForQueue(curve,'queue1'))continue;
    const identity=extractPisteIdentity(curve);
    const points=Array.isArray(curve?.points)?curve.points:[];
    if(!identity||identity.group!==routeGroup||points.length<2)continue;
    const first=points[0],last=points[points.length-1];
    if(!Array.isArray(first)||!Array.isArray(last))continue;
    const firstX=Number(first[0]),firstZ=Number(first[2]);
    const lastX=Number(last[0]),lastZ=Number(last[2]);
    if(![firstX,firstZ,lastX,lastZ].every(Number.isFinite))continue;
    let nearestSpawn=null;
    for(const [slot,spawn] of spawnEntries){
      const sx=Number(spawn.position[0]),sz=Number(spawn.position[2]);
      const firstDistance=Math.hypot(firstX-sx,firstZ-sz);
      const lastDistance=Math.hypot(lastX-sx,lastZ-sz);
      const startDistance=Math.min(firstDistance,lastDistance);
      if(!Number.isFinite(startDistance))continue;
      if(!nearestSpawn||startDistance<nearestSpawn.startDistance){
        nearestSpawn={slot,startDistance,reverse:lastDistance<firstDistance};
      }
    }
    if(!nearestSpawn)continue;
    options.push({
      label:identity.label,curve,reverse:nearestSpawn.reverse,
      startDistance:nearestSpawn.startDistance,slot:nearestSpawn.slot
    });
  }
  return options.sort((a,b)=>a.label.localeCompare(b.label,undefined,{numeric:true}));
}

const SKIER_STEER_CURSOR_LEFT_SVG='<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><path d="M25 5 7 16l18 11v-8h5v-6h-5z" fill="#ffffff" stroke="#142331" stroke-width="2.4" stroke-linejoin="round"/></svg>';
const SKIER_STEER_CURSOR_RIGHT_SVG='<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><path d="M7 5 25 16 7 27v-8H2v-6h5z" fill="#ffffff" stroke="#142331" stroke-width="2.4" stroke-linejoin="round"/></svg>';
const SKIER_STEER_CURSORS=Object.freeze({
  left:'url("data:image/svg+xml,'+encodeURIComponent(SKIER_STEER_CURSOR_LEFT_SVG)+'") 7 16, w-resize',
  right:'url("data:image/svg+xml,'+encodeURIComponent(SKIER_STEER_CURSOR_RIGHT_SVG)+'") 25 16, e-resize',
  center:'crosshair'
});
function updateSkierSteeringCursor(){
  const canvas=renderer?.domElement;
  if(!canvas)return;
  const active=state.mode==='skier'&&skierController?.cameraPresentation==='isometric'&&
    skierController.isMouseRoutePresentationActive?.()&&!skierController.mouseSteeringPaused&&
    document.pointerLockElement!==canvas;
  let nextCursor='default';
  if(active){
    const steer=Number(skierController.mouseSteerTarget)||0;
    const direction=Math.abs(steer)<0.12?'center':steer<0?'left':'right';
    nextCursor=SKIER_STEER_CURSORS[direction]||SKIER_STEER_CURSORS.center;
  }
  if(canvas.style.cursor!==nextCursor)canvas.style.cursor=nextCursor;
}

window.addEventListener('mousemove',updateSkierSteeringCursor,{passive:true});
window.addEventListener('pointermove',updateSkierSteeringCursor,{passive:true});
document.addEventListener('pointerlockchange',updateSkierSteeringCursor);
window.addEventListener('blur',updateSkierSteeringCursor);

function updateSkierRouteAssistHud(){
  const enabled=!!(skierController?.mouseSteeringEnabled&&skierController?.routeAssist);
  const cameraPresentation=skierController?.cameraPresentation||'first';
  const label=enabled?(skierController.routeAssist.label||skierRouteAssistSelectedPiste||'Трасса'):'';
  const stateKey=[enabled,cameraPresentation,label].join('|');
  appRoot.classList.toggle('mouse-route-drive',enabled&&cameraPresentation==='isometric');
  updateSkierSteeringCursor();
  if(stateKey===skierRouteAssistHudStateKey)return;
  skierRouteAssistHudStateKey=stateKey;
  if(enabled&&skierLockHintEl){
    const isometric=cameraPresentation==='isometric';
    const pointerLocked=globalThis.document?.pointerLockElement===renderer.domElement;
    skierLockHintEl.textContent=isometric
      ?label+' · курсор — поворот · ЛКМ + движение — вращение камеры · F — первое лицо'
      :(pointerLocked
        ?label+' · мышь захвачена для обзора · A/D — поворот · F — первое лицо'
        :label+' · кликни по сцене для обзора мышью · A/D — поворот · F — первое лицо');
  }
}

function closeSkierRouteAssistPicker(){
  const panel=skierRouteAssistPanelEl;
  if(panel){
    panel.hidden=true;
    panel.setAttribute('hidden','');
    panel.setAttribute('aria-hidden','true');
    panel.style.setProperty('display','none','important');
    appRoot.classList.remove('route-picker-open');
  }
  if(skierController?.setMouseSteeringPaused)skierController.setMouseSteeringPaused(false);
  updateSkierSteeringCursor();
  return true;
}

function maybeOpenSkierRoutePickerAtLowAltitude(){
  if(state.mode!=='skier'||!skierController.active||skierModePreparing)return false;
  const altitude=Number(skierController.position?.y);
  if(!Number.isFinite(altitude))return false;

  if(altitude>=SKIER_AUTO_ROUTE_PICKER_REARM_METERS){
    skierLowAltitudePickerLastY=altitude;
    skierLowAltitudePickerOpenedForDescent=false;
    skierLowAltitudePickerRetryAt=0;
    return false;
  }

  const previousAltitude=skierLowAltitudePickerLastY;
  skierLowAltitudePickerLastY=altitude;
  if(skierRouteAssistPanelEl&&!skierRouteAssistPanelEl.hidden){
    skierLowAltitudePickerOpenedForDescent=true;
    return false;
  }
  if(altitude>=SKIER_AUTO_ROUTE_PICKER_ALTITUDE_METERS||skierLowAltitudePickerOpenedForDescent)return false;

  const firstLowAltitudeSample=previousAltitude===null;
  const crossedLowAltitudeThreshold=previousAltitude!==null&&
    previousAltitude>=SKIER_AUTO_ROUTE_PICKER_ALTITUDE_METERS;
  const retryWhileWaitingForRouteData=previousAltitude!==null&&
    previousAltitude<SKIER_AUTO_ROUTE_PICKER_ALTITUDE_METERS;
  if(!firstLowAltitudeSample&&!crossedLowAltitudeThreshold&&!retryWhileWaitingForRouteData)return false;

  const now=performance.now();
  if(now<skierLowAltitudePickerRetryAt)return false;
  if(!state.slopeCurvesData?.curves?.length){
    skierLowAltitudePickerRetryAt=now+1500;
    return false;
  }
  const opened=openSkierRouteAssistPicker();
  if(opened){
    skierLowAltitudePickerOpenedForDescent=true;
    skierLowAltitudePickerRetryAt=0;
  }else{
    skierLowAltitudePickerRetryAt=now+1500;
  }
  return opened;
}

function openSkierRouteAssistPicker(){
  const activeSkier=state.mode==='skier'&&skierController.active&&!skierModePreparing;
  const canLaunchFromCurrentMode=['overview','drone'].includes(state.mode)&&state.sceneLayer!=='original'&&!skierModePreparing;
  if(!activeSkier&&!canLaunchFromCurrentMode){
    showModeSwitchFeedback('Выбор склона доступен из режима «Обзор» или «Дрон».');
    return false;
  }
  if(!state.slopeCurvesData?.curves?.length){
    showModeSwitchFeedback('Геометрия трасс ещё загружается. Открой выбор склона после загрузки линий трасс.');
    return false;
  }
  if(activeSkier&&document.pointerLockElement===renderer.domElement){
    document.exitPointerLock?.();
  }
  if(skierRouteAssistPanelEl){
    skierRouteAssistPanelEl.hidden=false;
    skierRouteAssistPanelEl.removeAttribute('hidden');
    skierRouteAssistPanelEl.setAttribute('aria-hidden','false');
    skierRouteAssistPanelEl.style.removeProperty('display');
    appRoot.classList.add('route-picker-open');
  }
  if(activeSkier&&Number(skierController.position?.y)<SKIER_AUTO_ROUTE_PICKER_ALTITUDE_METERS){
    skierLowAltitudePickerOpenedForDescent=true;
  }
  if(activeSkier&&skierController.setMouseSteeringPaused)skierController.setMouseSteeringPaused(true);
  if(!activeSkier&&skierController?.setMouseSteeringPaused)skierController.setMouseSteeringPaused(false);

  skierRouteAssistRouteButtonsEl?.replaceChildren();
  const groupOrder=['A','B','C','G','H','U'];
  let availableCount=0;
  for(const group of groupOrder){
    const options=getSkierRouteAssistOptions(group);
    const section=document.createElement('section');
    section.className='assist-route-group';
    const heading=document.createElement('div');
    heading.className='assist-route-group-title';
    heading.textContent=group;
    const list=document.createElement('div');
    list.className='assist-route-list';
    for(const option of options){
      const button=document.createElement('button');
      button.type='button';
      button.className='assist-route-button';
      button.textContent=option.label;
      button.title='Начать спуск '+option.label;
      button.addEventListener('click',()=>{void startSkierMouseRoute(option.slot,option);});
      list.appendChild(button);
      availableCount++;
    }
    if(!options.length){
      const empty=document.createElement('div');
      empty.className='assist-route-empty';
      empty.textContent='Трассы не найдены';
      section.append(heading,empty);
    }else{
      section.append(heading,list);
    }
    skierRouteAssistRouteButtonsEl?.appendChild(section);
  }
  if(skierRouteAssistStatusEl){
    skierRouteAssistStatusEl.textContent='';
    if(!availableCount)skierRouteAssistStatusEl.textContent='Не удалось найти трассы A, B, C, G, H или U в slope-curves.json. Проверь линии склонов и стартовые точки.';
  }
  return true;
}

function sampleSkierCurveStartAfterDistance(points,distanceMeters=7.5){
  const normalized=(Array.isArray(points)?points:[]).map(point=>({
    x:Number(Array.isArray(point)?point[0]:point?.x),
    y:Number(Array.isArray(point)?point[1]:point?.y),
    z:Number(Array.isArray(point)?point[2]:point?.z)
  })).filter(point=>Number.isFinite(point.x)&&Number.isFinite(point.y)&&Number.isFinite(point.z));
  if(normalized.length<2)return null;
  let totalLength=0;
  for(let i=0;i<normalized.length-1;i++){
    totalLength+=Math.hypot(normalized[i+1].x-normalized[i].x,normalized[i+1].z-normalized[i].z);
  }
  if(totalLength<5)return null;
  const requestedDistance=Number(distanceMeters)||7.5;
  const targetDistance=Math.min(10,Math.max(5,requestedDistance),totalLength-0.25);
  if(targetDistance<5)return null;
  let remaining=targetDistance;
  for(let i=0;i<normalized.length-1;i++){
    const a=normalized[i],b=normalized[i+1];
    const dx=b.x-a.x,dz=b.z-a.z;
    const segmentLength=Math.hypot(dx,dz);
    if(segmentLength<1e-4)continue;
    if(remaining<=segmentLength||i===normalized.length-2){
      const t=Math.min(1,remaining/segmentLength);
      const position=[a.x+dx*t,a.y+(b.y-a.y)*t,a.z+dz*t];
      const routePoints=[position,...normalized.slice(i+1).map(point=>[point.x,point.y,point.z])];
      if(routePoints.length<2)return null;
      return {
        position,routePoints,
        headingYaw:Math.atan2(-dx,-dz),
        distanceFromCurveStartMeters:targetDistance
      };
    }
    remaining-=segmentLength;
  }
  return null;
}

async function startSkierMouseRoute(slot,option){
  if(!isSkierRouteCurveAllowedForQueue(option?.curve,'queue1')){
    const message='В режиме лыжника Queue 1 доступны только трассы первой очереди и общие трассы.';
    if(skierRouteAssistStatusEl)skierRouteAssistStatusEl.textContent=message;
    skierLockHintEl.textContent=message;
    return false;
  }
  const summit=String(slot);
  const savedSpawn=state.skierSpawns?.[summit];
  if(!savedSpawn||!option?.curve?.points?.length)return false;
  const orderedPoints=option.reverse?option.curve.points.slice().reverse():option.curve.points;
  const routeStart=sampleSkierCurveStartAfterDistance(orderedPoints,7.5);
  if(!routeStart){
    const message='Не удалось определить начало спуска '+option.label+'. Проверь центральную линию трассы.';
    if(skierRouteAssistStatusEl)skierRouteAssistStatusEl.textContent=message;
    skierLockHintEl.textContent=message;
    return false;
  }

  const selectedSpawnHint={
    fromPiste:true,position:routeStart.position,headingYaw:routeStart.headingYaw,slot:summit
  };
  // Treat the selected route's spawn altitude as the current baseline so a
  // piste that starts below 28m does not immediately reopen the same picker.
  skierLowAltitudePickerLastY=routeStart.position[1];
  if(skierRouteAssistPanelEl&&!skierRouteAssistPanelEl.hidden&&
     Number(routeStart.position[1])<SKIER_AUTO_ROUTE_PICKER_ALTITUDE_METERS){
    skierLowAltitudePickerOpenedForDescent=true;
  }
  const alreadyActive=state.mode==='skier'&&skierController.active;
  if(!alreadyActive){
    if(skierRouteAssistStatusEl)skierRouteAssistStatusEl.textContent='Подготавливаю лыжника на склоне '+option.label+'…';
    await setSceneMode('skier',{skierSpawnHint:selectedSpawnHint});
    if(state.mode!=='skier'||!skierController.active){
      const reason=skierController.lastStartDiagnostics?.message||
        skierController.lastStartError||'не удалось подготовить выбранную точку';
      const message='Не удалось запустить лыжника на '+option.label+': '+reason+'. Выбери другой склон.';
      if(skierRouteAssistStatusEl)skierRouteAssistStatusEl.textContent=message;
      skierLockHintEl.textContent=message;
      return false;
    }
  }else{
    const spawned=skierController.respawnAtCustomSpawn({
      ...savedSpawn,position:routeStart.position,headingYaw:routeStart.headingYaw,slot:summit
    });
    if(!spawned){
      const reason=skierController.lastCustomSpawnError?.message||'не найдена пригодная поверхность';
      const message='Не удалось поставить лыжника на '+option.label+': '+reason+'.';
      if(skierRouteAssistStatusEl)skierRouteAssistStatusEl.textContent=message;
      skierLockHintEl.textContent=message;
      return false;
    }
  }

  const route=skierController.setRouteAssist(routeStart.routePoints,{
    label:option.label,corridorHalfWidthMeters:20,sampleSpacingMeters:3
  });
  if(!route){
    const message='Не удалось подготовить центральную линию '+option.label+'. Выбери другую трассу.';
    if(skierRouteAssistStatusEl)skierRouteAssistStatusEl.textContent=message;
    skierLockHintEl.textContent=message;
    return false;
  }
  skierRouteAssistSelectedPiste=option.label;
  trackedPisteName=option.label;pendingPisteName=null;pendingPisteNameSamples=0;
  closeSkierRouteAssistPicker();
  updateSkierRouteAssistHud();
  skierLockHintEl.textContent=option.label+' · мышь — поворот · F — первое лицо · C — 1-е / 3-е лицо · не дальше 20 м от ближайшей трассы';
  dbg('ЛЫЖНИК: выбран склон '+option.label+' · вершина '+summit+
    ' · спаун ~7,5 м после начала линии · не дальше 20 м от ближайшей трассы · '+
    Math.round(route.lengthMeters)+' м');
  showRideAnnouncement({
    kind:'piste',number:'№',eyebrow:'РЕЖИМ ЛЫЖНИКА · ВЕРШИНА '+summit,
    title:option.label,detail:'КУРСОР — ПОВОРОТ · НЕ ДАЛЬШЕ 20 М ОТ БЛИЖАЙШЕЙ ТРАССЫ',
    accent:SKIER_ZONE_ANNOUNCEMENTS[summit]?.accent||'#caff35',duration:2600
  });
  return true;
}


function respawnSkierAtSpawnSlot(slot){
  if(state.mode!=='skier'||!skierController.active||skierModePreparing)return false;
  const spawn=state.skierSpawns?.[String(slot)];
  if(!spawn)return false;
  const spawned=skierController.respawnAtCustomSpawn({...spawn,slot:String(slot)});
  if(!spawned){
    const reason=skierController.lastCustomSpawnError?.message;
    const message=reason
      ?'СПАУН '+slot+': '+reason
      :'СПАУН '+slot+': точка не подходит для старта — проверь уклон и свободный участок вниз по склону.';
    skierLockHintEl.textContent=message;showModeSwitchFeedback(message);
    dbg(message);
    return false;
  }
  ensureSkierThirdPersonView();
  const message='Слот '+slot+' · spawn установлен · клавиша '+slot;
  skierLockHintEl.textContent=message;
  dbg('ЛЫЖНИК: spawn slot '+slot+' · '+JSON.stringify(skierController.lastSpawnInfo?.position||[]));
  announceZoneForSpawnSlot(slot);
  clearModeSwitchFeedback();
  return true;
}

async function respawnSkierAtStageOneSummit(){
  if(state.mode!=='skier'||!skierController.active||skierModePreparing)return false;
  const terrain=resolveSkierTerrain();
  if(!terrain||terrain!==skierController.terrain){
    const message='СПАУН: Slopes_Stage1 не является текущей поверхностью лыжника.';
    dbg(message);skierLockHintEl.textContent=message;showModeSwitchFeedback(message);
    return false;
  }
  const spawned=skierController.respawnAtTop();
  if(!spawned){
    const message='СПАУН: не удалось найти пригодную стартовую точку на вершине Slopes_Stage1.';
    dbg(message);skierLockHintEl.textContent=message;showModeSwitchFeedback(message);
    return false;
  }
  ensureSkierThirdPersonView();
  skierLockHintEl.textContent='Slopes_Stage1 · спаун на вершине выполнен · клавиша 1';
  dbg('ЛЫЖНИК: спаун на вершине Slopes_Stage1 · '+JSON.stringify(skierController.lastSpawnInfo?.position||[]));
  announceZoneForSpawnSlot('1');
  return true;
}

function collectImportedAssetDiagnostics(){
  return state.importedAssets.map(asset=>{
    let meshCount=0,visibleMeshCount=0,triangles=0,geometryGroups=0,materialSlots=0;
    asset.root.traverse(object=>{
      if(!object.isMesh||!object.geometry?.attributes?.position)return;
      meshCount++;
      let visible=true;
      for(let node=object;node;node=node.parent){
        if(node.visible===false){visible=false;break;}
        if(node===asset.root)break;
      }
      if(visible)visibleMeshCount++;
      const geometry=object.geometry;
      const elementCount=geometry.index?.count??geometry.attributes.position.count;
      triangles+=Math.floor(elementCount/3);
      geometryGroups+=geometry.groups?.length||0;
      materialSlots+=Array.isArray(object.material)?object.material.length:(object.material?1:0);
    });
    const uniqueMaterials=new Map();
    asset.root.traverse(object=>{
      if(!object.isMesh||!object.material)return;
      const materials=Array.isArray(object.material)?object.material:[object.material];
      materials.forEach(material=>{
        if(!material)return;
        const id=material.uuid||material;
        let entry=uniqueMaterials.get(id);
        if(!entry){
          entry={uuid:material.uuid||null,name:material.name||'Material',type:material.type||null,
            sourceName:material.userData?.gradeOptimizerFbxSourceMaterialName||null,
            semanticKind:material.userData?.gradeOptimizerStageOneSurfaceKind||null,
            slotCount:0,meshNames:new Set()};
          uniqueMaterials.set(id,entry);
        }
        entry.slotCount++;
        entry.meshNames.add(object.name||object.type||'mesh');
      });
    });
    return {
      id:asset.id,name:asset.name,sourcePath:asset.sourcePath||null,
      sourceBytes:asset.sourceBuffer?.byteLength??null,
      category:asset.meta?.category||null,modelDirty:!!asset.meta?.modelDirty,
      meshCount,visibleMeshCount,triangles,geometryGroups,materialSlots,
      uniqueMaterialCount:uniqueMaterials.size,
      uniqueMaterialNames:[...new Set([...uniqueMaterials.values()].map(entry=>entry.name))],
      materialDetails:[...uniqueMaterials.values()].map(entry=>({...entry,meshNames:[...entry.meshNames]})),
      stageOneSharedMaterials:asset.root.userData?.gradeOptimizerStageOneSharedMaterials||null
    };
  });
}

function collectRenderSceneBreakdown(){
  const rows=[];
  const totals={visibleDrawables:0,hiddenDrawables:0,visibleMeshes:0,instancedMeshes:0,instancedInstances:0,estimatedDrawCalls:0,hiddenEstimatedDrawCalls:0,triangles:0,hiddenTriangles:0,points:0};
  const isVisibleThroughAncestors=object=>{
    for(let node=object;node&&node!==scene;node=node.parent){if(node.visible===false)return false;}
    return true;
  };
  const renderedTriangleCount=object=>{
    const geometry=object.geometry;
    if(!geometry)return 0;
    const indexCount=geometry.index?.count??geometry.attributes?.position?.count??0;
    const instances=object.isInstancedMesh?Math.max(0,Number(object.count)||0):1;
    return Math.floor(indexCount/3)*instances;
  };
  for(const child of scene.children){
    const row={name:child.name||child.type||'unnamed',visible:child.visible!==false,visibleDrawables:0,hiddenDrawables:0,meshes:0,instancedMeshes:0,instancedInstances:0,estimatedDrawCalls:0,hiddenEstimatedDrawCalls:0,triangles:0,hiddenTriangles:0,points:0};
    child.traverse(object=>{
      const drawable=object.isMesh||object.isLine||object.isPoints;
      if(!drawable)return;
      if(!isVisibleThroughAncestors(object)){
        row.hiddenDrawables++;
        if(object.isMesh){
          row.hiddenEstimatedDrawCalls+=Math.max(1,object.geometry?.groups?.length||0);
          row.hiddenTriangles+=renderedTriangleCount(object);
        }else if(!object.isPoints){
          row.hiddenEstimatedDrawCalls+=Math.max(1,object.geometry?.groups?.length||0);
        }
        return;
      }
      row.visibleDrawables++;
      if(object.isMesh){
        row.meshes++;
        if(object.isInstancedMesh){
          row.instancedMeshes++;
          row.instancedInstances+=Math.max(0,Number(object.count)||0);
        }
        row.estimatedDrawCalls+=Math.max(1,object.geometry?.groups?.length||0);
        row.triangles+=renderedTriangleCount(object);
      }else if(object.isPoints){
        row.points+=object.geometry?.attributes?.position?.count||0;
        row.estimatedDrawCalls++;
      }else row.estimatedDrawCalls+=Math.max(1,object.geometry?.groups?.length||0);
    });
    totals.visibleDrawables+=row.visibleDrawables;
    totals.hiddenDrawables+=row.hiddenDrawables;
    totals.visibleMeshes+=row.meshes;
    totals.instancedMeshes+=row.instancedMeshes;
    totals.instancedInstances+=row.instancedInstances;
    totals.estimatedDrawCalls+=row.estimatedDrawCalls;
    totals.hiddenEstimatedDrawCalls+=row.hiddenEstimatedDrawCalls;
    totals.triangles+=row.triangles;
    totals.hiddenTriangles+=row.hiddenTriangles;
    totals.points+=row.points;
    if(row.visibleDrawables||row.hiddenDrawables)rows.push(row);
  }
  rows.sort((a,b)=>b.estimatedDrawCalls-a.estimatedDrawCalls||b.hiddenEstimatedDrawCalls-a.hiddenEstimatedDrawCalls||b.visibleDrawables-a.visibleDrawables);
  return {...totals,topContributors:rows.slice(0,18),topTriangleContributors:rows.slice().sort((a,b)=>b.triangles-a.triangles).slice(0,18)};
}

const renderLayerDiagnosticSnapshot=new Map();
function getRenderLayerDiagnosticTargets(layer){
  switch(String(layer||'')){
    case 'originalTerrain':
      return state.baseTerrain?[state.baseTerrain]:[];
    case 'stageOne':
      return state.importedAssets
        .filter(isPreferredStageOneSkierSlopeAsset)
        .map(asset=>asset.root);
    case 'slopeAnalysis':
      return state.slopeAnalysisGroup?[state.slopeAnalysisGroup]:[];
    case 'forest':
      return state.forestGroup?[state.forestGroup]:[];
    case 'safetyFences':
      return state.safetyFenceGroup?[state.safetyFenceGroup]:[];
    default:
      throw new RangeError('Unknown diagnostic render layer: '+String(layer));
  }
}
function setRenderLayerVisibilityForDiagnostics(layer,visible){
  if(layer==='restore'){
    let restored=0;
    for(const [object,wasVisible] of renderLayerDiagnosticSnapshot){
      object.visible=wasVisible;
      restored++;
    }
    renderLayerDiagnosticSnapshot.clear();
    return {restored,temporary:true};
  }
  const targets=getRenderLayerDiagnosticTargets(layer);
  const changed=[];
  for(const object of targets){
    if(!renderLayerDiagnosticSnapshot.has(object)){
      renderLayerDiagnosticSnapshot.set(object,object.visible);
    }
    object.visible=!!visible;
    changed.push({
      name:object.name||object.type||'unnamed',
      visible:object.visible
    });
  }
  return {layer:String(layer),requestedVisible:!!visible,targetCount:changed.length,targets:changed,temporary:true};
}

let lastModeSwitchError=null;
window.__GRADE_OPTIMIZER_MODE_API=Object.freeze({
  async set(mode){
    try{
      await setSceneMode(mode);
      lastModeSwitchError=null;
    }catch(error){
      lastModeSwitchError={
        mode,
        message:error?.message||String(error),
        stack:error?.stack||''
      };
      console.error('[Grade Optimizer WebGPU] Mode transition failed:',lastModeSwitchError);
      return 'failed:'+state.mode+':MODE_SWITCH_EXCEPTION:'+
        (lastModeSwitchError.message||'unknown error');
    }
    if(pendingSceneMode===mode)return 'pending';
    if(state.mode!==mode){
      const reason=skierController.lastStartError||(!state.root?'SCENE_ROOT_MISSING':'TERRAIN_NOT_RESOLVED');
      const detail=skierController.lastStartDiagnostics?JSON.stringify(skierController.lastStartDiagnostics):'';
      return 'failed:'+state.mode+':'+reason+(detail?':'+detail:'');
    }
    return state.mode;
  },
  openSkierRouteAssistPicker(){
    return openSkierRouteAssistPicker();
  },
  get(){return state.mode;},
  captureRenderObjectDiagnostics(frames=45){
    const count=Math.max(1,Math.min(180,Math.floor(Number(frames)||45)));
    const capture=rendererObjectDrawDiagnostics;
    capture.enabled=true;
    capture.framesRemaining=count;
    capture.framesCaptured=0;
    capture.frameContributors.clear();
    capture.aggregateContributors.clear();
    capture.latestFrame=null;
    return {enabled:true,framesRemaining:count,instruction:'Call diagnostics().renderObjectDiagnostics after the requested frames have been captured.'};
  },
  setPostProcessingForDiagnostics(enabled){
    cameraOptics.enabled=!!enabled;
    return {enabled:cameraOptics.enabled,mode:state.mode,temporary:true};
  },
  setRenderPixelRatioForDiagnostics(value){
    const requested=Number(value);
    if(!Number.isFinite(requested)||requested<0.25||requested>2){
      throw new RangeError('Diagnostic pixel ratio must be between 0.25 and 2.0.');
    }
    const previousPixelRatio=renderer.getPixelRatio();
    renderer.setPixelRatio(requested);
    renderer.setSize(view.clientWidth,view.clientHeight,false);
    return {
      previousPixelRatio,
      pixelRatio:renderer.getPixelRatio(),
      drawingBuffer:renderer.getDrawingBufferSize(new THREE.Vector2()).toArray(),
      temporary:true
    };
  },
  setRenderLayerVisibilityForDiagnostics(layer,visible){
    return setRenderLayerVisibilityForDiagnostics(layer,visible);
  },
  async toggle(){
    return await this.set(state.mode==='skier'?'drone':'skier');
  },
  respawnTop(){return respawnSkierAtStageOneSummit();},
  respawnSpawn(slot){return respawnSkierAtSpawnSlot(String(slot));},
  diagnostics(){return {mode:state.mode,sceneLayer:state.sceneLayer,terrain:!!state.terrain,baseTerrain:!!state.baseTerrain,optimizerTerrainResolution:state.optimizerTerrainResolutionDiagnostics||null,lastModeSwitchError,treeAreaCount:state.treeAreas.length,treeAreas:normalizeTreeAreas(state.treeAreas),forestEdgeSpriteCount:state.forestEdgeSpriteCount,forestEdgeDensity:state.forestEdgeDensity,treeAreaDrawing,skierSpawns:normalizeSkierSpawnMap(state.skierSpawns),skierSpawnDrawing:skierSpawnPlacementStep,root:!!state.root,skierTerrainName:skierController.terrain?.name||null,skierSpawn:skierController.lastSpawnInfo,startError:skierController.lastStartError,start:skierController.lastStartDiagnostics,skierModePreparing,controlsEnabled:controls.enabled,sceneLoadingVisible:sceneLoadingEl.getClientRects().length>0,terrainPerformance:skierController.getTerrainPerformanceDiagnostics(),slopeLabels:{total:slopeAnalysisAngleLabelRecords.length,active:slopeAnalysisActiveAngleLabels.size,spatialCells:slopeAnalysisAngleLabelIndex.cells.size,maxDistanceMeters:state.slopeAnalysisAngleMaxDistanceMeters,culling:'camera-frustum',renderer:'instanced-polygon-mesh',glyphTypes:slopeAngleMeshLabelSystem.stats.glyphTypes,glyphInstances:slopeAngleMeshLabelSystem.stats.glyphInstances,drawCalls:slopeAngleMeshLabelSystem.stats.drawCalls},skiTrails:skierSnowTrails.getStats(),pisteTitle:{indexedCurves:pisteCenterlineSpatialIndex.curveCount,indexedSegments:pisteCenterlineSpatialIndex.segmentCount,activeName:trackedPisteName,pendingName:pendingPisteName},skierInput:skierController.diagnostics(),renderPipeline:{maxFps:RENDER_FPS_LIMIT,targetFrameMs:RENDER_FRAME_INTERVAL_MS,maxRenderWidth:MAX_RENDER_WIDTH,maxRenderHeight:MAX_RENDER_HEIGHT,postProcessing:!!cameraOptics?.enabled&&!cameraOptics?.composerFailed,quality:cameraOptics?.quality??null,postProcessingPixelRatio:typeof cameraOptics?.qualityPixelRatio==='function'?cameraOptics.qualityPixelRatio():renderer.getPixelRatio(),bloom:!!cameraOptics?.bloomPass?.enabled,volumetricClouds:weatherSystem.cloudVolume.visible,shadows:renderer.shadowMap.enabled,sunCastsShadows:!!sun.castShadow,shadowMapSize:sun.shadow.mapSize.x,shadowHalfSpanMeters:activeShadowHalfSpan,pixelRatio:renderer.getPixelRatio(),drawingBufferSize:renderer.getDrawingBufferSize(new THREE.Vector2()).toArray(),devicePixelRatio:window.devicePixelRatio||1,skierResolutionProfile:!!skierPerformanceRestore,slopeOverlayVisible:!!state.slopeAnalysisGroup?.visible,activeAngleLabels:slopeAnalysisActiveAngleLabels.size},sceneRenderBreakdown:collectRenderSceneBreakdown(),renderObjectDiagnostics:getRendererObjectDrawDiagnostics(),frameTimingSummary:summarizeFramePerformance(),importedAssets:collectImportedAssetDiagnostics(),multiplayer:multiplayerClient.diagnostics(),parkingCurves:{curveCount:state.parkingCurvesData?.curves?.length||0,visible:!!state.parkingCurvesGroup?.visible,userEnabled:state.parkingCurvesVisible!==false},cadastralBoundary:{curveCount:state.cadastralBoundaryData?.curves?.length||0,visible:!!state.cadastralBoundaryGroup?.visible,userEnabled:state.cadastralBoundaryVisible!==false},skiLiftLayer:{userEnabled:state.skiLiftsLayerVisible!==false,displayEnabled:skiLiftSystem.displayEnabled,effectiveVisible:skiLiftSystem.root.visible,routeCount:skiLiftSystem.routeRecords.length,visibleRoutes:skiLiftSystem.routeRecords.filter(record=>record.group.visible).length,hiddenRoutes:skiLiftSystem.routeRecords.filter(record=>!record.group.visible).length},skiLifts:skiLiftSystem.diagnostics(),runtimePerformance:{...runtimePerformance}};}
});

function findMoundAnalysisAsset(id){
  return (state.importedAssets||[]).find(asset=>String(asset?.id||'')===String(id||''))||null;
}
function moundAnalysisAssetSummary(asset,id){
  if(!asset?.root?.isObject3D)return {id:String(id||''),available:false};
  const root=asset.root;
  root.updateWorldMatrix(true,true);
  const bounds=new THREE.Box3().setFromObject(root);
  const size=bounds.isEmpty()?new THREE.Vector3():bounds.getSize(new THREE.Vector3());
  let meshCount=0,vertexCount=0;
  root.traverse(node=>{
    if(!node.isMesh||!node.geometry?.attributes?.position)return;
    meshCount++;
    vertexCount+=node.geometry.attributes.position.count||0;
  });
  const visibilityOverride=moundAnalysisVisibilityOverrides.get(asset.id);
  return {
    id:asset.id,
    name:asset.name||asset.meta?.name||asset.id,
    available:true,
    visible:visibilityOverride===undefined?!!root.visible:!!visibilityOverride,
    rendered:!!root.visible,
    meshCount,
    vertexCount,
    exportedMeshComponentCount:Number(asset.meta?.mayaExport?.meshComponentCount)||null,
    file:asset.sourcePath||asset.meta?.sourceFile||'',
    sizeMeters:bounds.isEmpty()?null:size.toArray().map(value=>Number(value.toFixed(2)))
  };
}
function moundAnalysisFindMetadataNumber(root,key){
  let found=null;
  root?.traverse?.(node=>{
    if(found!==null)return;
    const sources=[node.userData,node.geometry?.userData];
    for(const source of sources){
      if(!source||typeof source!=='object')continue;
      for(const [name,value] of Object.entries(source)){
        if(name.toLowerCase()!==key.toLowerCase()||value===null||value===undefined||value==='')continue;
        const numeric=Number(value);
        if(Number.isFinite(numeric)){found=numeric;return;}
      }
    }
  });
  return found;
}
function moundAnalysisHasNamedNode(root,pattern){
  let found=false;
  root?.traverse?.(node=>{
    if(pattern.test(String(node.name||'')))found=true;
  });
  return found;
}
function getMoundAnalysisData(){
  const baseline=findMoundAnalysisAsset('slopes_stage1');
  const variants=[1,2].map(number=>{
    const id='analysis_h_variant_'+number;
    return moundAnalysisAssetSummary(findMoundAnalysisAsset(id),id);
  });
  const analysisCurves=Array.isArray(state.slopeAnalysisData?.curves)?state.slopeAnalysisData.curves:[];
  const rawCurves=Array.isArray(state.slopeCurvesData?.curves)?state.slopeCurvesData.curves:[];
  const slopes=['H1','H2','H3','H4','H5'].map(name=>{
    const key=name.toLowerCase();
    const analysis=analysisCurves.find(curve=>
      String(curve?.name||curve?.displayName||curve?.id||'').trim().toLowerCase()===key
    )||null;
    const source=rawCurves.find(curve=>
      String(curve?.name||curve?.displayName||curve?.id||'').trim().toLowerCase()===key
    )||null;
    return {
      name,
      analyzed:!!analysis,
      centerlineExported:!!source,
      averageAngleDegrees:Number.isFinite(Number(analysis?.averageSlopeAngleDegrees))
        ?Number(analysis.averageSlopeAngleDegrees):null,
      totalLengthMeters:Number.isFinite(Number(analysis?.totalLengthMeters))
        ?Number(analysis.totalLengthMeters):null,
      sectionCount:Array.isArray(analysis?.sections)?analysis.sections.length:0
    };
  });
  const h1AxisAvailable=variants.every((_,i)=>moundAnalysisHasNamedNode(
    findMoundAnalysisAsset('analysis_h_variant_'+(i+1))?.root,/^(?:AA|AB)_H1_Axis$/i
  ));
  return {
    clientId:currentClientSlug,
    ready:!!clientWorkspaceReady,
    baseline:moundAnalysisAssetSummary(baseline,'slopes_stage1'),
    variants,
    slopes,
    h1AxisAvailable
  };
}
function setMoundAnalysisAssetVisible(id,visible){
  const asset=findMoundAnalysisAsset(id);
  if(!asset?.root)return {ok:false,reason:'Модель ещё не загружена.'};
  moundAnalysisVisibilityOverrides.set(asset.id,!!visible);
  syncGlobalSceneLayerVisibility();
  return {ok:true,id:asset.id,visible:!!asset.root.visible};
}
function setMoundAnalysisAssetOpacity(id,value){
  const asset=findMoundAnalysisAsset(id);
  if(!asset?.root)return {ok:false,reason:'Модель ещё не загружена.'};
  const opacity=THREE.MathUtils.clamp(Number(value),0,1);
  asset.root.traverse(node=>{
    if(!node.isMesh||!node.material)return;
    let snapshot=moundAnalysisMaterialSnapshots.get(node);
    if(opacity>=0.999){
      if(!snapshot)return;
      node.material=snapshot.original;
      (Array.isArray(snapshot.copy)?snapshot.copy:[snapshot.copy]).forEach(material=>material?.dispose?.());
      moundAnalysisMaterialSnapshots.delete(node);
      return;
    }
    if(!snapshot){
      const original=node.material;
      const copy=Array.isArray(original)
        ?original.map(material=>material?.clone?.()||material)
        :(original?.clone?.()||original);
      snapshot={original,copy};
      moundAnalysisMaterialSnapshots.set(node,snapshot);
    }
    node.material=snapshot.copy;
    (Array.isArray(snapshot.copy)?snapshot.copy:[snapshot.copy]).forEach(material=>{
      if(!material)return;
      material.opacity=opacity;
      material.transparent=true;
      material.depthWrite=false;
      material.needsUpdate=true;
    });
  });
  return {ok:true,id:asset.id,opacity};
}
async function focusMoundAnalysisAsset(id){
  const asset=findMoundAnalysisAsset(id);
  if(!asset?.root)return false;
  if(state.mode!=='overview')await setSceneMode('overview');
  if(state.optimizeMode)await setOptimizerOpen(false);
  if(state.sceneLayer==='original')await setGlobalSceneLayer('queue1',{preserveEditor:true});
  moundAnalysisVisibilityOverrides.set(asset.id,true);
  syncGlobalSceneLayerVisibility();
  if(!asset.root.visible)return false;
  focusSceneObject(asset.root);
  return true;
}
function resetMoundAnalysisOverrides(){
  moundAnalysisVisibilityOverrides.clear();
  (state.importedAssets||[]).forEach(asset=>{
    asset.root?.traverse?.(node=>{
      const snapshot=moundAnalysisMaterialSnapshots.get(node);
      if(!snapshot)return;
      node.material=snapshot.original;
      (Array.isArray(snapshot.copy)?snapshot.copy:[snapshot.copy]).forEach(material=>material?.dispose?.());
      moundAnalysisMaterialSnapshots.delete(node);
    });
  });
  syncGlobalSceneLayerVisibility();
  return true;
}
window.__GRADE_OPTIMIZER_MOUND_ANALYSIS_API=Object.freeze({
  get:getMoundAnalysisData,
  setVisible:setMoundAnalysisAssetVisible,
  setOpacity:setMoundAnalysisAssetOpacity,
  focus:focusMoundAnalysisAsset,
  reset:resetMoundAnalysisOverrides
});
window.dispatchEvent(new Event('grade-optimizer-mound-analysis-ready'));

document.getElementById('sceneLayerOriginal').addEventListener('click',()=>setGlobalSceneLayer('original'));
const queue1SwitcherButton=document.getElementById('sceneLayerQueue1');
queue1SwitcherButton.addEventListener('click',event=>{
  if(event.ctrlKey&&!QUEUE1_DEMO_MODE){
    event.preventDefault();
    const demoUrl=new URL('./demo-queue1.html',window.location.href);
    ['project','client','remote','shadows'].forEach(key=>{
      const value=WORKSPACE_QUERY.get(key);
      if(value)demoUrl.searchParams.set(key,value);
    });
    window.open(demoUrl.href,'_blank','noopener,noreferrer');
    return;
  }
  setGlobalSceneLayer('queue1');
});
document.getElementById('sceneLayerQueue2').addEventListener('click',()=>setGlobalSceneLayer('queue2'));
updateSceneLayerSwitcher();

overviewModeButton.addEventListener('click',()=>{
  if(state.optimizeMode)setOptimizerOpen(false);
  setSceneMode('overview');
});
document.getElementById('exitSkier').addEventListener('click',()=>setSceneMode('overview'));
document.getElementById('exitDrone').addEventListener('click',()=>setSceneMode('overview'));
document.getElementById('skierSwitchDrone').addEventListener('click',()=>setSceneMode('drone'));
document.getElementById('droneSwitchSkier').addEventListener('click',()=>setSceneMode('skier'));
document.getElementById('closeSkierRouteAssist')?.addEventListener('click',event=>{
  event.preventDefault();
  event.stopPropagation();
  closeSkierRouteAssistPicker();
},true);

const tutorialPanels={
  skier:{content:document.getElementById('skierTutorialContent'),button:document.getElementById('toggleSkierTutorial')},
  drone:{content:document.getElementById('droneTutorialContent'),button:document.getElementById('toggleDroneTutorial')}
};
function setTutorialVisible(mode,visible){
  const panel=tutorialPanels[mode];
  if(!panel||!panel.content||!panel.button)return;
  panel.content.hidden=!visible;
  panel.content.style.setProperty('display',visible?'grid':'none','important');
  panel.button.setAttribute('aria-expanded',String(visible));
  const label=panel.button.querySelector('.tutorial-toggle-label');
  if(label)label.textContent=visible?'Скрыть':'Показать';
  panel.button.title=(visible?'Скрыть':'Показать')+' туториал · H'+(mode==='drone'?' · V — прежний вид лыжника':'');
  scheduleModeHudFit();
}
for(const mode of ['skier','drone']){
  const panel=tutorialPanels[mode];
  panel.button.addEventListener('click',()=>setTutorialVisible(mode,panel.content.hidden));
}

function autoExpandTutorialOnModeEntry(mode){
  if(!tutorialPanels[mode])return;
  // Keep the mode HUD compact on entry; H or the Show button opens guidance.
  setTutorialVisible(mode,false);
}
function getSkierSpawnKeyFromEvent(event){
  if(event?.shiftKey||event?.ctrlKey||event?.altKey||event?.metaKey)return '';
  const code=String(event?.code||'');
  if(/^Digit[0-9]$/.test(code)||/^Numpad[0-9]$/.test(code))return code.slice(-1);
  const key=String(event?.key||'');
  if(/^[0-9]$/.test(key))return key;
  // Browser / keyboard-layout fallback, including numpad keys when NumLock is off.
  const keyCode=Number(event?.keyCode??event?.which);
  if(keyCode>=48&&keyCode<=57)return String(keyCode-48);
  if(keyCode>=96&&keyCode<=105)return String(keyCode-96);
  return '';
}

let skierSpawnHotkeyTransitionPending=false;
function requestSkierSpawnFromHotkey(slot){
  if(skierSpawnHotkeyTransitionPending||skierModePreparing)return;
  skierSpawnHotkeyTransitionPending=true;
  const message='СЛОТ '+slot+' · переход в режим лыжника…';
  skierLockHintEl.textContent=message;
  showModeSwitchFeedback(message);
  setSceneMode('skier').then(()=>{
    skierSpawnHotkeyTransitionPending=false;
    if(state.mode==='skier'&&skierController.active&&!skierModePreparing){
      const slotAlreadyApplied=String(slot)==='1'&&
        skierController.lastSpawnInfo?.spawnType==='scene-editor'&&
        String(skierController.lastSpawnInfo?.slot)==='1';
      if(!slotAlreadyApplied)respawnSkierAtSpawnSlot(slot);
      else{ensureSkierThirdPersonView();announceZoneForSpawnSlot(slot);}
    }
  }).catch(error=>{
    skierSpawnHotkeyTransitionPending=false;
    const failure='Не удалось перейти к spawn '+slot+': '+(error?.message||String(error));
    skierLockHintEl.textContent=failure;
    showModeSwitchFeedback(failure);
    dbg(failure);
  });
}

document.addEventListener('keydown',e=>{
  if(e.code==='KeyH'&&(state.mode==='skier'||state.mode==='drone')){
    e.preventDefault();e.stopPropagation();
    if(!e.repeat)setTutorialVisible(state.mode,tutorialPanels[state.mode].content.hidden);
    return;
  }
  if(skierSpawnPlacementStep&&e.code==='Escape'){
    e.preventDefault();e.stopPropagation();
    cancelSkierSpawnPlacement();
    return;
  }
  if(state.mode==='loading')return;
  const eventTarget=e.target;
  const editingText=!!(eventTarget?.isContentEditable||/^(INPUT|TEXTAREA)$/.test(eventTarget?.tagName||''));
  if(!editingText){
    const spawnKey=getSkierSpawnKeyFromEvent(e);
    if(spawnKey&&state.skierSpawns?.[spawnKey]){
      // Do not turn number presses inside the open Scene Editor into a mode change.
      const editorOwnsOverviewInput=state.mode==='overview'&&appRoot.classList.contains('editor-open');
      if(!editorOwnsOverviewInput){
        e.preventDefault();e.stopPropagation();e.stopImmediatePropagation();
        if(!e.repeat){
          if(state.mode==='skier')respawnSkierAtSpawnSlot(spawnKey);
          else if(state.mode==='overview'||state.mode==='drone')requestSkierSpawnFromHotkey(spawnKey);
        }
        return;
      }
    }
    if(state.mode==='skier'&&spawnKey==='1'){
      e.preventDefault();e.stopPropagation();e.stopImmediatePropagation();
      if(!e.repeat)respawnSkierAtStageOneSummit();
      return;
    }
    if(state.mode==='skier'&&spawnKey&&SKIER_SPAWN_KEYS.includes(spawnKey)){
      e.preventDefault();e.stopPropagation();e.stopImmediatePropagation();
      if(!e.repeat){
        const message='Слот '+spawnKey+' пуст. Установи spawn в Scene Editor → Spawn.';
        skierLockHintEl.textContent=message;
        showModeSwitchFeedback(message);
      }
      return;
    }
  }
  if(e.code==='KeyQ'||(e.key||'').toLowerCase()==='q'){
    e.preventDefault();e.stopPropagation();setSceneMode('overview');
  }
},true);
updateModeSwitcher();
updateTreeAreaPanel();
renderTreeAreaOverlays();
window.__GRADE_OPTIMIZER_WEBGPU_DIAGNOSTICS__=()=>({
  backend:renderer.backend?.isWebGPUBackend===true?'WebGPU':(renderer.backend?.isWebGLBackend===true?'WebGL fallback':'unknown'),
  scene:{slope:state.slope,rootLoaded:!!state.root,canonicalTerrainLoaded:state.canonicalTerrainLoaded,canonicalTerrainError:state.canonicalTerrainError||'',terrain:state.terrain?.name||null,baseTerrain:state.baseTerrain?.name||null},
  forest:{visible:!!state.forestGroup?.visible,treesVisible:state.treesVisible,treeCount:state.forestBuildDiagnostics?.treeCount??state.billboardTrees?.length??0,...(state.forestBuildDiagnostics||{})},
  materials:{terrainMaterialCount:state.terrainMats?.length||0,editorMaterialCount:editorMaterialTargets?.length||0,...webGpuMaterialAudit},
  fences:{
    enabled:state.safetyFencesVisible,
    visible:!!state.safetyFenceGroup?.visible,
    building:state.safetyFenceBuilding,
    count:state.safetyFenceCount,
    status:state.safetyFenceStatus,
    diagnostics:state.safetyFenceBuildDiagnostics||null,
    curveCount:getSafetyFenceCenterlineRecords().length,
    stageOneAsset:(()=>{const asset=getSafetyFenceStageOneAsset();return asset?{id:asset.id||'',name:asset.name||asset.root.name||'',sourceFile:asset.meta?.sourceFile||''}:null;})()
  },
  optics:{available:!!cameraOptics,enabled:!!cameraOptics?.enabled,composerFailed:!!cameraOptics?.composerFailed,quality:cameraOptics?.quality??null,bloom:!!cameraOptics?.bloomPass?.enabled,dof:!!cameraOptics?.bokehPass?.enabled,lens:!!cameraOptics?.lensPass?.enabled},
  skiTrails:skierSnowTrails.getStats(),slopeLabels:{total:slopeAnalysisAngleLabelRecords.length,active:slopeAnalysisActiveAngleLabels.size},frameTiming:summarizeFramePerformance(),renderer:{pixelRatio:renderer.getPixelRatio(),drawCalls:renderer.info?.render?.calls,triangles:renderer.info?.render?.triangles}
});

updateSkierSpawnPanel();
renderSkierSpawnOverlays();

let renderedFrameSerial=0;
Promise.all([import('./unified-tools.mjs'),import('./experiments/graphics205/bench.mjs')])
  .then(([{graphics},{mount}])=>{
    graphics205=graphics({renderer,view,state,skier:()=>!!skierPerformanceRestore,
      resolve:()=>resolveViewportPixelRatio(),
      bench:target=>mount({renderer,camera,state,visualComparison,THREE,view},target)});
  }).catch(error=>console.error('Панель графики',error));
window.__GRADE_OPTIMIZER_LAST_STARTUP_RENDER_ERROR='';
function recordStartupRenderFailure(error){
  const overlay=document.getElementById('sceneLoading');
  if(!overlay||overlay.getAttribute('aria-busy')!=='true')return;
  if(window.__GRADE_OPTIMIZER_LAST_STARTUP_RENDER_ERROR)return;
  const detail=error?.message||error?.reason?.message||error?.reason||error;
  window.__GRADE_OPTIMIZER_LAST_STARTUP_RENDER_ERROR=String(detail||'Неизвестная ошибка первого кадра WebGPU');
}
window.addEventListener('error',event=>recordStartupRenderFailure(event.error||event.message));
window.addEventListener('unhandledrejection',event=>recordStartupRenderFailure(event.reason));
function waitForAnimationFrameOrHidden(){
  return new Promise(resolve=>{
    let frameId=0;
    let settled=false;
    const finish=()=>{
      frameId=0;
      if(settled||document.hidden)return;
      settled=true;
      document.removeEventListener('visibilitychange',onVisibilityChange);
      resolve();
    };
    const schedule=()=>{
      if(settled||document.hidden||frameId)return;
      frameId=requestAnimationFrame(finish);
    };
    const onVisibilityChange=()=>{
      if(document.hidden){
        if(frameId)cancelAnimationFrame(frameId);
        frameId=0;
      }else{
        schedule();
      }
    };
    document.addEventListener('visibilitychange',onVisibilityChange);
    schedule();
  });
}
function waitForRenderedFrames(count=2,timeoutMs=20000){
  const target=renderedFrameSerial+Math.max(1,Math.floor(Number(count)||1));
  const duration=Math.max(1000,Number(timeoutMs)||20000);
  return new Promise((resolve,reject)=>{
    let frameId=0;
    let timeoutId=0;
    let timerStartedAt=0;
    let remainingMs=duration;
    let settled=false;
    const cleanup=()=>{
      if(frameId)cancelAnimationFrame(frameId);
      if(timeoutId)clearTimeout(timeoutId);
      frameId=0;timeoutId=0;
      document.removeEventListener('visibilitychange',onVisibilityChange);
    };
    const finish=(error=null)=>{
      if(settled)return;
      settled=true;
      cleanup();
      if(error)reject(error);else resolve(true);
    };
    const fail=()=>{
      const renderError=String(window.__GRADE_OPTIMIZER_LAST_STARTUP_RENDER_ERROR||'').trim();
      const detail=renderError?' Последняя ошибка WebGPU: '+renderError:'';
      finish(new Error('WebGPU не отрисовал первый кадр за '+Math.round(duration/1000)+' с активного времени вкладки.'+detail));
    };
    const startTimer=()=>{
      if(settled||timeoutId||document.hidden)return;
      if(remainingMs<=0){fail();return;}
      timerStartedAt=performance.now();
      timeoutId=window.setTimeout(()=>{
        timeoutId=0;remainingMs=0;fail();
      },remainingMs);
    };
    const pauseTimer=()=>{
      if(!timeoutId)return;
      clearTimeout(timeoutId);timeoutId=0;
      remainingMs=Math.max(0,remainingMs-(performance.now()-timerStartedAt));
    };
    const check=()=>{
      frameId=0;
      if(settled||document.hidden)return;
      if(renderedFrameSerial>=target){finish();return;}
      schedule();
    };
    const schedule=()=>{
      if(settled||document.hidden||frameId)return;
      frameId=requestAnimationFrame(check);
    };
    const onVisibilityChange=()=>{
      if(document.hidden){
        if(frameId)cancelAnimationFrame(frameId);
        frameId=0;
        pauseTimer();
      }else{
        startTimer();
        schedule();
      }
    };
    document.addEventListener('visibilitychange',onVisibilityChange);
    startTimer();
    schedule();
  });
}
let startupStage='чтение списка склонов';
markStartup('slopeListStart');
initialSlopeNames(withStartupTimeout,startupReport.slopeAttempts).then(async names=>{
  startupReport.slopeSource=names?'assets/slopes.json':'bootstrap-A1';
  const first=await loadSlopeList(names||['A1']);
  markStartup('slopeListReady');
  startupStage='загрузка базового рельефа '+first;
  const clientInput=document.getElementById('clientWorkspaceId');
  if(clientInput)clientInput.value=currentClientSlug;
  if(RESTORE_LOCAL_PROJECT_DRAFT&&!STRAIGHT_SLOPES_DEMO_MODE){
    try{await restoreSceneAssetsLocally();}
    catch(error){console.warn('Не удалось проверить локальные черновики моделей для переноса в GitHub:',error);}
  }
  await loadSlope(first,{deferSceneLoadingHide:!!currentClientSlug});
  if(!state.root){
    const failure=lastSlopeLoadFailure?.id===String(first)?lastSlopeLoadFailure:null;
    const details=[];
    if(failure?.canonicalTerrainError)details.push('Основной FBX: '+failure.canonicalTerrainError);
    if(failure?.message)details.push('Загрузка '+first+': '+failure.message);
    throw new Error('Базовый рельеф не создан после загрузки склона '+first+'. '+
      (details.join('\n')||'loadSlope завершилась без корневой модели; проверь отменённую загрузку и консоль браузера.'));
  }
  markStartup('terrainReady');
  if(currentClientSlug){
    try{
      startupStage='загрузка проекта '+currentClientSlug;
      const workspaceOpened=await openClientWorkspace(currentClientSlug,{updateUrl:false});
      if(workspaceOpened)markStartup('workspaceReady');
      if(!workspaceOpened)throw new Error('Проект '+currentClientSlug+' не завершил загрузку: '+(clientWorkspaceStatus?.textContent||'см. консоль браузера'));
      if(STRAIGHT_SLOPES_DEMO_MODE){
        state.sceneLayer='queue1';
        await setOptimizerOpen(true);
        await buildStraightSlopesDemo();
      }else if(!QUEUE1_DEMO_MODE&&WORKSPACE_QUERY.get('tab')==='analysis'&&state.moundAnalysisAssets.length){
        startupStage='открытие анализа';
        document.getElementById('moundAnalysisToggle').click();
      }
    }finally{
      // The remote manifest may replace the terrain, restore a saved camera, and import
      // Stage 1 after loadSlope() has completed. Keep the loading cover until that final
      // camera pose has actually passed through the renderer.
      syncViewportSize();
      if(state.mode==='overview'){
        controls.enabled=true;
        controls.update();
      }
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld(true);
      startupStage='ожидание первого кадра после восстановления проекта';
      await waitForRenderedFrames(2);
      if(state.mode==='overview')controls.update();
      camera.updateMatrixWorld(true);
      await waitForRenderedFrames(1);
      await finishSceneLoading(()=>true);
    }
  }
  startupStage='готово';
  startupReport.status='ready';
  markStartup('ready');
}).catch(error=>{
  Object.assign(startupReport,{status:'failed',stage:startupStage,error:String(error?.message||error)});
  markStartup('failed');
  const message='Не удалось подготовить стартовую сцену ['+startupStage+']: '+(error?.message||String(error));
  document.getElementById('stats').textContent=message;
  dbg(message);
  console.error('[Grade Optimizer] Initial scene startup failed:',error);
  window.__GRADE_OPTIMIZER_SHOW_STARTUP_ERROR?.(message);
});
const RENDER_FPS_LIMIT=60;
const RENDER_FRAME_INTERVAL_MS=1000/RENDER_FPS_LIMIT;
// rAF timestamps can land fractionally before the 60 Hz deadline due to
// display/compositor scheduling. A small tolerance prevents accidental 30 Hz
// pacing on a 60 Hz display while preserving the 60 FPS cap on faster screens.
const RENDER_FRAME_DEADLINE_TOLERANCE_MS=2;
let nextRenderDeadline=performance.now();
let previousFrameTime = performance.now();
let rafFpsMode=state.mode;
const rafIntervalSamples=[];
const FRAME_PERFORMANCE_SAMPLE_LIMIT=120;
const framePerformanceSamples=[];
(function loop(){
  requestAnimationFrame(loop);
  // Avoid compiling and drawing an empty scene while the list and canonical
  // terrain are in flight. Subsequent slope changes keep the normal loop.
  if(renderedFrameSerial===0&&!state.root)return;
  const now = performance.now();
  if(document.hidden){
    previousFrameTime=now;
    nextRenderDeadline=now;
    rafIntervalSamples.length=0;
    runtimePerformance.fps=0;
    runtimePerformance.rafIntervalMs=0;
    runtimePerformance.rafSampleCount=0;
    if(state.mode==='skier')skierController.keys.clear();
    if(state.mode==='drone')droneController.keys.clear();
    return;
  }
  // requestAnimationFrame remains synchronized to the display. Keep the
  // 60 FPS cap, but tolerate small early callback jitter so a 60 Hz display
  // does not accidentally fall to every-other-frame (about 30 FPS).
  if(now+RENDER_FRAME_DEADLINE_TOLERANCE_MS<nextRenderDeadline){
    runtimePerformance.callbacksSkippedByCap++;
    return;
  }
  const deadlineLatenessMs=Math.max(0,now-nextRenderDeadline);
  nextRenderDeadline+=RENDER_FRAME_INTERVAL_MS;
  // Do not try to catch up after a slow frame; resume from the current time.
  if(deadlineLatenessMs>=RENDER_FRAME_INTERVAL_MS){
    nextRenderDeadline=now+RENDER_FRAME_INTERVAL_MS;
  }
  const modeChangedForFps=state.mode!==rafFpsMode;
  const rafIntervalMs=Math.max(0,now-previousFrameTime);
  previousFrameTime=now;
  if(modeChangedForFps){
    rafFpsMode=state.mode;
    rafIntervalSamples.length=0;
  }else if(rafIntervalMs>0&&rafIntervalMs<1000){
    rafIntervalSamples.push(rafIntervalMs);
    if(rafIntervalSamples.length>60)rafIntervalSamples.shift();
  }
  runtimePerformance.rafIntervalMs=rafIntervalMs;
  runtimePerformance.rafSampleCount=rafIntervalSamples.length;
  runtimePerformance.fps=calculateRollingFps(rafIntervalSamples);
  if(state.fpsVisible&&fpsHudElement&&now-runtimePerformance.fpsHudLastUpdate>=250){
    fpsHudElement.textContent='FPS: '+Math.round(runtimePerformance.fps||0);
    runtimePerformance.fpsHudLastUpdate=now;
  }
  const dt = Math.min(Math.max(rafIntervalMs/1000,0),0.04);
  renderer.info.reset();
  if(rendererObjectDrawDiagnostics.enabled)rendererObjectDrawDiagnostics.frameContributors.clear();
  if(state.autoTime){
    state.dayTime += dt*0.16;
    if(state.dayTime >= 24) state.dayTime = 0;
    timeSlider.value = String(state.dayTime);
    timeValue.textContent = formatClock(state.dayTime);
    const compactTimeValue=document.getElementById('timeCompactValue');if(compactTimeValue)compactTimeValue.textContent=formatClock(state.dayTime);
    updateDaylight(state.dayTime);
  }
  if(modeCameraTransition)prepareModeCameraTransitionFrame();
  if(mobileTouch.enabled&&state.mode==='skier'&&skierController.active){
    if(skierController.cameraPresentation==='isometric'){
      skierController.isometricCameraOrbitYaw-=mobileTouch.lookX*0.8*dt;
      skierController.isometricCameraOrbitPitch=THREE.MathUtils.clamp(
        skierController.isometricCameraOrbitPitch+mobileTouch.lookY*0.6*dt,-0.38,0.65
      );
    }else{
      skierController.lookYaw=THREE.MathUtils.clamp(skierController.lookYaw-mobileTouch.lookX*0.8*dt,-1.5,1.5);
      skierController.lookPitch=THREE.MathUtils.clamp(skierController.lookPitch-mobileTouch.lookY*0.6*dt,-0.58,0.45);
    }
  }
  if(mobileTouch.enabled&&state.mode==='drone'&&droneController.active){
    droneController.yaw-=mobileTouch.lookX*0.55*dt;
    droneController.pitch=THREE.MathUtils.clamp(droneController.pitch-mobileTouch.lookY*0.45*dt,-1.25,1.25);
  }
  if(state.mode==='skier'){
    const skierUpdateStarted=performance.now();
    skierController.update(dt);
    updatePisteTitleTracker();
    runtimePerformance.skierUpdateMs=performance.now()-skierUpdateStarted;
  }else runtimePerformance.skierUpdateMs=0;
  const skiTrailsUpdateStarted=performance.now();
  skierSnowTrails.update(skierController, { enabled:state.mode==='skier'&&!state.optimizeMode, dt });
  skierSnowTrails.setVisible(!state.optimizeMode&&['overview','skier','drone'].includes(state.mode));
  runtimePerformance.skiTrailsUpdateMs=performance.now()-skiTrailsUpdateStarted;
  if(state.mode==='drone')droneController.update(dt);
  if(modeCameraTransition)advanceModeCameraTransition(dt);
  if(state.mode === 'overview' && targetDist!==null){
    const dir=new THREE.Vector3().subVectors(camera.position,controls.target);
    const cur=dir.length();
    const nd=THREE.MathUtils.lerp(cur,targetDist,0.15);
    if(Math.abs(nd-targetDist)<0.5)targetDist=null;
    camera.position.copy(controls.target).addScaledVector(dir.normalize(),nd);
  }
  if(controls.enabled) controls.update();
  projectAnnotationSystem.update(dt);
  syncSunShadowCoverage(now);
  if(editorSelectionHelper&&editorSelectionHelper.visible)editorSelectionHelper.update();
  updateEditorSelectionPulses(now);
  if(!MULTIPLAYER_DISABLED_DEMO_MODE)multiplayerClient.update(dt,state.mode);
  skiLiftSystem.update(dt,camera);
  if(state.mode==='skier'&&skierController.liftRide){
    const passengerPose=skiLiftSystem.getPassengerPose(skierController.liftRide);
    if(passengerPose)skierController.updateLiftRide(passengerPose);
    else skierController.updateLiftRide(skierController.liftRide.lastPose);
  }
  const weatherUpdateStarted=performance.now();
  weatherSystem.update(dt,camera.position,state.mode==='overview'?controls.target:camera.position);
  runtimePerformance.weatherUpdateMs=performance.now()-weatherUpdateStarted;
  const forestUpdateStarted=performance.now();
  updateForestBillboards();
  runtimePerformance.forestUpdateMs=performance.now()-forestUpdateStarted;
  let opticsFocusTarget = controls.target;
  if (state.mode !== 'overview') {
    camera.getWorldDirection(opticsFocusDirection);
    opticsFocusPoint.copy(camera.position).addScaledVector(opticsFocusDirection, state.mode === 'skier' ? 32 : 85);
    opticsFocusTarget = opticsFocusPoint;
  }
  const renderStarted=performance.now();
  const opticsStarted=performance.now();
  cameraOptics.setMotionBlurSpeed(
    state.mode==='skier'&&!skierController.liftRide&&skierController.cameraPresentation!=='isometric'
      ?skierController.velocity.length():0
  );
  try{
    updateMoundAngles();
    if(!visualComparison.draw()) cameraOptics.render(dt, weatherSystem.sunGlow, opticsFocusTarget);
  }catch(renderError){
    recordStartupRenderFailure(renderError);
    console.error('[Grade Optimizer WebGPU] Scene frame render failed:',renderError);
    throw renderError;
  }
  runtimePerformance.opticsMs=performance.now()-opticsStarted;
  const labelsStarted=performance.now();
  updateSlopeAnalysisAngleLabelVisibility();
  updateOptimizerAngleMeshLabels();
  if(labelRenderer.domElement.style.display !== 'none') labelRenderer.render(scene,camera);
  runtimePerformance.labelsMs=performance.now()-labelsStarted;
  runtimePerformance.renderMs=performance.now()-renderStarted;
  runtimePerformance.frameMs=performance.now()-now;
  if(renderedFrameSerial===0)markStartup('firstFrameSubmitted');
  if(state.root&&startupReport.marks.firstTerrainFrameSubmitted===undefined)markStartup('firstTerrainFrameSubmitted');
  renderedFrameSerial++;
  const rendererFrameStats=resolveRendererFrameStats(renderer.info.render);
  runtimePerformance.drawCalls=rendererFrameStats.drawCalls;
  graphics205?.frame(performance.now(),rendererFrameStats.drawCalls);
  runtimePerformance.renderCallsThisFrame=rendererFrameStats.renderCallsThisFrame;
  runtimePerformance.renderCallsTotal=rendererFrameStats.renderCallsTotal;
  runtimePerformance.triangles=renderer.info.render.triangles;
  runtimePerformance.points=renderer.info.render.points;
  runtimePerformance.geometries=renderer.info.memory.geometries;
  runtimePerformance.textures=renderer.info.memory.textures;
  if(rendererObjectDrawDiagnostics.enabled){
    const capture=rendererObjectDrawDiagnostics;
    const entries=[...capture.frameContributors.values()];
    const capturedDrawCalls=entries.reduce((sum,item)=>sum+item.drawCalls,0);
    const capturedTriangles=entries.reduce((sum,item)=>sum+item.triangles,0);
    capture.latestFrame={
      drawCalls:rendererFrameStats.drawCalls,
      triangles:renderer.info.render.triangles,
      capturedDrawCalls,
      capturedTriangles,
      unattributedDrawCalls:rendererFrameStats.drawCalls-capturedDrawCalls,
      unattributedTriangles:renderer.info.render.triangles-capturedTriangles,
      contributors:entries
        .sort((a,b)=>b.triangles-a.triangles||b.drawCalls-a.drawCalls)
        .slice(0,40)
    };
    for(const entry of entries){
      let total=capture.aggregateContributors.get(entry.key);
      if(!total){
        total={
          key:entry.key,name:entry.name,type:entry.type,sceneRoot:entry.sceneRoot,
          geometry:entry.geometry,geometryGroups:entry.geometryGroups,
          materialNames:entry.materialNames,isInstanced:entry.isInstanced,
          drawCalls:0,triangles:0,instances:0,submittedCount:0
        };
        capture.aggregateContributors.set(entry.key,total);
      }
      total.drawCalls+=entry.drawCalls;
      total.triangles+=entry.triangles;
      total.instances+=entry.instances;
      total.submittedCount+=entry.submittedCount;
    }
    capture.framesCaptured++;
    capture.framesRemaining=Math.max(0,capture.framesRemaining-1);
    if(capture.framesRemaining===0)capture.enabled=false;
  }
  runtimePerformance.frameCount++;
  framePerformanceSamples.push({
    frameMs:runtimePerformance.frameMs,
    unaccountedMs:Math.max(0,runtimePerformance.frameMs-runtimePerformance.skierUpdateMs-runtimePerformance.skiTrailsUpdateMs-runtimePerformance.weatherUpdateMs-runtimePerformance.forestUpdateMs-runtimePerformance.renderMs),
    skierUpdateMs:runtimePerformance.skierUpdateMs,
    skiTrailsUpdateMs:runtimePerformance.skiTrailsUpdateMs,
    weatherUpdateMs:runtimePerformance.weatherUpdateMs,
    forestUpdateMs:runtimePerformance.forestUpdateMs,
    opticsMs:runtimePerformance.opticsMs,
    labelsMs:runtimePerformance.labelsMs
  });
  if(framePerformanceSamples.length>FRAME_PERFORMANCE_SAMPLE_LIMIT)framePerformanceSamples.shift();
  runtimePerformance.fpsWindowFrames++;
  const fpsElapsed=now-runtimePerformance.fpsWindowStarted;
  if(fpsElapsed>=1000){
    runtimePerformance.fpsLastCompletedWindow=runtimePerformance.fpsWindowFrames*1000/fpsElapsed;
    runtimePerformance.fpsWindowFrames=0;
    runtimePerformance.fpsWindowStarted=now;
  }
})();

const materialLibraryTitlebar=document.getElementById('materialLibraryTitlebar');
materialLibraryTitlebar.addEventListener('pointerdown',event=>{
  if(event.target.closest('button'))return;
  const rect=materialLibraryWindow.getBoundingClientRect();
  const startX=event.clientX,startY=event.clientY;
  const move=moveEvent=>{
    const left=Math.max(8,Math.min(window.innerWidth-100,rect.left+moveEvent.clientX-startX));
    const top=Math.max(8,Math.min(window.innerHeight-90,rect.top+moveEvent.clientY-startY));
    materialLibraryWindow.style.left=left+'px';
    materialLibraryWindow.style.top=top+'px';
    materialLibraryWindow.style.right='auto';
  };
  const stop=()=>{
    document.removeEventListener('pointermove',move);
    document.removeEventListener('pointerup',stop);
  };
  document.addEventListener('pointermove',move);
  document.addEventListener('pointerup',stop,{once:true});
});
