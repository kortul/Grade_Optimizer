import bpy as b,json,math,os,numpy as np
from mathutils import Vector
from mathutils.geometry import tessellate_polygon
from bpy_extras.object_utils import world_to_camera_view
S=b.context.scene;dest=os.path.abspath('Spa/AR06/CAM09')+'/'
P=json.load(open('Spa/AR06/ar06.json'))
A=np.array(P['P']);A[:,1]=(A[:,1]-324.8235)/1.3+324.8235
B=np.array(json.load(open('Spa/Genplan/AR05.json')))[:-1]
u,_,v=np.linalg.svd((A-A.mean(0)).T@(B-B.mean(0)));R=u@v
def pt(x,y,z):
 p=((np.array([310.9725,324.8235])-A.mean(0))*.2349+[x,-y])@R+B.mean(0);return Vector((p[0],-p[1],21.92835+z))
def site(p,z=0):return pt((p[0]-310.9725)*.2349,(324.8235-p[1])*.2349,z)
def tint(n,c,glow=0):
 m=b.data.materials.new(n);m.use_nodes=True;p=m.node_tree.nodes.get('Principled BSDF');p.inputs[0].default_value=(*c,1);p.inputs['Emission Color'].default_value=(*c,1);p.inputs['Emission Strength'].default_value=glow;return m
for o in list(S.objects):
 if o.name in ['Cushions','Frame.001','Deck','Oak','Glazing'] or o.name.startswith(tuple('GP26_lake'+str(j)+' ' for j in [4,5,6,7,9,10])):b.data.objects.remove(o,do_unlink=True)
 elif o.name.startswith('GP26 Trees 99'):o.hide_render=True
D='Spa/AR07/Views/'
g=json.load(open(D+'geom.json'));M=np.array(g['axes']);O=np.array(g['origin'])+M@[7.5,-35.5]
def site(p,z=None):
 a,h=O+M@p[:2];return Vector((a,-h,21.92835+(p[2] if z is None else z)))
def slab(n,pts,z,h,m):
 vs=[site(p,z) for p in pts];N=len(vs);fs=[]
 for i,j,k in tessellate_polygon([vs]):
  if (vs[j]-vs[i]).cross(vs[k]-vs[i]).z<0:j,k=k,j
  fs.append((i,j,k))
 fs.extend([(j,(j+1)%N,(j+1)%N+N,j+N) for j in range(N)])
 me=b.data.meshes.new(n);me.from_pydata(vs+[v-Vector((0,0,h)) for v in vs],[],fs);me.materials.append(m);o=b.data.objects.new(n,me);S.collection.objects.link(o);o.pass_index=61
water=tint('Thermal',(.035,.52,.62),.65)
def face(n,vs,m,idx):
 me=b.data.meshes.new(n);me.from_pydata([site(p) for p in vs],[],[list(range(len(vs)))]);me.materials.append(m);o=b.data.objects.new(n,me);S.collection.objects.link(o);o.pass_index=idx
metal=tint('Bronze',(.035,.038,.04),.14)
def cyl(a,d,r,m,end=1):
 v=d-a;rot=v.to_track_quat('Z','Y');vs=[p+rot@Vector((r*k*math.cos(i*math.pi/4),r*k*math.sin(i*math.pi/4),0)) for p,k in [(a,1),(d,end)] for i in range(8)]
 me=b.data.meshes.new('cyl');me.from_pydata(vs,[],[(i,(i+1)%8,8+(i+1)%8,8+i) for i in range(8)]);me.materials.append(m);o=b.data.objects.new('cyl',me);S.collection.objects.link(o);o.pass_index=55
def bar(a,d,r,m=metal):
 a,d=site(a),site(d);v=d-a
 cyl(a,d,r,m)
