// Run from test.html inside the app frame, or inject in an automated WebKit session.
export async function test(win){
const {document,performance,PointerEvent}=win
const el=id=>document.getElementById(id)
const check=(condition,message)=>{if(!condition)throw Error(message)}
const paint=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
function pointer(id,kind,x,y,type='mouse'){
  const target=el(id),r=target.getBoundingClientRect()
  target.dispatchEvent(new PointerEvent('pointer'+kind,{
    clientX:r.left+x,clientY:r.top+y,pointerType:type,pointerId:1,bubbles:true
  }))
}

  const scene=el('scene'),plot=el('chart')
  check(el('route').length===22,'queue1')
  await paint()
  const before=scene.toDataURL()
  const original=el('reading').textContent
  pointer('chart','move',100,70)
  await paint()
  check(before!==scene.toDataURL(),'hover')
  pointer('chart','leave',100,70)
  await paint()
  check(original===el('reading').textContent,'hover restore')
  for(const event of ['down','up'])pointer('chart',event,160,50,'touch')
  await paint()
  check(!el('back').disabled,'touch focus')
  el('back').click()
  await paint()
  check(el('back').disabled,'return')
  const restored=scene.toDataURL()
  el('reset').click()
  await paint()
  check(restored===scene.toDataURL(),'camera pose')
  const selected=el('reading').textContent
  const pixels=scene.getContext('2d').getImageData(0,0,scene.width,scene.height).data
  // Find an actual blue route pixel, away from the focused station.
  let found=false
  for(let i=pixels.length-4;i>=0;i-=4)if(pixels[i]===0&&pixels[i+1]===123&&pixels[i+2]===255){
    for(const event of ['down','up'])pointer('scene',event,(i/4%scene.width)*scene.clientWidth/scene.width,
      Math.floor(i/4/scene.width)*scene.clientHeight/scene.height)
    found=true
    break
  }
  await paint()
  check(found&&selected!==el('reading').textContent,'scene pick')
  const picked=el('reading').textContent
  el('queue').value='queue2';el('queue').onchange()
  check(el('route').length===44,'queue2')
  el('queue').value='queue1';el('queue').onchange()
  check(el('reading').textContent===picked,'selection restore')
  el('plus').click()
  await paint()
  const zoomed=plot.toDataURL()
  for(const [kind,x] of [['down',150],['move',50],['up',50]])pointer('chart',kind,x,50,'touch')
  await paint()
  check(zoomed!==plot.toDataURL(),'pan')
  el('all').click()
  check(!performance.getEntriesByType('resource').some(e=>e.name.includes('save')),'unexpected save')
  const times=[]
  for(let i=0;i<30;i++){
    const start=performance.now()
    pointer('chart','move',50+5*i,60)
    await new Promise(resolve=>win.requestAnimationFrame(resolve))
    times.push(performance.now()-start)
  }
  times.sort((a,b)=>a-b)
  return 'OK · '+win.innerWidth+' px · p50 '+times[15]+' ms · p95 '+times[28]+' ms'
}
