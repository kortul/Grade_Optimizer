export function graphics({renderer,view,state,skier,resolve,bench}){
  const root=document.createElement('details');
  root.id='graphicsSettings';
  const style=document.createElement('style');
  style.textContent=`
#graphicsSettings{margin:8px 0;border-top:1px solid #ffffff20;font:13px/1.45 system-ui;color:#eaf2f8}
#graphicsSettings summary{cursor:pointer;padding:9px 0;font-weight:600}
#graphicsSettings select,#graphicsSettings button{width:auto;height:auto;max-width:100%;margin:4px 4px 4px 0;background:#203748;color:inherit;font:inherit;border:1px solid #496072;border-radius:6px;padding:6px 9px}
#graphicsSettings select{width:100%}
#graphicsSettings small,#graphicsSettings output{display:block;color:#b9ccdb;margin:5px 0}
#graphicsSettings details{color:#b9ccdb;font-size:12px}
`;
  document.head.append(style);
  root.innerHTML=`<summary>Графика</summary><div data-graphics>
  <label>Профиль отрисовки<br><select aria-label="Профиль отрисовки">
  <option value="Original">Исходный</option><option value="Compatible">Совместимый</option>
  <option value="Standard">Стандартный</option><option value="Presentation">Презентационный</option></select></label>
  <small>Профили ограничивают разрешение. Совместимый также отключает тени. В режиме лыжника действуют дополнительные ограничения.</small>
  <details><summary>Диагностика производительности</summary><output aria-live="polite"></output>
  <small>Замер занимает около 50 секунд. Верните исходный профиль и не перемещайте камеру.</small></details></div>`;
  document.querySelector('#weatherStatus').before(root);
  const target=root.querySelector('details'),select=root.querySelector('select');
  const output=root.querySelector('output');
  const controls=bench(target);
  let shadows;
  function refresh(){
    select.disabled=skier()||controls.busy()||!state.root;
    controls.lock(select.value!=='Original'||skier());
    output.textContent='Масштаб пикселей × '+renderer.getPixelRatio().toFixed(2);
  }
  select.onchange=()=>{
    if(shadows===undefined)shadows=renderer.shadowMap.enabled;
    renderer.shadowMap.enabled=select.value==='Compatible'?false:shadows;
    renderer.setPixelRatio(resolve());
    renderer.setSize(view.clientWidth,view.clientHeight,false);
    if(select.value==='Original')shadows=undefined;
    refresh();
  };
  root.ontoggle=refresh;
  return {cap:()=>controls.caps[select.value],frame(now,calls){
    controls.frame(now,calls);
    if(root.open && (select.disabled!==(skier()||controls.busy()||!state.root)))refresh();
  }};
}
