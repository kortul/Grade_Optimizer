export function distribution(values){
  const a=values.filter(Number.isFinite).sort((a,b)=>a-b)
  if(!a.length)return null
  const p=q=>a[Math.ceil(q*a.length)-1]
  return {n:a.length,mean:a.reduce((x,y)=>x+y)/a.length,p50:p(.5),p95:p(.95),p99:p(.99)}
}
export function summary(run){
  const samples=run.frames.slice(run.warm)
  const stats={callback:distribution(run.callbacks)}
  for(const key of Object.keys(samples[0]))stats[key]=distribution(samples.map(f=>f[key]))
  stats.submissionHz=run.cpuOnly?null:1000/stats.interval.mean
  stats.presentedHz=null
  return stats
}
export function schedule(keys){
  const list=['full',...keys]
  return [...list,...list.reverse()]
}
