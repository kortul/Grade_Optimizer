// One dock for optional review tools. No user data is persisted.
export function dock(){
  let root=document.querySelector('#reviewTools');
  if(root)return root;
  root=document.createElement('aside');
  root.id='reviewTools';
  root.setAttribute('aria-label','Инструменты проверки');
  const css=document.createElement('style');
  css.textContent=`
#reviewTools{position:fixed;bottom:14px;right:14px;display:flex;align-items:end;gap:4px;z-index:99999;color:#eef6fa;font:14px/1.5 system-ui}
#reviewTools details{box-sizing:border-box;max-width:calc(100vw - 28px);background:#102334f7;border:1px solid #496072;border-radius:12px;box-shadow:0 6px 24px #08192630}
#reviewTools summary{cursor:pointer;padding:9px 14px;font-weight:650}
#reviewTools details[open]{padding:0 12px 12px;max-height:80dvh;overflow:auto}
#reviewTools details[open] summary{padding-left:0;color:#83e5d7}
#reviewTools:has(details[open]) details:not([open]){display:none}
#reviewTools :is(button,input,select){max-width:100%;font:inherit;margin:4px 0}
#reviewTools :is(select,button){border:1px solid #567283;border-radius:6px;color:white;background:#203d52;padding:6px 9px}
#reviewTools button{cursor:pointer}
#reviewTools label{display:block}
#reviewTools [hidden]{display:none!important}
#reviewTools [data-graphics]{max-width:min(315px,75vw)}
#reviewTools small{display:block;color:#b9ccdb;margin:6px 0}
`;
  document.head.append(css);
  document.body.append(root);
  return root;
}

export function graphics({renderer,view,state,skier,resolve,bench}){
  const root=document.createElement('details');
  root.innerHTML=`<summary>Графика</summary><div data-graphics>
  <label>Профиль отрисовки<br><select aria-label="Профиль отрисовки">
  <option value="Original">Исходный</option><option value="Compatible">Совместимый</option>
  <option value="Standard">Стандартный</option><option value="Presentation">Презентационный</option></select></label>
  <small>Профили ограничивают разрешение. Совместимый также отключает тени. В режиме лыжника действуют дополнительные ограничения.</small>
  <output aria-live="polite"></output><hr>
  <small>Замер занимает около 50 секунд. Верните исходный профиль и не перемещайте камеру.</small></div>`;
  dock().append(root);
  const target=root.querySelector('div'),select=root.querySelector('select');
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
