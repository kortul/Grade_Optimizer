"""Blender 4.3.2, run on AR05-Winter.blend from project root, GO_ASSETS=clients/alpine-resort."""
import bpy as b,json,os,numpy as np,math
from mathutils import Vector,Matrix
from mathutils.bvhtree import BVHTree
from bpy_extras.object_utils import world_to_camera_view
S=b.context.scene
A=os.getenv('GO_ASSETS','clients/alpine-resort')
def path(folder,file):return os.path.abspath(os.path.join(A,folder,file) if A!='.' else file)
d=json.load(open(path('data','ski-lifts.json')))
c=json.load(open(os.environ.get('OLD',path('data','parking-curves.json'))))['curves']
def coll(n):
 x=b.data.collections.new(n);S.collection.children.link(x);return x
def obj(n,m,C,index=0):
 o=b.data.objects.new(n,m);C.objects.link(o);o.pass_index=index;return o
def mat(n,rgb):
 m=b.data.materials.new(n);m.diffuse_color=(*rgb,1);return m
steel=mat('Support steel',(.18,.22,.26));red=mat('Station roof',(.55,.055,.024));black=mat('Seat',(.035,.045,.055));white=mat('Marking',(.94,.93,.87))
stone=mat('Footway',(.46,.43,.38));green=mat('Island',(.13,.25,.16));asphalt=mat('Pavement',(.089,.107,.13))
def line(n,paths,r,m,C,k):
 cu=b.data.curves.new(n,'CURVE');cu.dimensions='3D';cu.bevel_depth=r;cu.bevel_resolution=0;cu.materials.append(m)
 for pts in paths:
  sp=cu.splines.new('POLY');sp.points.add(len(pts)-1)
  for v,p in zip(sp.points,pts):v.co=(*p,1)
 return obj(n,cu,C,k)
for n in ('Asphalt','Frame','White','Wood','Light'):
 o=S.objects[n];o.hide_render=True;o.hide_viewport=True
for o in S.objects:
 if o.name.startswith('spa__'):o.hide_viewport=True
for n,k in [('Deck',6),('Cushions',7),('Frame.001',8)]:S.objects[n].pass_index=k
def tree(o):return BVHTree.FromPolygons([o.matrix_world@v.co for v in o.data.vertices],[p.vertices[:] for p in o.data.polygons])
terrain=tree(next(o for o in S.objects if o.name.startswith('real_terrain')))
def ground(x,y):
 p=terrain.ray_cast((x,y,600),(0,0,-1))[0]
 if p is None:raise ValueError((x,y))
 return p.z
rot=Matrix.Rotation(math.pi/2,4,'X')
def M(a):return Matrix(np.array(a).reshape(4,4).T.tolist())
assets={}
for nm in ['station','chair','support']:
 old=set(b.data.objects);b.ops.import_scene.fbx(filepath=path('models','lift_'+nm+'.fbx'),use_image_search=False)
 imported=set(b.data.objects)-old;assets[nm]=[]
 for o in sorted(imported,key=lambda o:o.name):
  if o.type!='MESH':continue
  me=o.data;me.materials.clear();me.materials.append(red if 'RedPaint' in o.name else black if nm=='chair' or o.name.startswith(('Glass','Black')) else steel)
  assert all(abs(o.matrix_basis[i][j]-float(i==j))<.001 for i in range(4) for j in range(4))
  assets[nm].append((o.name,me))
 for o in imported:b.data.objects.remove(o,do_unlink=True)
def place(n,kind,m,C,k,house=None):
 objs=[]
 for part,me in assets[kind]:
  o=obj(n+'_'+part,me,C,k);o.matrix_world=rot@(house if part.startswith('House') and house is not None else m)@Matrix.Diagonal((.01,.01,.01,1));objs.append(o)
 return objs
def anchor(k,key):return Vector(d['templates'][k]['anchors'][key]['localPositionMeters'])
attach=anchor('chair','attach')
f=anchor('chair','front')-anchor('chair','rear')
report={};checks=[]
for i,r in enumerate(d['routes']):
 name=r['name'];C=coll('R2 '+name);k=10+5*i
 P=np.array(r['cable']['pointsMeters']);D=np.r_[0,np.cumsum(np.linalg.norm(np.diff(P,axis=0),axis=1))]
 line(name+' Cable',[[rot@Vector(p) for p in P]],.061,steel,C,k)
 info=report[name]={}
 for j,(side,t) in enumerate(r['stations'].items()):
  m=M(t['worldMatrixMeters']);house=M(t['houseWorldMatrixMeters']) if t['houseMirrored'] else None
  group=place(name+'_'+side,'station',m,C,k+j+1,house)
  p=rot@(m@anchor('station','front'));dist=float(np.min(np.linalg.norm(P-np.array(rot.inverted()@p),axis=1)))
  info[side]=dict(front=list(p),mirrored=t['houseMirrored'],nearestCable3d=dist)
  checks.append((group,info[side]))
 for kind,items in r['supports'].items():
  info[kind]=len(items)
  for j,t in enumerate(items):place(name+'_'+kind+str(j),'support',M(t['worldMatrixMeters']),C,k+3)
 for branch in r['cable']['branchRanges']:
  count=r['chairBranchCountsAtExport'][branch['id']];info[branch['id']]=count
  for j,a in enumerate(np.linspace(branch['startDistanceMeters']+15,branch['endDistanceMeters']-15,count)):
   u=np.searchsorted(D,a);p=Vector(P[u-1]);v=Vector(P[u])-p;p+=v*((a-D[u-1])/(D[u]-D[u-1]))
   yaw=math.atan2(v.x,v.z)-math.atan2(f.x,f.z)+(math.pi if r['chairDistributionAtExport']['invert_front'] else 0)
   m=Matrix.Translation(p)@Matrix.Rotation(yaw,4,'Y')@Matrix.Translation(-attach)
   place(name+'_'+branch['id']+str(j),'chair',m,C,k+4)
