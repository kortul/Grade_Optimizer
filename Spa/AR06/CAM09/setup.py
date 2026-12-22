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
b.ops.import_scene.fbx(filepath=os.path.abspath('Spa/AR06/Spa-AR06.fbx'))
root=b.data.objects['SPA_AR06'];root.location=pt(0,0,0);root.rotation_euler.z=-math.atan2(R[0,1],R[0,0])
for j,(n,c,e) in enumerate([('Deck',(.68,.58,.46),.24),('Cushions',(.16,.47,.68),.55),('Frame',(.035,.05,.058),.1),('Glazing',(.8,.35,.095),1.25),('Oak',(.66,.32,.11),.65)]):
 o=S.objects[n];o.data.materials.clear();o.data.materials.append(tint('06'+n,c,e));o.pass_index=51+j
b.context.view_layer.update()
for p in P['P']:assert min((S.objects['Deck'].matrix_world@v.co-site(p,10.53)).length for v in S.objects['Deck'].data.vertices)<.001
def slab(n,pts,z,h,m):
 vs=[site(p,z) for p in pts];N=len(vs);fs=[]
 for i,j,k in tessellate_polygon([vs]):
  if (vs[j]-vs[i]).cross(vs[k]-vs[i]).z<0:j,k=k,j
  fs.append((i,j,k))
 fs.extend([(j,(j+1)%N,(j+1)%N+N,j+N) for j in range(N)])
 me=b.data.meshes.new(n);me.from_pydata(vs+[v-Vector((0,0,h)) for v in vs],[],fs);me.materials.append(m);o=b.data.objects.new(n,me);S.collection.objects.link(o);o.pass_index=61
water=tint('Thermal',(.035,.52,.62),.65)
slab('Terrace',[[85,155],[515,160],[610,524],[524,618],[200,645],[90,503]],.32,1.9,tint('Paving',(.59,.51,.41),.15))
for i,p in enumerate(json.load(open('Spa/AR06/pools6.json'))):slab('Pool'+str(i),p[:-1],.46,.25,water)
cam=b.data.objects.new('AR06 Aerial',b.data.cameras.new('AR06 Aerial'));S.collection.objects.link(cam);S.camera=cam
cam.location=pt(46,-112,10.8);cam.rotation_euler=(pt(4,-11,6)-cam.location).to_track_quat('-Z','Y').to_euler();cam.data.shift_x=-.069;cam.data.lens=28;cam.data.clip_end=4000
S.render.resolution_x=1536;S.render.resolution_y=864;S.render.resolution_percentage=100;S.cycles.samples=1;S.cycles.max_bounces=1;S.render.engine='CYCLES';S.use_nodes=False
b.context.view_layer.update()
def pixels(v):
 x,y,z=world_to_camera_view(S,cam,v);return [round(x*1536),round((1-y)*864)]
json.dump(dict(camera=list(cam.location),lens=cam.data.lens,rotation=list(cam.rotation_euler),roof=[pixels(site(p,10.53)) for p in P['P']],peaks=[pixels(site(p,z)) for p,z in zip(P['peaks'],[15.147,14.155])],saddle=pixels(site([320,276],11.755))),open(dest+'camera.json','w'))
S.render.filepath=dest+'guide.png'
S.view_layers[0].use_pass_z=True;S.view_layers[0].use_pass_object_index=True;S.use_nodes=True;nt=S.node_tree;nt.nodes.clear();r=nt.nodes.new('CompositorNodeRLayers');out=nt.nodes.new('CompositorNodeOutputFile');out.base_path=dest;out.format.file_format='OPEN_EXR';out.format.color_mode='RGB';out.file_slots[0].path='depth';out.file_slots.new('mask')
nt.links.new(r.outputs['Depth'],out.inputs[0]);nt.links.new(r.outputs['IndexOB'],out.inputs[1]);nt.links.new(r.outputs['Image'],nt.nodes.new('CompositorNodeComposite').inputs[0])
b.ops.render.render(write_still=True)
