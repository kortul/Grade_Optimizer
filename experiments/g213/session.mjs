import {inspect} from '../g111/check.mjs';

// Supply controller(render) from #214 as passport. No inferred registry.
export function session(view, passport) {
  let epoch=0, active;
  function clear(){
    ++epoch;
    active=null;
    passport?.clear();
    view.reset();
  }
  async function select(read){
    clear();
    const ticket=epoch;
    try {
      const input=structuredClone(await read());
      if(ticket!==epoch) return;
      const {bytes,selection,fill,distance}=input;
      const proof=await inspect(bytes,selection,fill,distance);
      if(ticket!==epoch) return;
      const mesh=JSON.parse(new TextDecoder().decode(bytes));
      proof.simulation=[input,selection,fill,mesh].some(x=>x.simulation===true);
      // Neither registration nor exclusive ownership is proven here.
      delete proof.value;
      delete proof.unit;
      view.show(mesh,proof);
      active=proof;
      if(input.simulation===true && input.passport && passport)
        await passport.select(input);
      return ticket===epoch ? structuredClone(proof) : undefined;
    } catch(error) {
      if(ticket===epoch){clear(); view.error(error);}
    }
  }
  function onStation({runId,geometryRevision,s}){
    if(active && active.runId===runId && active.geometryRevision===geometryRevision &&
       Number.isFinite(s) && s>=0) view.station?.(s);
  }
  return {clear,select,onStation};
}
