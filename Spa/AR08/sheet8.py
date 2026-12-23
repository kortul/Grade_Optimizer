from form8 import *
F=S
def span(t):return np.ptp(t[:,0])
from reportlab.pdfgen.canvas import Canvas
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.lib.colors import HexColor
import ezdxf
from ezdxf import zoom
for n,s in [('R',''),('B','-Bold')]:pdfmetrics.registerFont(TTFont(n,'/usr/share/fonts/truetype/dejavu/DejaVuSans'+s+'.ttf'))
D='Spa/AR08/';c=Canvas(D+'SPA-AR08.pdf',pagesize=(1440,1000));c.setTitle('Скайлайты терм • АР–08')
navy='112F42';teal='007878';grey='4B6471';rule='CDDADE';gold='C28A54';white='FFFFFF'
def tx(x,y,t,s=14,k=navy,b=0):
 c.setFillColor(HexColor('#'+k));c.setFont('B' if b else 'R',s);c.drawString(x,y,t)
def line(p,k=navy,f=None,w=.8):
 q=c.beginPath();q.moveTo(*p[0])
 for j in p[1:]:q.lineTo(*j)
 if f:q.close();c.setFillColor(HexColor('#'+f))
 c.setStrokeColor(HexColor('#'+k));c.setLineWidth(w);c.drawPath(q,stroke=1,fill=bool(f))
def rect(x,y,w,h,k):line([(x,y),(x+w,y),(x+w,y+h),(x,y+h)],k,k,.1)
def title(t,i,sub):
 tx(42,957,'Т Е Р М Ы    /    А Р – 0 8      +      И С С Л Е Д О В А Н И Е   К Р О В Л И',12,teal,1);tx(1302,957,'%02d    /    02'%i,14,grey,1)
 tx(40,900,t,36,navy,1);tx(42,865,sub,16,grey);line([(42,840),(1398,840)],navy)
 line([(42,55),(1398,55)],rule);tx(42,25,'ЭСКИЗ   /   Все размеры в метрах.   Геометрия для выбора силуэта.   Раскрой ETFE и несущая схема требуют расчёта.',13,grey)
 tx(1240,25,'GRADE OPTIMIZER',13,teal,1)
def draw(i,v,x,y,width):
 T=project(F,v);sc=width/span(T);off=np.array([x-T[:,0].min()*sc,y])
 def pr(p):return project(np.array(p),v)*sc+off
 def z(p,h):return np.r_[p[:2],h]
 def panel(a,b,l,h):return pr([z(a,l),z(b,l),z(b,h),z(a,h)])
 small=width<480;w=.48 if small else .85
 if v:
  for j,(a,b) in enumerate(zip(G,np.roll(G,-1,axis=0))):
   if pr([a,b])[0,0]<pr([a,b])[1,0]:continue
   line(panel(a,b,0,8.13),navy,'304D5C',w)
   for t in np.linspace(0,1,round(np.linalg.norm(a-b)/1.7)+1):
    l=a+t*(b-a);line(pr([l,z(l,8.13)]),'92A7AF',None,w*.55)
   line(pr([z(a,2.72),z(b,2.72)]),navy,None,w)
  for q in g['Supports']:line(pr(q),'996538','E6B77E',w*.5)
  for a,b in zip(F,np.roll(F,-1,axis=0)):
   if pr([a,b])[0,0]>pr([a,b])[1,0]:
    line(panel(a,b,8.13,10.53),'CCD9DE','E4E9E9',.2);line(panel(a,b,8.13,8.49),gold,gold,.2)
 if v!=1:line(pr(F),'77929C','F1F4F4',w)
 for j,t in enumerate(faces):
  q=pr(t);u,r=q[1:]-q[0]
  if u[0]*r[1]-u[1]*r[0]<0:continue
  line(q,'174A68',['A4D4DF','6AAEC2','498CB4','27749D','4F9DC4','6CB8D9','A7D9E3','8DC6DE'][j%8],w)
  for l in grid(t):line(pr(l),'D3F3FC',None,.55)
  line(q[[0,1,2,0]],'215779',None,.88)
title('Два пика, одна поверхность',1,'АР–08    /    Оба вида построены по геометрии модели с камер предыдущей версии. Масштаб по высоте сохранён.')
tx(44,795,'01     ОТ ОЗЕРА    /    37 мм',14,teal,1)
draw(0,1,62,659,1316)
line([(42,525),(1398,525)],rule);tx(44,485,'02     С ЛЕВОГО УГЛА    /    36 мм',14,teal,1)
draw(0,2,58,315,956)
for y,n,label in [(402,'36,3%','От озера   /   в концепте ≈ 36%'),(273,'33,7%','С угла   /   в концепте ≈ 34%')]:
 tx(1060,y,n,32,teal,1);tx(1060,y-30,label,15)
tx(1060,149,'Расстояние между вершинами',14,grey);tx(1060,128,'в долях видимой ширины кровли.',14,grey);tx(1060,107,'Оценка по двум изображениям.',14,grey)
c.showPage()
title('План и продольный профиль',2,'Кровля остаётся плоской. Две зеркальные половины проёма опираются на единый контур из двенадцати сторон.')
draw(0,0,49,448,724)
for y,n,ss in [(770,'01   Посадка в кровлю',['Ось пары развёрнута на 26°. Нижний край','остекления совпадает с верхом кровли','на отметке +10,530. Выступающего борта нет.']),(605,'02   Общая линия стыка',['Два отрезка длиной в плане по 16 м','сходятся на отметке +11,320. Соседние','скаты имеют общие вершины вдоль стыка.']),(440,'03   Силуэт',['Пики +15,147 и +14,155. Их проекции','разнесены на 47,14 м. Дальний и ближний','скаты имеют разные уклоны.'])]:
 tx(836,y,n,20,teal,1)
 for j,t in enumerate(ss):tx(836,y-33-22*j,t,16,grey)
tx(836,270,'ЛОМАНАЯ ЧЕРЕЗ ПИКИ И УЗЕЛ СТЫКА',12,teal,1)
q=np.array([[0,0],[19.5,4.617],[43.05,.79],[66.65,3.625],[86,0]])*6+[840,160]
line(q,teal,'D3ECF4',1)
for a,t in zip(q[1:4],['+15,147','+11,320','+14,155']):tx(a[0]-23,a[1]+14,t,12,navy,1)
tx(836,102,'Белый карниз 2,40 м    /    Площадь проёма 2 753 м²',14,grey)
c.showPage();c.save()
d=ezdxf.new('R2010',setup=True);d.units=6;m=d.modelspace()
for layer,col,arr in [('Roof',7,[S,g['Roof'][1]]),('Faces',4,faces),('Ribs',5,ribs),('Cells',151,panels),('Outline',2,[hole]),('Glazing',8,g['Glass'][1:]),('Oak',32,g['Supports'])]:
 d.layers.add(layer,color=col)
 for a in arr:
  if layer=='Roof':a=S if len(a)==len(S) else S-[0,0,2.4]
  if layer=='Faces':m.add_3dface(a,dxfattribs={'layer':layer})
  else:m.add_polyline3d(a,close=len(a)>2,dxfattribs={'layer':layer})
zoom.extents(m);d.saveas(D+'SPA-AR08.dxf');assert not ezdxf.readfile(D+'SPA-AR08.dxf').audit().errors
