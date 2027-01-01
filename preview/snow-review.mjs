// Fixed camera offsets in metres, relative to the published A1 centreline.
export function reviewViews(THREE,curves){
  const line=curves?.find(c=>c.id==='a1'&&c.queue==='queue1');
  if(!line?.points?.length)throw Error('Не найдена ось A1 первой очереди');
  const points=line.points.map(p=>new THREE.Vector3().fromArray(p));
  if(points[0].y<points.at(-1).y)points.reverse();
  const at=t=>points[Math.round(t*(points.length-1))];
  const anchor=at(.42);
  const ahead=at(.44).clone().sub(anchor).normalize();
  const side=new THREE.Vector3().crossVectors(ahead,new THREE.Vector3(0,1,0)).normalize();
  const offset=(d,h,s=0)=>anchor.clone().addScaledVector(ahead,d).addScaledVector(side,s).add(new THREE.Vector3(0,h,0));
  return {anchor,side,views:[
    ['Первое лицо',offset(0,1.65),offset(6,0)],
    ['Третье лицо',offset(-5,3.8),offset(3,0)],
    ['Дрон',offset(-18,24,16),offset(15,0)],
    ['Обзор',offset(-260,340,380),at(.5)]
  ]};
}

export async function reviewSnow({signal,THREE,renderer,scene,camera,sun,stage,curves,before,after}){
  if(signal?.aborted)return;
  const {anchor,side,views}=reviewViews(THREE,curves);
  const materials=new Set();
  stage?.traverseVisible(obj=>{
    for(const m of [obj.material].flat())if(m?.userData?.gradeOptimizerSnowSurface==='corduroy')materials.add(m);
  });
  if(!materials.size)throw Error('Нет видимого покрытия Slopes');
  const panel=document.createElement('dialog');
  panel.style.cssText='position:fixed;inset:0;margin:auto;background:#132638;color:white;width:94vw;height:94vh;overflow:auto;border:none;padding:18px;font:16px system-ui';
  panel.innerHTML='<a href="./" style="float:right;color:white">Выйти</a><strong>A1 · Очередь 1 · Боковой свет 18°</strong><p>Слева — до, справа — после. 800 × 450 на кадр.</p>';
  panel.oncancel=e=>e.preventDefault();
  document.body.append(panel);
  panel.showModal();
  signal?.addEventListener('abort',()=>panel.close(),{once:true});
  const progress=document.createElement('p');
  panel.append(progress);
  const cam=camera.clone();
  cam.aspect=16/9;
  cam.fov=55;
  cam.zoom=1;
  cam.updateProjectionMatrix();
  renderer.setPixelRatio(1);
  renderer.setSize(800,450,false);
  sun.target.position.copy(anchor);
  sun.position.copy(anchor).addScaledVector(side,1000);
  sun.position.y+=1000*Math.tan(Math.PI/10);
  sun.intensity=3;
  for(const [title,eye,target] of views){
    cam.position.copy(eye);
    cam.lookAt(target);
    const row=document.createElement('figure');
    row.style.margin='18px 0';
    row.innerHTML='<figcaption>'+title+'</figcaption>';
    panel.append(row);
    for(const textures of [before,after]){
      progress.textContent='Подготовка кадров · '+title;
      await new Promise(requestAnimationFrame);
      if(signal?.aborted)return;
      for(const m of materials){
        m.map=textures.slopesMap;
        m.bumpMap=textures.bump;
        m.normalMap=textures.normal||null;
        m.needsUpdate=true;
      }
      renderer.render(scene,cam);
      const img=new Image();
      img.src=renderer.domElement.toDataURL();
      img.style.width='50%';
      img.alt=title+(textures===before?' до':' после');
      await img.decode();
      if(signal?.aborted)return;
      row.append(img);
    }
  }

  progress.textContent='Готово · '+(renderer.backend.isWebGPUBackend?'WebGPU':'WebGL 2');
  const move=document.createElement('button');
  move.textContent='Проверить в движении · 2 м вперёд';
  progress.append(' ',move);
  move.onclick=async()=>{
    move.disabled=true;
    const [,eye,target]=views[0];
    const travel=target.clone().sub(anchor).normalize();
    cam.position.copy(eye);
    cam.lookAt(target);
    const canvas=renderer.domElement;
    canvas.style.cssText='display:block;width:min(100%,800px);height:auto;margin:auto';
    progress.after(canvas);
    let start;
    for(let i=0;i<=60;i++){
      const now=await new Promise(requestAnimationFrame);
      if(signal?.aborted)return;
      if(!i)start=now;
      cam.position.copy(eye).addScaledVector(travel,2*i/60);
      renderer.render(scene,cam);
      if(i===60){
        const ms=(now-start)/60;
        move.textContent='Повторить · '+ms.toFixed(1)+' мс/кадр · '+(1000/ms).toFixed(1)+' кадр/с';
      }
    }
    move.disabled=false;
  };
}
