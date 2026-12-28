from capture import *
import sys
with sync_playwright() as p:
    gpu='gpu' in sys.argv
    page=launch(p,gpu)
    page.goto('http://127.0.0.1:8179/experiments/forest179/?w=640'+('' if gpu else '&gl'))
    page.wait_for_timeout(3000)
    print(page.locator('#stats').inner_text())
    page.wait_for_function('window.lab!==undefined',timeout=15000)
    for path in ['overview','skier','drone']:
        for mode in ['existing','single','optimized']:
            result=page.evaluate('([p,m])=>{path.value=p;mode.value=m;return lab.reset()}',[path,mode])
            print(path,mode,result)
            if mode=='existing':
                assert result['bytes']==39680 and result['submitted']==620
                view=result['inView']
            else:
                assert result['bytes']==0 and result['inView']==view
                assert 0<result['submitted']<=620
            page.wait_for_timeout(350)
            page.locator('canvas').screenshot(path=('gpu-' if gpu else '')+path+'-'+mode+'.jpg',quality=90)

    if not gpu:
        data=page.evaluate('''()=>['overview','skier','drone'].flatMap(path=>
          ['existing','single','optimized'].map(mode=>lab.replay({...lab.config(),path,mode})))''')
        pathlib.Path('cpu.json').write_text(json.dumps(data,indent=2))
        assert all(r['bytes']==0 for r in data if r['mode']!='existing')
        assert page.evaluate('''async()=>{samples.value=3;const d=await lab.run(true);return d.rows.length}''')==9
