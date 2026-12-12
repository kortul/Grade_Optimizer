import assert from 'node:assert/strict';
import { shareStageOneMaterialsByKind, enforceStageOneAngledBlackMaterial } from '../stage-one-materials.v1.js';

function mesh(name,materials,geometry){
  return {name,isMesh:true,material:materials,geometry,children:[]};
}
const slopesA={uuid:'s-a',name:'Slopes',type:'MeshStandardMaterial',roughness:0.92,userData:{}};
const slopesB={uuid:'s-b',name:'pasted__Slopes__02',type:'MeshPhysicalMaterial',roughness:0.2,userData:{gradeOptimizerFbxSourceMaterialName:'MayaNS::Slopes'}};
const angledA={uuid:'a-a',name:'AngledSlopes',type:'MeshPhongMaterial',side:0,userData:{}};
const angledB={uuid:'a-b',name:'pasted__AngledSlopes__03',type:'MeshStandardMaterial',userData:{gradeOptimizerFbxSourceMaterialName:'zzShapka_Angled'}};
const fallback={uuid:'fallback',name:'OpenPBR Material',type:'MeshPhysicalMaterial',userData:{}};
const geometryA={groups:[{start:0,count:600,materialIndex:0},{start:600,count:300,materialIndex:1}]};
const geometryB={groups:[{start:0,count:150,materialIndex:0},{start:150,count:150,materialIndex:1},{start:300,count:60,materialIndex:2}]};
const root={
  name:'Slopes_Stage1',userData:{},
  children:[
    mesh('G1Slope_Mesh_30m',[slopesA,angledA],geometryA),
    mesh('G2Slope_Mesh_20m',[slopesB,angledB,fallback],geometryB)
  ]
};
const groupsBefore=JSON.stringify([geometryA.groups,geometryB.groups]);
const result=shareStageOneMaterialsByKind(root);
const [first,second]=root.children;
assert.equal(result.materialCount,2,'known Stage 1 asset must expose exactly Slopes and AngledSlopes');
assert.equal(result.materialSlots,5);
assert.equal(result.mergedSlots,3);
assert.equal(first.material[0],second.material[0],'all Slopes slots must point to one shared object');
assert.equal(first.material[1],second.material[1],'all AngledSlopes slots must point to one shared object');
assert.equal(first.material[0],slopesA);
assert.equal(first.material[1],angledA);
assert.equal(second.material[2],first.material[0],'unknown Stage 1 slots fall back to Slopes');
assert.equal(first.material[0].name,'Slopes');
assert.equal(first.material[1].name,'AngledSlopes');
assert.equal(JSON.stringify([geometryA.groups,geometryB.groups]),groupsBefore,'material groups must remain unchanged');
assert.deepEqual(root.userData.gradeOptimizerStageOneSharedMaterials,result);
console.log('✓ Stage1 material aliases collapse into exactly two semantic materials');
console.log('✓ original material groups and geometry remain unchanged');

{
  class FakeMeshBasicMaterial {
    constructor(options){
      Object.assign(this,options);
      this.isMeshBasicMaterial=true;
      this.color={value:options.color,set(value){this.value=value;}};
      this.userData={};
    }
  }
  const root={
    name:'Slopes_Stage1',
    userData:{},
    children:[
      first,
      second,
      mesh('S2_A1_Angled',[{name:'MayaNS::Angled',userData:{},side:2}],{groups:[]})
    ],
    traverse(callback){
      const visit=(object,parent=null)=>{
        if(parent)object.parent=parent;
        callback(object);
        (object.children||[]).forEach(child=>visit(child,object));
      };
      visit(this);
    }
  };
  const slopesMaterial=first.material[0];
  const angledMaterial=first.material[1];
  const result=enforceStageOneAngledBlackMaterial(
    {MeshBasicMaterial:FakeMeshBasicMaterial,DoubleSide:2,FrontSide:0},
    root
  );
  const [firstMesh,secondMesh,queue2Mesh]=root.children;
  const firstAngled=firstMesh.material[1];
  const secondAngled=secondMesh.material[1];
  const queue2Angled=Array.isArray(queue2Mesh.material)?queue2Mesh.material[0]:queue2Mesh.material;
  assert.equal(result.angledMeshes,3);
  assert.equal(result.angledSlots,3);
  assert.equal(firstAngled,secondAngled,'all angled material slots must share one canonical black material');
  assert.equal(firstAngled,queue2Angled,'the Queue 2 Angled variant must use the same black profile');
  assert.equal(firstAngled.isMeshBasicMaterial,true,'Angled must be unlit so the 100,000-lux sun cannot wash it out');
  assert.equal(firstAngled.color.value,0x000000);
  assert.equal(firstAngled.side,2,'Angled must render on both front and back faces even when FBX authored FrontSide');
  assert.equal(firstAngled.userData.gradeOptimizerAngledTwoSided,true);
  assert.equal(firstAngled.map,null);
  assert.equal(firstAngled.alphaMap,null);
  assert.equal(firstAngled.fog,false);
  assert.equal(firstAngled.toneMapped,false);
  assert.equal(firstAngled.userData.gradeOptimizerAngledBlackMaterial,true);
  assert.equal(firstMesh.material[0],slopesMaterial,'the normal Slopes surface must remain untouched');
  assert.equal(secondMesh.material[0],slopesMaterial,'the shared snow surface must remain shared');
  assert.notEqual(firstAngled,angledMaterial,'the old lit material must be replaced');

  // Running after editor-config restore must reassert black on that same object.
  firstAngled.color.set(0xffffff);
  firstAngled.side=0;
  enforceStageOneAngledBlackMaterial(
    {MeshBasicMaterial:FakeMeshBasicMaterial,DoubleSide:2,FrontSide:0},
    root
  );
  assert.equal(firstAngled.color.value,0x000000);
  assert.equal(firstAngled.side,2,'repeated asset/config passes must reassert DoubleSide');
  assert.equal(firstMesh.material[1],firstAngled,'repeated load/config passes must reuse the same locked black material');
  console.log('✓ AngledSlopes is unlit black across queues and Slopes keeps its snow material');
}
