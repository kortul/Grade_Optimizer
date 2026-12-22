import datetime,os,fitz,numpy as np,json,hashlib,glob,uuid,collections,math
from scipy.spatial import cKDTree
from matplotlib.path import Path
import contourpy
from scipy.ndimage import binary_closing,binary_fill_holes,gaussian_filter
from PIL import Image,ImageDraw
pdf=glob.glob('Spa/genplanref/*.pdf')[0]
doc=fitz.open(pdf)
groups=collections.defaultdict(list)
for item in doc[0].get_cdrawings(): groups[item.get('layer')].append(item)
a=list(groups.values())
d=json.load(open(os.environ.get('OLD','parking-curves.json')))
c=d['curves']
P=np.array([np.array(x['rect']).reshape(2,2).mean(0) for x in a[2]])
Q=np.array([np.array(c[j]['points'])[:4,[0,2]].mean(0) for j,_,m,*_ in json.load(open(os.environ.get('INDEX','Spa/UrbanPlan/curves.json'))) if int(m[:2]) in (1,4)])
A=np.eye(2)*25.4/36;T=np.array([-267,-1199])
for j in range(10):
 dist,idx=cKDTree(Q).query(P@A+T);k=dist<max(.2,1.3-j*.2)
 x=P[k];y=Q[idx[k]];u,s,v=np.linalg.svd((x-x.mean(0)).T@(y-y.mean(0)));A=u@v*s.sum()/((x-x.mean(0))**2).sum();T=y.mean(0)-x.mean(0)@A
assert k.sum()>1200
out='Spa/Genplan/'
ar=np.array(json.load(open(out+'AR05.json')))
spa=(ar-T)@np.linalg.inv(A)
def points(x):
 path=[]
 for t,*w in x['items']:
  if t=='qu':
   yield np.array(w[0])[[0,1,3,2,0]];continue
  if t=='re':
   u,v,r,s=w[0];yield np.array([[u,v],[r,v],[r,s],[u,s],[u,v]]);continue
  if path and np.linalg.norm(np.array(path[-1])-w[0])>.01:
   yield np.array(path);path=[]
  if not path:path=[w[0]]
  if t=='l':path.append(w[-1])
  elif t=='c':
   n=int(np.clip(np.ceil(np.sqrt(np.linalg.norm(np.diff(w,axis=0),axis=1).sum()*1.7)),3,48))
   f=np.linspace(0,1,n+1)[1:,None];path.extend(np.hstack([(1-f)**3,3*f*(1-f)**2,3*f*f*(1-f),f**3])@w)
 if path:yield np.array(path)
def simplify(p,eps=.12):
 if len(p)<3:return p
 v=p[-1]-p[0];z=p-p[0];l=np.linalg.norm(z-np.clip(z@v/max(v@v,1e-10),0,1)[:,None]*v,axis=1);i=l.argmax()
 return np.vstack([simplify(p[:i+1],eps)[:-1],simplify(p[i:],eps)]) if l[i]>eps else p[[0,-1]]
def dump(x,p):json.dump(x,open(p,'w'),ensure_ascii=False,separators=(',',':'),allow_nan=False)
rows=[];names=[];info=[];models=[]
def add(label,tag,p,role='',h=0):
 p=np.array(p)
 if len(p)<2:return
 p=p[np.r_[True,np.linalg.norm(np.diff(p,axis=0),axis=1)>.01]]
 if len(p)<2:return
 if np.linalg.norm(p[0]-p[-1])<.17:p[-1]=p[0]
 if len(p)>5:p=simplify(p,.07)
 q=p@A+T
 closed=np.linalg.norm(p[0]-p[-1])<.01
 xyz=[[round(x,4),29.05,round(z,4)] for x,z in q]
 if label not in names:names.append(label)
 sha=hashlib.sha256(json.dumps(xyz).encode()).hexdigest()
 key='GP26_'+tag
 row=dict(id=key,name=label,shapeType='polyline',sourceUuid=str(uuid.uuid5(uuid.NAMESPACE_URL,key)),sourceDigest=sha,closed=bool(closed),points=xyz,sourcePathRef=names.index(label),sourceShapeName=tag,workingGroupRef=0)
 info.append([len(rows),key,label,label,names.index(label),len(p),bool(closed)])
 if role:models.append([key,role,h])
 rows.append(row)
