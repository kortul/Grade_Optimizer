// Axes contain world x,y,z and downhill plan station. No display offsets in source.
export function point(axis,s){
 let lo=0,hi=axis.length/4-1
 while(hi-lo>1){let i=(lo+hi)>>1;if(axis[i*4+3]<s)lo=i;else hi=i}
 const a=lo*4,b=hi*4,t=Math.min(1,Math.max(0,(s-axis[a+3])/(axis[b+3]-axis[a+3]||1)))
 return [0,1,2].map(j=>axis[a+j]+t*(axis[b+j]-axis[a+j]))
}
export function sceneAdapter(T,scene,camera,controls,canvas){
 const group=new T.Group()
 group.name='Светлое · выбор'
 let saved
 const pose=()=>[camera.position.clone(),controls.target.clone()]
 function apply([position,target]){camera.position.copy(position);controls.target.copy(target);controls.update();camera.updateMatrixWorld()}
 function clear(){group.removeFromParent();for(const obj of group.children){obj.geometry.dispose();obj.material.dispose()}group.clear()}
 function line(points,color){
 const obj=new T.Line(new T.BufferGeometry().setFromPoints(points.map(p=>new T.Vector3(...p))),new T.LineBasicMaterial({color,depthTest:false,depthWrite:false,transparent:true}))
 obj.renderOrder=1300+group.children.length;group.add(obj)
 }
 function show(axis,station,interval,edges,focus){
 clear();saved??=pose()
 const path=(a,b)=>{
 const points=[point(axis,a)]
 for(let i=0;i<axis.length;i+=4)if(axis[i+3]>a&&axis[i+3]<b)points.push([axis[i],axis[i+1],axis[i+2]])
 return [...points,point(axis,b)]}
 const route=path(0,axis.at(-1));line(route,0x33efff)
 if(interval)line(path(interval.a,interval.b),0xff7442)
 if(edges)line(edges,0xffdf55)
 const p=point(axis,station)
 const marker=new T.Mesh(new T.SphereGeometry(1.7,12,8),new T.MeshBasicMaterial({color:0xffdf55,depthTest:false,transparent:true,depthWrite:false}))
 marker.position.fromArray(p);marker.renderOrder=1310;group.add(marker);scene.add(group)
 if(focus){
 const box=new T.Box3().setFromPoints((interval?path(interval.a,interval.b):focus==='station'?[p]:route).map(x=>new T.Vector3(...x)))
 const target=box.getCenter(new T.Vector3()),dist=Math.max(95,box.getSize(new T.Vector3()).length*1.35/Math.min(1,camera.aspect))
 apply([target.clone().add(camera.position.clone().sub(controls.target).normalize().multiplyScalar(dist)),target])
 }
 }
 return {show,clear,pose,apply,restore(){clear();if(saved)apply(saved);saved=null},forget(){clear();saved=null},capture:()=>canvas.toDataURL('image/jpeg',.9)}
}
