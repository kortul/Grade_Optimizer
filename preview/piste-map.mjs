import {Box3, PerspectiveCamera, Vector3} from 'three/webgpu';

// Measure the entire world-space line. Thin only the SVG copy for display.
export function describePiste(option){
  const points=option.curve.points;
  let length=0,run=0;
  const samples=[];
  const stride=Math.ceil(points.length/220);
  for(let i=0;i<points.length;i++){
    const [x,y,z]=points[i];
    if(i){
      const prev=points[i-1];
      const horizontal=Math.hypot(x-prev[0],z-prev[2]);
      run+=horizontal;
      length+=Math.hypot(horizontal,y-prev[1]);
    }
    if(i%stride===0||i===points.length-1)samples.push(new Vector3(x,y,z));
  }
  if(option.reverse)samples.reverse();
  const drop=samples[0].y-samples.at(-1).y;
  return {option,samples,length,drop,grade:Math.atan2(drop,run)*180/Math.PI};
}

// Fit the projected bounds above the selector, leaving the live rider camera untouched.
export function fitPisteCamera(camera,samples,width,height,top,bottom){
  const bounds=new Box3().setFromPoints(samples);
  const target=bounds.getCenter(new Vector3());
  camera.position.set(-.7,1.35,.72).normalize()
    .multiplyScalar(bounds.getSize(new Vector3()).length()).add(target);
  camera.lookAt(target);
  camera.aspect=width/height;
  camera.zoom=1;
  camera.clearViewOffset();
  camera.updateMatrixWorld();
  const projected=new Box3().setFromPoints(samples.map(v=>v.clone().project(camera)));
  const size=projected.getSize(new Vector3());
  const center=projected.getCenter(new Vector3());
  camera.zoom=.89*Math.min(2/size.x,2*Math.max(1,height-top-bottom)/height/size.y);
  camera.setViewOffset(width,height,center.x*camera.zoom*width/2,
    (bottom-top-center.y*camera.zoom*height)/2,width,height);
}

export function createPisteMap(panel,options,previous,ride){
  const camera=new PerspectiveCamera(50,1,1,20000);
  const svg=panel.querySelector('svg');
  const buttons=panel.querySelector('.assist-route-groups');
  const start=panel.querySelector('.piste-start');
  const lines=options.map(describePiste);
  const element=tag=>document.createElementNS(svg.namespaceURI,tag);
  const highlight=element('polyline'),marker=element('circle'),finish=element('circle');
  highlight.classList.add('piste-highlight');
  marker.setAttribute('r',7);
  finish.setAttribute('r',4);
  let current;
  function show(line){
    current?.button.removeAttribute('aria-current');
    current=line;
    line.button.setAttribute('aria-current','true');
    const {option,samples,length,drop,grade}=line;
    highlight.setAttribute('points',line.path.getAttribute('points'));
    for(const [dot,point] of [[marker,samples[0]],[finish,samples.at(-1)]]){
      const [x,y]=project(point);
      dot.setAttribute('cx',x);
      dot.setAttribute('cy',y);
    }
    start.textContent='Спуск '+option.label+' ↘';
    panel.querySelector('.piste-stats').textContent=
      Math.round(length)+' м длина   ·   '+Math.round(drop)+' м перепад   ·   '+grade.toFixed(1).replace('.',',')+'° средний уклон';
  }
  let busy=false;
  async function launch(line){
    if(busy)return;
    busy=true;
    panel.setAttribute('aria-busy','true');
    try{await ride(line.option.slot,line.option);}
    finally{busy=false;panel.removeAttribute('aria-busy');}
  }
  svg.replaceChildren();
  buttons.replaceChildren();
  for(const line of lines){
    const group=element('g');
    const path=line.path=element('polyline');
    line.hit=element('polyline');
    line.hit.classList.add('piste-hit');
    group.append(path,line.hit);
    svg.append(group);
    const button=line.button=document.createElement('button');
    button.type='button';
    button.className='assist-route-button';
    button.textContent=line.option.label;
    button.title='Начать спуск '+line.option.label;
    buttons.append(button);
    for(const node of [button,group]){
      node.addEventListener('pointerenter',()=>show(line));
      node.addEventListener('focus',()=>show(line));
      node.addEventListener('click',()=>launch(line));
    }
  }
  svg.append(highlight,marker,finish);
  const all=lines.flatMap(line=>line.samples);
  let width,height;
  function project(v){
    const p=v.clone().project(camera);
    return [((1+p.x)*width/2).toFixed(1),((1-p.y)*height/2).toFixed(1)];
  }
  function resize(){
    width=panel.clientWidth;
    height=panel.clientHeight;
    if(!width||!height)return;
    fitPisteCamera(camera,all,width,height,panel.querySelector('header').offsetHeight,
      panel.querySelector('footer').offsetHeight);
    for(const line of lines){
      const coordinates=line.samples.map(project).join(' ');
      line.path.setAttribute('points',coordinates);
      line.hit.setAttribute('points',coordinates);
    }
    show(current||lines.find(line=>line.option.label===previous)||lines[0]);
  }
  const observer=new ResizeObserver(resize);
  observer.observe(panel);
  observer.observe(panel.querySelector('footer'));
  resize();
  start.onclick=()=>launch(current);
  return {camera,dispose(){
    observer.disconnect();
    start.onclick=null;
    svg.replaceChildren();
    buttons.replaceChildren();
  }};
}
