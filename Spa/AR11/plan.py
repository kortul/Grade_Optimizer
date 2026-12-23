exec(open('Spa/Genplan/plan.py').read().split('fig,ax')[0])
A=np.array(g['matrix']);T=np.array(g['offset'])
def tr(x):return (x-T)@np.linalg.inv(A)
j=json.load(open('Spa/AR07/Views/geom.json'));M=np.array(j['axes']);O=np.array(j['origin'])+M@[7.5,-35.5];R=np.array([[.8660254,-.5],[.5,.8660254]])
def loc(x):return tr(O+np.array(x)[...,:2]@R.T@M.T)
b=json.load(open('Spa/AR11/geometry.json'));F=loc(b['outline']);C=loc([[-161,-146],[-6,-189]])
U=np.array([[.74,-.6726],[.6726,.74]])*.705675
def m(x):return (x-[883,644])@U
cur={r['id'][5:]:m(tr(np.array(r['points'])[:,[0,2]])) for r in d['curves']}
water=[m(tr(O+np.array(q)[:,:2]@M.T)) for q in j['Water']]
from scipy.spatial import cKDTree
def pts(p):return np.vstack([np.linspace(x,y,100) for x,y in zip(p,p[1:])])
shore=np.vstack([cur['30_4_0'][::-1],cur['30_3_0'][::-1],cur['30_2_0'],cur['30_1_0'][::-1]])
from matplotlib.path import Path
def turn(t):return np.array([[np.cos(t),np.sin(t)],[-np.sin(t),np.cos(t)]])
def pool(x,y,w,h,t):
 u=np.linspace(0,2*np.pi,161)
 return [x,y]+np.c_[w*np.cos(u)*(1+.09*np.sin(3*u)),h*(np.sin(u)*(1+.19*np.cos(3*u))+.2*np.sin(2*u+.8))]@turn(t)
centers=[(-78,91),(-49,65),(-46,86),(-156,69)]
water=[pool(*c,*s) for c,s in zip(centers,[(24,8,-.53),(7,5,-.8),(7,5,.35),(6,4,1.2)])]
trees=np.array([[-169,36],[-170,103],[-146,119],[-122,121],[-91,116],[-60,110],[-32,111],[-29,72],[-32,40],[-45,32],[-51,42],[-87,73],[-120,92],[-145,101],[-146,35],[-169,36]])
beds=[]
for x,y,t,n in [(-104,97,-.52,5),(-85,107,-.53,8),(-64,95,-.53,6),(-36,69,1.57,5),(-47,96,0,6),(-165,69,1.57,6)]:
 for i in range(n):beds.append([x,y]+(np.array([[-.4,-1],[.4,-1],[.4,1],[-.4,1]])+[(i-(n-1)/2)*1.75,0])@turn(t))
for q in [*water,*beds]:
 r=pts(q);dist=lambda p:cKDTree(pts(p)).query(r)[0].min()
 if len(q)>5:print('shore path, roof, central',dist(cur['3_53_0']),dist(m(F)),-8-r[:,0].max())
 if Path(m(F)).contains_points(r).any() or not Path(trees).contains_points(r).all() or (len(q)==4 and any(Path(w).contains_points(r).any() for w in water)):print('conflict',q.mean(0))
fig,ax=plt.subplots(figsize=(10,12));ax.set_aspect('equal');ax.set_xlim(-194,34);ax.set_ylim(212,-57);ax.axis('off')
def fill(p,c,e='none',z=1,w=.7):ax.fill(*p.T,facecolor=c,edgecolor=e,zorder=z,lw=w)
def ln(p,c,w=.7,z=3,ls='-'):ax.plot(*np.array(p).T,color=c,lw=w,zorder=z,ls=ls)
def lab(x,y,s,c='#17394a',size=9,bg='white'):
 ax.text(x,y,s,ha='center',va='center',fontsize=size,color=c,weight='bold',zorder=12,bbox=dict(fc=bg,ec='none',alpha=.94,pad=2))
