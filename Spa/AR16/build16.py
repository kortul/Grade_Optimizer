# Blender 4.3, from project root, on AR05-GP26.blend or terrain.py output
import bpy as b,math,numpy as np,os,json
from mathutils import Vector,Matrix
from mathutils.bvhtree import BVHTree
from bpy_extras.object_utils import world_to_camera_view
S=b.context.scene;O=b.data.objects
D=os.path.abspath('Spa/AR16')+'/'
for o in list(S.objects):
 if o.name.startswith(('spa__','Grove','AR05','Sunbed')):O.remove(o,do_unlink=True)
j=json.load(open('Spa/AR07/Views/geom.json'));A=np.array(j['axes'])
xy=(np.array(j['origin'])+A@[7.5,-35.5])*[1,-1]
R=np.diag([1,-1])@A@np.array([[.866025403784,-.5],[.5,.866025403784]])
T=Matrix.Translation(Vector((*xy,24.3)))@Matrix(R.tolist()).to_4x4()
with b.data.libraries.load(os.path.abspath('Spa/AR15/M/SPA-AR15M.blend') if os.path.exists('Spa/AR15/M/SPA-AR15M.blend') else os.path.abspath('SPA-AR15M.blend')) as (src,dst):
 dst.objects=[x for x in src.objects if not x.startswith(('15 ','Front','Back','Lake','Corner','Roof','Right'))]
local=[o for o in dst.objects if o.type=='MESH']
for o in local:S.collection.objects.link(o)
p=O['01 Ivory fascia'].data.vertices
ring=[v.co.copy() for v in p[-12:]]
def strip(name,xs,material):
 vertices=[];faces=[]
 for i,(w,h) in enumerate(xs):
  for a,q,c in zip(ring[-1:]+ring[:-1],ring,ring[1:]+ring[:1]):
   u=(q-a).normalized().cross(Vector((0,0,1)));v=(c-q).normalized().cross(Vector((0,0,1)))
   vertices.append(q+(u+v)*w/(1+u.dot(v))+Vector((0,0,h)))
  for j in range(12):
   t=(i+1)%len(xs);r=(j+1)%12;faces.append((i*12+j,i*12+r,t*12+r,t*12+j))
 me=b.data.meshes.new(name);me.from_pydata(vertices,[],faces);me.update();me.materials.append(material)
 o=O.new(name,me);S.collection.objects.link(o);local.append(o)
strip('13 Perimeter flashing',[(.005,.005),(.26,.005),(.26,.035),(.1,.092),(.005,.092)],O['05 Main ribs'].data.materials[0])
strip('14 Reveal',[(.26,.003),(.36,.003),(.36,.014),(.26,.014)],O['08 Mullions'].data.materials[0])
for o in S.objects:o.select_set(False)
for o in local:o.select_set(o.name[:2].isdigit() and not o.name.startswith('12'))
b.ops.export_scene.fbx(filepath=D+'SPA-AR16.fbx',use_selection=True,axis_forward='-Z',axis_up='Y')
standalone=b.data.scenes.new('AR16 local')
for item in local:standalone.collection.objects.link(item)
b.data.libraries.write(D+'SPA-AR16.blend',{standalone},compress=True)
b.data.scenes.remove(standalone)
for o in local:
 o.matrix_world=T@o.matrix_world;o.pass_index=int(o.name[:2])+100 if o.name[:2].isdigit() else 120
 if o.name.startswith('12'):o.hide_viewport=False;o.hide_render=False
court=[(-85,14),(-55,60),(-15,66),(54,31),(68,-36),(45,-64),(-26,-64),(-80,-30)]
me=b.data.meshes.new('Terrace');me.from_pydata([T@Vector((*q,-.03)) for q in court],[],[list(range(7,-1,-1))]);o=O.new('Court AR16',me);S.collection.objects.link(o);o.modifiers.new('base','SOLIDIFY').thickness=3
S.render.resolution_x=1536;S.render.resolution_y=768;S.render.resolution_percentage=100
S.render.use_border=False
cams=[]
for name,eye,aim,f in [('Corner16',(-80,-199.562,27),(-3,1,6),59),('Front16',(-5,-253,18),(-4,12,7),64)]:
 c=O.new(name,b.data.cameras.new(name));S.collection.objects.link(c);cams.append(c);c.location=T@Vector(eye);c.rotation_euler=(T@Vector(aim)-c.location).to_track_quat('-Z','Y').to_euler();c.data.lens=f;c.data.shift_y=-.093 if name=='Front16' else -.025;c.data.clip_end=4000
S.camera=cams[0];b.context.view_layer.update()
if not any(o.name.startswith('Stage1_Center_Left') for o in S.objects):
 src=open('Spa/scripts/rebuild_r2.py').read()
 exec(src[:src.index("for n in ('Asphalt'")])
 exec(src[src.index('def tree(o)'):src.index('b.context.view_layer.update()\nfor group,info')].replace("['station','chair','support']","['chair','support']").replace("group=place(name+'_'+side,'station',m,C,k+j+1,house)","group=[]"))
 exec(src[src.index('# Two side openings'):src.index('C=coll(\'R2 Urban')])
b.context.view_layer.update()
for c in cams:
 for r in json.load(open('clients/alpine-resort/data/ski-lifts.json'))['routes']:
  for label,t in r['stations'].items():
   x,y,z=t['worldMatrixMeters'][12:15];pt=Vector((x,-z,y+5))
   hit=S.ray_cast(b.context.evaluated_depsgraph_get(),c.location,(pt-c.location).normalized())
   print('VIEW',c.name,r['name'],label,tuple(round(q,2) for q in world_to_camera_view(S,c,pt)),hit[4].name if hit[4] else '-',flush=True)
b.ops.wm.save_as_mainfile(filepath=os.path.abspath('Spa/AR16/AR16-GP26.blend'),compress=True)
