import {BufferGeometry,Float32BufferAttribute,Mesh,MeshBasicMaterial,DoubleSide} from 'three'

// Walk the authored plan axis in metres, draping each dash on the ride surface.
// No nearest-route search or geometry upload during steady-state riding.
export function makeGuide(points,height){
  const vertices=[],colors=[],indices=[]
  let distance=0,next=0,previous=-1
  for(let i=1;i<points.length;i++){
    const [x,y,z]=points[i-1], [ex,ey,ez]=points[i]
    const dx=ex-x,dz=ez-z,length=Math.hypot(dx,dz)
    if(!Number.isFinite(length)||length<1e-6)continue
    for(;next<distance+length;next+=.5){
      const phase=next%6
      if(phase>3){previous=-1;continue}
      const t=(next-distance)/length,px=x+dx*t,pz=z+dz*t
      const py=height(px,pz,y+(ey-y)*t)
      if(!Number.isFinite(py)){previous=-1;continue}
      const row=vertices.length/3
      for(const width of [-.24,-.16,.16,.24]){
        const off=width*((phase===0||phase===3) ? .67 : 1)
        vertices.push(px-off*dz/length,py+.075,pz+off*dx/length)
        if(Math.abs(width)>.2)colors.push(1,1,1)
        else colors.push(1,.123,.009)
      }
      if(previous>=0&&Math.abs(py+.075-vertices[previous*3+1])<.85){
        for(let j=0;j<3;j++){
          const a=previous+j,b=row+j
          indices.push(a,b,a+1,b,b+1,a+1)
        }
      }
      previous=row
    }
    distance+=length
  }
  const geo=new BufferGeometry()
  geo.setAttribute('position',new Float32BufferAttribute(vertices,3))
  geo.setAttribute('color',new Float32BufferAttribute(colors,3))
  geo.setIndex(indices)
  const mesh=new Mesh(geo,new MeshBasicMaterial({vertexColors:true,side:DoubleSide,toneMapped:false,
    transparent:true,opacity:.81,depthWrite:false,forceSinglePass:true,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1}))
  mesh.name='Skier piste guide'
  return mesh
}
