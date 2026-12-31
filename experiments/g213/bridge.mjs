import {controller} from '../g214/passport.mjs';
import {demo} from '../g214/demo.mjs';

// This path is only for the bundled vectors. File imports never supply a passport.
export function example(mode) {
  if (!['full','stale','partial','missing'].includes(mode)) throw Error('mode');
  return {...demo(mode), simulation:true};
}

export function passportPanel(root) {
  const box=document.createElement('div');
  box.dataset.passport='G4';
  box.style.cssText='max-width:min(440px,78vw);overflow-wrap:anywhere';
  root.append(box);
  const labels={empty:'',loading:'Проверка…',invalid:'Ошибка проверки',
    stale:'Ревизия не совпадает. Паспорт снят.',partial:'Неполное покрытие',
    missing:'Нет значения',full:'Для сверки'};
  return controller(result=>{
    box.replaceChildren();
    box.dataset.state=result.state;
    box.hidden=result.state==='empty';
    box.textContent=labels[result.state];
    const p=result.data;
    if(!p)return;
    const heading=document.createElement('strong');
    heading.style.display='block';
    heading.textContent='ИМИТАЦИЯ · '+p.runId+' · '+p.geometryRevision+' · '+p.revision;
    const line=document.createElement('div');
    line.textContent='В плане '+p.plan+' м · по склону '+p.surface+' м · '+p.difficulty;
    const station=document.createElement('select');
    station.setAttribute('aria-label','Станция тестового профиля');
    for(const n of p.stations) station.add(new Option(n.s+' м · ширина '+n.width+' м',n.s));
    const detail=document.createElement('div');
    const plot=document.createElement('canvas');
    plot.width=720;plot.height=240;
    plot.style.cssText='display:block;width:100%;height:auto';
    plot.setAttribute('aria-label','Ширина по станциям, м');
    const ctx=plot.getContext('2d');
    station.onchange=()=>{
      ctx.fillStyle='#071a29';ctx.fillRect(0,0,720,240);
      const x=q=>60+600*q.s/p.plan;
      const y=q=>210-175*q.width/Math.max(...p.stations.map(r=>r.width));
      ctx.beginPath();
      for(const q of p.stations)ctx.lineTo(x(q),y(q));
      ctx.strokeStyle='#6bdacc';ctx.lineWidth=4;ctx.stroke();
      ctx.font='23px system-ui';ctx.textAlign='center';
      for(const [i,q] of p.stations.entries()){
        ctx.fillStyle=i===station.selectedIndex?'#ffd477':'#ddebff';
        ctx.beginPath();ctx.arc(x(q),y(q),i===station.selectedIndex?10:5,0,2*Math.PI);ctx.fill();
        ctx.fillText(q.width+' м',x(q),y(q)-14);
        ctx.fillText(q.s+' м',x(q),233);
      }
      const n=p.stations[station.selectedIndex];
      detail.textContent='Уклон '+n.degrees+'° / '+n.percent+' %';
    };
    station.onchange();
    const notes=document.createElement('div');
    notes.textContent=['Профиль условный, без проекции на сетку.',...result.warnings].join(' · ');
    box.append(heading,line,plot,station,detail,notes);
  });
}
