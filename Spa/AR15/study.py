# Blender -b C/SPA-AR15C.blend -P study.py -- F (or G), run from Spa/AR15
import bpy as b,json,os,sys,math
from mathutils import Vector as V
from collections import Counter
k=sys.argv[-1];assert k in 'FG'
os.makedirs(k,exist_ok=True)
d=json.load(open('C/roof.json'));P={n:V(p) for n,p in d['nodes'].items()}
if k=='G':
 P['L'].xy=(-23.2,4.0);P['R'].xy=(23.2,11.0)
O=b.data.objects
v=[];idx={};tri=[];main=set();edges=set();fold=set()
for side,x,y in d['faces']:
 A,B,C=[P[t] for t in (side,x,y)]
 def g(i,j):
  t=i+j
  p=(A*(6-t)+B*i+C*j)/6
  if k=='F':p.z-=.58*min(t/2,(6-t)/4)
  key=tuple(round(q,4) for q in p)
  if key not in idx:idx[key]=len(v);v.append(p)
  return idx[key]
 for i in range(6):
  for j in range(6-i):
   tri.append((g(i,j),g(i+1,j),g(i,j+1)))
   if i+j<5:tri.append((g(i+1,j),g(i+1,j+1),g(i,j+1)))
  for e in [(g(i,0),g(i+1,0)),(g(0,i),g(0,i+1)),(g(i,6-i),g(i+1,5-i))]:main.add(tuple(sorted(e)))
  if k=='F' and i<2:fold.add(tuple(sorted((g(i,2-i),g(i+1,1-i)))))
cnt=Counter(tuple(sorted((f[i],f[(i+1)%3]))) for f in tri for i in range(3))
edges=set(cnt)
assert len(v)==325 and len(edges)==900 and len(tri)==576 and max(cnt.values())==2
area=surf=0
for i,j,l in tri:
 n=(v[j]-v[i]).cross(v[l]-v[i]);assert n.z>0
 area+=n.z/2;surf+=n.length/2
assert abs(area-3191.054)<.01
for (i,j),n in cnt.items():
 if n==1:
  for t in (i,j):assert min((v[t]-V(u)).length for u in d['vertices'])<.0001
print(k,area,surf,(P['L'].xy-P['R'].xy).length)
src=open('build.py').read()
exec(src[src.index('def replace'):src.index("ribs('05")])
for name,es,r in [('05 Main ribs',main|fold,.046),('06 Cells',edges-main-fold,.013)]:ribs(name,[(v[i],v[j]) for i,j in sorted(es)],r)
d['source_sectors']=d.pop('faces');d.update(nodes={n:list(p) for n,p in P.items()},vertices=list(map(list,v)),triangles=tri,fold_edges=sorted(fold),area_xy=area,area_3d=surf)
json.dump(d,open(k+'/roof.json','w'),indent=1)
for o in O:o.select_set(o.type=='MESH' and o.name[:2].isdigit())
p=os.path.abspath(k+'/SPA-AR15'+k)
b.ops.wm.save_as_mainfile(filepath=p+'.blend',compress=True)
b.ops.export_scene.fbx(filepath=p+'.fbx',use_selection=True,axis_forward='-Z',axis_up='Y')
exec(open('views.py').read())
