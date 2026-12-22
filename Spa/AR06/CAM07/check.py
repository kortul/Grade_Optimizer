import numpy as np,json
from math import sin,cos
D='Spa/AR06/CAM07/'
C=json.load(open(D+'camera.json'))
a,_,b=C['rotation']
R3=np.array([[cos(b),-sin(b),0],[sin(b),cos(b),0],[0,0,1]])@np.array([[1,0,0],[0,cos(a),-sin(a)],[0,sin(a),cos(a)]])
J=json.load(open('Spa/AR06/ar06.json'))
P=np.array(J['P']); A=P.copy();A[:,1]=(A[:,1]-324.8235)/1.3+324.8235
B=np.array(json.load(open('Spa/Genplan/AR05.json')))[:-1];u,_,v=np.linalg.svd((A-A.mean(0)).T@(B-B.mean(0)));R=u@v
def world(p):return (np.array(p)[:,:2]-A.mean(0))@R*.2349+B.mean(0)
spa=world(P)
rows={x['id']:np.array(x['points'])[:,[0,2]] for x in json.load(open('clients/alpine-resort/data/parking-curves.json'))['curves']}
def dist(p,q):
 d=np.diff(q,axis=0);s=p[:,None]-q[:-1];t=np.clip((s*d).sum(2)/np.maximum((d*d).sum(1),1e-12),0,1)
 return np.linalg.norm(s-t[:,:,None]*d,axis=2).min()
def gap(q):
 p=np.vstack([spa,spa[0]])
 return min(dist(p,q),dist(q,p))
def proj(p,z):
 x,y,w=((np.c_[p[:,0],-p[:,1],np.full(len(p),21.92835+z)]-C['camera'])@R3).T
 return np.c_[768-31*1536/36*x/w,512+31*1536/36*y/w]
assert np.max(abs(proj(spa,10.53)-C['roof']))<.51
paths=[]
def draw(p,c):
 paths.append('<polyline fill="none" stroke="'+c+'" points="'+' '.join('%.2f,%.2f'%tuple(i) for i in p)+'"/>')
draw(proj(np.vstack([spa,spa[0]]),10.53),'#ffe400')
for p in J['bases']:draw(proj(world(p),53.1*.2025),'#ff488a')
for p in json.load(open('Spa/AR06/pools6.json')):draw(proj(world(p),.46),'#00ffe6')
for i in range(12):
 q=rows['GP26_30_%s_0'%i];print(i,gap(q),q.mean(0))
 if i>=8:draw(proj(q,0),'#00ffe6')
print('H1',gap(rows['GP26_38_21_0']))
for x,y in C['peaks']:draw([[x-9,y],[x+9,y]],'#ff488a');draw([[x,y-9],[x,y+9]],'#ff488a')
open(D+'check.svg','w').write('<svg xmlns="http://www.w3.org/2000/svg" width="1536" height="1024" stroke-width="3">'+''.join(paths)+'</svg>')
