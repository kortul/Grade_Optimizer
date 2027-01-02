import * as THREE from 'three/webgpu';
import {
  pass, mrt, output, velocity, uniform, vec2, vec3, vec4, int,
  screenUV, texture, convertToTexture, renderOutput
} from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { motionBlur } from 'three/addons/tsl/display/MotionBlur.js';
import { chromaticAberration } from 'three/addons/tsl/display/ChromaticAberrationNode.js';
import { film } from 'three/addons/tsl/display/FilmNode.js';
import { lensflare } from 'three/addons/tsl/display/LensflareNode.js';
import { lensDirt } from 'three/addons/tsl/display/lensDirt.js';
import { dof } from 'three/addons/tsl/display/DepthOfFieldNode.js';
import { resolveMaxResolutionPixelRatio } from './render-performance.v1.js';

/**
 * Production WebGPU camera optics.
 * The scene is rendered once into a TSL pass; optional lens effects are
 * composed as nodes and rebuilt only when an effect is switched on or off.
 * Slider changes update uniforms and do not rebuild the shader graph.
 */
export class CameraOptics {
  constructor({renderer,scene,camera,width=1,height=1}){
    this.renderer=renderer;
    this.scene=scene;
    this.camera=camera;
    this.width=Math.max(1,width);
    this.height=Math.max(1,height);
    this.enabled=true;
    this.composerFailed=false;
    this.composerFailureReason='';
    this.quality='balanced';
    this._disposed=false;
    this._performanceProfile='default';

    // Legacy pass handles are kept because the main app uses them when
    // entering/leaving the performance-oriented skier render profile.
    this.bloomPass={enabled:false};
    this.bokehPass={enabled:false};
    this.lensPass={enabled:true};

    this._preferences={
      bloomEnabled:false,
      bokehEnabled:false,
      flareEnabled:false,
      dirtEnabled:false,
      vignetteEnabled:false,
      chromaticEnabled:false,
      distortionEnabled:false,
      grainEnabled:false,
      sharpnessEnabled:false
    };

    // Bloom has a dedicated source for lens ghosts and dirt, so disabling
    // visible Bloom does not also disable the other optical effects.
    this.bloomSourceStrength=uniform(0.28);
    this.bloomMix=uniform(0);
    this.bloomThreshold=uniform(0.78);
    this.bloomRadius=uniform(0.42);
    this.motionBlurAmount=uniform(0);
    this.chaseLens=uniform(0);
    this.flareStrength=uniform(0);
    this.flareThreshold=uniform(0.72);
    this.dirtStrength=uniform(0);
    this.vignetteStrength=uniform(0);
    this.chromaticStrength=uniform(0);
    this.grainStrength=uniform(0);
    this.distortionStrength=uniform(0);
    this.sharpnessStrength=uniform(0);
    this.focusDistance=uniform(48);
    this.dofFocalLength=uniform(3.8);
    this.bokehScale=uniform(2.5);
    this.saturation=uniform(1);
    this.contrast=uniform(1);
    this.shadowLift=uniform(0);
    this.highlightCompression=uniform(0);
    this.tintStrength=uniform(0);
    this.temperatureScale=uniform(new THREE.Vector3(1,1,1));
    this.aspect=uniform(this.width/this.height);
    this.texelSize=uniform(new THREE.Vector2(1/this.width,1/this.height));

    this.focusMode='target';
    this.apertureFStop=4;
    this._cameraWorldPosition=new THREE.Vector3();

    this.dirtTexture=this.makeDirtTexture();
    this.pipeline=null;
    this.scenePass=null;
    this._lastPipelineSignature='';
    this._bloomAmount=0;
    this._bloomThreshold=0.78;
    this._flareAmount=0;
    this._dirtAmount=0;
    this._vignetteAmount=0;
    this._chromaticAmount=0;
    this._grainAmount=0;
    this._sharpnessAmount=0;
    this._distortionAmount=0;
    this._temperature=6500;
    this._tint=0;
    this._contrast=1;
    this._saturation=1;
    this._shadowLift=0;
    this._highlightCompression=0;

    this.syncUniforms();
    this.rebuildPipeline();
  }

