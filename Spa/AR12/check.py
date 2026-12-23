from form12 import *
def pr(p,e):
 v=np.subtract([0,0,7],e);v=v/np.linalg.norm(v);u=np.cross(v,[0,0,1]);u/=np.linalg.norm(u);q=np.array(p)-e
 return (q@np.array([u,np.cross(u,v)]).T)/(q@v)[:,None]
for e in [[-6,-189,11],[-161,-146,32],[-138,-165,27],[-120,-166,26],[-130,-145,24],[-150,-145,24]]:
 a=pr(S,e);p=pr(P+[J],e);print(e,((p[:,0]-a[:,0].min())/np.ptp(a[:,0])*100).round(1),((p[:,1]-p[2,1])/np.ptp(a[:,0])*100).round(2))
