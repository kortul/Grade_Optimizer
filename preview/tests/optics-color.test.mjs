import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {float,vec3} from 'three/tsl'

test('TSL saturation interpolates from luminance to source RGB, never toward white',()=>{
  const code=readFileSync(new URL('../camera-optics.webgpu.v7.js',import.meta.url),'utf8')
  const expression=code.match(/let graded=([^;]+);/)[1]
  const grade=Function('vec3','luma','current','return '+expression)
  const rgb=vec3(.14,.37,.79),saturation=float(1),gray=vec3(.34)
  const result=grade.call({saturation},()=>gray,float(.34),{rgb})
  assert.equal(result.method,'mix')
  assert.equal(result.aNode,gray)
  assert.equal(result.bNode,rgb)
  assert.equal(result.cNode,saturation)
})