add('SPA AR05','SPA',spa,'lock')
for i in [2,3,4,8,9,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,29,30,31,32,33,34,35,36,37,38,39,40,42]:
 for j,x in enumerate(a[i]):
  if i==38 and j in [8,9,10,16,17,18,19,31]:continue
  for n,p in enumerate(points(x)):
   if len(p)<2:continue
   role='';h=0
   if i==38 and j in [21,24,32,33,6,20,46,47,48,49]:
    role='hotel' if j in [21,24,33] else 'pavilion';h=24 if role=='hotel' else 10
   if i==30 and j>=8:role='cascade'
   if i in (12,13,14,15,16) and np.linalg.norm(p[0]-p[-1])<.17:role='housing';h=[21,18,15,15,12][i-12]
   if i==38 and j==11:
    # Split the podium perimeter at the preserved SPA outline.
    chunks=[]
    for start,end in zip(p,p[1:]):
     v=end-start;cuts=[0.,1.]
     for u,w in zip(spa,spa[1:]):
      B=np.array([v,u-w]).T
      if abs(np.linalg.det(B))<1e-8:continue
      t,b=np.linalg.solve(B,u-start)
      if 0<t<1 and 0<=b<=1:cuts.append(t)
     cuts.sort()
     for t,b in zip(cuts,cuts[1:]):
      if Path(spa).contains_point(start+(t+b)*.5*v):continue
      if not chunks or np.linalg.norm(chunks[-1][-1]-start-t*v)>.01:chunks.append([start+t*v])
      chunks[-1].append(start+b*v)
    for k2,chunk in enumerate(chunks):add(x['layer'],f'{i}_{j}_{n}_part{k2}',chunk)
    continue
   add(x['layer'],f'{i}_{j}_{n}',p,role,h)
# Recover closed pool contours from dense CAD hatch strokes, not from reference renders.
im=Image.new('1',(3300,1900));draw=ImageDraw.Draw(im)
for x in a[0]:
 for t,u,v in x['items']:
  draw.line([(round((i-360)*4),round((j-375)*4)) for i,j in [u,v]],fill=1)
m=gaussian_filter(binary_fill_holes(binary_closing(np.array(im),iterations=3)).astype('f'),2)
for i,p in enumerate(contourpy.contour_generator(z=m).lines(.5)):
 if len(p)<90 or i in (3,8,11,13):continue
 p=p/4+[360,375]
 if np.linalg.norm(p[-1]-p[0])>.1:continue
 if Path(spa).contains_points(p).any():continue
 add('0 озера','lake'+str(i),simplify(p,.35),'pond')
old=np.vstack([next(points(a[38][10])),next(points(a[38][31]))]);free=Path(old)
trees=[]
for i in [27,41]:
 for x in a[i]:
  if len(x['items'])==4 and x['items'][0][0]=='c':
   p=np.array(x['rect']).reshape(2,2).mean(0)
   if not Path(spa).contains_point(p):trees.append([*(p@A+T),i])
rng=np.random.default_rng(26)
for p in rng.uniform([530,540],[825,684],(1800,2)):
 if not free.contains_point(p) or Path(spa).contains_point(p,radius=18) or Path(spa).contains_point(p,radius=-18):continue
 if Path(np.vstack([next(points(a[38][11])),next(points(a[38][11]))[0]])).contains_point(p):continue
 q=p@A+T
 if np.min(np.linalg.norm(np.array(trees)[:,:2]-q,axis=1))>6:trees.append([*q,99])
dump(dict(matrix=A.tolist(),offset=T.tolist(),matches=int(k.sum()),unique=len(set(idx[k])),median=float(np.median(dist[k])),max=float(dist[k].max()),models=models,trees=np.array(trees).round(3).tolist(),pdfSHA256=hashlib.sha256(open(pdf,'rb').read()).hexdigest()),out+'registration.json')
d.update(source='genplan-2026-10-05',sourceScene=pdf,curves=rows,generatedAtUtc=datetime.datetime.now(datetime.timezone.utc).isoformat(),geometryOptimization=dict(algorithm='CAD paths + adaptive Bezier sampling',storedPointCount=sum(len(r['points']) for r in rows)))
d['metadataEncoding'].update(sourcePaths=['|GP26|'+x for x in names],workingGroups=['|GP26'])
dump(d,'clients/alpine-resort/data/parking-curves.json');dump(info,out+'curves.json')
print(len(rows),names.__len__(),d['geometryOptimization'],len(trees),collections.Counter(x[1] for x in models),k.sum(),np.median(dist[k]))