  makeDirtTexture(){
    const size=256;
    const data=new Uint8Array(size*size*4);
    let seed=0x7135ac;
    const random=()=>{
      seed=(seed*1664525+1013904223)>>>0;
      return seed/4294967296;
    };
    for(let i=0;i<size*size;i++){
      const base=22+Math.floor(random()*20);
      const offset=i*4;
      data[offset]=base;
      data[offset+1]=base;
      data[offset+2]=base;
      data[offset+3]=255;
    }
    // A deterministic field of dust specks and soft smudges.
    for(let spot=0;spot<210;spot++){
      const cx=Math.floor(random()*size);
      const cy=Math.floor(random()*size);
      const radius=1.2+random()*9.5;
      const strength=24+random()*95;
      const extent=Math.ceil(radius*2.6);
      for(let y=Math.max(0,cy-extent);y<Math.min(size,cy+extent);y++){
        for(let x=Math.max(0,cx-extent);x<Math.min(size,cx+extent);x++){
          const dx=x-cx,dy=y-cy;
          const falloff=Math.exp(-(dx*dx+dy*dy)/(radius*radius*1.35));
          if(falloff<0.015)continue;
          const offset=(y*size+x)*4;
          const value=Math.min(220,data[offset]+strength*falloff);
          data[offset]=value;
          data[offset+1]=value;
          data[offset+2]=value;
        }
      }
    }
    const map=new THREE.DataTexture(data,size,size,THREE.RGBAFormat,THREE.UnsignedByteType);
    map.name='GradeOptimizerProceduralLensDirt';
    map.colorSpace=THREE.NoColorSpace;
    map.minFilter=THREE.LinearFilter;
    map.magFilter=THREE.LinearFilter;
    map.wrapS=THREE.RepeatWrapping;
    map.wrapT=THREE.RepeatWrapping;
    map.generateMipmaps=false;
    map.needsUpdate=true;
    return map;
  }

  pipelineSignature(){
    return [
      this.bloomPass.enabled,
      this.bokehPass.enabled,
      this.lensPass.enabled,
      this._preferences.flareEnabled,
      this._preferences.dirtEnabled,
      this._preferences.vignetteEnabled,
      this._preferences.chromaticEnabled,
      this._preferences.distortionEnabled,
      this._preferences.grainEnabled,
      this._preferences.sharpnessEnabled
    ].map(Boolean).concat([
      this._performanceProfile==='skier',
      String(this.renderer.toneMapping),
      String(this.renderer.outputColorSpace)
    ]).join(':');
  }

  syncUniforms(){
    this.bloomMix.value=this._preferences.bloomEnabled?this._bloomAmount*0.88:0;
    this.bloomThreshold.value=this._bloomThreshold;
    this.flareStrength.value=this._preferences.flareEnabled?0.78*this._flareAmount:0;
    this.dirtStrength.value=this._preferences.dirtEnabled?0.34*this._dirtAmount:0;
    this.vignetteStrength.value=this._preferences.vignetteEnabled?0.48*this._vignetteAmount:0;
    this.chromaticStrength.value=this._preferences.chromaticEnabled?0.0034*this._chromaticAmount:0;
    this.grainStrength.value=this._preferences.grainEnabled?0.032*this._grainAmount:0;
    this.distortionStrength.value=this._preferences.distortionEnabled?0.0014*this._distortionAmount:0;
    this.sharpnessStrength.value=this._preferences.sharpnessEnabled?0.48*this._sharpnessAmount:0;
    this.saturation.value=this._saturation;
    this.contrast.value=this._contrast;
    this.shadowLift.value=0.12*this._shadowLift;
    this.highlightCompression.value=0.28*this._highlightCompression;
    this.tintStrength.value=this._tint;
    const warmth=(6500-this._temperature)/3300;
    this.temperatureScale.value.set(1+warmth*0.12,1+warmth*0.012,1-warmth*0.12);
    this.updateDofUniforms();
  }

