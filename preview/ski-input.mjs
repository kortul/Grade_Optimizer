// Hover steering uses the canvas centre. Drag distances are in CSS pixels.
export class SkiInput {
  constructor(){ this.reset(); }

  reset(){
    this.pointer=null;
    this.steer=this.vertical=0;
    this.impulse=false;
  }

  hover({clientX,buttons,pointerType},bounds){
    if(this.pointer)return;
    this.steer=0;
    if(pointerType!=='mouse'||buttons||!bounds?.width)return;
    const x=(clientX-bounds.left)/bounds.width-.5;
    // Keep a neutral zone around the rider and room at both edges for HUD controls.
    this.steer=Math.sign(x)*Math.min(1,Math.max(0,Math.abs(x)-.026)/.22);
  }

  begin({pointerId,clientX,clientY,button,pointerType}){
    if(this.pointer||pointerType==='touch'||![0,2].includes(button))return false;
    this.steer=0;
    this.pointer={pointerId,x:clientX,y:clientY,look:button===2,drag:false};
    return true;
  }

  move({pointerId,clientX,clientY}){
    const p=this.pointer;
    if(!p||p.pointerId!==pointerId)return;
    const dx=clientX-p.x,dy=clientY-p.y;
    if(p.look){
      p.x=clientX;
      p.y=clientY;
      return [dx,dy];
    }
    if(Math.hypot(dx,dy)>6)p.drag=true;
    this.steer=Math.sign(dx)*Math.min(1,Math.max(0,Math.abs(dx)-6)/120);
    this.vertical=dy/100;
  }

  end(event){
    if(this.pointer?.pointerId!==event.pointerId)return;
    this.move(event);
    if(!this.pointer.look&&!this.pointer.drag)this.impulse=true;
    this.pointer=null;
    this.steer=this.vertical=0;
  }

  read(keys=new Set(),pad){
    const standard=pad?.mapping==='standard';
    const [x,y]=standard?pad.axes:[0,0];
    const left=keys.has('a')||keys.has('arrowleft');
    const right=keys.has('d')||keys.has('arrowright');
    const steer=left||right?Number(right)-Number(left):this.steer||
      (Math.abs(x)>0.18?x:0);
    const vertical=Math.abs(this.vertical)>0.2?this.vertical:y;
    const brake=keys.has('s')||keys.has('arrowdown')||vertical>0.2;
    const tuck=!brake&&(keys.has('w')||keys.has('arrowup')||vertical< -0.2);
    const push=Boolean(this.impulse||keys.has('shift')||(standard&&pad.buttons[0]?.pressed));
    this.impulse=false;
    return {steer,brake,tuck,push};
  }
}
