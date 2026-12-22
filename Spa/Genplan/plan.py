"""Diagnostic plan in the original PDF orientation."""
import matplotlib.pyplot as plt,numpy as np,json
from matplotlib.collections import LineCollection
d=json.load(open('clients/alpine-resort/data/parking-curves.json'));g=json.load(open('Spa/Genplan/registration.json'))
fig,ax=plt.subplots(figsize=(16,10));A=np.array(g['matrix']);T=np.array(g['offset'])
def trans(x):return (x-T)@np.linalg.inv(A)
ts=np.array(g['trees']);ax.scatter(*trans(ts[:,:2]).T,s=5,c=np.where(ts[:,2]==99,'#16653c',np.where(ts[:,2]==41,'#c58296','#a0bd88')))
lines=[]
for r in d['curves']:
 x=trans(np.array(r['points'])[:,[0,2]])
 t=r['id'].split('_')[1]
 if t=='SPA':ax.fill(*x.T,color='#eb963e',zorder=4)
 if t.startswith('lake') or t=='30' and r['closed']:ax.fill(*x.T,color='#80c7e4')
 if t=='38' and r['closed']:ax.fill(*x.T,color='#c2b5ac')
 if t=='38':ax.plot(*x.T,color='#433f3c',lw=.8)
 else:lines.append(x)
ax.add_collection(LineCollection(lines,linewidths=.5,colors='#6290a3'))
section=np.array(json.load(open('Spa/Genplan/SkiCenter-section.json')))
ax.add_collection(LineCollection(trans(section),linewidths=1.2,colors='#233340'))
for label,x,y in [('АР-05',728,623),('H1',836,532),('H2',1007,679),('Ски-центр',1041,470),('Парк',910,800)]:
 ax.text(x,y,label,ha='center',va='center',fontsize=12,color='#152a34',weight='bold',bbox=dict(facecolor='white',pad=3,edgecolor='none',alpha=.83),zorder=5)
ax.set(xlim=(365,1190),ylim=(922,322));ax.set_aspect('equal');plt.axis('off')
ax.set_title('Центральная долина    /    05.10.2026      ·      Привязка АР-05',loc='left',size=19,pad=14)
ax.text(365,940,'План в ориентации PDF    •    Оранжевый — существующая посадка АР-05    •    Тёмно-зелёные точки — дополнительное озеленение',size=10)
plt.savefig('Spa/Genplan/plan.png',dpi=166,bbox_inches='tight',pad_inches=.32)
