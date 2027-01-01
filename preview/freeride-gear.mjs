import * as THREE from 'three';

const ink=0x102039, shell=0xff4918, ice=0xfff5dc, alloy=0x97b1c2, graphite=0x243852;

// Group static details by moving part. Each part uses one draw call.
function part(name,material){
  const vertices=[],colors=[];
  function triangle(a,b,c,tint){
    vertices.push(...a,...b,...c);
    const color=new THREE.Color(tint);
    for(let i=0;i<3;i++)colors.push(color.r,color.g,color.b);
  }
  function quad(a,b,c,d,tint){
    triangle(a,b,c,tint);
    triangle(a,c,d,tint);
  }
  function shape(geometry,tint,x,y,z,rx=0,rz=0){
    geometry.rotateX(rx).rotateZ(rz).translate(x,y,z);
    const p=geometry.attributes.position;
    const point=i=>{
      const j=geometry.index?geometry.index.getX(i):i;
      return [p.getX(j),p.getY(j),p.getZ(j)];
    };
    for(let i=0;i<(geometry.index?.count??p.count);i+=3){
      triangle(point(i),point(i+1),point(i+2),tint);
    }
    geometry.dispose();
  }
  const box=(tint,w,h,d,...pose)=>shape(new THREE.BoxGeometry(w,h,d),tint,...pose);
  const oval=(tint,w,h,d,...pose)=>shape(new THREE.SphereGeometry(1,12,8).scale(w,h,d),tint,...pose);
  function finish(){
    const geometry=new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
    geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
    geometry.computeVertexNormals();
    const mesh=new THREE.Mesh(geometry,material);
    mesh.name=name;
    mesh.receiveShadow=true;
    return mesh;
  }
  return {quad,shape,box,oval,finish};
}

function ski(material){
  const {quad,finish}=part('Freeride_Sidecut',material);
  // Longitudinal stations: distance from boot centre, half-width, rocker, topsheet.
  const stations=[
    [-.87,.018,.048,shell],[-.86,.048,.038,shell],[-.81,.062,.015,ice],
    [-.78,.063,.009,ink],[-.64,.064,.002,graphite],[-.48,.06,0,ink],
    [0,.054,.003,ink],[.32,.058,0,shell],[.36,.059,0,ice],[.38,.059,0,ink],
    [.56,.064,0,graphite],[.75,.069,.004,ice],[.78,.07,.006,ink],
    [.82,.071,.01,shell],[.84,.071,.013,ink],[.86,.071,.016,shell],
    [.92,.071,.027,shell],[.98,.065,.044,shell],[1.02,.054,.064,shell],
    [1.05,.034,.084,shell],[1.06,.012,.093,ink]
  ];
  const section=([s,w,y])=>[
    [-w,y-.014,-s],[-w,y+.006,-s],[-w+.005,y+.013,-s],
    [w-.005,y+.013,-s],[w,y+.006,-s],[w,y-.014,-s]
  ];
  let a=section(stations[0]);
  for(let i=1;i<stations.length;i++){
    const b=section(stations[i]);
    const tints=[ink,alloy,stations[i-1][3],alloy,ink,graphite];
    for(let j=0;j<6;j++){
      const k=(j+1)%6;
      quad(a[j],a[k],b[k],b[j],tints[j]);
    }
    a=b;
  }
  for(const end of [section(stations[0]),a]){
    quad(end[0],end[1],end[4],end[5],ink);
    quad(end[1],end[2],end[3],end[4],ink);
  }
  return finish();
}

function binding(material){
  const {box,finish}=part('Alpine_Binding',material);
  box(ink,.104,.032,.46,0,.03,0);
  for(const side of [-1,1]){
    box(alloy,.012,.017,.43,.048*side,.049,0);
    box(graphite,.035,.064,.087,.041*side,.08,-.185,.18);
    box(ice,.023,.013,.043,.041*side,.113,-.18,.18);
  }
  box(ink,.084,.085,.081,0,.085,.166);
  box(shell,.075,.026,.076,0,.119,.205,.48);
  box(shell,.045,.02,.062,0,.066,-.201,.13);
  return finish();
}

function boot(material){
  const {box,oval,shape,finish}=part('POV_Boot',material);
  box(ink,.132,.029,.319,0,.065,-.018);
  oval(ice,.073,.082,.159,0,.119,-.018);
  shape(new THREE.CylinderGeometry(.085,.067,.21,14),graphite,0,.226,0,-.17);
  for(let i=0;i<3;i++){
    box(ink,.148,.026,.033,0,.18+i*.052,-.093+i*.01,-.16);
    box(alloy,.092,.017,.038,0,.18+i*.052,-.096+i*.01,-.16);
  }
  shape(new THREE.CylinderGeometry(.092,.092,.035,14),shell,0,.326,-.02,-.17);
  shape(new THREE.CylinderGeometry(.102,.085,.63,14),ink,0,.395,.289,1.32);
  oval(graphite,.118,.145,.12,0,.464,.573);
  shape(new THREE.CylinderGeometry(.145,.108,1.28,14),ink,0,.475,1.16,1.56);
  return finish();
}

function hand(material,side){
  const {oval,box,shape,finish}=part('POV_Glove',material);
  oval(shell,.103,.096,.27,.078*side,-.06,.255,.24);
  oval(ink,.1,.091,.084,.035*side,-.029,.11);
  oval(graphite,.085,.082,.105,0,0,.012);
  oval(ink,.043,.043,.071,-.065*side,.006,-.023);
  for(let i=0;i<4;i++)oval(ink,.055,.021,.036,0,.053-.033*i,-.063);
  box(ice,.047,.009,.017,0,.08,.019);
  shape(new THREE.CylinderGeometry(.028,.022,.19,12),ink,0,0,-.04);
  shape(new THREE.CylinderGeometry(.026,.028,.012,12),shell,0,.096,-.04);
  return finish();
}

function pole(material){
  const {shape,finish}=part('POV_Pole',material);
  function shaft(tint,top,bottom,length,y){
    shape(new THREE.CylinderGeometry(top,bottom,length,10),tint,0,y,0);
  }
  shaft(shell,.012,.008,1.08,-.54);
  shaft(ink,.014,.013,.19,-.17);
  shaft(ice,.013,.013,.025,-.29);
  shaft(ink,.055,.049,.015,-.99);
  shaft(alloy,.008,.003,.075,-1.11);
  return finish();
}

export function buildFreerideGear(slots){
  const material=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.48,metalness:.09,side:THREE.DoubleSide});
  const rig=new THREE.Group(),pov=new THREE.Group(),arms=new THREE.Group(),feet=new THREE.Group();
  rig.name='Skier_FirstPerson_Skis';
  pov.name='Local_FirstPerson_Gear';
  pov.add(arms,feet);
  const deck=ski(material),mount=binding(material),shoe=boot(material),stick=pole(material);
  const hands=[];
  for(const side of [-1,1]){
    const group=new THREE.Group(),customMount=new THREE.Group(),board=deck.clone();
    customMount.name='Custom_Ski_Model_Mount';
    group.position.x=.18*side;
    group.add(board,mount.clone(),customMount);
    rig.add(group);
    slots.push({group,board,customMount});
    const foot=shoe.clone();
    foot.position.x=group.position.x;
    feet.add(foot);
    const glove=hand(material,side),rod=stick.clone();
    rod.position.z=-.04;
    glove.add(rod);
    hands.push({glove,rod,side});
    arms.add(glove);
  }
  rig.visible=pov.visible=false;
  return {rig,pov,arms,feet,hands};
}
