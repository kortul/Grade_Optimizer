/**
 * Normalize the two semantic surface classes used by the Stage 1 Maya FBX.
 * Maya can emit "AngledSlopes" as one compound token, as well as legacy
 * namespaced / pasted aliases such as "zzShapka_Angled" and "pasted__Slopes".
 */
export function classifyStageOneSurfaceKind(name){
  const value=String(name||'')
    .replace(/([a-z0-9])([A-Z])/g,'$1_$2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g,'_');
  const compact=value.replace(/_/g,'');
  if(compact.includes('angled'))return 'angled';
  if(/slopes?/.test(compact))return 'slopes';
  return '';
}

export function hasStageOneSurfaceMaterialPair(names){
  let hasSlopes=false,hasAngled=false;
  for(const name of names||[]){
    const kind=classifyStageOneSurfaceKind(name);
    if(kind==='slopes')hasSlopes=true;
    else if(kind==='angled')hasAngled=true;
    if(hasSlopes&&hasAngled)return true;
  }
  return false;
}

/**
 * Hard-enforce Stage 1's two authored material identities on a loaded asset.
 * Only Mesh.material references and material labels / metadata are changed.
 * BufferGeometry, material groups, primitive ranges and draw topology remain
 * untouched. Call only after identifying a Slopes_Stage1 asset.
 */
export function shareStageOneMaterialsByKind(root,{defaultKind='slopes'}={}){
  const canonicalByKind=new Map();
  let meshCount=0,materialSlots=0,mergedSlots=0,unclassifiedSlots=0;
  const visit=(object,inheritedKind='')=>{
    if(!object)return;
    const objectKind=classifyStageOneSurfaceKind(object.name)||inheritedKind;
    if(object.isMesh&&object.material){
      meshCount++;
      const source=Array.isArray(object.material)?object.material:[object.material];
      const normalized=source.map(material=>{
        if(!material)return material;
        materialSlots++;
        const semanticKind=classifyStageOneSurfaceKind(material.userData?.gradeOptimizerStageOneSurfaceKind);
        const sourceKind=classifyStageOneSurfaceKind(material.userData?.gradeOptimizerFbxSourceMaterialName);
        const displayKind=classifyStageOneSurfaceKind(material.name);
        const kind=semanticKind||sourceKind||displayKind||objectKind||defaultKind||'';
        if(!kind){unclassifiedSlots++;return material;}
        let canonical=canonicalByKind.get(kind);
        if(!canonical){
          canonical=material;
          canonical.name=kind==='angled'?'AngledSlopes':'Slopes';
          canonical.userData={
            ...(canonical.userData||{}),
            gradeOptimizerStageOneSurfaceKind:kind
          };
          canonicalByKind.set(kind,canonical);
        }else if(canonical!==material){
          mergedSlots++;
        }
        return canonical;
      });
      object.material=Array.isArray(object.material)?normalized:normalized[0];
    }
    (object.children||[]).forEach(child=>visit(child,objectKind));
  };
  visit(root);
  const summary={
    materialCount:canonicalByKind.size,materialSlots,mergedSlots,meshCount,unclassifiedSlots,
    materialNames:[...canonicalByKind.values()].map(material=>material.name||'Material')
  };
  if(root){
    root.userData=root.userData||{};
    root.userData.gradeOptimizerStageOneSharedMaterials=summary;
  }
  return summary;
}

/**
 * Keep Stage 1 / Stage 2 Angled surfaces visually black under the WebGPU
 * renderer's physically-based sun. A dark StandardMaterial can still reflect
 * very bright direct/environment lighting, so Angled uses an unlit black
 * material. Slopes remains the original snow/PBR material.
 */
export function enforceStageOneAngledBlackMaterial(THREE, root) {
  const stats = { angledMeshes: 0, angledSlots: 0, replacedMaterials: 0 };
  if (!root?.traverse || typeof THREE?.MeshBasicMaterial !== 'function') return stats;

  let canonicalBlack = null;
  root.traverse(object => {
    if (!object?.isMesh || !object.material) return;

    let inheritedKind = '';
    for (let node = object; node; node = node.parent) {
      const kind = classifyStageOneSurfaceKind(node.name);
      if (kind === 'angled') {
        inheritedKind = 'angled';
        break;
      }
      if (kind === 'slopes' && !inheritedKind) inheritedKind = 'slopes';
    }

    const sourceMaterials = Array.isArray(object.material)
      ? object.material
      : [object.material];
    let meshHasAngled = false;

    const normalized = sourceMaterials.map(source => {
      if (!source) return source;
      const kind =
        classifyStageOneSurfaceKind(source.userData?.gradeOptimizerStageOneSurfaceKind) ||
        classifyStageOneSurfaceKind(source.userData?.gradeOptimizerFbxSourceMaterialName) ||
        classifyStageOneSurfaceKind(source.name) ||
        inheritedKind;
      if (kind !== 'angled') return source;

      meshHasAngled = true;
      stats.angledSlots++;

      if (!canonicalBlack) {
        if (source.isMeshBasicMaterial && source.userData?.gradeOptimizerAngledBlackMaterial === true) {
          canonicalBlack = source;
        } else {
          canonicalBlack = new THREE.MeshBasicMaterial({
            color: 0x000000,
            map: null,
            alphaMap: null,
            // Angled is a thin authored face: it must stay visible from both camera sides.
            side: THREE.DoubleSide ?? source.side ?? THREE.FrontSide,
            opacity: Number.isFinite(Number(source.opacity)) ? Number(source.opacity) : 1,
            transparent: !!source.transparent,
            alphaTest: Number(source.alphaTest) || 0,
            depthTest: source.depthTest !== false,
            depthWrite: source.depthWrite !== false,
            wireframe: !!source.wireframe,
            fog: false,
            toneMapped: false
          });
          canonicalBlack.name = source.name || 'AngledSlopes';
          canonicalBlack.userData = {
            ...(source.userData || {}),
            gradeOptimizerStageOneSurfaceKind: 'angled',
            gradeOptimizerWebGpuStageOneKind: 'angled',
            gradeOptimizerWebGpuFogOverride: 'disabled',
            gradeOptimizerAngledBlackMaterial: true
          };
          stats.replacedMaterials++;
        }
      }

      // Reassert black on subsequent passes, including after saved editor
      // settings have been restored. The material editor can still be used
      // interactively afterwards, but stale saved colors cannot whiten it.
      canonicalBlack.color?.set?.(0x000000);
      canonicalBlack.map = null;
      canonicalBlack.alphaMap = null;
      canonicalBlack.fog = false;
      canonicalBlack.toneMapped = false;
      canonicalBlack.side = THREE.DoubleSide ?? canonicalBlack.side;
      canonicalBlack.shadowSide = THREE.DoubleSide ?? canonicalBlack.shadowSide;
      canonicalBlack.userData = {
        ...(canonicalBlack.userData || {}),
        gradeOptimizerAngledTwoSided: true
      };
      canonicalBlack.needsUpdate = true;
      return canonicalBlack;
    });

    object.material = Array.isArray(object.material) ? normalized : normalized[0];
    if (meshHasAngled) stats.angledMeshes++;
  });

  root.userData = root.userData || {};
  root.userData.gradeOptimizerAngledBlackMaterial = stats;
  return stats;
}
