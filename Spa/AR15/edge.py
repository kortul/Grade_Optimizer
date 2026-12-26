# Blender 4.3: blender -b I/SPA-AR15I.blend -P edge.py -- K
import bpy as b,sys,os,json,bmesh
from mathutils import Vector as V
k=sys.argv[-1];os.makedirs(k,exist_ok=True)
O=b.data.objects;s=b.context.scene
o=O['01 Ivory fascia'];mesh=o.data
v=[p.co.copy() for p in mesh.vertices]
rings={'K':[(0,8.46),(.38,9.64),(.345,9.68)],
'L':[(0,8.46),(.13,8.85),(.13,8.89),(-.035,8.89),(-.035,9.02),(.2,9.02),(.38,9.65),(.35,9.68)],
'M':[(0,8.46),(.09,8.49),(.17,8.58),(.31,9.09),(.38,9.58),(.38,9.78),(.35,9.87),(.28,9.91),(.14,9.90),(-.04,9.82),(-.25,9.72),(-.4,9.68)]}
def ring(x,z):
 return [V((*((v[i]+(v[i+198]-v[i])*(x/.38)).xy),z)) for i in range(99)]
def hole(z):return [V((*p.xy,z)) for p in v[408:420]]
upper=[[i-297 if i<396 else i-408+99 for i in f.vertices] for f in mesh.polygons[408:519]]
assert all(min(f)>=0 and max(f)<111 and len(f)==3 for f in upper)
if (v[1]-v[0]).cross(v[2]-v[1]).length==0:raise ValueError
seam=O['02 Shadow seam'].data.materials[0]
b.data.objects.remove(O['02 Shadow seam'],do_unlink=True)
def loft(profile,base,top,snow=False):
 pts=[];faces=[]
 for i,(x,z) in enumerate(profile):
  pts.extend(ring(x,z))
  if i:
   for j in range(99):
    a=99*(i-1)+j;c=99*(i-1)+(j+1)%99
    faces.append((a,c,c+99,a+99))
 h=len(pts);pts+=hole(base)+hole(top)
 for i in range(12):
  a=h+i;c=h+(i+1)%12;faces.append((a,a+12,c+12,c))
 for f in upper:
  faces.append([i if i<99 else h+i-99 for i in reversed(f)])
  faces.append([i+h-99 if i<99 else h+12+i-99 for i in f])
 data=b.data.meshes.new(k+(' Snow' if snow else ' Fascia'))
 data.from_pydata(pts,[],faces);data.update()
 assert not data.validate()
 bm=bmesh.new();bm.from_mesh(data);assert all(e.is_manifold for e in bm.edges)
 bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces));bm.to_mesh(data);bm.free();data.update()
 for p in data.polygons[-222:][1::2]:assert p.normal.z>.99
 if not snow:
  data.materials.append(mesh.materials[0]);data.materials.append(seam);o.data=data
  if k=='L':
   for p in data.polygons[2*99:5*99]:p.material_index=1
 else:
  n=O.new('12 Snow study',data);s.collection.objects.link(n)
  mat=b.data.materials.new('Fresh snow');mat.diffuse_color=(.92,.96,1,1);data.materials.append(mat)
  n.hide_render=True;n.hide_viewport=True
 return data
pr=rings[k];loft(pr,8.46,9.68)
# bottom follows the exterior lip of M, then 30 cm snow on the field
snow=[(x,z+.003) for x,z in reversed(pr[6:])] if k=='M' else [(pr[-1][0],9.683)]
x,z=snow[-1]
snow+=[(x+.035,z+.045),(x+.018,z+.105),(x-.05,z+.19),(x-.18,z+.26),(x-.33,z+.292),(x-.5,z+.305)]
if k=='M':snow.extend([(-.24,10.15),(-.42,10.05),(-.60,10.00),(-.72,9.98)])
else:snow.append((-.32,9.98))
loft(snow,9.683,9.98,True)
json.dump(dict(profile=pr,snow=snow),open(k+'/edge.json','w'))
for ob in O:ob.select_set(ob.type=='MESH' and ob.name[:2].isdigit() and not ob.name.startswith('12'))
p=os.path.abspath(k+'/SPA-AR15'+k)
b.ops.wm.save_as_mainfile(filepath=p+'.blend',compress=True)
b.ops.export_scene.fbx(filepath=p+'.fbx',use_selection=True,axis_forward='-Z',axis_up='Y')
