import bpy as b,os
from mathutils import Vector
def points(o):return [o.matrix_world@v.co for v in o.data.vertices]
ref=points(b.data.objects['04 Twin peaks'])
for k in 'KLM':
 b.ops.wm.read_factory_settings(use_empty=True)
 b.ops.import_scene.fbx(filepath=os.path.abspath(k+'/SPA-AR15'+k+'.fbx'))
 o=b.data.objects['04 Twin peaks'];p=points(o)
 assert len(p)==len(ref) and len(o.data.polygons)==576
 delta=max(min((x-y).length for x in ref) for y in p)
 assert delta<.0001
 w=b.data.objects['01 Ivory fascia'];roof=points(w)
 assert min(f.area for f in w.data.polygons)>0
 holes=[x for x in roof if abs(x.z-9.68)<.0001 and min((x-y).length for y in p)<.0001]
 assert len(holes)==12
 print('verified',k,delta,max(x.z for x in roof),len(holes),flush=True)
