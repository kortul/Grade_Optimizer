"""Run from repository root in Blender 4.3 with the lift scene as input."""
import bpy as b, numpy as np,json,os,math
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import tessellate_polygon
S=b.context.scene
d=json.load(open('clients/alpine-resort/data/parking-curves.json'))
g=json.load(open('Spa/Genplan/registration.json'))
rows={x['id']:np.array(x['points'])[:,[0,2]]*[1,-1] for x in d['curves']}
assert len(rows)==len(d['curves'])
def group(n):
 c=b.data.collections.new(n);S.collection.children.link(c);return c
def new(n,m,C):
 o=b.data.objects.new(n,m);C.objects.link(o);return o
def mat(n,v):
 m=b.data.materials.new(n);m.diffuse_color=(*v,1);return m
def mesh(n,p,f,m,k):
 me=b.data.meshes.new(n);me.from_pydata(p,[],f);me.update();me.materials.append(m);o=new(n,me,model);o.pass_index=k;return o
for name in ['R2 Urban','01_SITE_PLAN_REFERENCE']:
 C=b.data.collections[name];b.data.batch_remove(ids=list(C.objects));b.data.collections.remove(C)
for o in list(S.objects):
 if o.name.startswith(('Hotel-','Cube','Travertine','Pool','Meadow','Beach','Lake','White','Wood','Light','Asphalt')) or o.name=='Frame' or o.name.startswith('spa__'):
  b.data.objects.remove(o,do_unlink=True)
 elif o.name.startswith('Grove'):
  x,y,z=o.location
  if -340<.74*(x-240)-.673*(y-758)<460 and -165<.673*(x-240)+.74*(y-758)<261:o.hide_viewport=o.hide_render=True
terrain=next(o for o in S.objects if o.name.startswith('real_terrain'))
tree=BVHTree.FromPolygons([terrain.matrix_world@v.co for v in terrain.data.vertices],[p.vertices[:] for p in terrain.data.polygons])
def h(p):
 z=tree.ray_cast((*p,500),(0,0,-1))[0];return z.z if z else 22
model=group('GP26 | massing and water');cad=group('GP26 | CAD');cad.hide_render=True
colors=[mat('GP26 '+str(j),x) for j,x in enumerate([(.24,.56,.63),(.82,.56,.27),(.17,.48,.27),(.24,.24,.25),(.12,.42,.67),(.95,.21,.08),(.81,.8,.72),(.92,.44,.55)])]
def surface(n,p,z,d,m,k):
 v=[Vector((*q,0)) for q in p]
 faces=[]
 for f in tessellate_polygon([v]):
  i,j,l=f
  if (v[j]-v[i]).cross(v[l]-v[i]).z<0:j,l=l,j
  faces.append((i,j,l))
 N=len(v);verts=[(*q,z+d) for q in p]
 if d:
  verts.extend([(*q,z) for q in p]);faces.extend([(k+N,j+N,i+N) for i,j,k in faces[:]])
  faces.extend([(i,i+N,(i+1)%N+N,(i+1)%N) for i in range(N)])
 o=mesh(n,verts,faces,colors[m],k);o['height_assumed']=d;return o
for j,name in enumerate(d['metadataEncoding']['sourcePaths']):
 cu=b.data.curves.new(name,'CURVE');cu.dimensions='3D';cu.bevel_depth=.065;cu.bevel_resolution=0
 o=new(name,cu,cad);cu.materials.append(colors[0 if 'Парковоч' in name else 1 if 'MASS' in name else 5 if 'SPA' in name else 2 if 'Озелен' in name else 3]);ids=[]
 for x in d['curves']:
  if x['sourcePathRef']!=j:continue
  p=rows[x['id']];ids.append(x['id']);sp=cu.splines.new('POLY');sp.points.add(len(p)-1)
  for v,q in zip(sp.points,p):v.co=(*q,29.05,1)
 o['spline_ids']=json.dumps(ids)
for key,kind,height in g['models']:
 if kind=='lock':continue
 p=rows[key];assert np.linalg.norm(p[0]-p[-1])<.2,key
 p=p[:-1];base=max(map(h,p))+.13
 water=kind in ['cascade','pond']
 surface(key+' '+kind,p,base,0 if water else height,4 if water else 1 if kind=='hotel' else 6,41 if water else 42)
# Ground markings from original vertices, split by source layer.
for layer,color in [('2',6),('35',6),('9',6),('11',3),('34',6),('40',6),('42',6),('4',2),('36',2)]:
 cu=b.data.curves.new('Edges '+layer,'CURVE');cu.dimensions='3D';cu.bevel_depth=.065 if layer in ('2','35') else .14;cu.bevel_resolution=0;cu.materials.append(colors[color]);o=new('Projected '+layer,cu,model);o.pass_index=43
 for key,p in rows.items():
  if not key.startswith('GP26_'+layer+'_'):continue
  pts=[q for u,v in zip(p,p[1:]) for q in np.linspace(u,v,max(1,math.ceil(np.linalg.norm(v-u)/3)),endpoint=False)]+[p[-1]]
  sp=cu.splines.new('POLY');sp.points.add(len(pts)-1)
  for v,q in zip(sp.points,pts):v.co=(*q,h(q)+.14,1)
