from form14 import *
import ctypes as ct
from PIL import Image
from reportlab.lib.utils import ImageReader
exec(open('header').read())
draw=ct.CDLL('./z.so').draw
items=json.load(open('mesh.json'))
def view(i,x,y,w,h):
 eye,aim,l=cams[i];v=np.subtract(aim,eye);v=v/np.linalg.norm(v);u=np.cross(v,[0,0,1]) if i!=4 else np.array([1.,0,0]);u/=np.linalg.norm(u);B=np.array([u,np.cross(v,u),v])
 tris=[]
 for name,p,t in items:
  a=np.array(p)[t];n=np.cross(a[:,1]-a[:,0],a[:,2]-a[:,0]);n/=np.maximum(np.linalg.norm(n,axis=1)[:,None],1e-10)
  idx=int(name[:2]) if name[0].isdigit() else 14
  col=np.array(bytes.fromhex('000000 eaf1f4 243747 c88b53 399bca 165373 c5ecf4 365463 192e3c d89e64 b3916b 1e3547 e4f4ff ffffff fdbb43'.split()[idx]).hex() and list(bytes.fromhex('000000 eaf1f4 243747 c88b53 399bca 165373 c5ecf4 365463 192e3c d89e64 b3916b 1e3547 e4f4ff ffffff fdbb43'.split()[idx])))
  light=.78+.3*(n@[-.45,-.55,.7])
  rgb=light[:,None]*col
  if idx==1:rgb=np.clip((.91+.09*(n@[-.45,-.55,.7]))[:,None]*col,0,255)
  if idx==12:rgb=(.85+.17*n[:,2:3])*col
  if idx==4:rgb+=((n@[-.8,-.2,0])*235)[:,None]
  if idx==7:rgb+=np.where(a.mean(1)[:,2:3]>4,19,0)
  m=(a-eye)@B.T;m[:,:,2]=1/m[:,:,2];m[:,:,:2]*=m[:,:,2:] if i!=4 else 1
  tris.append(np.c_[m.reshape(-1,9),rgb.clip(0,255)])
 T=np.vstack(tris);p=T[:,:9].reshape(-1,3,3);q=p[:,:,:2];mi=q.min((0,1));ma=q.max((0,1));scale=min(np.array([w,h])/(ma-mi))*.986
 W,H=np.ceil((ma-mi)*scale*3+4).astype(int);q[:]=(q-mi)*scale*3+2
 im=np.full((H,W,3),255,np.uint8);z=np.zeros((H,W))
 draw(int(W),int(H),len(T),*[ct.c_void_p(b.ctypes.data) for b in (T,im,z)])
 c.drawImage(ImageReader(Image.fromarray(im)),x+(w-W/3)/2,y+(h-H/3)/2,W/3,H/3)
tx(42,950,'Т Е Р М Ы     /     А Р – 1 4                                        А Р Х И Т Е К Т У Р Н А Я   М О Д Е Л Ь',14,teal,1)
tx(42,899,'Термы   /   Архитектурная модель',34,navy,1);tx(1010,907,'Верх кровли     /     +9,68 м',16,grey)
for i,(x,y,w,h,label) in enumerate([(40,570,860,255,'01    Левый угол   /   от бассейнов'),(40,320,860,170,'02    Главный фасад'),(40,32,860,215,'03    Правый угол'),(943,588,455,234,'04    Со стороны гостиницы'),(943,249,455,241,'05    План кровли')]):
 line([(x,y+h+48),(x+w,y+h+48)],rule);tx(x,y+h+17,label,16,teal,1);view(i,x,y,w,h)
tx(943,195,'Профиль по вершинам',18,navy,1)
line([(950,92),(1066,118.5),(1170,95.5),(1274,115.75),(1390,92)],teal,'D9F0F6',1)
for x,y,t in [(1040,132,'+14,98'),(1140,110,'+10,38'),(1240,130,'+14,43')]:tx(x,y,t,14)
tx(943,49,'Эскиз   /   отметки в метрах от уровня пола',14,grey)
c.showPage();c.save()
