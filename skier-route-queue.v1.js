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
