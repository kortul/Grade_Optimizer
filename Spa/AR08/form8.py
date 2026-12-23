import numpy as np,json,math
from math import sin,cos,pi
from matplotlib.path import Path
g=json.load(open('Spa/AR07/Views/geom.json'));F=np.array(g['Roof'][0]);G=np.array(g['Glass'][0])
def smooth(Q):
 p=[]
 for a,b,c in zip(np.roll(Q,1,0),Q,np.roll(Q,-1,0)):
  d=min(3,.35*math.dist(a,b),.35*math.dist(b,c))
  u=b+d*(a-b)/math.dist(a,b);v=b+d*(c-b)/math.dist(b,c)
  p.extend([(1-t)**2*u+2*t*(1-t)*b+t*t*v for t in np.linspace(0,1,9)])
 return np.array(p)
S=smooth(F)
a=math.radians(26);rot=np.array([[cos(a),sin(a)],[-sin(a),cos(a)]])
def pt(x,y,z=10.53):return np.r_[np.array([x+1,y])@rot,z]
Q=np.array([[0,-11],[21,-13],[36,-10],[43,4],[33,22],[15,27],[0,21]])
H=[np.array([pt(-x,y) for x,y in Q[::-1]]),np.array([pt(x,y) for x,y in Q])]
P=[pt(-23.5,3.4,15.147),pt(23.5,7,14.155)]
J=pt(0,5,11.32)
hole=np.vstack([H[0][:-1],H[1][:-1]])
def area(q):return .5*abs(sum(x[0]*y[1]-x[1]*y[0] for x,y in zip(q,np.roll(q,-1,0))))
def dist(q,R):
 r=R[:,:2];v=np.roll(r,-1,0)-r;d=q[:,None,:2]-r
 return np.linalg.norm(d-np.clip((d*v).sum(-1)/(v*v).sum(-1),0,1)[:,:,None]*v,axis=2).min()
print(area(F),area(S),area(hole),dist(hole,S),dist(S,hole),dist(F,S))
assert Path(S[:,:2]).contains_points(np.vstack([np.linspace(a,b,101) for a,b in zip(hole,np.roll(hole,1,0))])[:,:2]).all()
for h,p in zip(H,P):
 print(np.linalg.det(np.stack([np.roll(h,-1,0)[:,:2]-h[:,:2],np.roll(h,-2,0)[:,:2]-h[:,:2]],axis=1)))
 assert Path(h[:,:2]).contains_point(p[:2])
def project(p,view):
 if view==0:return p[...,:2]
 eye=np.array([[58,-150,10],[-56,-136,21]][view-1]);v=np.array([0,-9,6])-eye;v=v/np.linalg.norm(v);u=np.cross(v,[0,0,1]);u/=np.linalg.norm(u)
 q=p-eye
 return (q@np.array([u,np.cross(u,v)]).T)/(q@v)[...,None]*[37,36][view-1]*1536/36
for v in (1,2):
 print(project(np.array(P),v),100*np.ptp(project(np.array(P),v)[:,0])/np.ptp(project(S,v)[:,0]))
faces=[]
for h,p in zip(H,P):
 for a,b in zip(h,np.roll(h,-1,0)):
  if np.linalg.norm(a-b)>31.99:faces.extend([[a,J,p],[J,b,p]])
  else:faces.append([a,b,p])
faces=np.array(faces);assert len(faces)==16
assert abs(sum(area(f) for f in faces)-area(hole))<.001
def grid(t):
 n=3
 def node(i,j):return t[0]+(i*(t[1]-t[0])+j*(t[2]-t[0]))/n
 for i in range(n):
  for j in range(n-i):
   for q in [[node(i,j),node(i+1,j),node(i,j+1)]]+([[node(i+1,j+1),node(i,j+1),node(i+1,j)]] if i+j<n-1 else []):
    for k in range(3):yield np.array([(2*q[k]+q[l])/3 for l in [(k+1)%3,(k+2)%3]])
    for a,b in zip(q,q[1:]+q[:1]): yield np.array([(2*a+b)/3,(a+2*b)/3])
# ribs and cell joints
def uniq(segs):
 d={}
 for a,b in segs:d[tuple(sorted((tuple(a.round(6)),tuple(b.round(6)))))]=[a,b]
 return np.array(list(d.values()))
ribs=uniq((a,b) for f in faces for a,b in zip(f,np.roll(f,-1,0)))
panels=uniq(s for f in faces for s in grid(f))
data=dict(outline=S,glass=G,hole=hole,peaks=P,saddle=J,faces=faces,ribs=ribs,panels=panels,oak=g['Supports'],origin=np.array(g['origin'])+np.array(g['axes'])@[7.5,-35.5],axes=g['axes'])
json.dump(data,open('Spa/AR08/geometry.json','w'),default=lambda x:x.tolist())
print('glass inside',Path(S[:,:2]).contains_points(G[:,:2]))