  updateDofUniforms(){
    const focus=Math.max(5,Math.min(500,Number(this.focusDistance.value)||48));
    const fStop=Math.max(1.4,Math.min(16,this.apertureFStop||4));
    this.dofFocalLength.value=Math.max(0.5,Math.min(50,focus*(fStop/4)*0.08));
    this.bokehScale.value=Math.max(0.5,Math.min(5,10/fStop));
  }

  rebuildPipeline(){
    if(this._disposed)return;
    const previousPipeline=this.pipeline;
    const previousScenePass=this.scenePass;
    const previousPostTexture=this._postTexture;
    const previousFlare=this._flareEffect;
    const previousDof=this._dofEffect;
    this.pipeline=null;
    this.scenePass=null;
    this._postTexture=null;
    this._flareEffect=null;
    this._dofEffect=null;
    previousPipeline?.dispose?.();
    previousScenePass?.dispose?.();
    previousPostTexture?.dispose?.();
    previousFlare?.dispose?.();
    previousDof?.dispose?.();

    const scenePass=pass(this.scene,this.camera);
    let beauty;
    let overlayMask=null;
    let current;
    // Some WebGL2 materials only provide the beauty output. Extra active
    // attachments invalidate those draws on strict GL drivers.
    if(this._performanceProfile==='skier'){
      // Sample the scene directly. No velocity attachment, blur taps or
      // intermediate full-screen copy for the wide chase lens.
      beauty=scenePass.getTextureNode('output');
      const p=screenUV.sub(.5);
      const r2=p.dot(p).mul(2);
      const warped=screenUV.sub(p.mul(r2).mul(this.chaseLens));
      const shade=r2.mul(r2).mul(this.chaseLens).mul(1.35);
      const ride=beauty.sample(warped);
      current=vec4(ride.rgb.mul(shade.oneMinus()),ride.a);
    }else if(this.renderer.backend?.isWebGLBackend){
      beauty=scenePass.getTextureNode('output');
      current=beauty;
    }else{
      const sceneMrt=mrt({output,velocity,overlayMask:vec4(0,0,0,0)});
      sceneMrt.setClearColor('overlayMask',0x000000,0);
      scenePass.setMRT(sceneMrt);
      beauty=scenePass.getTextureNode('output');
      overlayMask=scenePass.getTextureNode('overlayMask').r.greaterThan(0.5);
      const velocityNode=scenePass.getTextureNode('velocity');
      current=motionBlur(beauty,velocityNode.mul(this.motionBlurAmount),int(8));
    }

    const needsBloomSource=this.bloomPass.enabled||
      (this.lensPass.enabled&&(this._preferences.flareEnabled||this._preferences.dirtEnabled));
    let bloomNode=null;
    if(needsBloomSource){
      bloomNode=bloom(beauty,this.bloomSourceStrength,this.bloomRadius,this.bloomThreshold);
      if(this.bloomPass.enabled)current=current.add(bloomNode.mul(this.bloomMix));
      if(this.lensPass.enabled&&this._preferences.flareEnabled){
        const bloomTexture=convertToTexture(bloomNode);
        this._flareEffect=lensflare(bloomTexture,{
          ghostTint:vec3(1.0,0.91,0.78),
          threshold:this.flareThreshold,
          ghostSamples:5,
          ghostSpacing:0.28,
          ghostAttenuationFactor:26,
          downSampleRatio:4
        });
        current=current.add(this._flareEffect.mul(this.flareStrength));
      }
      if(this.lensPass.enabled&&this._preferences.dirtEnabled){
        const dirtMap=texture(this.dirtTexture,screenUV);
        current=current.add(lensDirt(bloomNode,dirtMap,this.dirtStrength));
      }
    }

    if(this.bokehPass.enabled){
      this._dofEffect=dof(current,scenePass.getViewZNode(),this.focusDistance,this.dofFocalLength,this.bokehScale);
      current=this._dofEffect;
    }

    if(this.lensPass.enabled&&this._preferences.vignetteEnabled){
      // In r187 the docs describe vignette(), but it is not exported by three/tsl.
      // Keep the effect as a compact native TSL falloff so the import stays valid.
      const vignetteDistance=screenUV.sub(vec2(0.5,0.5)).mul(vec2(this.aspect,1)).length();
      const vignetteFalloff=vignetteDistance.sub(0.28).div(0.52).clamp();
      const vignetteScale=vignetteFalloff.mul(this.vignetteStrength).oneMinus();
      current=vec4(current.rgb.mul(vignetteScale),current.a);
    }
    if(this.lensPass.enabled&&this._preferences.chromaticEnabled){
      current=chromaticAberration(current,this.chromaticStrength,vec2(0.5,0.5),1.1);
    }
    if(this.lensPass.enabled&&this._preferences.grainEnabled){
      current=film(current,this.grainStrength,screenUV);
    }

    // Apply the existing color controls in the same linear-light image pipeline.
    const luma=current.rgb.dot(vec3(0.2126,0.7152,0.0722));
    let graded=this.saturation.mix(vec3(luma),current.rgb);
    graded=graded.sub(vec3(0.18)).mul(this.contrast).add(vec3(0.18));
    graded=graded.mul(this.temperatureScale);
    graded=graded.add(vec3(-1,1,-1).mul(this.tintStrength).mul(0.012));
    graded=graded.add(vec3(1).sub(graded).max(0).mul(this.shadowLift));
    graded=graded.div(vec3(1).add(graded.max(0).mul(this.highlightCompression)));
    if(this._performanceProfile==='skier'){
      // Cool the shadows and keep sunlit ridges neutral. The shoulder
      // still runs through the selected output transform below.
      const fill=graded.g.smoothstep(.04,.64);
      const ice=fill.mix(vec3(.76,.91,1.12),vec3(1.05,1.04,1.02));
      graded=graded.mul(ice);
    }
    current=vec4(graded,current.a);

    // Distortion and sharpening share one compact screen-space texture stage.
    const useImageSampling=this.lensPass.enabled&&
      (this._preferences.distortionEnabled||this._preferences.sharpnessEnabled);
    if(useImageSampling){
      const sampledImage=convertToTexture(current);
      this._postTexture=sampledImage;
      const uv=screenUV;
      const centered=uv.sub(vec2(0.5,0.5));
      const aspectCentered=centered.mul(vec2(this.aspect,1));
      const radiusSquared=aspectCentered.dot(aspectCentered);
      const warpedUv=uv.add(centered.mul(radiusSquared.mul(this.distortionStrength))).clamp(0,1);
      const center=sampledImage.sample(warpedUv);
      let finalRgb=center.rgb;
      if(this._preferences.sharpnessEnabled){
        const dx=vec2(this.texelSize.x,0);
        const dy=vec2(0,this.texelSize.y);
        const neighbours=sampledImage.sample(warpedUv.sub(dx)).rgb
          .add(sampledImage.sample(warpedUv.add(dx)).rgb)
          .add(sampledImage.sample(warpedUv.sub(dy)).rgb)
          .add(sampledImage.sample(warpedUv.add(dy)).rgb)
          .div(4);
        finalRgb=center.rgb.mul(this.sharpnessStrength.add(1))
          .sub(neighbours.mul(this.sharpnessStrength)).max(0);
      }
      current=vec4(finalRgb,center.a);
    }

    this.scenePass=scenePass;
    const toneMapping=this.renderer.toneMapping;
    const outputColorSpace=this.renderer.outputColorSpace;
    const processedOutput=renderOutput(current,toneMapping,outputColorSpace);
    const annotationOutput=renderOutput(beauty,THREE.NoToneMapping,outputColorSpace);
    this.pipeline=new THREE.RenderPipeline(this.renderer);
    this.pipeline.outputColorTransform=false;
    if(overlayMask){
      const annotationOutput=renderOutput(beauty,THREE.NoToneMapping,outputColorSpace);
      this.pipeline.outputNode=overlayMask.select(annotationOutput,processedOutput);
    }else{
      this.pipeline.outputNode=processedOutput;
    }
    this._lastPipelineSignature=this.pipelineSignature();
  }

