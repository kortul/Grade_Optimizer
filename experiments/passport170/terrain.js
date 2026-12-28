// Display only. Accept just the audited world-baked FBX pair. Never infer transforms
// of a new publication. See scripts/queue2-surfaces.mjs and scene.json at #194.
const digest={
  slopes_stage1:'6ebcc33532a4580d5dc056e370d40525e6ad8c46f4a2cab594c3cb76d30be9cb',
  stage_2:'42c098098dd7646fcda2508ba40e660f2d7ba583554cb39cd4bfb92e90093784'
}
export async function decode(buffer,asset){
  const checksum=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buffer)),
    n=>n.toString(16).padStart(2,'0')).join('')
  const bridge=asset.mayaExport.cadBridge
  const transform=asset.transform
  const group=bridge.workingGroups[0]
  if(checksum!==digest[asset.id]||!bridge.inverseApplied||!asset.mayaExport.geometryBakedToMayaWorld||
     asset.nodeVisibility?.length||transform.rotation.some(Boolean)||transform.scale.some(n=>n!==.01)||
     transform.position.some((n,i)=>n!==(asset.id==='slopes_stage1'&&i===1 ? 0.1 : 0))||
     group.originalScale!==1000||group.originalOffset.join()!=='218704.14299926758,0,-50152.88024902344')
    throw Error('Нужна проверка версии модели')
  // Binary node and array reader adapted from analysis-fbx-lines.v1.js.
  const data = new DataView(buffer);
  const decoder = new TextDecoder();
  const u32 = offset => data.getUint32(offset, true);
  const id = offset => Number(data.getBigInt64(offset, true));
  const wide = u32(23) >= 7500;
  const width = wide ? 8 : 4;
  const size = wide ? id : u32;
  const string = (offset, length) => decoder.decode(new Uint8Array(buffer, offset, length));
  function* nodes(start, limit) {
    for (let pos = start; pos + 3 * width < limit;) {
      const end = size(pos);
      if (!end) break;
      const header = pos + 3 * width;
      const length = data.getUint8(header);
      const props = header + 1 + length;
      const children = props + size(pos + 2 * width);
      if (end < children || end > limit) throw new Error('Invalid FBX node');
      yield { name: string(header + 1, length), props, children, end };
      pos = end;
    }
  }
  async function array(node, type, ArrayType) {
    const p = node.props;
    if (string(p, 1) !== type) throw new Error('Unexpected FBX line array');
    const count = u32(p + 1);
    const bytes = buffer.slice(p + 13, p + 13 + u32(p + 9));
    const raw = u32(p + 5) === 0 ? bytes : await new Response(
      new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'))
    ).arrayBuffer();
    if (raw.byteLength !== count * ArrayType.BYTES_PER_ELEMENT) throw new Error('Invalid FBX array size');
    return new ArrayType(raw);
  }
  const points=[],faces=[]
  for(const section of nodes(27,buffer.byteLength)){
    if(section.name!=='Objects')continue
    for(const node of nodes(section.children,section.end)){
      if(node.name!=='Geometry')continue
      const fields=new Map(Array.from(nodes(node.children,node.end),n=>[n.name,n]))
      if(!fields.has('Vertices'))continue
      const xyz=await array(fields.get('Vertices'),'d',Float64Array)
      const indices=await array(fields.get('PolygonVertexIndex'),'i',Int32Array)
      const base=points.length
      for(let i=0;i<xyz.length;i+=3){
        points.push(group.originalOffset.map((offset,k)=>(xyz[i+k]-offset)*group.originalScale*transform.scale[k]))
      }
      let start=null,last=null
      for(const value of indices){
        const index=base+(value<0?~value:value)
        if(start===null)start=index
        else if(last!==null){
          const a=points[start],b=points[last],c=points[index]
          const u=b.map((v,k)=>v-a[k]),v=c.map((n,k)=>n-a[k])
          const x=u[1]*v[2]-u[2]*v[1],y=u[2]*v[0]-u[0]*v[2],z=u[0]*v[1]-u[1]*v[0]
          const light=Math.abs(.58*x+.7*y-.41*z)/(Math.hypot(x,y,z)||1)
          faces.push([start,last,index,Math.round(128+102*light)])
        }
        last=start===index?null:index
        if(value<0)start=last=null
      }
    }
  }
  return {points,faces}
}
export async function terrain(id){
  const root='../../clients/alpine-resort/'
  const manifest=await (await fetch(root+'scene.json')).json()
  const asset=manifest.assets.find(a=>a.id===id)
  const file='models/'+id+'.fbx'
  if(asset?.file!==file)throw Error('Не найдена модель')
  return decode(await (await fetch(root+file)).arrayBuffer(),asset)
}

// One depth pass on camera changes only. The profile overlay remains pickable
// through the mesh. No display offsets or interpolated pixels feed measurements.
export function relief(ctx,models,project,depth,W,H){
  const image=ctx.createImageData(W,H),buffer=new Float32Array(W*H).fill(-Infinity)
  for(const model of models){
    const vertices=model.points.map(p=>[...project(p),depth(p)])
    for(const [i,j,k,tone] of model.faces){
      const [x,y,z]=vertices[i],[u,v,w]=vertices[j],[a,b,c]=vertices[k]
      const x0=Math.max(0,Math.ceil(Math.min(x,u,a))),x1=Math.min(W-1,Math.floor(Math.max(x,u,a)))
      const y0=Math.max(0,Math.ceil(Math.min(y,v,b))),y1=Math.min(H-1,Math.floor(Math.max(y,v,b)))
      const det=(u-x)*(b-y)-(a-x)*(v-y)
      if(!det||x1<x0||y1<y0)continue
      for(let py=y0;py<=y1;py++)for(let px=x0;px<=x1;px++){
        const s=((px-x)*(b-y)-(py-y)*(a-x))/det
        const t=((py-y)*(u-x)-(px-x)*(v-y))/det
        if(s<0||t<0||s+t>1)continue
        const d=z+s*(w-z)+t*(c-z),p=py*W+px
        if(d<=buffer[p])continue
        buffer[p]=d
        image.data.set([tone,tone+16,tone+24,255],4*p)
      }
    }
  }
  const temp=document.createElement('canvas')
  temp.width=W;temp.height=H
  temp.getContext('2d').putImageData(image,0,0)
  ctx.drawImage(temp,0,0)
}
