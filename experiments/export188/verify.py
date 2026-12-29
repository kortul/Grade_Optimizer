import openpyxl,json,zipfile,math
from pathlib import Path
data=json.loads(Path('routes.json').read_text())
routes=data['routes']
sections=json.loads(Path('sections.json').read_text())['sections']
for p in Path('examples').glob('*.xlsx'):
 w=openpyxl.load_workbook(p)
 assert not w._external_links
 with zipfile.ZipFile(p) as z:
  assert not any('vbaProject' in n or 'externalLinks' in n for n in z.namelist())
  assert not any(b'TargetMode="External"' in z.read(n) for n in z.namelist() if n.endswith('.rels'))
 for s in w:
  assert s.freeze_panes in ('A3','C3') and s.auto_filter.ref and s.print_area
  for row in s.rows:
   for c in row:
    assert c.data_type not in ('e','f')
    assert all(t not in str(c.value) for t in ['|MAYA','C:\\','ghp_'])
 print(p.name,[s.max_row-2 for s in w])
 if p.name.startswith('DEMO'):
  assert all(s.title.startswith('ДЕМО') for s in w)
  if 'Comparison' in p.name:
   assert w.worksheets[0]['E5'].value is None
   for r in list(w.worksheets[0].values)[2:]:assert r[3]==r[2]-r[1]
  continue
 assert w['Сводка']['B7'].value==data['revision']
 assert not any('ДЕМО' in str(v) for s in w for row in s.values for v in row)
 q={'Svetloe_Stage1':'queue1','Svetloe_Stage2':'queue2'}.get(p.stem)
 expected=[r for r in routes if not q or q in r['queues']]
 assert w['Сводка']['B9'].value==len(expected)
 assert math.isclose(w['Сводка']['B14'].value,sum(r['length'] for r in expected))
 if p.stem in ('summary','Selection_summary'):
  assert w.sheetnames==['Сводка','Предупреждения']
  continue
 assert 'План, м'==w['Трассы']['G2'].value
 assert w['Трассы'].max_row==len(expected)+2
 for row,r in zip(list(w['Трассы'].values)[2:],expected):
  assert row[0]==r['id'] and row[6]==r['length'] and row[7]==r['ski']
  assert row[13]==(r['minimum'] or {}).get('w')
 if 'Concerns' in p.name:
  assert len(w.worksheets)==8
  for name,expected_rows in [('Продольные уклоны',[(r['id'],g[k]['g']) for r in routes for g in r['grades'] for k in ['min','max'] if k in g]),('Участки для проверки',[(r['id'],None if h.get('reason') else h['value']) for r in routes for h in r['hits']]),('Ширина и поперечный уклон',[(k,v[1]) for k,a in sections.items() for v in a])]:
   col={'Продольные уклоны':7,'Участки для проверки':6}.get(name,3)
   for row,(key,v) in zip(list(w[name].values)[2:],expected_rows,strict=True):
    assert row[0]==key and (row[col]==v or math.isclose(row[col],v,rel_tol=1e-12,abs_tol=1e-10)),(name,row[0],key,row[col],v)


