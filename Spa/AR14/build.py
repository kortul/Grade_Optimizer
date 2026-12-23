import bpy as b,os,json,math,bmesh
from mathutils import Vector
from mathutils.geometry import tessellate_polygon
import numpy as np
D=os.path.dirname(os.path.abspath(__file__))+'/'
b.ops.wm.read_factory_settings(use_empty=True)
s=b.context.scene;s.unit_settings.system='METRIC';s.unit_settings.scale_length=1
import sys;sys.path.insert(0,D);from form14 import cams
g={k:np.asarray(v) for k,v in json.load(open(D+'geometry.json')).items()}
def mat(n,col,metal=0):
 m=b.data.materials.new(n);m.diffuse_color=(*col,1);m.use_nodes=True;p=m.node_tree.nodes.get('Principled BSDF');p.inputs[0].default_value=m.diffuse_color;p.inputs['Roughness'].default_value=.32;p.inputs['Metallic'].default_value=metal;return m
pearl=mat('Porcelain',(.9,.92,.94));dark=mat('Graphite',(.035,.054,.072),.6);wood=mat('Oak',(.62,.31,.12));silver=mat('Satin',(.63,.78,.83),.6);ice=mat('ETFE',(.12,.49,.68),.24);glass=mat('Glazing',(.07,.15,.2),.27)
for m in [ice,glass]:m.node_tree.nodes.get('Principled BSDF').inputs['Transmission Weight'].default_value=.45
def mesh(n,v,f,m,solid=False):
 me=b.data.meshes.new(n);me.from_pydata(v,[],f);me.materials.append(m);me.update();assert not me.validate()
 bm=bmesh.new();bm.from_mesh(me)
 if n!="06 Cells":bmesh.ops.remove_doubles(bm,verts=bm.verts[:],dist=.00001)
 if solid:assert all(e.is_manifold for e in bm.edges),n
 bmesh.ops.recalc_face_normals(bm,faces=bm.faces[:]);bm.to_mesh(me);bm.free()
 o=b.data.objects.new(n,me);s.collection.objects.link(o);return o
def ring(n,z,h,m,inset=0):
 a=outline(inset,z)
 p=[a,g['hole']];v=[Vector((x,y,z)) for q in p for x,y,_ in q];N=len(v);A=len(a)
 f=list(tessellate_polygon([v[:A],v[A:]]));assert len(f)==N
 f+= [tuple(i+N for i in t[::-1]) for t in f]
 for l,r in [(0,A),(A,N)]:
  for i in range(l,r):
   j=i+1 if i+1<r else l;f.append((i,j,j+N,i+N))
 return mesh(n,v+[q-Vector((0,0,h)) for q in v],f,m,True)
from form14 import outline
def mantle(profile,n,material,winter=False):
 rows=[outline(d,z) for d,z in profile];N=len(rows[0]);v=[Vector(p) for q in rows for p in q];f=[]
 for k in range(len(rows)-1):
  for i in range(N):
   a=k*N+i;c=k*N+(i+1)%N;f.append((a,c,c+N,a+N))
 start=len(v);h=len(g['hole'])
 for k,z in [(0,profile[0][1]),(len(rows)-1,profile[-1][1])]:
  h0=len(v);v.extend(Vector((x*1.006,7.5+(y-7.5)*1.006,z)) if winter else Vector((x,y,z)) for x,y,_ in g['hole'])
  ids=list(range(k*N,k*N+N))+list(range(h0,h0+h))
  t=tessellate_polygon([v[k*N:k*N+N],v[h0:h0+h]])
  assert len(t)==N+h
  f.extend(tuple(ids[i] for i in tri) for tri in t)
 for i in range(h):
  a=start+i;c=start+(i+1)%h;f.append((a,c,c+h,a+h))
 roof=mesh(n,v,f,material,True)
 return roof
profile=[(.38,8.61),(.025,9.58),(0,9.65),(.035,9.68)]
mantle(profile,'01 Ivory fascia',pearl)
ring('02 Shadow seam',8.61,.15,dark,.52);ring('03 Soffit',8.46,.33,wood,.38)
def batch(n,items,m,solid=True):
 v=[];f=[]
 for a,t in items:
  f.extend([tuple(i+len(v) for i in r) for r in t]);v.extend(a)
 return mesh(n,v,f,m,solid)
def beam(a,c,r,w=None):
 a,c=Vector(a),Vector(c);v=(c-a).normalized();u=v.cross(Vector((0,0,1)))
 if u.length<.001:u=Vector((1,0,0))
 u.normalize();l=v.cross(u);u*=r;l*=w or r
 return [p+i*u+j*l for p in (a,c) for i,j in [(1,1),(-1,1),(-1,-1),(1,-1)]],[(3,2,1,0),(4,5,6,7)]+[(i,(i+1)%4,(i+1)%4+4,i+4) for i in range(4)]
