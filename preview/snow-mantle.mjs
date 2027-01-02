import {DataTexture,RepeatWrapping,LinearFilter,LinearMipmapLinearFilter} from 'three'

// Periodic deposition field. R = height, GB = slopes, A = broken crust.
// One tile shared across all snow materials, anchored to resort coordinates.
let cachedTile
function bake(size){
  const count=size*size, h=new Float32Array(count),bytes=new Uint8Array(count*4)
  const smooth=t=>t*t*(3-2*t)
  function noise(x,z,w,d){
    const i=Math.floor(x),j=Math.floor(z),a=smooth(x-i),b=smooth(z-j)
    function sample(u,v){
      let n=Math.imul((u&(w-1))+((v&(d-1))<<10)+w*711,1577334677)
      n=Math.imul(n^(n>>>13),1398269)
      return ((n^(n>>>16))&65535)/65535
    }
    return (1-b)*((1-a)*sample(i,j)+a*sample(i+1,j))+b*((1-a)*sample(i,j+1)+a*sample(i+1,j+1))
  }
  for(let j=0;j<size;j++)for(let i=0;i<size;i++){
    const u=i/size,v=j/size,k=j*size+i
    const bank=noise(u*8,v*8,8,8),chop=noise(u*64,v*64,64,64)
    const warp=(bank-.5)*.064+(chop-.5)*.004
    const crest=noise(u*16,(v+warp)*64,16,64)
    const flake=noise(u*128,v*128,128,128)
    const rim=Math.max(0,1-Math.abs(crest-.43)*4)
    h[k]=.4*bank+.23*crest+.19*rim*rim+.12*chop+.06*flake
    bytes[4*k+3]=255*(.55*chop+.45*flake)
  }
  for(let k=0;k<count;k++){
    const x=k%size
    bytes[4*k]=255*h[k]
    bytes[4*k+1]=128+127*Math.tanh(5*(h[x?k-1:k+size-1]-h[x===size-1?k-size+1:k+1]))
    bytes[4*k+2]=128+127*Math.tanh(5*(h[(k+count-size)%count]-h[(k+size)%count]))
  }
  return bytes
}
export function deposition(size=512){
  const bytes=size===512?(cachedTile??=bake(size)):bake(size)
  const map=new DataTexture(bytes,size,size)
  map.wrapS=map.wrapT=RepeatWrapping
  map.magFilter=LinearFilter
  map.minFilter=LinearMipmapLinearFilter
  map.generateMipmaps=true
  map.needsUpdate=true
  return map
}
