import * as THREE from 'three';

const V = (x,y,z) => new THREE.Vector3(x,y,z);
const up = V(0,1,0);
const down = V(0,-1,0);
const shell=0xff4816, burnt=0xb62911, gold=0xffaf26, bone=0xfff6df;
const ink=0x101923, nylon=0x213449, slate=0x425971, ice=0xb3cad5, black=0x070b12;

// Sections are [height, half-width, half-depth, depth offset, lateral offset].
// Batch all the panels and trim per moving part into a single indexed surface.
function panels(parent,material) {
  const pos=[],rgb=[],indices=[];
  function vertex(p,color,shade=1){
    const c=new THREE.Color(color).multiplyScalar(shade);
    pos.push(p.x,p.y,p.z);
    rgb.push(c.r,c.g,c.b);
  }
  function loft(color,sections,round=0.8,wrinkles=0,n=20){
    const power=x=>Math.sign(x)*Math.abs(x)**round;
    const base=pos.length/3;
    sections.forEach(([y,w,d,z=0,x=0],j)=>{
      for(let i=0;i<n;i++){
        const a=i*2*Math.PI/n;
        const fold=wrinkles*Math.sin(j*2.7+a*3)*Math.cos(a+j);
        const r=1+fold*0.055;
        vertex(V(x+w*r*power(Math.sin(a)),y+fold*.009,z+d*r*power(Math.cos(a))),color,1+fold*.22);
        if(j){
          const k=base+j*n+i, l=base+j*n+(i+1)%n;
          indices.push(k-n,l-n,k,k,l-n,l);
        }
      }
    });
    const end=base+n*(sections.length-1);
    for(let i=1;i<n-1;i++)indices.push(base,base+i+1,base+i,end,end+i,end+i+1);
  }
  function cord(color,r,...points){
    for(let j=1;j<points.length;j++){
      const a=V(...points[j-1]),b=V(...points[j]);
      const rot=new THREE.Quaternion().setFromUnitVectors(up,b.clone().sub(a).normalize());
      const base=pos.length/3;
      for(const point of [a,b])for(let i=0;i<8;i++){
        const theta=i*Math.PI/4;
        vertex(V(r*Math.sin(theta),0,r*Math.cos(theta)).applyQuaternion(rot).add(point),color);
      }
      for(let i=0;i<8;i++){
        const k=base+i,l=base+(i+1)%8;
        indices.push(k,l,k+8,k+8,l,l+8);
      }
    }
  }
  function finish(){
    const geo=new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
    geo.setAttribute('color',new THREE.Float32BufferAttribute(rgb,3));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    const mesh=new THREE.Mesh(geo,material);
    mesh.receiveShadow=true;
    mesh.frustumCulled=false;
    parent.add(mesh);
  }
  return {loft,cord,finish};
}

