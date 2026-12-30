"""Exercise the candidate writer in an ephemeral Chromium origin, from repo root."""
import os
from pathlib import Path
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from playwright.sync_api import sync_playwright

source = Path('app.analysis.v78.1.js').read_text(encoding='utf8')
writer = source[source.index('async function writeProjectFileToFolder('):source.index('function shareClientWorkspace(')]
server = ThreadingHTTPServer(('127.0.0.1', 0), SimpleHTTPRequestHandler)
Thread(target=server.serve_forever, daemon=True).start()
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('CHROME'))
    page = browser.new_page()
    page.goto(f'http://127.0.0.1:{server.server_port}/analysis-workspace/receiver.mjs')
    legacy = dict(clientId='preview204', settings={'legacy': True}, assets=[
        dict(id='analysis_h_variant_1', phase='analysis', file='models/a.fbx')
    ], dataFiles=dict(parkingCurves='data/parking-curves.json'))
    page.evaluate("""async old => {
        const projectFolderHandle = await navigator.storage.getDirectory();
        const state = {importedAssets:[]};
        const projectFolderWrittenModels = new Map(), projectFolderWrittenSidecars = new Map();
    """ + writer + """
        await writeProjectFileToFolder(projectFolderHandle,'clients/preview204/scene.json',JSON.stringify(old));
        await writeProjectSnapshotToFolder(old.clientId,{...old,assets:[],settings:{...old.settings,changed:true}});
    }""", legacy)
    page.reload()
    reopened = page.evaluate("""async () => {
        let dir = await navigator.storage.getDirectory();
        for (const name of ['clients','preview204']) dir = await dir.getDirectoryHandle(name);
        const file = await (await dir.getFileHandle('scene.json')).getFile();
        return JSON.parse(await file.text());
    }""")
    legacy['settings']['changed'] = True
    assert reopened == legacy, reopened
    print('PASS disposable OPFS manifest, changed settings and retained references')
    browser.close()
server.shutdown()
