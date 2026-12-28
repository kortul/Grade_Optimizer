from capture import *
with sync_playwright() as p:
    page=launch(p)
    page.goto('http://127.0.0.1:8179/experiments/forest179/?gl&w=640')
    page.wait_for_function('window.lab!==undefined')
    print(page.evaluate("""()=>{const gl=document.createElement('canvas').getContext('webgl2');return [gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL),!!gl.getExtension('EXT_disjoint_timer_query_webgl2')]}"""))
    print(page.evaluate("""()=>{method.value='CPU';mode.value='optimized';boxes.checked=lod.checked=true;const x=lab.reset();boxes.checked=lod.checked=false;method.value='GPU';return x}"""))
    cfgs=[(path,mode,'standard','128',24) for path in ['skier','overview','drone'] for mode in ['off','existing','single','optimized']]
    cfgs+=[(path,'optimized',profile,size,10) for path in ['skier','overview','drone'] for profile,size in [('standard','64'),('standard','256'),('compatible','128'),('presentation','128')]]
    if 'compatible' in __import__('sys').argv: cfgs=[cfg for cfg in cfgs if cfg[2]=='compatible']
    results=dict(meta=page.evaluate('lab.meta'),rows=[])
    for cfg in cfgs:
        row=page.evaluate('([path,mode,profile,size,n])=>lab.bench({...lab.config(),path,mode,profile,size},n)',cfg)
        print(cfg,round(row['ms'],1),round(row['drawCalls'],1))
        results['rows'].append(row)
        pathlib.Path('compatible.json' if len(cfgs)==3 else 'results.json').write_text(json.dumps(results,indent=2))
