import * as T from 'three/webgpu';
import {positionWorld,normalWorld,cameraPosition,texture,mix,vec3,smoothstep,bumpMap} from 'three/tsl';
import {SkyMesh} from 'three/addons/objects/SkyMesh.js';
import {geographicSunToSceneDirection} from '../../solar-position.v1.js';

// Periodic value noise with a long axis along the wind. No image downloads.
function snowTile(){
  const n=256, data=new Uint8Array(n*n);
  let seed=179;
  const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  const sum=new Float32Array(data.length);
  for(const [w,h,weight] of [[4,12,.44],[12,24,.24],[24,64,.18],[128,128,.14]]){
    const grid=Float32Array.from({length:w*h},random);
    const get=(x,y)=>grid[x%w+w*(y%h)];
    const fade=t=>t*t*(3-2*t);
    for(let i=0;i<sum.length;i++){
      const u=i%n*w/n,v=Math.floor(i/n)*h/n;
      const x=Math.floor(u), y=Math.floor(v), a=fade(u-x), b=fade(v-y);
      const row=j=>get(x,j)*(1-a)+get(x+1,j)*a;
      sum[i]+=weight*(row(y)*(1-b)+row(y+1)*b);
    }
  }
  data.set(sum.map(x=>Math.round(x*255)));
  const map=new T.DataTexture(data,n,n,T.RedFormat);
  map.wrapS=map.wrapT=T.RepeatWrapping;
  map.generateMipmaps=true;
  map.magFilter=T.LinearFilter;
  map.minFilter=T.LinearMipmapLinearFilter;
  map.needsUpdate=true;
  return map;
}

export function winter(scene,sun,fill,center){
  const dome=new SkyMesh();
  dome.scale.setScalar(10000);
  dome.cloudSpeed.value=0;
  dome.frustumCulled=false;
  scene.add(dome);
  const tile=snowTile();
  const uv=positionWorld.xz;
  const broad=texture(tile,uv.div(337)).r;
  const drift=texture(tile,uv.yx.div(79)).r;
  const grain=texture(tile,uv.div(3.2)).r;
  const close=smoothstep(8,85,cameraPosition.sub(positionWorld).length()).oneMinus();
  const slope=smoothstep(.72,.99,normalWorld.y.abs());
  const mask=broad.mul(.42).add(drift.mul(.21)).add(slope.mul(.37));
  const color=mix(vec3(.39,.50,.63),vec3(.99,.99,1),mask);
  const materials=[false,true].map(detail=>{
    const m=new T.MeshStandardNodeMaterial({side:T.DoubleSide});
    m.colorNode=color;
    m.roughnessNode=mask.mul(.16).add(.77);
    if(detail) m.normalNode=bumpMap(grain,close.mul(.012));
    return m;
  });
  // Art directions only. No claim of survey registration or actual sun times.
  const presets={
    day:[250,21,0xffebce,2.65,1.66,.00028,0xc0dbf1,.14],
    low:[277,7,0xffb875,3.8,1.11,.00039,0xeccdbf,.23],
    cloud:[250,18,0xedf5ff,.32,2.26,.00069,0xcdd8e1,.92]
  };
  return (key,active,detail)=>{
    const [az,el,tint,power,ambient,density,haze,coverage]=presets[key];
    const dir=geographicSunToSceneDirection(T,az,el);
    sun.position.copy(center).addScaledVector(dir,2050);
    sun.color.setHex(tint);
    sun.intensity=active?power:1;
    fill.intensity=active?ambient:2.2;
    dome.visible=active;
    dome.sunPosition.value.copy(dir);
    dome.cloudCoverage.value=coverage;
    dome.showSunDisc.value=key==='cloud'?0:1;
    scene.fog=active?new T.FogExp2(haze,density):null;
    return materials[Number(detail)];
  };
}
