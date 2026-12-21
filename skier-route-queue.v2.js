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

  // Older Queue 1 sidecars did not always serialize queue metadata. Keep
  // those records usable, while the S2_ prefix above excludes Queue 2.
  return 'queue1';
}

export function isSkierRouteCurveAllowedForQueue(curve,selectedQueue='queue1'){
  const target=declaredQueue(selectedQueue)==='queue2'?'queue2':'queue1';
  const owner=getSkierRouteCurveQueue(curve);
  return owner===target||owner==='shared';
}

function getOptimizerBoundaryQueue(record,allCurves){
  const explicit=declaredQueue(record?.queue);
  if(explicit)return explicit;

  const requestedIds=[record?.centerlineId,record?.id]
    .map(value=>normalizeQueueToken(value))
    .filter(Boolean);
  if(requestedIds.length){
    const matches=(Array.isArray(allCurves)?allCurves:[]).filter(curve=>
      requestedIds.includes(normalizeQueueToken(curve?.id))
    );
    if(matches.length===1)return getSkierRouteCurveQueue(matches[0]);
    if(matches.length>1)return null;
  }

  const identitySources=[
    record?.centerlineName,record?.name,record?.centerlineId,record?.id
  ];
  if(identitySources.some(value=>QUEUE_2_ANY_PREFIX.test(String(value??''))))return 'queue2';

  // Legacy boundary records without queue metadata belong to Queue 1 unless
  // their IDs resolve to a shared or Queue 2 centerline.
  return 'queue1';
}

function normalizeOptimizerCenterlineName(value){
  return normalizeQueueToken(String(value??'').replace(/^(?:S2|Q2)[_\-\s]*/i,''));
}

// Match an optimizer boundary record only to a centerline belonging to the
// selected queue (or a truly shared centerline). A Queue 1 boundary record is
// never reused for a Queue 2 duplicate just because the display names match.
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

    // An ID already owned by the other queue is definitive: do not fall back
    // to a same-named piste in the selected queue.
    const conflictingMatches=allCurves.filter(curve=>
      requestedIds.includes(normalizeQueueToken(curve?.id))
    );
    if(conflictingMatches.length)return null;
  }

  const requestedName=normalizeOptimizerCenterlineName(
    record?.centerlineName??record?.name
  );
  if(!requestedName)return null;
  const nameMatches=eligible.filter(curve=>
    [curve?.name,curve?.displayName].some(value=>
      normalizeQueueToken(value)===requestedName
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
