import {inspect} from '../g111/check.mjs';
import {localMismatch} from '../../analysis-selection.v1.js';

const id = x => typeof x==='string' && x.trim().length>0;
const positive = x => Number.isFinite(x) && x>0;
const point = (p,n) => Array.isArray(p) && p.length===n && p.every(Number.isFinite);
function check(ok,field) {
  if(!ok) throw new Error(field);
}

// Only the simulation dialect is enabled pending joint review.
export async function review(input) {
  const {bytes,selection:a,fill,distance,expected:e,passport:p}=structuredClone(input);
  const proof=await inspect(bytes,a,fill,distance);
  check(a.simulation===true && fill.simulation===true &&
    JSON.parse(new TextDecoder().decode(bytes)).simulation===true,'simulation');
  if(!p) return {state:'missing'};
  check(p.schema==='g-passport/0.1' && p.simulation===true && p.fixture===false &&
    p.draft===false && !('value' in p),'schema');
  const mismatch=localMismatch(a,p,a.assetSha256);
  if(mismatch || p.runId!==proof.runId || !id(e.revision) || p.revision!==e.revision)
    return {state:'stale'};
  check(JSON.stringify(p.units)==='["m","m²","m³","°","%"]' && p.domainM2===a.domainM2,'units/domain');
  check(p.terrain===a.stageId && id(p.difficulty) && positive(p.plan) && positive(p.area) &&
    positive(p.surface) && p.surface>=p.plan && Number.isFinite(p.drop) && p.drop>=0 &&
    Array.isArray(p.warnings) && p.warnings.every(id),'summary');
  check(Array.isArray(p.stations) && p.stations.length>=2 &&
    p.stations.length===e.widths.length && p.stations[0].s===0 &&
    p.stations.at(-1).s===p.plan,'profile');
  for(const [i,n] of p.stations.entries()) {
    check(Number.isFinite(n.s) && (!i || n.s>p.stations[i-1].s) &&
      n.s===e.widths[i][0] && positive(n.width) && n.width===e.widths[i][1],'width');
    check([n.axis,n.left,n.right].every(x=>point(x,3)) && Number.isFinite(n.degrees) &&
      Number.isFinite(n.percent) && Array.isArray(n.section) && n.section.length>=2 &&
      n.section.every((x,j)=>point(x,2) && (!j || x[0]>n.section[j-1][0])),'station');
  }
  check(Array.isArray(p.exclusions) && p.exclusions.length===e.exclusions.length,'exclusions');
  const excluded=new Set();
  for(const [i,{id:key,from,to}] of p.exclusions.entries()) {
    const ref=e.exclusions[i];
    check(id(key) && !excluded.has(key) && key===ref.id && from===ref.from && to===ref.to &&
      Number.isFinite(from) && Number.isFinite(to) && from>=0 && to<=p.plan && from<to &&
      (!i || from>=p.exclusions[i-1].to),'exclusions');
    excluded.add(key);
  }
  const owners=new Map(e.owners);
  check(owners.size===e.owners.length && owners.size && Array.isArray(p.parts),'owners');
  // A mound owner is not necessarily a route. Do not silently reassign it.
  const sharedIds=new Set();
  check(Array.isArray(fill.sharedParts),'shared inventory');
  for(const part of fill.sharedParts) {
    check(!sharedIds.has(part.id) && id(part.owner) && owners.get(part.id)===part.owner,'shared owner');
    sharedIds.add(part.id);
  }
  const owned=[];
  for(const part of p.parts) {
    check(id(part.id) && id(part.owner) && owners.get(part.id)===part.owner &&
      owners.delete(part.id) && !excluded.has(part.id),'ownership');
    check(part.fill==null || (Number.isFinite(part.fill) && part.fill>=0),'volume');
    if(part.owner===p.runId) owned.push(part);
    else check(sharedIds.has(part.id),'missing shared part');
  }
  check(!owners.size,'parts');
  const state=proof.coverage!==1?'partial':
    proof.value==null || !owned.length || owned.some(x=>x.fill==null)?'missing':'full';
  const {parts,...data}=p;
  return {state,data,coverage:proof.coverage,warnings:[...proof.warnings,...p.warnings],
    shared:parts.filter(x=>x.owner!==p.runId).map(({id,owner})=>({id,owner})),
    volumes:state==='full'?owned:[]};
}

export function controller(render) {
  let version=0;
  function clear(){version++; render({state:'empty'});}
  async function select(input) {
    const current=++version;
    render({state:'loading'});
    let result;
    try { result=await review(input); }
    catch { result={state:'invalid'}; }
    if(current===version) render(result);
  }
  return {clear,select};
}