def pillow(q):
 c=q.mean(0);z=np.array([0,0,.145])
 return [*q,*list(.54*q+.46*c+z*.72),c+z],[(i,(i+1)%3,3+(i+1)%3,3+i) for i in range(3)]+[(3+i,3+(i+1)%3,6) for i in range(3)]
shell=batch('04 Twin peaks',[pillow(q) for q in g['tiles']],ice,False)
if sum(p.normal.z for p in shell.data.polygons)<0:shell.data.flip_normals()
assert all(p.normal.z>0 for p in shell.data.polygons)
batch('05 Main ribs',[beam(a,c,.05) for a,c in g['ribs']],silver)
batch('06 Cells',[beam(a,c,.021) for a,c in g['panels']],silver)
G=g['glass'];up=np.array([0,0,8.13]);windows=[];bars=[]
for a,c in zip(G,np.roll(G,-1,0)):
 windows.append(([a,c,c+up,a+up],[(0,1,2,3)]))
 for p in np.linspace(a,c,max(1,round(math.dist(a,c)/1.7)),endpoint=False):bars.append(beam(p,p+up,.057))
 bars.append(beam(a+up/3,c+up/3,.065))
batch('07 Curtain wall',windows,glass,False);batch('08 Mullions',bars,dark)
batch('09 V columns',[beam(np.mean(q[:2],axis=0),np.mean(q[2:],axis=0),.43,.52) for q in g['oak']],wood)
floor=[Vector(p) for p in G];mesh('10 Floor',floor,tessellate_polygon([floor]),wood)
import sys
sys.path.insert(0,D)
from form14 import cams
batch('11 Lintels',[beam(a+[0,0,6],c+[0,0,6],.065) for a,c in zip(G,np.roll(G,-1,0))],dark)
dg=b.context.evaluated_depsgraph_get()
items=[]
for o in s.objects:
 me=o.evaluated_get(dg).data;me.calc_loop_triangles()
 items.append([o.name, [list(o.matrix_world@v.co) for v in me.vertices],[list(t.vertices) for t in me.loop_triangles]])
json.dump(items,open(D+'mesh.json','w'))
site=json.load(open(D+'site.json'))
def prism(q,h):
 n=len(q);v=[(*p,z) for z in (0,h) for p in q]
 return v,[tuple(range(n)),tuple(range(n,n*2))]+[(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)]
for i,q in enumerate(site['pools']):batch('Thermal %d'%(i+1),[prism(q[:-1],.12)],ice)
batch('Loungers',[prism(q,.38) for q in site['loungers']],wood)
def pine(x,y,i):
 v=[(x+2.35*math.cos(a),y+2.35*math.sin(a),0) for a in np.arange(8)*math.pi/4]+[(x,y,5+i%4)]
 return v,[tuple(range(8))]+[(k,(k+1)%8,8) for k in range(8)]
batch('Spa grove',[pine(x,y,i) for i,(x,y) in enumerate(site['trees'])],mat('Fir',(.12,.31,.17)))
b.ops.object.select_all(action='SELECT')
b.ops.export_scene.fbx(filepath=D+'SPA-AR14.fbx',use_selection=True,axis_forward='-Z',axis_up='Y',apply_unit_scale=True,add_leaf_bones=False,bake_anim=False)
snowline=[(.04,9.682),(-.025,9.72),(-.045,9.79),(-.01,9.86),(.11,9.95),(.34,10.03),(.72,10.10),(1.25,10.14)]
snow=mantle(snowline,'12 Snow study',mat('Snow',(.82,.91,1)),True)
me=snow.data;me.calc_loop_triangles()
items.append([snow.name,[list(v.co) for v in me.vertices],[list(t.vertices) for t in me.loop_triangles]])
json.dump(items,open(D+'winter.json','w'))
snow.hide_set(True);snow.hide_render=True
for i,(eye,aim,lens) in enumerate(cams):
 b.ops.object.camera_add(location=eye);o=b.context.object;o.name=['Corner','Lake','Right','Back','Roof'][i];o.rotation_euler=(Vector(aim)-o.location).to_track_quat('-Z','Y').to_euler();o.data.lens=lens;o.data.clip_end=1000
s.objects['Roof'].data.type='ORTHO';s.objects['Roof'].data.ortho_scale=156
s.camera=s.objects['Corner'];s.render.resolution_x=1536;s.render.resolution_y=864
for ar in b.context.screen.areas:
 if ar.type=='VIEW_3D':
  sp=ar.spaces.active;sp.overlay.show_overlays=False;sp.shading.color_type='MATERIAL';sp.region_3d.view_perspective='CAMERA'
b.ops.wm.save_as_mainfile(filepath=D+'SPA-AR14.blend',compress=True)
b.ops.wm.read_factory_settings(use_empty=True);b.ops.import_scene.fbx(filepath=D+'SPA-AR14.fbx')
o=b.data.objects['04 Twin peaks'];p=np.array([list(o.matrix_world@v.co) for v in o.data.vertices]);print('FBX CHECK',len(p),p.max(0));assert all(np.min(np.linalg.norm(p-v,axis=1))<.001 for v in g['faces'].reshape(-1,3))