function jacket(root,mat){
  const {loft,cord,finish}=panels(root,mat);
  loft(burnt,[[-.067,.202,.159],[-.033,.217,.167],[.025,.209,.162]]);
  loft(shell,[[-.049,.212,.162],[-.023,.225,.173],[.028,.213,.16],[.056,.222,.169],
    [.09,.202,.154],[.139,.216,.164],[.158,.205,.157],[.23,.222,.171],[.329,.242,.177],
    [.405,.259,.163],[.47,.231,.136],[.505,.139,.129]],.86,1);
  loft(burnt,[[.393,.25,.16],[.436,.258,.167],[.476,.216,.145],[.512,.148,.135]]);
  // Folded storm hood and high chin guard
  loft(shell,[[.344,.121,.072,.10],[.398,.176,.105,.108],[.47,.201,.132,.107],
    [.497,.197,.126,.112],[.538,.173,.11,.086]],.9,.8);
  loft(gold,[[.509,.185,.115,.098],[.522,.183,.118,.098],[.536,.159,.103,.096]]);
  loft(burnt,[[.464,.162,.148,-.016],[.53,.145,.154,-.014],[.565,.139,.138,-.008]]);
  cord(ink,.007,[0,-.045,-.168],[0,.09,-.167],[0,.32,-.181],[0,.47,-.15],[0,.56,-.15]);
  // Rescue pack, compression webbing, ice axe loops and woven summit badge
  loft(ink,[[.018,.117,.048,.161],[.049,.163,.093,.173],[.199,.181,.104,.18],
    [.38,.169,.097,.18],[.453,.138,.064,.181],[.469,.087,.045,.18]],.55);
  loft(nylon,[[.046,.117,.059,.219],[.109,.147,.079,.216],[.234,.15,.085,.219],
    [.361,.142,.08,.221],[.42,.114,.064,.218]],.65);
  loft(slate,[[.335,.14,.079,.223],[.355,.145,.086,.222],[.4,.136,.081,.217],[.43,.107,.067,.216]],.6);
  for(const s of [-1,1]){
    cord(ink,.024,[s*.153,.135,.173],[s*.159,.45,.152],[s*.141,.5,.02],
      [s*.151,.457,-.115],[s*.169,.31,-.141],[s*.197,.186,-.094],[s*.177,.114,.118]);
    cord(slate,.007,[s*.11,.068,.271],[s*.121,.207,.291],[s*.108,.336,.289]);
    for(const y of [.113,.291]){
      cord(black,.014,[s*.189,y,.118],[s*.174,y,.244],[s*.099,y+.017,.302]);
      cord(gold,.011,[s*.117,y+.015,.302],[s*.089,y+.019,.308]);
    }
    cord(ice,.005,[s*.058,.25,.305],[0,.314,.308]);
    cord(black,.006,[s*.118,.09,-.151],[s*.159,.23,-.145]);
  }
  cord(bone,.006,[-.036,.25,.307],[.025,.25,.307],[-.008,.29,.308]);
  cord(shell,.005,[-.052,.217,.309],[.052,.217,.309]);
  cord(black,.011,[-.088,.08,.293],[.088,.08,.293]);
  finish();
}

function helmet(root,mat,glass){
  const {loft,cord,finish}=panels(root,mat);
  loft(ink,[[-.176,.10,.103],[-.117,.106,.114,-.017],[-.06,.124,.14], [.037,.119,.133]]);
  loft(bone,[[-.047,.139,.15,.009],[.025,.144,.171,-.007],[.066,.136,.158],
    [.105,.113,.132],[.13,.08,.101],[.145,.04,.055],[.149,.012,.02]],.95);
  loft(black,[[-.06,.137,.159],[-.023,.148,.166],[.009,.148,.17]]);
  loft(shell,[[-.045,.144,.166],[-.015,.15,.17]]);
  loft(ink,[[-.093,.102,.056,-.101],[-.047,.135,.079,-.102],[.012,.133,.076,-.102],[.023,.113,.057,-.103]]);
  for(const s of [-1,1]){
    loft(nylon,[[-.11,.017,.032,.006,s*.115],[-.068,.026,.059,.007,s*.12],[-.025,.023,.058,0,s*.12]]);
    cord(ink,.008,[s*.048,.122,.092],[s*.056,.139,.018],[s*.053,.132,-.064]);
    cord(slate,.005,[s*.094,.076,.113],[s*.111,.077,.089]);
  }
  cord(nylon,.017,[0,-.068,.162],[0,.025,.166]);
  finish();
  const lens=panels(root,glass);
  lens.loft(0x1081ac,[[-.083,.076,.037,-.14],[-.064,.115,.068,-.117],[-.02,.131,.079,-.111],[.012,.123,.074,-.112]]);
  lens.loft(0x96edff,[[-.019,.13,.079,-.113],[-.008,.128,.081,-.111],[.009,.121,.076,-.111]]);
  lens.finish();
}

