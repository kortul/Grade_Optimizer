import {batch,defaults} from './screen.js'
import {catalog} from '../passport170/model.js'
const read=async p=>{const bytes=await (await fetch('../../clients/alpine-resort/'+p+'.json',{cache:'no-store'})).arrayBuffer();const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');if(digest!==(p==='slope-optimization'?'c88c6e89da0f5810597d149457aca79a1f3452b7b3ad208ddd6d1ec835d64df9':'96bf099b27addbfa18af1f13e2adae8dc22d45071966ea86af0a652f0c3bb5ce'))throw Error('revision');return JSON.parse(new TextDecoder().decode(bytes))}
const [{curves},{slopes}]=await Promise.all([read('data/slope-curves'),read('slope-optimization')])
const run=batch(curves,slopes)
onmessage=({data})=>{
 if(data.key)postMessage(catalog(curves,slopes,data.q).find(i=>i.key===data.key))
 else postMessage(run(data))
}
postMessage(run(defaults))
