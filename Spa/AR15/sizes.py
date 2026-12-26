# From Spa/AR15: blender -b C/SPA-AR15C.blend -P sizes.py -- H (or I, J)
import bpy as b,json,os,sys,math
from mathutils import Vector as V
from collections import Counter
k=sys.argv[-1]
ratio,sx={'H':(.45,.90),'I':(.38,.83),'J':(.32,.76)}[k]
target=6035*ratio
os.makedirs(k,exist_ok=True)
d=json.load(open('C/roof.json'));P={n:V(p) for n,p in d['nodes'].items()}
sy=target/(3191.054043*sx)
def scale(p):return V((p[0]*sx,7.5+(p[1]-7.5)*sy,p[2]))
for key in P:
 if key not in ('L','R'):P[key]=scale(P[key])
d['vertices']=[list(scale(u)) for u in d['vertices']]
O=b.data.objects
for name,starts in [('01 Ivory fascia',[396,408]),('03 Soffit',[99,210])]:
 obj=O[name];data=obj.data
 normals=[p.normal.copy() for p in data.polygons]
 for start in starts:
  for i,key in enumerate(['B','L1','L2','L3','L4','L5','F','R5','R4','R3','R2','R1']):
   data.vertices[start+i].co.xy=P[key].xy
 data.update()
 assert not data.validate()
 bad=[p.index for p,r in zip(data.polygons,normals) if p.normal.dot(r)<.99 or p.area<.00001]
 print(k,name,bad)
 assert not bad
src0=open('study.py').read()
exec(src0[src0.index('v=[]'):].replace("k=='F'","True").replace('.58*min','.29*min').replace('area-3191.054','area-target'))
