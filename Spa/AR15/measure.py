import json,math
for k in 'HIJ':
 d=json.load(open(k+'/roof.json'));p=d['nodes']
 print(k,d['area_xy'],d['area_3d'],p['R3'][0]-21,p['B'][1]-p['F'][1])
 for a,end in [('L','L3'),('R','R3')]:
  for side in ['S',end]:
   x,y=p[a],p[side];m=[(2*i+j)/3 for i,j in zip(x,y)];m[2]-=.29
   print(a,side,round(math.dist(x,m)+math.dist(m,y),3))