ax.add_patch(plt.Rectangle((-211,-64),288,350,color='#e4ebdc',zorder=0))
fill(np.vstack([cur['34_119_0'],[250,450],[-350,450]]),'#f4dfb9')
fill(np.vstack([shore,[100,460],[-500,460]]),'#98cbdc')
a=cur['3_53_0'];e=cur['34_119_0']
fill(np.vstack([a[1:][::-1],np.vstack([e[e[:,0]<-8],[-8,np.interp(-8,*e.T)]])[::-1]]),'#d9d3c9')
ax.axhspan(-13,11,color='#ece6dc',zorder=1);ax.axvspan(-8,8,ymin=.27,ymax=.8,color='#ece6dc',zorder=1)
ls=[]
for k,p in cur.items():
 if k.startswith(('SPA','lake4','lake5','lake6','lake7','lake9','lake10','38_11','30_')):continue
 if k.startswith('38_'): 
  if k.split('_')[1] in ['21','24','32','33','20']:fill(p,'#b9aea3','#685c50',3)
  else:ln(p,'#81796e')
 elif k.startswith('lake'):fill(p,'#80bfd1')
 else:ls.append(p)
ax.add_collection(LineCollection(ls,linewidths=.32,colors='#687970',alpha=.82,zorder=2))
for i in range(8,12):fill(cur['30_%d_0'%i],'#77bfd6','#518eaa',4)
ln(shore,'#4188a3',1)
for p in water:fill(p,'#48b7c3','#126f84',4)
for p in [a,e,cur['34_459_0']]:ln(p,'#765f50',1,5)
fill(m(F),'#fffafa','#1c4351',6,1.4)
for f in b['faces']:fill(m(loc(f)),'#539ab4','#215675',7,.6)
rng=np.random.default_rng(27);grove=[]
for u,v in zip(trees[:9],trees[1:10]):
 for t in np.linspace(0,1,int(np.linalg.norm(v-u)/3),endpoint=False):
  q=u+(v-u)*t+rng.uniform(-.8,.8,2)
  if min(np.linalg.norm(q-pt) for pt in np.vstack(beds))<3.6:continue
  grove.append(q)
  ax.add_patch(plt.Circle(q,2.35,color=rng.choice(['#51785c','#719364','#427663']),zorder=5))
for p in beds:fill(p,'#fff5dd','#90613a',7,.48)
for i,(x,y) in enumerate(centers):lab(x,y,str(i+1),'white',9,'#126f84')
lab(-80,-33,'Гостиница H1');lab(-85,-1,'Променад у гостиницы');lab(-113,26,'СПА  /  АР-11');lab(-143,157,'Набережная');lab(-26,161,'ПЛЯЖ',bg='#f4dfb9');lab(-76,195,'О З Е Р О',bg='#98cbdc',size=14)
ax.text(0,75,'Центральный променад',rotation=90,ha='center',va='center',weight='bold',fontsize=9,zorder=11,bbox=dict(fc='white',ec='none'))
ln([[-185,201],[-135,201]],'#183c51',2,8);lab(-160,196,'50 м',bg='#98cbdc')
ax.set_title('АР-11    /    Открытые термы и набережная',loc='left',fontsize=18,pad=13,color='#163747')
for p in [water[0],water[2]]:
 q=pts(p);r=pts(a[1:]);dis,ind=cKDTree(r).query(q);i=dis.argmin();v,w=q[i],r[ind[i]]
 ax.annotate('',v,w,arrowprops=dict(arrowstyle='<->',color='#132f41',lw=1.3),zorder=9)
 lab(*(.32*v+.68*w),('%.1f м'%dis[i]).replace('.',','),size=8)
ax.text(-194,218,'GP26    /    Размеры от края воды до внутренней границы набережной. Коричневым показаны лежаки.',fontsize=9)
for ext in ['png','pdf']:plt.savefig('/mnt/data/AR11-Genplan.'+ext,dpi=190,bbox_inches='tight')
plt.savefig('/tmp/p11.png',dpi=70,bbox_inches='tight')
def local(p):return (((np.array(p)@np.linalg.inv(U)+[883,644])@A+T-O)@M)@R
json.dump(dict(pools=[local(p).tolist() for p in water],trees=local(grove).tolist(),loungers=[local(p).tolist() for p in beds]),open('Spa/AR11/site.json','w'))
