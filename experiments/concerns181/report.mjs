import {readFileSync,writeFileSync} from 'node:fs'
import {batch,defaults} from './screen.js'
const start=performance.now()
const read=p=>JSON.parse(readFileSync('../../clients/alpine-resort/'+p+'.json'))
const {curves}=read('data/slope-curves'),{slopes}=read('slope-optimization')
const parsed=performance.now(),run=batch(curves,slopes),result=run(defaults),end=performance.now()
run({...defaults,flat:3})
console.log(parsed-start,end-parsed,performance.now()-end,process.memoryUsage().heapUsed)
console.log(result.unique,result.routes.filter(r=>!r.minimum).map(r=>r.name))
for(const type of new Set(result.routes.flatMap(r=>r.hits.map(h=>h.type))))console.log(type,result.routes.reduce((a,r)=>a+r.hits.filter(h=>h.type===type).length,0))
writeFileSync('report.json',JSON.stringify({revision:'e10ce0724b6da2ec275ea660a419caebd221ae58',...result},null,1))
