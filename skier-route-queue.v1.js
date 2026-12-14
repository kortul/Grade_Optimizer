// Queue ownership for skier-route discovery and nearest-piste guidance.
// Queue 2 exports are distinct curves (S2_A1, S2_B1, ...), even though their
// visible display names intentionally omit the S2_ prefix.
const QUEUE_2_PISTE_PREFIX = /(?:^|[^A-Z0-9])S2_[ABCGUTH]\s*[-_\s]?\s*0*\d{1,2}(?=$|[^A-Z0-9])/i;

function normalizeQueueToken(value){
  return String(value??'').trim().toLowerCase().replace(/[^a-z0-9а-яё]/g,'');
}

export function getSkierRouteCurveQueue(curve){
  const rawQueue=normalizeQueueToken(curve?.queue);

  // The explicit exporter assignment is authoritative for Queue 2.
  if(rawQueue==='queue2'||rawQueue==='2'||rawQueue==='очередь2')return 'queue2';

  const identitySources=[
    curve?.name,
    curve?.displayName,
    curve?.id,
    curve?.sourcePath,
    curve?.sourceName
  ];
  if(identitySources.some(value=>QUEUE_2_PISTE_PREFIX.test(String(value??''))))return 'queue2';

  if(['shared','common','both','bothqueues','allqueues','обеочереди','общая'].includes(rawQueue)){
    return 'shared';
  }
  if(rawQueue==='queue1'||rawQueue==='1'||rawQueue==='очередь1')return 'queue1';

  // Older Queue 1 sidecars did not always serialize queue metadata. Keep
  // those records usable, while the S2_ prefix above still excludes Queue 2.
  return 'queue1';
}

export function isSkierRouteCurveAllowedForQueue(curve,selectedQueue='queue1'){
  const target=normalizeQueueToken(selectedQueue);
  const targetQueue=target==='queue2'||target==='2'||target==='очередь2'?'queue2':'queue1';
  const owner=getSkierRouteCurveQueue(curve);
  return owner===targetQueue||owner==='shared';
}


// Match an optimizer boundary record only to a Queue 1 or explicitly shared
// centerline. IDs take precedence; display names are a safe fallback for older
// boundary exports whose IDs were reassigned when Queue 2 was split out.
export function findQueueOneSlopeOptimizationCenterline(record,curves){
  const declaredQueue=normalizeQueueToken(record?.queue);
  if(declaredQueue==='queue2'||declaredQueue==='2'||declaredQueue==='очередь2')return null;

  const eligible=(Array.isArray(curves)?curves:[])
    .filter(curve=>isSkierRouteCurveAllowedForQueue(curve,'queue1'));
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
  }

  const requestedName=normalizeQueueToken(record?.centerlineName??record?.name);
  if(!requestedName)return null;
  const nameMatches=eligible.filter(curve=>
    [curve?.name,curve?.displayName].some(value=>
      normalizeQueueToken(value)===requestedName
    )
  );
  return nameMatches.length===1?nameMatches[0]:null;
}