slab('Apron',[[-48,46],[34,49],[50,28],[78,-30],[78,-67],[14,-78],[-41,-88],[-48,-45]],.1,2,tint('stone',(.51,.47,.43),.2))
for i,delta in enumerate([[9,2,0],[-6,11,0],[30,21,0]]):g['Water'][i]=(np.array(g['Water'][i])+delta).tolist()
for i,p in enumerate(g['Water']):slab('Pool'+str(i),p,.18,.25,water)
slab('Fascia',g['Roof'][0],10.53,2.4,tint('Pearl',(.95,.93,.89),.62))
S.objects['Fascia'].pass_index=51
slab('Shadow',g['Roof'][0],8.61,.17,metal)
slab('Glass',g['Glass'][0],8.13,8.13,tint('Gold',(.81,.41,.14),1.1))
oak=tint('Oak',(.76,.37,.11),.8)
for a,d in zip(g['Glass'][0],g['Glass'][0][1:]+g['Glass'][0][:1]):
 for p in np.linspace(a,d,max(1,round(math.dist(a,d)/1.7)),endpoint=False):bar(p,[*p[:2],8.13],.097)
 bar([*a[:2],2.72],[*d[:2],2.72],.115)
for p in g['Supports']:
 bar(np.mean(p[:2],axis=0),np.mean(p[2:],axis=0),.59,oak)
for i,p in enumerate(g['Rib']):
 face('ETFE',p,tint('Ice',(.085,.45+.05*(i%3),.82),.8),52+i//7);bar(p[0],p[2],.078)
for p in g['Base']+[g['Link'][0]]:slab('Curb',p,10.83,.31,tint('IceBase',(.21,.48,.61),.7))
for p in g['Panel']+g['Link'][1:]:bar(*p,.035)
fir=tint('Spruce',(.08,.18,.17),.25)
for i,p in enumerate(g['Trees']):
 if p[1]<-79 or (p[0]>50 and p[1]<-32):continue
 h=4+i%5 if p[1]>-100 else 1.7+i%3
 cyl(site(p,0),site(p,h),2,fir,.001)
for o in list(S.objects):
 if o.name.startswith("GP26 Trees ") and o.type=="MESH":
  import bmesh
  bm=bmesh.new();bm.from_mesh(o.data);bm.verts.ensure_lookup_table();rm=[]
  for j in range(0,len(bm.verts),35):
   w=o.matrix_world@bm.verts[j].co;X,Y=(np.array([w.x,-w.y])-O)@M
   if -50<X<66 and -86<Y<49:rm.extend([bm.verts[z] for z in range(j,min(j+35,len(bm.verts)))])
  bmesh.ops.delete(bm,geom=rm,context="VERTS");bm.to_mesh(o.data);bm.free()
cam=b.data.objects.new('AR07',b.data.cameras.new('AR07'));S.collection.objects.link(cam);S.camera=cam
for i,(eye,target,lens) in enumerate([([58,-150,10],[0,-9,6],37),([-56,-136,21],[0,-9,6],36)]):
 dest=os.path.abspath(D+'final'+str(i+1))+'/';os.makedirs(dest,exist_ok=True)
 cam.location=site(eye);cam.rotation_euler=(site(target)-cam.location).to_track_quat('-Z','Y').to_euler();cam.data.lens=lens;cam.data.clip_end=4000
 S.render.resolution_x=1536;S.render.resolution_y=864;S.render.resolution_percentage=100;S.cycles.samples=1;S.cycles.max_bounces=1;S.render.engine='CYCLES';S.use_nodes=False
 b.context.view_layer.update()
 def pixels(v):
  x,y,z=world_to_camera_view(S,cam,v);return [round(x*1536),round((1-y)*864)]
 json.dump(dict(camera=list(cam.location),rotation=list(cam.rotation_euler),lens=lens,projection={k:[[pixels(site(p)) for p in vs] for vs in g[k]] for k in ["Roof","Rib","Water","Supports","Link"]}),open(dest+"camera.json","w"))
 S.render.filepath=dest+'guide.png'
 S.view_layers[0].use_pass_z=True;S.view_layers[0].use_pass_object_index=True;S.use_nodes=True;nt=S.node_tree;nt.nodes.clear();r=nt.nodes.new('CompositorNodeRLayers');out=nt.nodes.new('CompositorNodeOutputFile');out.base_path=dest;out.format.file_format='OPEN_EXR';out.format.color_mode='RGB';out.file_slots[0].path='depth';out.file_slots.new('mask')
 nt.links.new(r.outputs['Depth'],out.inputs[0]);nt.links.new(r.outputs['IndexOB'],out.inputs[1]);nt.links.new(r.outputs['Image'],nt.nodes.new('CompositorNodeComposite').inputs[0])
 b.ops.render.render(write_still=True)