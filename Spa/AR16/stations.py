import bpy as b,json,numpy as np
from mathutils import Matrix,Vector
from bpy_extras.object_utils import world_to_camera_view
d=json.load(open('clients/alpine-resort/data/ski-lifts.json'));s=b.context.scene;deps=b.context.evaluated_depsgraph_get();results={}
for o in s.objects:
 if o.type=="CURVE" and not o.name.endswith("Cable"):o.hide_viewport=True
b.context.view_layer.update()
for name in ['Front16','Corner16']:
 c=b.data.objects[name]
 for r in d['routes']:
  for k,t in r['stations'].items():
   m=Matrix(np.array(t['worldMatrixMeters']).reshape(4,4).T.tolist())
   for key in ['front','rear']:
    x,y,z=m@Vector(d['templates']['station']['anchors'][key]['localPositionMeters'])
    for dz in [0,8]:
     pt=Vector((x,-z,y+dz));u,v,depth=world_to_camera_view(s,c,pt)
     if not(0<u<1 and 0<v<1 and depth>0):continue
     hit=s.ray_cast(deps,c.location,(pt-c.location).normalized(),distance=(pt-c.location).length)
     results[' '.join([name,r['name'],k,key,str(dz)])]=hit[4].name if hit[4] else 'open'
print(results);json.dump(results,open('Spa/AR16/stations.json','w'),indent=2)
