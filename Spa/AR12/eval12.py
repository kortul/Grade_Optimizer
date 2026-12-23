exec(open('check.py').read().split('for e in')[0])
from matplotlib.path import Path
from scipy.spatial import cKDTree
def pts(p):return np.vstack([np.linspace(x,y,200) for x,y in zip(p,np.roll(p,1,0))])
r=outline(1.92,11.55)[:,:2];q=pts(hole[:,:2])
print(Path(r).contains_points(q).all(),cKDTree(pts(r)).query(q)[0].min())
for e,aim,l in cams[:2]:
 a=pr(S,e);p=pr(P+[J],e);print(e,((p[:,0]-a[:,0].min())/np.ptp(a[:,0])*100).round(1),((p[:,1]-p[2,1])/np.ptp(a[:,0])*100).round(2))
print(np.linalg.norm(Q[1]-Q[0]))
