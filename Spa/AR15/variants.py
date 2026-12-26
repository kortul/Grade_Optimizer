# blender -b SPA-AR15.blend -P variants.py -- C  (or D)
import bpy as b, os,sys,math as m,json
from mathutils import Vector as V
s=b.context.scene;O=b.data.objects
kind=sys.argv[-1];assert kind in ['C','D']
src=open('build.py').read()
os.makedirs(kind,exist_ok=True);os.chdir(kind)
z=9.68;a=21
exec(src[src.index("d=a*"):src.index('P={')].replace('a*m.tan(m.pi/7)','17'))
if kind=='D':
 nodes["B"]=(0,nodes["L1"][1],z);nodes["F"]=(0,nodes["L5"][1],z)
 nodes.update(U=(0,19.5,9.90),T=(0,-4.5,9.90))
 faces=[f for f in faces if not set(f)&{'B','F'}]
 for side in ['L','R']:
  faces.extend([(side,side+'1','U'),(side,'U','S'),(side,'S','T'),(side,'T',side+'5')])
 faces.extend([('U','R1','B'),('U','B','L1'),('T','L5','F'),('T','F','R5')])
 def orient(f):
  x,y,t=[V(nodes[i]) for i in f]
  return f if (y-x).cross(t-x).z>0 else f[::-1]
 faces=list(map(orient,faces))
loop=['B','L1','L2','L3','L4','L5','F','R5','R4','R3','R2','R1']
for name in ['01 Ivory fascia','03 Soffit']:
 obj=O[name];data=obj.data;n=len(data.vertices)-24
 for j in ([99,210] if name.startswith("03") else [396,408]):
  for i,key in enumerate(loop):
   if key in nodes:data.vertices[j+i].co.xy=nodes[key][:2]
 if kind=='D':
  verts=[v.co.copy() for v in data.vertices]; polys=[list(p.vertices) for p in data.polygons]
  for j in ([99,210] if name.startswith('03') else [396,408]):
   for idx in (0,6):
    x,y,t=j+(idx-1)%12,j+idx,j+(idx+1)%12
    polys.remove(next(f for f in polys if set(f)=={x,y,t}))
    other=next(f for f in polys if x in f and t in f and len(f)==3)
    polys.remove(other)
    polys.extend([[y if q==a else q for q in other] for a in [x,t]])
  data.clear_geometry();data.from_pydata(verts,[],polys)
 data.update()
 assert not data.validate()
 assert min(p.area for p in data.polygons)>0.000001
b.data.objects.remove(O['12 Snow study'],do_unlink=True)
exec(src[src.index('P={'):src.index("O['12 Snow")].replace(' and len(v)==325',''))
from collections import Counter
cnt=Counter(tuple(sorted((f[i],f[(i+1)%3]))) for f in tri for i in range(3))
assert max(cnt.values())==2
area=sum((v[j]-v[i]).cross(v[k]-v[i]).z/2 for i,j,k in tri)
ring=[P[x] for x in loop if x in P]
assert abs(sum(p.cross(q).z for p,q in zip(ring,ring[1:]+ring[:1]))/2-area)<.01
for name in ['01 Ivory fascia','03 Soffit']:
 data=O[name].data
 for p,q in zip(ring,ring[1:]+ring[:1]):
  assert any(all(any((data.vertices[k].co.xy-r.xy).length<.001 for k in e.vertices) for r in [p,q]) for e in data.edges)
print('TEST',kind,area,len(faces),len(tri),len(ring))
for o in O:o.select_set(o.type=='MESH' and o.name[:2].isdigit())
b.ops.wm.save_as_mainfile(filepath=os.path.abspath('SPA-AR15'+kind+'.blend'),compress=True)
b.ops.export_scene.fbx(filepath=os.path.abspath('SPA-AR15'+kind+'.fbx'),use_selection=True,axis_forward='-Z',axis_up='Y')
# Render control projections separately with views.py
