import numpy as np,json,math
from pathlib import Path
D=Path(__file__).parent
def outline(d,z):
 Q=np.array([[52-d,27-d],[-52+d,27-d],[-52+d,-22+d],[-32,-27+d],[32,-27+d],[52-d,-22+d]])
 p=[]
 for a,b,c in zip(np.roll(Q,1,0),Q,np.roll(Q,-1,0)):
  r=4.6-d*.65
  u=b+r*(a-b)/math.dist(a,b);v=b+r*(c-b)/math.dist(b,c)
  p.extend([np.r_[(1-t)**2*u+2*t*(1-t)*b+t*t*v,z] for t in np.linspace(0,1,10)])
 return np.array(p)
S=outline(0,10.53);G=outline(3.1,0)
oak=[]
def V(x,y,dx,dy):
 for sign in [-1,1]:
  oak.append([[x+dx*l*sign,y+dy*l*sign,z] for l,z in [(-.37,0),(.37,0),(3.63,8.13),(2.49,8.13)]])
for s in [-1,1]:
 for x in [-44,-26,-9,9,26,44]:
  if s==-1 and abs(x)>40:V(x,-22.35,1,.25*np.sign(x))
  else:V(x,25.4*s,1,0)
 for y in [-15,3,19]:V(50.4*s,y,0,1)
def pt(x,y,z=10.53):return np.array([x,y,z])
Q=np.array([[0,-14],[24,-21],[40,-17],[46,1],[39,18],[19,21],[0,14]])
H=[np.array([pt(-x,y) for x,y in Q[::-1]]),np.array([pt(x,y) for x,y in Q])]
P=[pt(-19.7,-1,15.45),pt(19.7,1,14.95)]
J=pt(0,0,11.52)
hole=np.vstack([H[0][:-1],H[1][:-1]])
def area(q):return .5*abs(sum(x[0]*y[1]-x[1]*y[0] for x,y in zip(q,np.roll(q,-1,0))))
faces=[]
for h,p in zip(H,P):
 for a,b in zip(h,np.roll(h,-1,0)):
  if np.linalg.norm(a-b)>27.99:faces.extend([[a,J,p],[J,b,p]])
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
cams=[([-122,-188,32],[0,0,6],58),([0,-220,10.9],[0,0,6],62),([122,-188,32],[0,0,6],58),([80,180,85],[0,0,5],50),([0,0,200],[0,0,0],55)]
json.dump(dict(outline=S,glass=G,hole=hole,peaks=P,saddle=J,faces=faces,ribs=ribs,panels=panels,oak=oak),open(D/'geometry.json','w'),default=lambda x:x.tolist())
print(area(S),area(hole))