# Elevated road, two surveyed edges, provisional vertical profile.
u,v=rows['GP26_11_35_0'];e=(v-u)/np.linalg.norm(v-u);p,q=rows['GP26_11_134_0'][::-1];axis=rows['GP26_30_8_0'][:-1].mean(0)
verts=[];faces=[]
for j,t in enumerate(np.linspace(0,1,260)):
 a=u+(v-u)*t;z=p+(q-p)*((a-p)@e/((q-p)@e));height=5.1*min(1,max(0,(109-abs((a-axis)@e))/83))
 for r in (a,z):verts.append((*r,h(r)+.19+height))
 if j:faces.append((2*j-2,2*j,2*j+1,2*j-1))
o=mesh('GP26 bridge | provisional profile',verts,faces,colors[3],44);o.modifiers.new('Deck','SOLIDIFY').thickness=.35
# Promenade and circular plaza.
centres=np.array([rows[f'GP26_30_{i}_0'][:-1].mean(0) for i in range(8,12)])
vec=centres[0]-centres[-1];vec/=np.linalg.norm(vec);n=np.array([-vec[1],vec[0]])
centre=(np.array([883,646])@np.array(g['matrix'])+g['offset'])*[1,-1]
for r,col in [(20,6),(15,3),(13,6),(9,3),(7,6),(2,2)]:
 p=[centre+r*np.array([math.cos(f),math.sin(f)]) for f in np.arange(96)*math.tau/96]
 surface('Plaza '+str(r),p,h(centre)+.45+(20-r)*.008,0,col,45)
for sign in [-1,1]:
 p=centres[0]
 verts=[];faces=[]
 for i,t in enumerate(np.linspace(-108,122,116)):
  for w in [3.3,9.5]:
   q=p+t*vec+w*sign*n;verts.append((*q,h(q)+.17))
  if i:faces.append((2*i-2,2*i,2*i+1,2*i-1))
 mesh('Promenade '+str(sign),verts,faces,colors[6],45)
# Build one low-cost tree mesh per foliage type.
for typ in [27,41,99]:
 verts=[];faces=[]
 for x,z,t in g['trees']:
  if t!=typ:continue
  y=-z;Z=h((x,y));r=1.6 if t!=99 else 2.45
  start=len(verts)
  for w,H in [(.09,0),(.09,1.3),(1,2.7),(.56,4.2),(.01,5)]:
   for j in range(7):verts.append((x+w*r*math.cos(j*math.tau/7),y+w*r*math.sin(j*math.tau/7),Z+H*r*.6))
  for j in range(28):
   a=start+j;q=a+1 if j%7!=6 else a-6;faces.append((a,q,q+7,a+7))
 mesh('GP26 Trees '+str(typ),verts,faces,colors[7 if typ==41 else 2],46)
shore=np.vstack([rows['GP26_30_'+str(j)+'_0'][::(-1 if j==2 else 1)] for j in range(5)])
surface('GP26 Shore',np.vstack([shore,[-267,358]]),22.45,0,4,41)
surface('Pier deck',np.vstack([rows['GP26_34_0_0'],rows['GP26_34_1_0'][::-1]]),22.65,.35,1,44)
surface('Pier head',rows['GP26_34_120_0'],22.65,.35,1,44)
# Design references show podiums. Keep the two separate from the hotel towers.
def M(i):return rows['GP26_38_'+str(i)+'_0']
for label,pieces in [('H1',[M(12),M(26)[::-1],M(21)[4:0:-1],M(14)[::-1],M(13)]),('H2',[M(0),M(4)[::-1],M(1)[::-1],M(3)[::-1],M(2),M(24)[4:0:-1],M(23)[::-1],M(22)[::-1]])]:
 outline=np.vstack(pieces)
 p=np.array(outline);p=p[np.r_[True,np.linalg.norm(np.diff(p,axis=0),axis=1)>.25]]
 if np.linalg.norm(p[-1]-p[0])<.25:p=p[:-1]
 surface(label+' podium provisional',p,max(map(h,p)),5,1,42)
# Show a clear path below the elevated road. CAD geometry remains at survey reference level.
for o in S.objects:
 if o.name.startswith('Grove') and o.hide_render:o.hide_viewport=True
S['GP26_pdf']=g['pdfSHA256'];S['phase']='GP26 planning, heights provisional';S.camera=S.objects['CAM-05']
for area in b.context.screen.areas:
 if area.type=='VIEW_3D':area.spaces.active.region_3d.view_distance=540;area.spaces.active.region_3d.view_location=(345,761,26);area.spaces.active.shading.color_type='MATERIAL'
b.context.view_layer.update()
exec(open('Spa/scripts/ar05_peaks.py').read())
b.ops.wm.save_as_mainfile(filepath=os.path.abspath('Spa/MasterScene/AR05-GP26.blend'),compress=True)
# Lightweight contextual massing, no copies of SPA, ski centre or terrain.
b.ops.object.select_all(action='DESELECT')
for o in model.objects:
 if o.type=='MESH' and o.pass_index in (42,44,45,46,41) and o.name!='GP26 Shore':
  o.select_set(True)
out='clients/alpine-resort/models/gp26.fbx'
b.ops.export_scene.fbx(filepath=os.path.abspath(out),use_selection=True,object_types={'MESH'},axis_forward='-Z',axis_up='Y',use_triangles=True,bake_anim=False,apply_unit_scale=True,bake_space_transform=True,add_leaf_bones=False)
