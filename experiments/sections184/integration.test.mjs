import assert from 'node:assert/strict'
import {Worker as Thread} from 'node:worker_threads'
import {inspector} from './integration.mjs'
const start=performance.now()
globalThis.Worker=class {
 constructor(url){
   this.thread=new Thread(`
    const {parentPort}=require('node:worker_threads')
    globalThis.onmessage=null
    globalThis.postMessage=m=>parentPort.postMessage(m)
    globalThis.fetch=async p=>new Response(require('node:fs').readFileSync(p))
    import('${url}').then(()=>parentPort.on('message',data=>onmessage({data})))
   `,{eval:true})
   this.thread.on('message',data=>this.onmessage({data}))
 }
 postMessage(m){this.thread.postMessage(m)}
 terminate(){globalThis.done=this.thread.terminate()}
}
let event,exit=0
const viewer=inspector({onCursor:e=>event=e,onExit:()=>exit++})
const line=[[1345.4575,-876.5666402841921],[1616.2921875,-876.5666402841921]]
const a=viewer.section(line,3)
const b=viewer.section(line,3)
await assert.rejects(a,{name:'AbortError'})
const result=await b
assert.equal(result.b.meta.design,'AA')
assert.ok(Math.abs(result.r.known-225.92519045487873)<1e-6)
viewer.select(10,true)
assert.equal(event.xz[0],line[0][0]+10)
assert.equal(event.focus,true)
const {svg,csv}=viewer.export('=1+1<script>')
assert.ok(csv.includes("'=1+1"))
assert.ok(!svg.includes('<script>')&&svg.includes('&lt;script&gt;'))
const before=process.memoryUsage().rss,t=performance.now()
viewer.dispose();viewer.dispose();await globalThis.done
assert.equal(exit,1)
assert.throws(()=>viewer.section(line))
console.log({startupAndTestMs:t-start,disposeMs:performance.now()-t,before,after:process.memoryUsage().rss})