  setPerformanceProfile(profile){
    const previous=this.pipelineSignature();
    this._performanceProfile=profile==='skier'?'skier':'default';
    this.bloomPass.enabled=this._performanceProfile==='skier'?false:this._preferences.bloomEnabled;
    this.bokehPass.enabled=this._performanceProfile==='skier'?false:this._preferences.bokehEnabled;
    this.lensPass.enabled=this._performanceProfile!=='skier';
    if(previous!==this.pipelineSignature())this.rebuildPipeline();
  }

  setOptions(options={}){
    const previous=this.pipelineSignature();
    if(typeof options.enabled==='boolean')this.enabled=options.enabled;
    if(Number.isFinite(Number(options.bloom)))this._bloomAmount=Math.max(0,Math.min(1,Number(options.bloom)));
    if(Number.isFinite(Number(options.bloomThreshold)))this._bloomThreshold=Math.max(0.1,Math.min(2,Number(options.bloomThreshold)));
    if(Number.isFinite(Number(options.flareStrength)))this._flareAmount=Math.max(0,Math.min(1,Number(options.flareStrength)));
    if(Number.isFinite(Number(options.dirt)))this._dirtAmount=Math.max(0,Math.min(1,Number(options.dirt)));
    if(Number.isFinite(Number(options.vignette)))this._vignetteAmount=Math.max(0,Math.min(1,Number(options.vignette)));
    if(Number.isFinite(Number(options.chromatic)))this._chromaticAmount=Math.max(0,Math.min(1,Number(options.chromatic)));
    if(Number.isFinite(Number(options.grain)))this._grainAmount=Math.max(0,Math.min(1,Number(options.grain)));
    if(Number.isFinite(Number(options.sharpness)))this._sharpnessAmount=Math.max(0,Math.min(1,Number(options.sharpness)));
    if(Number.isFinite(Number(options.distortion)))this._distortionAmount=Math.max(0,Math.min(1,Number(options.distortion)));
    if(Number.isFinite(Number(options.temperature)))this._temperature=Math.max(3200,Math.min(9000,Number(options.temperature)));
    if(Number.isFinite(Number(options.tint)))this._tint=Math.max(-1,Math.min(1,Number(options.tint)));
    if(Number.isFinite(Number(options.contrast)))this._contrast=Math.max(0.6,Math.min(1.6,Number(options.contrast)));
    if(Number.isFinite(Number(options.saturation)))this._saturation=Math.max(0,Math.min(1.6,Number(options.saturation)));
    if(Number.isFinite(Number(options.shadowLift)))this._shadowLift=Math.max(0,Math.min(1,Number(options.shadowLift)));
    if(Number.isFinite(Number(options.highlightCompression)))this._highlightCompression=Math.max(0,Math.min(1,Number(options.highlightCompression)));
    if(Number.isFinite(Number(options.focusDistance)))this.focusDistance.value=Math.max(5,Math.min(500,Number(options.focusDistance)));
    if(options.focusMode==='manual'||options.focusMode==='target')this.focusMode=options.focusMode;
    if(Number.isFinite(Number(options.aperture)))this.apertureFStop=Math.max(1.4,Math.min(16,Number(options.aperture)));
    if(typeof options.quality==='string'&&['performance','balanced','high','cinematic'].includes(options.quality))this.quality=options.quality;

    const boolKeys=[
      ['bloomEnabled','bloomEnabled'],
      ['bokeh','bokehEnabled'],
      ['flare','flareEnabled'],
      ['dirtEnabled','dirtEnabled'],
      ['vignetteEnabled','vignetteEnabled'],
      ['chromaticEnabled','chromaticEnabled'],
      ['distortionEnabled','distortionEnabled'],
      ['grainEnabled','grainEnabled'],
      ['sharpnessEnabled','sharpnessEnabled']
    ];
    for(const [optionKey,preferenceKey] of boolKeys){
      if(typeof options[optionKey]==='boolean')this._preferences[preferenceKey]=options[optionKey];
    }

    this.bloomPass.enabled=this._performanceProfile==='skier'?false:this._preferences.bloomEnabled;
    this.bokehPass.enabled=this._performanceProfile==='skier'?false:this._preferences.bokehEnabled;
    this.lensPass.enabled=this._performanceProfile!=='skier';

    this.syncUniforms();
    if(previous!==this.pipelineSignature())this.rebuildPipeline();
  }

