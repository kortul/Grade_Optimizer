// Orthographic software depth buffer. The same visible triangle used for
// shading supplies depth for mouse and touch picks, including oblique views.
export function terrain(canvas){
  const ctx=canvas.getContext('2d')
  let depth,scale,W,H,cs,sn,pose
  function project(x,y,z){
    return [W/2+(x-pose.x)*scale,H/2+((z-pose.z)*cs-(y-pose.y)*sn)*scale,(z-pose.z)*sn+(y-pose.y)*cs]
  }
  function pick(x,y){
    const d=depth[Math.floor(y)*W+Math.floor(x)]
    if(!Number.isFinite(d))return
    return [pose.x+(Math.floor(x)+.5-W/2)/scale,pose.z+(Math.floor(y)+.5-H/2)/scale*cs+d*sn]
  }
  function render(camera,arrays){
    pose={...camera}
    W=canvas.width=canvas.clientWidth;H=canvas.height=canvas.clientHeight
    scale=W/pose.span;cs=Math.cos(pose.tilt);sn=Math.sin(pose.tilt)
    depth=new Float32Array(W*H).fill(-Infinity)
    const pixels=ctx.createImageData(W,H),rgba=pixels.data
    for(const [layer,v] of arrays.entries()){
      if(!v)continue
      for(let i=0;i<v.length;i+=9){
        const [x,y,h]=project(v[i],v[i+1],v[i+2])
        const [X,Y,H1]=project(v[i+3],v[i+4],v[i+5])
        const [u,w,H2]=project(v[i+6],v[i+7],v[i+8])
        const left=Math.max(0,Math.floor(Math.min(x,X,u))),right=Math.min(W,Math.ceil(Math.max(x,X,u)))
        const top=Math.max(0,Math.floor(Math.min(y,Y,w))),bottom=Math.min(H,Math.ceil(Math.max(y,Y,w)))
        if(left>=right||top>=bottom)continue
        const a=X-x,b=u-x,c=Y-y,d=w-y,D=a*d-b*c
        if(!D)continue
        const nx=((H1-h)*d-(H2-h)*c)*scale/D,ny=((H2-h)*a-(H1-h)*b)*scale/D
        const light=.52+.52*(.76+.48*nx+.44*ny)/Math.hypot(1,nx,ny)
        const color=layer?[114,184,182]:[170,188,175]
        for(let j=top;j<bottom;j++)for(let k=left;k<right;k++){
          const dx=k+.5-x,dy=j+.5-y,U=(dx*d-dy*b)/D,V=(dy*a-dx*c)/D
          if(U<0||V<0||U+V>1)continue
          const p=j*W+k,t=h+(H1-h)*U+(H2-h)*V
          if(t<depth[p])continue
          depth[p]=t
          for(let m=0;m<3;m++)rgba[p*4+m]=color[m]*light
          rgba[p*4+3]=255
        }
      }
    }
    ctx.putImageData(pixels,0,0)
  }
  return {project,pick,render,metres:()=>1/scale}
}
