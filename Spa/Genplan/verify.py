"""Blender background QA on AR05-GP26.blend. Reload web FBX into memory only."""
import bpy as b, os, numpy as np,json
s=b.context.scene;D=json.load(open('clients/alpine-resort/data/parking-curves.json'))
rows={x['id']:np.array(x['points'])*[1,1,-1] for x in D['curves']}
count=0
for o in b.data.collections['GP26 | CAD'].objects:
 for k,p in zip(json.loads(o['spline_ids']),o.data.splines,strict=True):
  assert np.max(abs(np.array([q.co[:3] for q in p.points])-rows[k][:,[0,2,1]]))<.0002
  count+=1
assert count==len(rows)==len(D['curves'])
o=s.objects['Deck'];x=np.array([o.matrix_world@v.co for v in o.data.vertices]);x=x[x[:,2]<21.8,:2]
assert len(x)==13 and all(min(np.linalg.norm(x-p,axis=1))<.001 for p in rows['GP26_SPA'][:13][:,[0,2]])
exec(open('Spa/scripts/ar05_peaks.py').read())
def bounds(o):
 o=o.evaluated_get(b.context.evaluated_depsgraph_get())
 p=np.array([o.matrix_world@v.co for v in o.data.vertices]);return np.array([p.min(0),p.max(0)])
model=b.data.collections['GP26 | massing and water']
expected={o.name:bounds(o) for o in model.objects if o.type=='MESH' and o.name!='GP26 Shore'}
before=set(s.objects)
b.ops.import_scene.fbx(filepath=os.path.abspath('clients/alpine-resort/models/gp26.fbx'));b.context.view_layer.update()
new=set(s.objects)-before
assert len(new)==len(expected)
err=max(np.max(abs(bounds(o)-expected[o.name.rsplit('.',1)[0]])) for o in new)
assert err<.001,err
print('GP26 QA',count,len(new),err)
