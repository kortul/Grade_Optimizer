// Queue ownership for skier-route discovery and optimizer boundary matching.
// Queue 2 exports are distinct curves (S2_A1, S2_B1, ...), although their
// visible display names intentionally omit the S2_ prefix.
const QUEUE_2_PISTE_PREFIX = /(?:^|[^A-Z0-9])S2_[ABCGUTH]\s*[-_\s]?\s*0*\d{1,2}(?=$|[^A-Z0-9])/i;
const QUEUE_2_ANY_PREFIX = /(?:^|[^A-Z0-9])S2_/i;

function normalizeQueueToken(value){
  return String(value??'').trim().toLowerCase().replace(/[^a-z0-9а-яё]/g,'');
}

function declaredQueue(value){
  const token=normalizeQueueToken(value);
  if(token==='queue2'||token==='2'||token==='очередь2')return 'queue2';
  if(token==='queue1'||token==='1'||token==='очередь1')return 'queue1';
  if(['shared','common','both','bothqueues','allqueues','обеочереди','общая'].includes(token))return 'shared';
  return null;
}

function optimizerBoundaryHasStageSource(record,stage){
  const generation=record?.boundaryGeneration||{};
  if(stage===1&&generation.stageOneSource)return true;
  if(stage===2&&(generation.stageTwoSource||generation.stage2Source))return true;
  const values=[
    generation.phase,generation.stage,generation.source,
    generation.method,generation.diagnostics?.stage
  ];
  const pattern=stage===1?/(?:stage|queue)[_\s-]*1\b/i:/(?:stage|queue)[_\s-]*2\b/i;
  return values.some(value=>pattern.test(String(value??'')));
}

function normalizeOptimizerCenterlineName(value){
  return normalizeQueueToken(String(value??'').replace(/^(?:S2|Q2)[_\-\s]*/i,''));
}

function getBoundaryNameMatches(record,curves,owner){
  const requestedName=normalizeOptimizerCenterlineName(record?.centerlineName??record?.name);
  if(!requestedName)return [];
  return (Array.isArray(curves)?curves:[]).filter(curve=>
    (owner==null||getSkierRouteCurveQueue(curve)===owner)&&
    [curve?.name,curve?.displayName].some(value=>
      normalizeOptimizerCenterlineName(value)===requestedName
    )
  );
}

export function getSkierRouteCurveQueue(curve){
  const explicit=declaredQueue(curve?.queue);
  if(explicit)return explicit;

  const identitySources=[
    curve?.name,
    curve?.displayName,
    curve?.id,
    curve?.sourcePath,
    curve?.sourceName
  ];
  if(identitySources.some(value=>QUEUE_2_PISTE_PREFIX.test(String(value??''))))return 'queue2';
  return 'queue1';
}

export function isSkierRouteCurveAllowedForQueue(curve,selectedQueue='queue1'){
  const target=declaredQueue(selectedQueue)==='queue2'?'queue2':'queue1';
  const owner=getSkierRouteCurveQueue(curve);
  return owner===target||owner==='shared';
}

// Resolve a legacy optimizer boundary record to the queue that owns its source
// centerline. IDs are preferred, but Maya's older B2 export reused the Queue 2
// ID while its boundary mesh came from Stage 1; stageOneSource disambiguates it.
function getOptimizerBoundaryQueue(record,allCurves){
  const explicit=declaredQueue(record?.queue);
  if(explicit)return explicit;

  if(optimizerBoundaryHasStageSource(record,2))return 'queue2';

  const requestedIds=[record?.centerlineId,record?.id]
    .map(value=>normalizeQueueToken(value))
    .filter(Boolean);
  if(requestedIds.length){
    const idMatches=(Array.isArray(allCurves)?allCurves:[]).filter(curve=>
      requestedIds.includes(normalizeQueueToken(curve?.id))
    );
    if(idMatches.length===1){
      const owner=getSkierRouteCurveQueue(idMatches[0]);
      if(owner==='queue2'&&optimizerBoundaryHasStageSource(record,1)){
        const queueOneNameMatches=getBoundaryNameMatches(record,allCurves,'queue1');
        if(queueOneNameMatches.length===1)return 'queue1';
      }
      return owner;
    }
    if(idMatches.length>1)return null;
  }

  if(QUEUE_2_ANY_PREFIX.test(String(record?.centerlineName||record?.name||record?.id||'')))return 'queue2';

  if(optimizerBoundaryHasStageSource(record,1)){
    const nameMatches=getBoundaryNameMatches(record,allCurves,null);
    if(nameMatches.length===1)return getSkierRouteCurveQueue(nameMatches[0]);
    return 'queue1';
  }

  return 'queue1';
}

// Match only a centerline belonging to the selected queue or a truly shared
// centerline. A Queue 1 boundary is never borrowed for a Queue 2 duplicate.
export function findSlopeOptimizationCenterlineForQueue(record,curves,selectedQueue='queue1'){
  const target=declaredQueue(selectedQueue)==='queue2'?'queue2':'queue1';
  const allCurves=Array.isArray(curves)?curves:[];
  const recordQueue=getOptimizerBoundaryQueue(record,allCurves);
  if(!recordQueue||(recordQueue!==target&&recordQueue!=='shared'))return null;

  const eligible=allCurves.filter(curve=>{
    const owner=getSkierRouteCurveQueue(curve);
    return owner===target||owner==='shared';
  });
  if(!eligible.length)return null;

  const requestedIds=[record?.centerlineId,record?.id]
    .map(value=>normalizeQueueToken(value))
    .filter(Boolean);
  if(requestedIds.length){
    const idMatches=eligible.filter(curve=>
      requestedIds.includes(normalizeQueueToken(curve?.id))
    );
    if(idMatches.length===1)return idMatches[0];
    if(idMatches.length>1)return null;

    const conflictingMatches=allCurves.filter(curve=>
      requestedIds.includes(normalizeQueueToken(curve?.id))
    );
    const legacyStageOneIdCollision=recordQueue==='queue1'&&
      optimizerBoundaryHasStageSource(record,1);
    if(conflictingMatches.length&&!legacyStageOneIdCollision)return null;
  }

  const requestedName=normalizeOptimizerCenterlineName(
    record?.centerlineName??record?.name
  );
  if(!requestedName)return null;
  const nameMatches=eligible.filter(curve=>
    [curve?.name,curve?.displayName].some(value=>
      normalizeOptimizerCenterlineName(value)===requestedName
    )
  );
  const preferredMatches=nameMatches.filter(curve=>
    getSkierRouteCurveQueue(curve)===recordQueue
  );
  if(preferredMatches.length===1)return preferredMatches[0];
  if(preferredMatches.length>1)return null;
  if(recordQueue==='shared')return null;
  return nameMatches.length===1?nameMatches[0]:null;
}

export function findQueueOneSlopeOptimizationCenterline(record,curves){
  return findSlopeOptimizationCenterlineForQueue(record,curves,'queue1');
}