b.context.view_layer.update()
for group,info in checks:
 pts=[o.matrix_world@Vector(v) for o in group for v in o.bound_box]
 info['bounds']=[np.min(pts,axis=0).tolist(),np.max(pts,axis=0).tolist()]
 for n in ('CAM-03','CAM-05'):
  q=[world_to_camera_view(S,S.objects[n],p) for p in pts]
  info[n]=bool(max(p.z for p in q)>0 and all(min(p[i] for p in q)<1 and max(p[i] for p in q)>0 for i in (0,1)))
 print('CHECK',info)
# Two side openings measured in horizontal section through the original station.
U=np.array([[.74,.673],[-.673,.74]])
def pt(u,v,z):return Vector([*([240,758]+np.array([u,v])@np.linalg.inv(U)),z])
a=pt((51.56+62.86)/2,205.82,27.6);z=pt((56.19+67.49)/2,265.54,27.6)
axis=(z-a).normalized();side=Vector((axis.y,-axis.x,0));sc=tree(next(o for o in S.objects if o.name.startswith('skicenter')))
for dx in range(-4,5):
 for dz in (-1,0,1):
  assert sc.ray_cast(a-axis*4+side*dx+Vector((0,0,dz)),axis,(z-a).length+8)[0] is None,(dx,dz)
C=coll('R2 Gondola - measured segment ONLY');C.hide_render=True
line('Lake to slope | guide',[[a-axis*4,z+axis*4]],.14,red,C,30)
for p,n in [(a,'IN Lake'),(z,'OUT Slope')]:
 o=obj(n,None,C);o.location=p;o.empty_display_type='ARROWS';o.empty_display_size=3;o.show_name=True
report['portals']=dict(lake=list(a),slope=list(z),rays=27,externalAlignment='unknown')
C=coll('R2 Urban');meta=json.load(open('Spa/UrbanPlan/curves.json'))
def points(j):return np.array(c[j]['points'])[:,[0,2]]*[1,-1]
def lift(p,h):return (*p,ground(*p)+h)
def densify(x):
 return [p for a,v in zip(x,x[1:]) for p in np.linspace(a,v,max(1,math.ceil(np.linalg.norm(v-a)/2)),endpoint=False)]+[x[-1]]
def surface(n,verts,faces,m,k):
 me=b.data.meshes.new(n);me.from_pydata(verts,[],faces);me.update();me.materials.append(m);return obj(n,me,C,k)
for cls,name,r,m,k in [(1,'Parking',.055,white,31),(2,'Sidewalk edges',.09,stone,32),(3,'Road edges',.10,stone,33),(4,'Context bays',.045,white,34),(6,'Green edges',.07,green,36)]:
 ids=[j for j,uid,tag,*_ in meta if int(tag[:2])==cls]
 paths=[[lift(p,.145) for p in densify(points(j))] for j in ids]
 o=line(name,paths,r,m,C,k);o['source_indices']=ids;report[name]=len(ids)
 verts=[];faces=[];used=[]
 for j in ids:
  x=points(j)
  if np.linalg.norm(x[0]-x[-1])>.05 or cls==3:continue
  pts=[Vector((*p,0)) for p in x[:-1]]
  if len(pts)<3:continue
  for f in __import__('mathutils').geometry.tessellate_polygon([pts]):
   t=[pts[i] for i in f]
   if (t[1]-t[0]).cross(t[2]-t[0]).z<0:t.reverse()
   faces.append(tuple(range(len(verts),len(verts)+3)));verts.extend(lift(v.xy,.085) for v in t)
  used.append(j)
 if faces:surface(name+' closed',verts,faces,asphalt if cls in (1,4) else m,k)['source_indices']=used
# Intersection of longitudinal extents of the surveyed carriageway borders.
def border(j,sl):
 a=(points(j)[sl]-[240,758])@U;return a[a[:,0].argsort()]
lo=border(1559,slice(67,71));hi=border(1568,slice(32,36))
us=np.unique(np.r_[np.linspace(lo[0,0],hi[-1,0],380),lo[1:-1,0],hi[1:-1,0]])
V=[];F=[]
for i,u in enumerate(us):
 for v in np.linspace(*[np.interp(u,p[:,0],p[:,1]) for p in (lo,hi)],6):
  V.append(lift(pt(u,v,0).xy,.075))
 if i:
  for j in range(5):
   t=(i-1)*6+j;F.append((t,t+6,t+7,t+1))
surface('Main road 1559 1568',V,F,asphalt,33)
S.camera=S.objects['CAM-05'];S.render.filepath='//preview.png';S.use_nodes=False
S['phase']='R2 geometry review only';S['main']='83985c9df2fbd4633d79eb1bac465f526623f70a'
S['spa']='89b66f002d4a87533debfec5013b4eee8801f63a'
b.context.view_layer.update()
exec(open('Spa/scripts/ar05_peaks.py').read())
json.dump(report,open('Spa/Validation/R2/inventory.json','w'),indent=2)
b.ops.wm.save_as_mainfile(filepath=os.path.abspath('Spa/MasterScene/R2/AR05-R2.blend'),compress=True)
