import bpy as b,os,json,numpy as np
from mathutils import Vector
from bpy_extras.object_utils import world_to_camera_view
O=b.data.objects;s=b.context.scene
d={};D=os.path.abspath('Spa/AR16')+'/'
def xy(name):
 o=O[name];return np.array([(o.matrix_world@v.co)[:2] for v in o.data.vertices])
p=xy('01 Ivory fascia')[495:594]
cur={r['id']:np.array(r['points'])[:,[0,2]]*[1,-1] for r in json.load(open('clients/alpine-resort/data/parking-curves.json'))['curves']}
def dist(p,q):
 v=q[1:]-q[:-1];a=p[:,None,:]-q[None,:-1,:];t=np.clip((a*v).sum(2)/np.maximum((v*v).sum(1),1e-10),0,1);return float(np.linalg.norm(a-t[:,:,None]*v,axis=2).min())
for code in ['38_21_0','38_28_0']:
 q=cur['GP26_'+code];d[code]=min(dist(p,q),dist(q,np.vstack((p,p[0]))))
for name in ['Front16','Corner16']:
 c=O[name];o=O['04 Twin peaks'];v=[o.matrix_world@i.co for i in o.data.vertices if i.co.z>14.1];d[name]=dict(position=list(c.location),euler=list(c.rotation_euler),lens=c.data.lens,sensor=c.data.sensor_width,shift=c.data.shift_y,grid=[1536,768],peaks=[[round(u.x*1536,1),round((1-u.y)*768,1)] for u in [world_to_camera_view(s,c,p) for p in v]])
print('QA',d);json.dump(d,open(D+'check.json','w'),indent=2)
b.ops.wm.read_factory_settings(use_empty=True)
O=b.data.objects
b.ops.import_scene.fbx(filepath=D+'SPA-AR16.fbx')
o=O['04 Twin peaks'];print('FBX',len(o.data.polygons),[(o.matrix_world@i.co)[:] for i in o.data.vertices if (o.matrix_world@i.co).z>14.1])