function leg(hip,knee,boot,mat,s){
  const upper=panels(hip,mat);
  upper.loft(nylon,[[-.492,.07,.08],[-.454,.102,.116],[-.405,.112,.127],[-.354,.106,.131],
    [-.321,.114,.14],[-.281,.114,.135],[-.16,.121,.15],[-.052,.121,.159],[.03,.114,.139],[.074,.089,.092]],.84,.85);
  upper.loft(slate,[[-.294,.037,.082,0,s*.094],[-.259,.045,.09,0,s*.092],[-.12,.039,.096,0,s*.099]],.45,.3);
  upper.cord(ink,.008,[s*.139,-.161,-.077],[s*.139,-.175,.068]);
  upper.finish();
  const lower=panels(knee,mat);
  lower.loft(nylon,[[-.393,.091,.11],[-.368,.104,.118],[-.339,.096,.112],[-.313,.107,.118],
    [-.261,.096,.104],[-.183,.097,.103],[-.145,.105,.118],[-.074,.098,.114],[.012,.105,.119],[.065,.082,.085]],.87,1);
  lower.loft(ink,[[-.394,.096,.111],[-.365,.102,.117]]);
  lower.loft(slate,[[-.118,.074,.042,-.067],[-.032,.094,.067,-.063],[.049,.082,.045,-.068]]);
  lower.finish();
  const foot=panels(boot,mat);
  foot.loft(black,[[.052,.073,.165,-.025],[.091,.076,.165,-.025]],.42);
  foot.loft(bone,[[.083,.074,.159,-.03],[.136,.076,.152,-.031],[.176,.072,.109,.012],[.253,.074,.089,.019]],.58);
  foot.loft(ink,[[.145,.07,.079,.045],[.185,.08,.097,.022],[.264,.078,.099,.009]],.64);
  for(const y of [.172,.229])foot.loft(shell,[[y,.083,.101,.02],[y+.021,.083,.101,.02]],.57);
  foot.finish();
}

function arm(shoulder,elbow,pole,mat,s){
  const sleeve=panels(shoulder,mat);
  sleeve.loft(shell,[[-.37,.057,.063],[-.32,.081,.084],[-.28,.085,.089],[-.245,.074,.081],
    [-.212,.09,.092],[-.129,.09,.104],[-.06,.103,.115],[.011,.092,.103],[.058,.064,.078],[.075,.033,.039]],.9,.85);
  sleeve.loft(bone,[[-.177,.092,.105],[-.15,.095,.107]]);
  sleeve.loft(burnt,[[-.147,.094,.106],[-.123,.095,.109]]);
  sleeve.finish();
  const cuff=panels(elbow,mat);
  cuff.loft(shell,[[-.278,.064,.07],[-.226,.075,.08],[-.185,.068,.071],[-.137,.085,.087],[-.087,.079,.082],[-.04,.086,.087],[.021,.078,.078],[.059,.059,.058]],.86,.9);
  cuff.loft(ink,[[-.295,.064,.066],[-.248,.074,.08],[-.202,.074,.077]]);
  cuff.loft(slate,[[-.259,.075,.081],[-.235,.076,.082]]);
  cuff.finish();
  const hand=panels(pole,mat);
  hand.loft(ink,[[-.072,.043,.049],[-.04,.059,.075],[.028,.057,.074],[.064,.04,.052]],.67);
  hand.cord(slate,.025,[-s*.042,.03,.021],[-s*.053,.018,-.044]);
  hand.loft(black,[[-.175,.017,.016],[.082,.021,.022],[.091,.025,.026]]);
  hand.loft(ink,[[-1.16,.007,.007],[-.153,.012,.012]],1,0,10);
  hand.loft(gold,[[-.51,.011,.011],[-.182,.013,.013]],1,0,10);
  hand.loft(shell,[[-1.086,.03,.03],[-1.078,.055,.055],[-1.067,.034,.034]],1);
  hand.finish();
}

export function createRider(controller){
  const root=new THREE.Group();
  root.name='Third_Person_Skier_Avatar';
  root.visible=false;
  const fabric=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.83});
  const glass=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.15,metalness:.28});
  controller.avatarFadeMaterials=[fabric,glass];
  const joint=(name,parent=root)=>{
    const node=new THREE.Group();
    node.name=name;
    parent.add(node);
    return node;
  };
  controller.avatarPelvis=joint('Skier_Pelvis_Pivot');
  controller.avatarTorso=joint('Skier_Upper_Body');
  controller.avatarPelvisBaseY=controller.avatarTorsoBaseY=.985;
  const seat=panels(controller.avatarPelvis,fabric);
  seat.loft(nylon,[[-.123,.149,.12,.02],[-.073,.203,.158,.016],[.053,.195,.145]],.82);
  seat.finish();
  jacket(controller.avatarTorso,fabric);
  controller.riderHead=joint('Helmet',controller.avatarTorso);
  helmet(controller.riderHead,fabric,glass);
  controller.avatarLegs=[];
  controller.avatarArms=[];
  for(const side of [-1,1]){
    const suffix=side<0?'_Left':'_Right';
    const hip=joint('Skier_Leg'+suffix),knee=joint('Skier_Knee'+suffix),boot=joint('Boot'+suffix);
    leg(hip,knee,boot,fabric,side);
    controller.avatarLegs.push({side,hip,knee,boot});
    const shoulder=joint('Skier_Arm'+suffix),elbow=joint('Skier_Elbow'+suffix),pole=joint('Ski_Pole'+suffix);
    arm(shoulder,elbow,pole,fabric,side);
    controller.avatarArms.push({side,shoulder,elbow,pole});
  }
  return root;
}