  qualityPixelRatio(){
    const limits={performance:0.85,balanced:1.10,high:1.25,cinematic:1.5};
    const requested=Math.min(window.devicePixelRatio||1,limits[this.quality]||limits.balanced,1.75);
    return resolveMaxResolutionPixelRatio(requested,this.width,this.height);
  }

  setMotionBlurSpeed(speedMetersPerSecond,chase=false){
    const speed=Math.max(0,Number(speedMetersPerSecond)||0);
    const blend=Math.max(0,Math.min(1,(speed-3.0)/24.0));
    this.chaseLens.value=chase ? .085+.065*blend : 0;
    this.motionBlurAmount.value=blend*.95;
  }

  setFocusTarget(target){
    if(!target||!this.bokehPass.enabled||this.focusMode!=='target')return;
    this.camera.getWorldPosition(this._cameraWorldPosition);
    const distance=this._cameraWorldPosition.distanceTo(target);
    if(Number.isFinite(distance)&&distance>0.1){
      this.focusDistance.value=Math.max(5,Math.min(500,distance));
      this.updateDofUniforms();
    }
  }

  setSize(width,height){
    this.width=Math.max(1,Math.round(width||1));
    this.height=Math.max(1,Math.round(height||1));
    this.aspect.value=this.width/this.height;
    const ratio=Math.max(1,this.renderer.getPixelRatio?.()||1);
    this.texelSize.value.set(1/(this.width*ratio),1/(this.height*ratio));
    this._flareEffect?.setSize?.(this.width,this.height);
    this._dofEffect?.setSize?.(this.width,this.height);
  }

