import {buildPisteIndex} from './piste-index.v75.mjs';
// Decode lossless coordinate deltas outside the renderer. Transfer buffers, never a million JS objects.
export async function unpack(bytes){
  const raw=await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const view=new DataView(raw);
  const size=view.getUint32(0,true);
  const header=JSON.parse(new TextDecoder().decode(new Uint8Array(raw,4,size)));
  let offset=4+size;
  const coords=new Float64Array((raw.byteLength-offset)/4);
  let out=0;
  for(const curve of header.payload.curves){
    const count=curve.points;
    for(let axis=0;axis<3;axis++){
      let sum=0;
      for(let i=0;i<count;i++){
        sum+=view.getInt32(offset,true);offset+=4;
        coords[out+3*i+axis]=sum/100000;
      }
    }
    out+=count*3;
  }
  if(offset!==raw.byteLength)throw new Error('Unexpected packed data length');
  return {...header,coords,index:buildPisteIndex(header.payload.curves,coords)};
}
if(typeof self!=='undefined' && typeof document==='undefined'){
  self.onmessage=async event=>{
    try{
      const result=await unpack(event.data);
      self.postMessage(result,[result.coords.buffer]);
    }catch(error){self.postMessage({error:String(error)});}
  };
}