// Solve in ski space. The ankle follows the binding and the knee lies on the
// forward side of the hip–ankle chord, with two equal 44 cm segments.
export function poseRider(c,{smooth,speedBlend,turnSide,carve,tuck,brake,airborne,loadShift,landing,jumpTakeoff,push,breathing,suspension}){
  const low=smooth('low',tuck,7),stop=smooth('stop',brake,8),air=smooth('air',airborne,9);
  const reach=smooth('reach',push,12);
  const lean=turnSide*(.24+.76*carve)*(.9+.1*loadShift)*(1-.65*air);
  const flex=.083*speedBlend+.145*low+.069*stop+.114*air+.113*carve+.096*landing-.028*jumpTakeoff;
  const pelvis=c.avatarPelvis,body=c.avatarTorso;
  pelvis.position.set(.387*lean,.985-flex+suspension,.095+.42*flex);
  pelvis.rotation.set(0,.15*lean,-.135*lean);
  const pitch=.314+.161*speedBlend+.394*low-.16*stop+.103*carve+.122*landing+.11*reach;
  body.position.copy(pelvis.position);
  body.position.y+=breathing;
  body.rotation.set(-pitch,.24*lean,-.19*lean,'YXZ');
  body.rotation.reorder('XYZ');
  c.riderHead.position.set(0,.648,-.059);
  c.riderHead.rotation.set(.85*pitch,-.49*turnSide,.13*lean);
  for(const [index,{side:s,hip,knee,boot}] of c.avatarLegs.entries()){
    const ski=c.skiSlots[index].group;
    boot.position.copy(ski.position);
    boot.quaternion.copy(ski.quaternion);
    const ankle=V(0,.174,.017).applyQuaternion(boot.quaternion).add(boot.position);
    hip.position.set(.111*s,0,0).applyQuaternion(pelvis.quaternion).add(pelvis.position);
    const chord=ankle.clone().sub(hip.position);
    const offset=Math.sqrt(Math.max(0,.44**2-chord.lengthSq()/4));
    const bend=V(.25*lean,0,-1).projectOnPlane(chord).normalize();
    knee.position.copy(hip.position).addScaledVector(chord,.5).addScaledVector(bend,offset);
    hip.quaternion.setFromUnitVectors(down,knee.position.clone().sub(hip.position).normalize());
    knee.quaternion.setFromUnitVectors(down,ankle.sub(knee.position).normalize());
  }
  for(const {side:s,shoulder,elbow,pole} of c.avatarArms){
    const inside=s*lean;
    shoulder.position.set(.236*s,.412,0).applyQuaternion(body.quaternion).add(body.position);
    shoulder.rotation.set(.052-.47*low-.81*reach-.27*speedBlend+.21*inside,
      0,s*(.415+.58*air+.37*stop+.33*inside-.146*low));
    elbow.position.set(0,-.318,0).applyQuaternion(shoulder.quaternion).add(shoulder.position);
    elbow.rotation.set(1.09+.73*low-.77*reach-.51*inside+.21*air,0,s*(.226-.35*low+.16*inside));
    pole.position.set(0,-.325,0).applyQuaternion(elbow.quaternion).add(elbow.position);
    // Keep trailing baskets above the local snow plane even at full flex.
    const trail=Math.acos(THREE.MathUtils.clamp((pole.position.y-.039)/1.16,0,1));
    pole.rotation.set(-trail-.08*speedBlend-.25*air-.135*low,0,s*(.23+.17*low+.143*inside+.15*air));
  }
}