  render(deltaTime,sunSprite,focusTarget){
    if(this._disposed)return;
    // Once the optional TSL post-processing graph fails on a device, keep the
    // resort visible through the renderer's direct native WebGPU scene path.
    if(this.composerFailed||!this.enabled){
      this.renderer.render(this.scene,this.camera);
      return;
    }
    try{
      if(this.pipelineSignature()!==this._lastPipelineSignature)this.rebuildPipeline();
      this.setFocusTarget(focusTarget);
      if(!this.pipeline)throw new Error('Camera Lens render pipeline is unavailable.');
      this.pipeline.render();
    }catch(error){
      this.composerFailed=true;
      this.composerFailureReason=String(error?.message||error);
      this.enabled=false;
      for(const resource of [this.pipeline,this.scenePass,this._postTexture,this._flareEffect,this._dofEffect]){
        try{resource?.dispose?.();}catch(disposeError){
          console.warn('[Grade Optimizer] Camera Lens cleanup after pipeline failure:',disposeError);
        }
      }
      this.pipeline=null;
      this.scenePass=null;
      this._postTexture=null;
      this._flareEffect=null;
      this._dofEffect=null;
      this._lastPipelineSignature='direct-webgpu-fallback';
      console.warn('[Grade Optimizer] Camera Lens pipeline failed; continuing with direct WebGPU rendering.',error);
      // If direct rendering also fails, allow the app-level startup diagnostics
      // to capture the real WebGPU error instead of hiding the terrain.
      this.renderer.render(this.scene,this.camera);
    }
  }

  dispose(){
    if(this._disposed)return;
    this._disposed=true;
    this.pipeline?.dispose?.();
    this.scenePass?.dispose?.();
    this.dirtTexture?.dispose?.();
    this._postTexture?.dispose?.();
  }
}
