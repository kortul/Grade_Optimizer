import { RenderPipeline } from 'three/webgpu';
import { pass, mrt, output, velocity, uniform, vec4, int } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { motionBlur } from 'three/addons/tsl/display/MotionBlur.js';

export class CameraOptics {
  constructor({renderer,scene,camera,width=1,height=1}){
    this.renderer=renderer;
    this.scene=scene;
    this.camera=camera;
    this.width=Math.max(1,width);
    this.height=Math.max(1,height);
    this.enabled=true;
    this.bloomStrength=uniform(0.28);
    this.bloomThreshold=uniform(0.78);
    this.bloomRadius=uniform(0.42);
    this.motionBlurAmount=uniform(0);
    const scenePass=pass(scene,camera);
    scenePass.setMRT(mrt({output,velocity}));
    const beauty=scenePass.getTextureNode('output');
    const velocityNode=scenePass.getTextureNode('velocity');
    const blurred=motionBlur(beauty,velocityNode.mul(this.motionBlurAmount),int(8));
    const bloomNode=bloom(beauty,this.bloomStrength,this.bloomRadius,this.bloomThreshold);
    this.pipeline=new RenderPipeline(renderer);
    this.pipeline.outputNode=vec4(blurred.rgb.add(bloomNode.rgb),blurred.a);
    this._disposed=false;
  }

  setOptions(options={}){
    if(typeof options.enabled==='boolean')this.enabled=options.enabled;
    if(Number.isFinite(Number(options.bloom)))this.bloomStrength.value=Math.max(0,Math.min(1,Number(options.bloom)*0.42));
    if(Number.isFinite(Number(options.bloomThreshold)))this.bloomThreshold.value=Math.max(0.1,Math.min(2,Number(options.bloomThreshold)));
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
    if(this.enabled)this.pipeline.render();
    else this.renderer.render(this.scene,this.camera);
  }

  dispose(){
    if(this._disposed)return;
    this._disposed=true;
    this.pipeline?.dispose();
  }
}
