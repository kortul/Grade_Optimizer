import {session} from './session.mjs';

export function mount(T,OrbitControls,passport){
  const root=document.createElement('details');
  root.style.cssText='position:fixed;bottom:16px;right:16px;z-index:99999;background:#102234;color:#effaff;padding:12px;border-radius:12px;font:14px/1.6 system-ui;max-height:85vh;overflow:auto;max-width:92vw';
  root.innerHTML=`<summary style="cursor:pointer">G · Сверка 0.1</summary>
  <div>Локально · привязка не подтверждена · объёмы скрыты</div>
  <select aria-label="Ревизия"><option>A</option><option>B</option></select>
  <button>Очистить выбор</button>
  <select aria-label="Источник">
    <option value="">Локальные файлы</option>
    <option value="full">ИМИТАЦИЯ · полный паспорт</option>
    <option value="partial">ИМИТАЦИЯ · неполное покрытие</option>
    <option value="missing">ИМИТАЦИЯ · нет значения</option>
    <option value="stale">ИМИТАЦИЯ · старая ревизия</option>
  </select>
  <div data-pass></div>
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
    renderer.setSize(520,520);
    renderer.domElement.style.cssText='width:min(440px,80vw);height:auto;touch-action:none';
    status.nextElementSibling.append(renderer.domElement);
    controls=new OrbitControls(camera,renderer.domElement);
    controls.addEventListener('change',draw);
  }
  const source=root.querySelector('[aria-label="Источник"]');
  const panel=root.querySelector('[data-pass]');
  function render({state,data}){
    panel.dataset.pass=state;
    const labels={empty:'Паспорт недоступен',loading:'Проверка…',invalid:'Ошибка паспорта',
      stale:'Другая ревизия',partial:'Неполное покрытие',missing:'Нет значения',full:'Полные данные'};
    panel.textContent=state==='empty'?labels.empty:'ИМИТАЦИЯ · '+labels[state];
    if(data && ['full','partial','missing'].includes(state)){
      const stations=document.createElement('select');
      stations.setAttribute('aria-label','Станция');
      for(const row of data.stations)
        stations.add(new Option(row.s+' м · ширина '+row.width+' м · '+row.degrees+'°',row.s));
      stations.onchange=()=>api.onStation({runId:data.runId,geometryRevision:data.geometryRevision,
        s:Number(stations.value)});
      panel.append(' · '+data.runId+' · '+data.geometryRevision+' ',stations);
    }
  }
  let demoController;
  const bridge={
    clear(){demoController?.clear();passport?.clear();render({state:'empty'});},
    select(input){return (demoController??passport)?.select(input);}
  };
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
    error(e){status.textContent=e.message==='Q51'?'Для имитации подключите копию #214.':'Проверка не пройдена. Проверьте пакет, масштаб и WebGPU.';},
    show(m,p){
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
  },bridge);
  const forms=['A','B'].map(()=>{
    const form=document.createElement('form');
    form.onsubmit=e=>e.preventDefault();
    form.innerHTML=['Отдельный реестр выбора','Меш','Результат'].map(t=>
      '<label>'+t+' <input type="file" accept=".json"></label><br>').join('')+
      '<label>Контроль, м <input type="number" step="any" min="0"></label>';
    root.querySelector('section').append(form);
    form.oninput=refresh;
    return form;
  });
  function refresh(){
    const form=forms[slot.selectedIndex];
    const mode=source.value;
    forms.forEach(f=>f.hidden=f!==form||!!mode);
    if(root.open && mode)return api.select(async()=>{
      // Only repository fixtures enter this path. Never import from user files.
      const [{demo},{controller}]=await Promise.all([
        import('../g214/demo.mjs'),import('../g214/passport.mjs')
      ]).catch(()=>{throw Error('Q51');});
      demoController??=controller(render);
      await (ready??=init().catch(e=>{ready=null;throw e;}));
      return {...demo(mode),simulation:true};
    });
    const [a,b,c,d]=form.elements;
    const distance=d.valueAsNumber;
    const [registry,mesh,result]=[a,b,c].map(i=>i.files[0]);
    if(!root.open||!registry||!mesh||!result||!(distance>0))return api.clear();
    return api.select(async()=>{
      await (ready??=init().catch(e=>{ready=null;throw e;}));
      return {selection:JSON.parse(await registry.text()),bytes:await mesh.arrayBuffer(),
        fill:JSON.parse(await result.text()),distance};
    });
  }
  root.querySelector('button').onclick=()=>{source.value="";forms[slot.selectedIndex].reset();refresh();};
  slot.onchange=()=>{source.value='';refresh();};
  source.onchange=root.ontoggle=refresh;
  refresh();
  return api;
}
