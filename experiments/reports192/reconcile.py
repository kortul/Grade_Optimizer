"""Cross-reader checks on actual Chrome downloads. Run after FULL=1 and #188."""
from pathlib import Path
import fitz,openpyxl,json,re
from collections import defaultdict
root=Path('../export188')
data=json.loads((root/'routes.json').read_text(encoding='utf8'))
book=openpyxl.load_workbook(root/'examples/Svetloe_Run_Concerns.xlsx',read_only=True)
def sheet(k):
 return list(book[k].values)[2:]
def f(v):
 return '—' if v is None else format(v,'.2f').replace('.',',')
def content(path,count):
 doc=fitz.open(path)
 assert len(doc)==count
 texts=[]
 for i,p in enumerate(doc):
  s=p.get_text()
  assert f'{i+1}   /   {count}' in s
  assert 'Местные отметки' in s and data['revision'][:12] in s
  assert not re.search(r'ghp_|C:\\|\|MAYA|sourcePath|ДЕМО',s)
  assert all(p.rect.contains(fitz.Rect(*w[:4])) for w in p.get_text('words'))
  texts.append(s)
 return texts
routes=sheet('Трассы')
assert [r[0] for r in routes]==[r['id'] for r in data['routes']]
assert len(set(r[0] for r in routes))==49
assert len(set(r[1] for r in routes))<len(routes)
assert sum(r[4]=='Да' for r in routes)==17
assert sum(r[2]=='Очередь 2' for r in routes)==27
assert book['Сводка']['B7'].value==data['revision']
brief=content('examples/Svetloe_Executive_Presentation.pdf',8)
assert all(f(book['Сводка'][c].value) in brief[1] for c in ['B14','B15'])
assert all(str(book['Сводка'][c].value) in brief[1].splitlines() for c in ['B9','B11','B12','B13'])
assert data['revision'] in brief[-1]
short=content('examples/Svetloe_Technical_Report.pdf',15)
full=content('review/Svetloe_Technical_Report.pdf',318)
def compact(s):return ''.join(s.split())
def check(pages,title,expected):
 text=compact(''.join(p for p in pages if title in p.splitlines()))
 for row in expected:
  token=compact(' '.join(map(str,row)))
  assert token in text,(title,row)
  text=text.split(token,1)[1]
for pages in [short,full]:
 check(pages,'Ведомость трасс',[[r[1]+'/'+r[3],r[5],*map(f,r[6:9]),f(r[13]),r[15] or '—'] for r in routes])
grades=sheet('Продольные уклоны')
width=sheet('Ширина и поперечный уклон')
screen=sheet('Участки для проверки')
assert [len(x) for x in (grades,width,screen)]==[294,5555,804]
check(full,'Продольные уклоны',[[r[0],r[2],r[3],*map(f,[r[4],r[5],r[7],r[8]])] for r in grades])
check(full,'Парные сечения',[[r[0],*map(f,[*r[2:6],r[7]])] for r in width])
queues={r[0]:r[3] for r in routes}
actual=[r for r in screen if r[6] is not None and not r[2].startswith('Уклон')]
assert str(len(actual)) in brief[5].splitlines()
assert str(sum(r[6] is None for r in screen)) in brief[5].splitlines()
check(full,'Участки для проверки',[[r[1]+'/'+queues[r[0]],r[2],f(r[3]),f(r[4]),f(r[6]),r[7],r[8]] for r in actual])
for name in ['F2','H1','H4']:
 pages=content('examples/Svetloe_Run_Passport_'+name+'.pdf',2 if name=='H4' else 3)
 row=next(r for r in routes if r[1]==name)
 assert all(f(v) in pages[1] for v in row[6:12])
 assert all(f(g[7]) in pages[1] for g in grades if g[0]==row[0])
 if name=='H4':assert 'Нет подтверждённой пары' in pages[0] and 'Ширина не подтверждена' in pages[1]
 else:assert f(row[13]) in pages[2] and str(row[15]) in pages[2]
 if name=='H1':assert 'Общая трасса' in pages[0]
demo=fitz.open('examples/DEMO_Svetloe_Comparison.pdf')[0].get_text()
assert 'ДЕМО' in demo and 'процент не определён' in demo
for r in list(openpyxl.load_workbook(root/'examples/DEMO_Svetloe_Comparison.xlsx').worksheets[0].values)[2:]:
 assert r[0] in demo and str(r[3])+' м³' in demo and (r[4] is None or f(r[4]) in demo)
camera=content('review/Svetloe_Run_Passport_F2.pdf',2)
assert 'Первый участок проверки' in camera[0] and 'Очередь 2'.upper() in camera[0]
assert 'Поперечные сечения' not in ''.join(camera)
print('Reconciled',len(routes),len(grades),len(width),len(actual))
