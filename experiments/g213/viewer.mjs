import {example,passportPanel} from './bridge.mjs';
import {session} from './session.mjs';

export function mount(T,OrbitControls,passport){
  const root=document.createElement('details');
  root.style.cssText='position:fixed;bottom:16px;right:16px;z-index:99999;background:#102234;color:#effaff;padding:12px;border-radius:12px;font:14px/1.6 system-ui;max-height:85vh;overflow:auto;box-sizing:border-box;max-width:calc(100vw - 32px)';
  root.innerHTML=`<summary style="cursor:pointer">G · Сверка 0.1</summary>
  <div>Локально · привязка не подтверждена · объёмы скрыты</div>
  <select aria-label="Ревизия"><option>A</option><option>B</option></select>
  <button>Очистить выбор</button>
  <section></section><output role="status"></output><div></div>
  <label><input type="checkbox" checked> Аналитическая поверхность</label>
  <label><input type="checkbox"> Сетка</label>`;
  document.body.append(root);
  const slot=root.querySelector('select'), status=root.querySelector('output');
  const [surface,wire]=root.querySelectorAll('input');
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(45,1,.01,1000);
  let renderer,controls,object,ready;
  function draw(){
    if(!object)return;
    object.visible=surface.checked;
    object.material.wireframe=wire.checked;
    renderer.render(scene,camera);
  }
  surface.onchange=wire.onchange=draw;
  async function init(){
    if(!navigator.gpu || !await navigator.gpu.requestAdapter()) throw Error('WebGPU');
    renderer=new T.WebGPURenderer({antialias:true});
    await renderer.init();
    if(!renderer.backend.isWebGPUBackend) throw Error('WebGPU');
    renderer.domElement.hidden=true;
    renderer.setSize(520,520);
    renderer.domElement.style.cssText='width:min(440px,80vw);height:auto;touch-action:none';
    status.nextElementSibling.append(renderer.domElement);
    controls=new OrbitControls(camera,renderer.domElement);
    controls.addEventListener('change',draw);
  }
  const mode=document.createElement('select');
  mode.setAttribute('aria-label','Источник G');
  for(const [key,label] of Object.entries({files:'Локальные файлы',full:'Тест G4',stale:'Тест · другая ревизия',partial:'Тест · неполное покрытие',missing:'Тест · нет значения'}))
    mode.add(new Option(label,key));
  const option=document.createElement('label');
  const preview=document.createElement('input');
  preview.type='checkbox';
  option.append(preview,' Учебная сетка 3D · отдельно от профиля');
  slot.after(mode,option);
  preview.onchange=refresh;
  const api=session({
    reset(){
      status.textContent='';
      if(renderer)renderer.domElement.hidden=true;
      if(object){
        scene.remove(object);
        object.geometry.dispose();
        object.material.dispose();
        object=null;
      }
    },
    error(){status.textContent='Проверка не пройдена. Проверьте пакет, масштаб и WebGPU.';},
    show(m,p){
      if(mode.value!=='files' && !preview.checked){
        status.textContent='ИМИТАЦИЯ · проверка паспорта без 3D-привязки';
        return;
      }
      const geo=new T.BufferGeometry();
      const positions=new Float32Array(m.vertices.flat().map(x=>x*m.metersPerUnit));
      if(!positions.every(Number.isFinite))throw Error('range');
      geo.setAttribute('position',new T.BufferAttribute(positions,3));
      geo.setIndex(m.triangles.flat());
      geo.computeBoundingSphere();
      const {center,radius}=geo.boundingSphere;
      if(!(radius>0))throw Error('radius');
      object=new T.Mesh(geo,new T.MeshNormalMaterial({side:T.DoubleSide}));
      geo.computeVertexNormals();
      scene.add(object);
      controls.target.copy(center);
      camera.position.set(1,2,1).normalize().multiplyScalar(3*radius).add(center);
      camera.near=radius/1000;
      camera.far=radius*100;
      camera.updateProjectionMatrix();
      controls.update();
      renderer.domElement.hidden=false;
      draw();
      status.textContent=[p.simulation?'ИМИТАЦИЯ':'Непроверенный пакет',p.runId,p.geometryRevision,'Контроль '+p.length+' м','Покрытие '+(100*p.coverage).toFixed(2)+'%',...p.warnings].join(' · ');
    }
  },passport ?? passportPanel(root));
  const forms=['A','B'].map(()=>{
    const form=document.createElement('form');
    form.onsubmit=e=>e.preventDefault();
    form.innerHTML=['Отдельный реестр выбора','Меш','Результат'].map(t=>
      '<label>'+t+' <input type="file" accept=".json" style="max-width:100%"></label><br>').join('')+
      '<label>Контроль, м <input type="number" step="any" min="0"></label>';
    root.querySelector('section').append(form);
    form.oninput=refresh;
    return form;
  });
  function refresh(){
    const form=forms[slot.selectedIndex];
    const local=mode.value==='files';
    option.hidden=local;
    if(local)preview.checked=false;
    surface.disabled=wire.disabled=!local && !preview.checked;
    forms.forEach(f=>f.hidden=!local || f!==form);
    if(!root.open)return api.clear();
    if(!local){
      const key=mode.value;
      return api.select(async()=>{
        if(preview.checked)await (ready??=init().catch(e=>{ready=null;throw e;}));
        return example(key);
      });
    }
    const [a,b,c,d]=form.elements;
    const distance=d.valueAsNumber;
    const [registry,mesh,result]=[a,b,c].map(i=>i.files[0]);
    if(!registry||!mesh||!result||!(distance>0))return api.clear();
    if(registry.size>1048576||result.size>1048576||mesh.size>67108864){api.clear();status.textContent="Превышен размер файла";return;}
    return api.select(async()=>{
      await (ready??=init().catch(e=>{ready=null;throw e;}));
      return {selection:JSON.parse(await registry.text()),bytes:await mesh.arrayBuffer(),
        fill:JSON.parse(await result.text()),distance};
    });
  }
  root.querySelector('button').onclick=()=>{forms[slot.selectedIndex].reset();mode.value='files';refresh();};
  slot.onchange=()=>{mode.value='files';refresh();};
  mode.onchange=refresh;
  root.ontoggle=()=>{if(!root.open){mode.value='files';refresh();}else if(mode.value==='files')refresh();};
  refresh();
  return api;
}
