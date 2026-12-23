import numpy as np,json,math
from pathlib import Path
D=Path(__file__).parent
R=np.array([[3**.5/2,-.5],[.5,3**.5/2]])
O=np.array([[-63,-18],[-44,-17],[-21,-22],[-10,-21],[0,-19],[25,-19],[46,-14],[54,0],[50,19],[51,26],[-19,63.]])
def outline(d,z):
 p=[]
 for a,b,c in zip(np.roll(O,1,0),O,np.roll(O,-1,0)):
  x=(a-b)/math.dist(a,b);y=(c-b)/math.dist(b,c)
  r=min(6,.43*math.dist(a,b),.43*math.dist(b,c))
  k=b+d*np.array([x[1]-y[1],y[0]-x[0]])/(1-x@y)
  u=k+r*x;v=k+r*y
  p.extend([np.r_[(1-t)**2*u+2*t*(1-t)*k+t*t*v,z] for t in np.linspace(0,1,9)])
 return np.array(p)
S=outline(0,10.53);G=outline(2.45,0);oak=[]
for a,b in zip(O,np.roll(O,-1,0)):
 L=math.dist(a,b);u=(b-a)/L
 if L<10:continue
 for t in (np.arange(max(1,round(L/17)))+.5)/max(1,round(L/17)):
  p=a+t*(b-a)+1.2*np.array([-u[1],u[0]])
  for sign in [-1,1]:oak.append([np.r_[p+u*l*sign,z] for l,z in [(-.37,0),(.37,0),(3.51,8.13),(2.48,8.13)]])
S=outline(0,11.55)
apothem=21.
angles=np.arange(-3,4)*2*np.pi/7
Q=np.c_[apothem+apothem/np.cos(np.pi/7)*np.cos(angles),7.5+apothem/np.cos(np.pi/7)*np.sin(angles),np.full(7,11.55)]
Q[[0,-1],0]=0
H=[Q[::-1]*[-1,1,1],Q]
P=[np.array([-21,7.5,16.85]),np.array([21,7.5,16.3])]
J=np.array([0,7.5,12.25])
for h in H:assert np.ptp(np.linalg.norm(np.roll(h,1,axis=0)-h,axis=1))<1e-8
hole=np.vstack([H[0][:-1],H[1][:-1]])
def area(q):return .5*abs(sum(x[0]*y[1]-x[1]*y[0] for x,y in zip(q,np.roll(q,-1,0))))
faces=[]
for h,p in zip(H,P):
 for a,b in zip(h,np.roll(h,-1,0)):
  if a[0]==b[0]==0:faces.extend([[a,J,p],[J,b,p]])
  else:faces.append([a,b,p])
faces=np.array(faces);assert len(faces)==16
assert abs(sum(area(f) for f in faces)-area(hole))<.001
def grid(t):
 n=4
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
cams=[([-155,-146,26],[-3,1,6],59),([-118,-220,11],[-5,0,6],64),([111,-188,38],[0,4,6],50),([80,190,85],[0,12,5],43),([-5,21,200],[-5,21,0],50)]
json.dump(dict(outline=S,glass=G,hole=hole,peaks=P,saddle=J,faces=faces,ribs=ribs,panels=panels,oak=oak),open(D/'geometry.json','w'),default=lambda x:x.tolist())
print(area(S),area(hole))
