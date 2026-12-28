"""Loopback-only source overlay. Run with Python 3.9+."""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit
import hashlib, os, sys, webbrowser

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
APP = ROOT / 'app.webgpu.v78.js'
CPU = '--cpu' in sys.argv

def overlay(cpu):
    src = APP.read_text(encoding='utf8')
    assert hashlib.sha256(src.encode()).hexdigest() == '6323e89ce490e74fddf32cbd02cda41c8423c6d9ecb13e57685b44c784680e9d'
    assert 'data-module-url="./app.webgpu.v78.js?v=7"' in (ROOT/'index.html').read_text(encoding='utf8')
    def patch(a,b):
        nonlocal src
        assert src.count(a)==1, a
        src=src.replace(a,b)
    patch('antialias:true,\n  powerPreference', ('forceWebGL:true,' if cpu else 'trackTimestamp:true,')+'antialias:true,\n  powerPreference')
    if cpu:
        patch('if(renderer.backend?.isWebGPUBackend!==true)','if(false)')
    patch('(function loop(){','const lab=makeLab('+str(cpu).lower()+');\n(function loop(){')
    patch('requestAnimationFrame(loop);','requestAnimationFrame(loop); lab.tick();')
    patch('const dt = Math.min(Math.max(rafIntervalMs/1000,0),0.04);','const dt = lab.running ? 1/60 : Math.min(Math.max(rafIntervalMs/1000,0),0.04); lab.begin();')
    for prop in ("opacity","duration"):
        key="appRoot.style.setProperty('--ski-wind-"+prop+"',"
        patch(key,"(window.labWind?document.getElementById('skiWindFx'):appRoot).style.setProperty('--ski-wind-"+prop+"',")
    patch('skierController.update(dt);',"if(!lab.off('physics')) skierController.update(dt);")
    patch('projectAnnotationSystem.update(dt);',"lab.pose(); if(!lab.off('labels'))projectAnnotationSystem.update(dt);")
    patch('if(!MULTIPLAYER_DISABLED_DEMO_MODE)multiplayerClient.update(dt,state.mode);',"if(!lab.off('network')&&!MULTIPLAYER_DISABLED_DEMO_MODE)multiplayerClient.update(dt,state.mode);")
    patch('skiLiftSystem.update(dt,camera);',"lab.lifts(dt);")
    patch('weatherSystem.update(dt,camera.position,',"if(!lab.off('weather'))weatherSystem.update(dt,camera.position,")
    patch('  updateForestBillboards();\n  runtimePerformance','  if(!lab.off("forest"))updateForestBillboards();\n  runtimePerformance')
    patch('cameraOptics.render(dt, weatherSystem.sunGlow, opticsFocusTarget);','' if cpu else 'lab.submit(()=>cameraOptics.render(dt, weatherSystem.sunGlow, opticsFocusTarget));')
    patch('  updateSlopeAnalysisAngleLabelVisibility();\n  updateOptimizerAngleMeshLabels();','  if(!lab.off("labels")){updateSlopeAnalysisAngleLabelVisibility();\n  updateOptimizerAngleMeshLabels();')
    patch('labelRenderer.render(scene,camera);\n  runtimePerformance','labelRenderer.render(scene,camera);}\n  runtimePerformance')
    patch('  runtimePerformance.frameCount++;','  lab.end(now); runtimePerformance.frameCount++;')
    return src+'\n'+(HERE/'probe.js').read_text(encoding='utf8')

def lifts():
    src=(ROOT/'ski-lifts.webgpu.v14.js').read_text(encoding='utf8')
    anchor='for (const batchRecord of this.lodBatchRecords) {\n        this._writeLodBatchMatrices'
    assert src.count(anchor)==1
    return "import {movingBatches} from './experiments/performance179/lift.js';\n"+src.replace(anchor, '''const moving=this.labFast?movingBatches(this,dt):null;
      for (const batchRecord of this.lodBatchRecords) {
        if(moving?.has(batchRecord))continue;
        this._writeLodBatchMatrices''')

def optics():
    src=(ROOT/'camera-optics.webgpu.v7.js').read_text(encoding='utf8')
    anchor='const sceneMrt=mrt({output,velocity});'
    assert src.count(anchor)==1
    return src.replace(anchor,"if(this.labGrade){beauty=scenePass.getTextureNode('output');current=beauty;}else{"+anchor).replace('}else{\n      const sceneMrt=mrt({output,velocity,overlayMask','}}else{\n      const sceneMrt=mrt({output,velocity,overlayMask')

def annotations():
    src=(ROOT/'project-annotations.v2.js').read_text(encoding='utf8')
    anchor='const viewportHeight=Math.max(1,renderer.domElement.clientHeight||720);'
    assert src.count(anchor)==1
    return src.replace(anchor,'if(window.labHidden&&!overview)return;'+anchor)

class Handler(SimpleHTTPRequestHandler):
    def log_message(self,*args): pass
    def end_headers(self):
        self.send_header('Cache-Control','no-store')
        self.send_header('Content-Security-Policy',"connect-src 'self' https://cdn.jsdelivr.net blob: data:")
        super().end_headers()
    def list_directory(self,path):
        return self.send_error(403)
    def do_GET(self):
        if self.headers.get('Host')!=f'127.0.0.1:{self.server.server_port}':
            return self.send_error(403)
        path=urlsplit(self.path).path
        if path in overlays:
            self.send_response(200)
            self.send_header('Content-Type','text/javascript')
            self.end_headers()
            self.wfile.write(overlays[path])
        elif not Path(self.translate_path(path)).resolve().is_relative_to(ROOT) or any(p.startswith('.') for p in Path(self.translate_path(path)).relative_to(ROOT).parts):
            self.send_error(403)
        else: super().do_GET()

if __name__=='__main__':
    os.chdir(ROOT)
    overlays={'/project-annotations.v2.js':annotations().encode(),'/'+APP.name:overlay(CPU).encode(),'/ski-lifts.webgpu.v14.js':lifts().encode(),'/camera-optics.webgpu.v7.js':optics().encode()}
    server=ThreadingHTTPServer(('127.0.0.1',int(os.getenv('PORT','0'))),Handler)
    url=f'http://127.0.0.1:{server.server_port}/experiments/performance179/'
    if CPU: url+='?cpu179'
    print(url,flush=True)
    if '--quiet' not in sys.argv: webbrowser.open(url)
    server.serve_forever()
