// Display only. The two pinned, baked, centimetre GLBs use tightly packed positions.
export function terrain(canvas) {
  const gl = canvas.getContext('webgl2', { antialias: true })
  if (!gl) return null
  const program = gl.createProgram()
  function attach(type, source) {
    const shader = gl.createShader(type)
    gl.shaderSource(shader, '#version 300 es\n' + source)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
      throw Error(gl.getShaderInfoLog(shader))
    gl.attachShader(program, shader)
  }
  attach(
    gl.VERTEX_SHADER,
    `layout(location=0) in vec3 p;
 uniform vec4 view;
 uniform vec4 lens;
 out vec3 pos;
 void main(){
 pos=p*.01;
 vec3 d=pos-view.xyz;
 float x=d.x*lens.z-d.z*lens.w;
 float z=d.x*lens.w+d.z*lens.z;
 gl_Position=vec4(x*lens.x,(d.y*cos(view.w)-z*sin(view.w))*lens.y,-(z*cos(view.w)+d.y*sin(view.w))/4000.,1.);
 }`,
  )
  attach(
    gl.FRAGMENT_SHADER,
    `precision highp float;
 in vec3 pos;
 out vec4 color;
 void main(){
 vec3 n=normalize(cross(dFdx(pos),dFdy(pos)));
 float light=dot(n,normalize(vec3(-.72,.75,.32)));
 float h=pos.y/10.;
 float contour=smoothstep(.0,max(.001,fwidth(h)),abs(fract(h+.5)-.5));
 vec3 base=mix(vec3(.18,.36,.41),vec3(.82,.93,.95),clamp(.18+pos.y/245.,0.,1.));
 color=vec4(base*(.68+.46*light)*(.82+.18*contour),1.);
 }`,
  )
  gl.linkProgram(program)
  gl.useProgram(program)
  gl.enable(gl.DEPTH_TEST)
  const uniform = (name) => gl.getUniformLocation(program, name)
  const view = uniform('view'),
    lens = uniform('lens'),
    layers = []
  return {
    load(index, bytes) {
      const size = new DataView(bytes).getUint32(12, true)
      const doc = JSON.parse(
        new TextDecoder().decode(new Uint8Array(bytes, 20, size)),
      )
      function array(id) {
        const a = doc.accessors[id],
          v = doc.bufferViews[a.bufferView]
        const start = 28 + size + (v.byteOffset || 0) + (a.byteOffset || 0)
        return a.type === 'VEC3'
          ? new Float32Array(bytes, start, 3 * a.count)
          : new Uint16Array(bytes, start, a.count)
      }
      const positions = []
      for (const mesh of doc.meshes)
        for (const p of mesh.primitives) {
          if (p.mode !== undefined && p.mode !== 4) continue
          const points = array(p.attributes.POSITION)
          if (p.indices == null) {
            for (const x of points) positions.push(x)
          } else
            for (const i of array(p.indices))
              positions.push(
                points[i * 3],
                points[i * 3 + 1],
                points[i * 3 + 2],
              )
        }
      const buffer = gl.createBuffer()
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
      gl.bufferData(
        gl.ARRAY_BUFFER,
        new Float32Array(positions),
        gl.STATIC_DRAW,
      )
      layers[index] = { buffer, count: positions.length / 3 }
    },
    draw({ x, y, z, pitch, yaw, stage }, sx, sy) {
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
      gl.uniform4f(view, x, y, z, pitch)
      gl.uniform4f(lens, sx, sy, Math.cos(yaw), Math.sin(yaw))
      layers.forEach(({ buffer, count }, i) => {
        if (i && !stage) return
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
        gl.enableVertexAttribArray(0)
        gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0)
        gl.drawArrays(gl.TRIANGLES, 0, count)
      })
    },
  }
}
