import {frame,index} from './core.mjs'
const model='clients/alpine-resort/models/'
const catalog=[
 ['assets/real-terrain.fbx','adea28dfe09dd7c762d57578b3b20f19d2cbb778acd47b5a1dccb3b56cdb57a1','Естественный рельеф','исходный'],
 [model+'slopes_stage1.fbx','6ebcc33532a4580d5dc056e370d40525e6ad8c46f4a2cab594c3cb76d30be9cb','Очередь 1 · склоны','stage_1'],
 [model+'stage_2.fbx','42c098098dd7646fcda2508ba40e660f2d7ba583554cb39cd4bfb92e90093784','Очередь 2 · склоны','stage_2'],
 [model+'analysis_aa.glb','2097c3ab56fa0f2fe482c05d7b0458b96154bab3a5c88e156609c34419969fb3','H · вариант 1','AA'],
 [model+'analysis_ab.glb','1f5254169ac7dcb1342012841c7ee7f2f66dd314f898bafb0bdd1d68fd6ae799','H · вариант 2','AB']
]
const decode=b=>new TextDecoder().decode(b)
export function physical(p,m,parent=[0,0,0]){
  if(m.linearUnit!=='cm'||m.metersPerUnit!==.01)throw Error('Единицы не подтверждены')
  const g=m.cadBridge?.inverseApplied?m.cadBridge.workingGroups[0]:null
  return p.map((x,i)=>((g?(x-g.originalOffset[i])*g.originalScale:x)+parent[i])*.01)
}
// Only the pinned FBX 7700 baked, identity-node exports are accepted.
async function fbx(buffer,m){
  const view=new DataView(buffer),arrays=[],u=i=>view.getUint32(i,true)
  function visit(i){
    const end=u(i)
    if(!end)return 0
    let j=i+25+view.getUint8(i+24)
    const name=decode(new Uint8Array(buffer,i+25,j-i-25))
    if(name==='Vertices'||name==='PolygonVertexIndex'){
      const bytes=buffer.slice(j+13,j+13+u(j+9))
      const Type=name==='Vertices'?Float64Array:Int32Array
      arrays.push((async()=>{
        const data=u(j+5)?await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer():bytes
        return new Type(data)
      })())
    }
    j+=u(i+16)
    while(j&&j<end)j=visit(j)
    return end
  }
  for(let i=27;i;)i=visit(i)
  const raw=await Promise.all(arrays),out=[]
  let polygons=0,skipped=0
  for(let k=0;k<raw.length;k+=2){
    const v=raw[k],pts=[]
    for(let i=0;i<v.length;i+=3)pts.push(physical([v[i],v[i+1],v[i+2]],m))
    let face=[]
    for(const n of raw[k+1]){
      face.push(pts[n<0?~n:n])
      if(n>=0)continue
      if(face.length===3)out.push(...face[0],...face[1],...face[2])
      else{
        polygons++
        const triangles=ears(face)
        if(triangles)out.push(...triangles)
        else skipped++
      }
      face=[]
    }
  }
  return {v:Float64Array.from(out),polygons,skipped}
}
// Ear clipping in plan for simple terrain polygons. Discard entire failed faces.
function ears(p){
  const cross=(a,b,c)=>(b[0]-a[0])*(c[2]-a[2])-(b[2]-a[2])*(c[0]-a[0])
  if(p.reduce((sum,a,i)=>sum+cross(p[0],a,p[(i+1)%p.length]),0)<0)p.reverse()
  const out=[]
  while(p.length>=3){
    const n=p.length
    let i=0
    for(;i<n;i++){
      const a=p[(i+n-1)%n],b=p[i],c=p[(i+1)%n]
      if(cross(a,b,c)<=1e-10)continue
      if(p.some(q=>q!==a&&q!==b&&q!==c&&cross(a,b,q)>=0&&cross(b,c,q)>=0&&cross(c,a,q)>=0))continue
      out.push(...a,...b,...c);p.splice(i,1);break
    }
    if(i===n)return null
  }
  return out
}
function glb(buffer,m){
  const size=new DataView(buffer).getUint32(12,true),doc=JSON.parse(decode(new Uint8Array(buffer,20,size)))
  function data(i){
    const a=doc.accessors[i],v=doc.bufferViews[a.bufferView]
    const Type={5126:Float32Array,5125:Uint32Array,5123:Uint16Array}[a.componentType]
    return new Type(buffer,28+size+(v.byteOffset||0)+(a.byteOffset||0),a.count*(a.type==='VEC3'?3:1))
  }
  const out=[],centres={}
  for(const node of doc.nodes.slice(1)){
    const pts=[],keep=/Summit|Horizontal_Terraces|Level_Benches/.test(node.name)
    for(const prim of doc.meshes[node.mesh].primitives){
      const v=data(prim.attributes.POSITION),base=pts.length
      for(let i=0;i<v.length;i+=3)pts.push(physical([v[i],v[i+1],v[i+2]],m,node.translation))
      if(keep&&prim.mode===4)for(const i of data(prim.indices))out.push(...pts[base+i])
    }
    centres[node.name]=[0,2].map(k=>pts.reduce((s,p)=>s+p[k],0)/pts.length)
  }
  return {v:Float64Array.from(out),centres}
}
export async function load(id,read=async path=>(await fetch('../../'+path)).arrayBuffer()){
  const [file,revision,label,design]=catalog[id],start=performance.now()
  async function checked(path,hash){
    const bytes=await read(path)
    const sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('')
    if(sha!==hash)throw Error('Другая редакция данных. Требуется проверка источника.')
    return bytes
  }
  const publication=id?'dc28d51566261f4f402646823d4189e7aa8f9043b9a400e94f76c47b996b8fd3':'15faae433937f90ff1022d01ab0c1bcbf0d00283047a2485424013872a6ad42b'
  const [bytes,json]=await Promise.all([checked(file,revision),checked(id?'clients/alpine-resort/scene.json':'assets/real-terrain.json',publication)])
  const doc=JSON.parse(decode(json)),asset=id?doc.assets.find(a=>'clients/alpine-resort/'+a.file===file):doc
  const meta={id:asset.id||asset.assetId,label,revision,publication,frame,unit:'m',design,file}
  const {v,...stats}=await (id>=3?glb:fbx)(bytes,asset.mayaExport)
  const ready=performance.now(),surface=index(meta,v)
  return {...surface,...stats,loadMs:ready-start,indexMs:performance.now()-ready}
}
