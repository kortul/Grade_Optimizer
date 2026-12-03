import { RenderPipeline } from 'three/webgpu';
import {
  pass, mrt, output, velocity, uniform, vec4, int,
  mix, smoothstep, uv, vec2, vec3, float, sin, dot, pow, max, min, clamp, fract
} from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { motionBlur } from 'three/addons/tsl/display/MotionBlur.js';
import { resolveMaxResolutionPixelRatio } from './render-performance.v1.js';

/**
 * WebGPU camera optics adapter.
 *
 * The production app still calls the legacy CameraOptics pass API when it
 * switches into Skier mode. Keep that contract here while rendering through
 * a WebGPU RenderPipeline. Bloom and velocity motion blur are implemented;
 * unsupported legacy passes are exposed as explicit disabled adapters rather
 * than leaving undefined properties that crash mode transitions.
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

    this.bloomPass={enabled:true};
    this.bokehPass={enabled:false};
    this.lensPass={enabled:false};

    this._bloomBaseStrength=0.28;
    this.bloomStrength=uniform(this._bloomBaseStrength);
    this.bloomThreshold=uniform(0.78);
    this.bloomRadius=uniform(0.42);
    this.motionBlurAmount=uniform(0);
    this._disposed=false;

    const scenePass=pass(scene,camera);
    scenePass.setMRT(mrt({output,velocity}));
    const beauty=scenePass.getTextureNode('output');
    const velocityNode=scenePass.getTextureNode('velocity');
    const blurred=motionBlur(beauty,velocityNode.mul(this.motionBlurAmount),int(8));
    const bloomNode=bloom(beauty,this.bloomStrength,this.bloomRadius,this.bloomThreshold);

    this.pipeline=new RenderPipeline(renderer);
    this.pipeline.outputNode=vec4(blurred.rgb.add(bloomNode.rgb),blurred.a);
  }

  setOptions(options={}){
    if(typeof options.enabled==='boolean')this.enabled=options.enabled;
    if(Number.isFinite(Number(options.bloom))){
      this._bloomBaseStrength=Math.max(0,Math.min(1,Number(options.bloom)*0.42));
    }
    if(Number.isFinite(Number(options.bloomThreshold))){
      this.bloomThreshold.value=Math.max(0.1,Math.min(2,Number(options.bloomThreshold)));
    }
    if(typeof options.quality==='string'&&['performance','balanced','high','cinematic'].includes(options.quality)){
      this.quality=options.quality;
    }
    // Preserve user settings on the adapter for controls that are still being
    // ported to TSL. These values are available for parity work and diagnostics.
    this.flareEnabled=options.flare!==false;
    this.flareStrength=Number.isFinite(Number(options.flareStrength))?Number(options.flareStrength):0.68;
    this.dirtStrength=Number.isFinite(Number(options.dirt))?Number(options.dirt):0.38;
    this.vignetteStrength=Number.isFinite(Number(options.vignette))?Number(options.vignette):0.24;
    this.chromaticStrength=Number.isFinite(Number(options.chromatic))?Number(options.chromatic):0.18;
    this.grainStrength=Number.isFinite(Number(options.grain))?Number(options.grain):0.04;
    this.sharpness=Number.isFinite(Number(options.sharpness))?Number(options.sharpness):0.12;
    this.temperature=Number.isFinite(Number(options.temperature))?Number(options.temperature):6500;
    this.tint=Number.isFinite(Number(options.tint))?Number(options.tint):0;
    this.contrast=Number.isFinite(Number(options.contrast))?Number(options.contrast):1.04;
    this.saturation=Number.isFinite(Number(options.saturation))?Number(options.saturation):1.04;
    this.shadowLift=Number.isFinite(Number(options.shadowLift))?Number(options.shadowLift):0.12;
    this.highlightCompression=Number.isFinite(Number(options.highlightCompression))?Number(options.highlightCompression):0.18;
    this.distortion=Number.isFinite(Number(options.distortion))?Number(options.distortion):0.06;
    this.focusDistance=Number.isFinite(Number(options.focusDistance))?Number(options.focusDistance):48;
    this.focusMode=options.focusMode||'target';
    this.apertureFStop=Number.isFinite(Number(options.aperture))?Number(options.aperture):4;
    // The WebGPU depth-of-field and lens pass implementations are not part of
    // this adapter yet. Keep their pass handles defined and report them off.
    this.bokehPass.enabled=false;
    this.lensPass.enabled=false;
  }

  qualityPixelRatio(){
    const limits={performance:0.85,balanced:1.10,high:1.25,cinematic:1.5};
    const requested=Math.min(window.devicePixelRatio||1,limits[this.quality]||limits.balanced,1.75);
    return resolveMaxResolutionPixelRatio(requested,this.width,this.height);
  }

  setMotionBlurSpeed(speedMetersPerSecond){
    const speed=Math.max(0,Number(speedMetersPerSecond)||0);
    const blend=Math.max(0,Math.min(1,(speed-3.0)/24.0));
    this.motionBlurAmount.value=blend*0.95;
  }

  setFocusTarget(){}

  setSize(width,height){
    this.width=Math.max(1,Math.round(width||1));
    this.height=Math.max(1,Math.round(height||1));
  }

  render(){
    if(this._disposed)return;
    this.bloomStrength.value=this.bloomPass.enabled?this._bloomBaseStrength:0;
    if(this.enabled)this.pipeline.render();
    else this.renderer.render(this.scene,this.camera);
  }

  dispose(){
    if(this._disposed)return;
    this._disposed=true;
    this.pipeline?.dispose();
  }
}
