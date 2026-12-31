// The Parking layer contains the full GP26 CAD set. Use its world XZ points
// even when the overlay is hidden. Clearance covers the largest billboard
// half-width (5.05 m) plus the 0.25 m half-width of the line.
const pad=5.4, cell=24
export function parkingMask(data){
  const grid=new Map()
  for(const curve of data?.curves??[]){
    const points=curve.points
    if(!Array.isArray(points)||points.length<2||!points.every(p=>Number.isFinite(p?.[0])&&Number.isFinite(p?.[2])))continue
    let l=Infinity,r=-Infinity,b=Infinity,t=-Infinity
    for(const [x,,z] of points){
      l=Math.min(l,x);r=Math.max(r,x);b=Math.min(b,z);t=Math.max(t,z)
    }
    const record={points,closed:curve.closed===true,l:l-pad,r:r+pad,b:b-pad,t:t+pad}
    for(let i=Math.floor(record.l/cell);i<=Math.floor(record.r/cell);i++)
      for(let j=Math.floor(record.b/cell);j<=Math.floor(record.t/cell);j++){
        const key=i+':'+j
        if(!grid.has(key))grid.set(key,[])
        grid.get(key).push(record)
      }
  }
  return (x,z)=>{
    const entries=grid.get(Math.floor(x/cell)+':'+Math.floor(z/cell))
    if(!entries)return false
    for(const {points:p,closed,l,r,b,t} of entries){
      if(x<l||x>r||z<b||z>t)continue
      let inside=false
      for(let i=closed?0:1,j=closed?p.length-1:0;i<p.length;j=i++){
        const a=p[j][0],c=p[j][2],dx=p[i][0]-a,dz=p[i][2]-c
        const u=Math.max(0,Math.min(1,((x-a)*dx+(z-c)*dz)/(dx*dx+dz*dz||1)))
        if((x-a-u*dx)**2+(z-c-u*dz)**2<=pad*pad)return true
        if(closed&&(c>z)!==(p[i][2]>z)&&x<a+dx*(z-c)/dz)inside=!inside
      }
      if(inside)return true
    }
    return false
  }
}
