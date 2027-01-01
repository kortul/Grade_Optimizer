// Seamless multi-scale field, generated once and sampled on a high sky layer.
export function cirrusTexture(T){
  const n=512, field=new Float32Array(n*n)
  let seed=412
  for(let size=4;size<=256;size*=2){
    const grid=Float32Array.from({length:size*size},()=>{
      seed=(Math.imul(seed,1664525)+1013904223)>>>0
      return seed/4294967296-.5
    })
    const get=(x,y)=>grid[(y%size)*size+(x%size)]
    const weight=.52*(4/size)**.67
    for(let y=0;y<n;y++){
      const v=y*size/n,row=Math.floor(v),t=v-row,b=t*t*(3-2*t)
      for(let x=0;x<n;x++){
        const u=x*size/n,col=Math.floor(u),s=u-col,a=s*s*(3-2*s)
        field[y*n+x]+=weight*((1-b)*((1-a)*get(col,row)+a*get(col+1,row))+b*((1-a)*get(col,row+1)+a*get(col+1,row+1)))
      }
    }
  }
  const bytes=Uint8Array.from(field,v=>Math.min(255,Math.max(0,128+v*315)))
  const map=new T.DataTexture(bytes,n,n,T.RedFormat)
  map.wrapS=map.wrapT=T.RepeatWrapping
  map.minFilter=T.LinearMipmapLinearFilter
  map.magFilter=T.LinearFilter
  map.generateMipmaps=true
  map.needsUpdate=true
  return map
}
