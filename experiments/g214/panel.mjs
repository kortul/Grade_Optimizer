import {graph} from '../passport170/view.js';
import {controller} from './passport.mjs';
import {demo} from './demo.mjs';

const el=id=>document.getElementById(id);
const mode=el('mode'), slider=el('station');
const labels={empty:'Выбор сброшен',loading:'Проверка…',invalid:'Ошибка проверки',
  stale:'Устаревшие данные · Показатели сняты',missing:'Нет значения · Объём скрыт',
  partial:'Неполное покрытие · Объём скрыт',full:'Для сверки'};
let draw;
const session=controller(r=>{
  draw=null;
  el('body').hidden=true;
  el('metrics').replaceChildren();
  for(const id of ['detail','focus','notes']) el(id).textContent='';
  el('status').textContent=labels[r.state];
  const p=r.data;
  if(!p) return;
  el('body').hidden=false;
  el('status').textContent+=' · Покрытие '+(100*r.coverage)+' % · '+p.runId+' / '+p.geometryRevision+' / '+p.revision;
  for(const [name,value] of [['В плане',p.plan+' м'],['По поверхности',p.surface+' м'],
    ['Перепад',p.drop+' м'],['Площадь',p.area+' м²'],['Сложность',p.difficulty],
    ...r.volumes.map(x=>['Насыпь · '+x.id,x.fill+' м³'])]){
    const cell=document.createElement('div'),b=document.createElement('b');
    b.textContent=value; cell.append(name,b); el('metrics').append(cell);
  }
  el('notes').textContent=['Рельеф '+p.terrain,...r.warnings,
    ...p.exclusions.map(x=>'Исключено из площади '+x.from+'–'+x.to+' м'),
    ...r.shared.map(x=>x.id+' учтён у '+x.owner)].join(' · ');
  const stations=p.stations;
  const model={nodes:stations.map(n=>({s:n.s,p:n.axis})),
    widths:stations.map(n=>({s:n.s,w:n.width})),at:s=>model.nodes.find(x=>x.s===s)};
  slider.max=stations.length-1;
  slider.value=stations.reduce((i,n,j)=>n.width<stations[i].width?j:i,0);
  draw=()=>{
    const n=stations[+slider.value];
    slider.setAttribute('aria-valuetext',n.s+' м');
    el('focus').textContent=n.s+' м · ширина '+n.width+' м';
    el('detail').textContent=['Высота '+n.axis[1]+' м','Уклон '+n.degrees+'° / '+n.percent+' %',
      '', 'Координаты XYZ · м','Слева '+n.left.join(' / '),'Ось '+n.axis.join(' / '),
      'Справа '+n.right.join(' / '),'','Смещение / высота · м',...n.section.map(x=>x.join(' / '))].join('\n');
    for(const id of ['widths','profile']){
      const canvas=el(id), toS=graph(canvas,model,0,p.plan,n.s,id==='widths');
      canvas.onclick=event=>{
        const s=toS(event.offsetX);
        slider.value=stations.reduce((i,x,j)=>Math.abs(x.s-s)<Math.abs(stations[i].s-s)?j:i,0);
        draw();
      };
    }
  };
  draw();
});
slider.oninput=()=>draw?.();
window.onresize=()=>draw?.();
mode.onchange=()=>session.select(demo(mode.value));
mode.onchange();
