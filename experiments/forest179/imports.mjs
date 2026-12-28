// Node-only resolver for an unpacked official r188 package, no install in the project.
import {pathToFileURL} from 'node:url'
export function resolve(name,context,next){
 const files={'three':'build/three.webgpu.js','three/webgpu':'build/three.webgpu.js','three/tsl':'build/three.tsl.js'}
 const file=files[name]??(name.startsWith('three/addons/')?name.replace('three/addons/','examples/jsm/'):null)
 if(file)return {shortCircuit:true,url:pathToFileURL(process.env.THREE188+'/'+file).href}
 return next(name,context)
}
