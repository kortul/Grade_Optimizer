# Blender 4.3: blender -b SPA-AR14.blend -P build.py
import bpy as b, math as m, json
from mathutils import Vector as V
s=b.context.scene
O=b.data.objects
z=9.68
a=21
d=a*m.tan(m.pi/7)
nodes={'L':(-a,7.5,14.88),'R':(a,7.5,14.18),'S':(0,7.5,10.00),'F':(0,7.5-d,z),'B':(0,7.5+d,z)}
faces=[]
for side,k in [('L',1),('R',-1)]:
 ring=['B']
 for i in range(1,6):
  t=(1+2*i)*m.pi/7
  nodes[side+str(i)]=(k*(a*m.cos(t)/m.cos(m.pi/7)-a),7.5+a*m.sin(t)/m.cos(m.pi/7),z)
  ring.append(side+str(i))
 ring+=['F','S','B']
 for p,q in zip(ring,ring[1:]):faces.append((side,p,q) if k==1 else (side,q,p))
P={k:V(v) for k,v in nodes.items()}
v=[];idx={};tri=[];edges=set();main=set()
def point(p):
 key=tuple(round(x,4) for x in p)
 if key not in idx:idx[key]=len(v);v.append(p)
 return idx[key]
for f in faces:
 A,B,C=[P[t] for t in f]
 assert (B-A).cross(C-A).z>0
 for i in range(3):main.add(tuple(sorted((f[i],f[(i+1)%3]))))
 def g(i,j):return point((A*(6-i-j)+B*i+C*j)/6)
 for i in range(6):
  for j in range(6-i):
   tri.append((g(i,j),g(i+1,j),g(i,j+1)))
   if i+j<5:tri.append((g(i+1,j),g(i+1,j+1),g(i,j+1)))
for f in tri:
 for i in range(3):edges.add(tuple(sorted((f[i],f[(i+1)%3]))))
print('mesh',len(v),len(edges),len(tri))
assert len(v)-len(edges)+len(tri)==1 and len(v)==325
def replace(n,pts,polys):
 o=O[n];data=o.data.copy();data.clear_geometry();data.from_pydata(pts,[],polys);data.update();o.data=data
replace('04 Twin peaks',v,tri)
def ribs(name,segments,r):
 pts=[];polys=[]
 for x,y in segments:
  e=(y-x).normalized();u=e.cross(V((0,0,1))).normalized()*r;w=e.cross(u)
  l=len(pts)
  for p in (x,y):pts.extend([p+u,p+w,p-u,p-w])
  for i in range(4):polys.append((l+i,l+(i+1)%4,l+4+(i+1)%4,l+4+i))
  polys.extend([(l+3,l+2,l+1,l),(l+4,l+5,l+6,l+7)])
 replace(name,pts,polys)
ribs('05 Main ribs',[(P[i],P[j]) for i,j in sorted(main)],.046)
ribs('06 Cells',[(v[i],v[j]) for i,j in sorted(edges) if not any((v[i]-P[x]).cross(P[y]-P[x]).length/(P[y]-P[x]).length<.0001 and (v[j]-P[x]).cross(P[y]-P[x]).length/(P[y]-P[x]).length<.0001 for x,y in main)],.013)
json.dump(dict(units='m',nodes=nodes,faces=faces,vertices=list(map(list,v)),triangles=tri),open('roof.json','w'),indent=1)
O['12 Snow study'].hide_render=True;O['12 Snow study'].hide_viewport=True
for t in O:
 if t.type=='MESH':t.select_set(t.name[:2].isdigit() and not t.name.startswith('12'))
 else:t.select_set(False)
for name,loc in [('15 Front',(0,-210,14)),('15 Corner',(-133,-172,32)),('15 Back',(100,180,48)),('15 Plan',(0,19,250))]:
 cam=b.data.cameras.new(name);c=b.data.objects.new(name,cam);s.collection.objects.link(c);c.location=loc
 c.rotation_euler=(V((0,19,7))-c.location).to_track_quat('-Z','Y').to_euler();cam.lens=60
 if 'Plan' in name:cam.type='ORTHO';cam.ortho_scale=130
 if 'Front' in name:s.camera=c
s.render.resolution_x=1800;s.render.resolution_y=1200
b.ops.wm.save_as_mainfile(filepath=b.path.abspath('//SPA-AR15.blend'),compress=True)
b.ops.export_scene.fbx(filepath=b.path.abspath('//SPA-AR15.fbx'),use_selection=True,axis_forward='-Z',axis_up='Y')
