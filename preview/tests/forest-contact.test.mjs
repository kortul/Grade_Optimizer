import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Vector3} from 'three'
import {indexTrunks} from '../forest-contact.mjs'
import {SkierController} from '../skier-controller.v123.js'

const trunk={x:0,y:0,z:0,height:12}
const radius=.6+.13
const collide=indexTrunks([trunk])
function rider(){
  return Object.assign(Object.create(SkierController.prototype),{
    position:new Vector3(-radius,0,0),velocity:new Vector3(),
    obstacleCollisionRadius:.6,obstacleCollisionHeight:1.8,
    lastGroundNormal:new Vector3(0,1,0),airborneWorldY:null
  })
}

test('repeated inward pressure permits steering after a direct hit at 30, 60 and 120 Hz',()=>{
  for(const hz of [30,60,120]){
    const skier=rider()
    skier.velocity.set(10,0,0)
    const stop=collide(skier,{x:1,z:0})
    assert.equal(stop.x,-radius)
    assert.ok(Math.abs(skier.velocity.length()-3.4)<1e-6)
    skier.velocity.z=2
    for(let i=0;i<hz;i++){
      const {position:p,velocity:v}=skier
      v.x+=8/hz
      const next=collide(skier,{x:p.x+v.x/hz,z:p.z+v.z/hz})
      assert.ok(next.z>p.z,'slide on every frame')
      assert.ok(next.x>=p.x-1e-10,'no reflection')
      assert.ok(Math.hypot(next.x,next.z)>=radius-1e-10)
      p.set(next.x,0,next.z)
    }
    assert.ok(skier.position.z>1.8)
  }
})

test('a slow first head-on impact stops even with steering at 30, 60 and 120 Hz',()=>{
  for(const hz of [30,60,120])for(const direction of [-1,1]){
    const skier=rider()
    skier.position.x-=.006
    skier.velocity.x=.9
    skier.skiSteerAngle=.46*direction
    const next=collide(skier,{x:skier.position.x+skier.velocity.x/hz,z:0})
    assert.ok(Math.abs(next.x+radius)<1e-10)
    assert.equal(next.z,0)
    assert.equal(skier.velocity.length(),0)
  }
})

test('shallow hits preserve speed along the slope without a normal impulse',()=>{
  const skier=rider()
  skier.lastGroundNormal.set(0,1,-.5).normalize()
  skier.velocity.set(.01,2,4)
  const speed=skier.velocity.length()
  const next=collide(skier,{x:-radius+.001,z:.4})
  assert.ok(next.z>.39)
  assert.ok(skier.velocity.length()<speed&&skier.velocity.length()>.99*speed)
  assert.ok(Math.abs(skier.velocity.dot(skier.lastGroundNormal))<1e-10)
  assert.ok(Math.abs(skier.velocity.x)<1e-10)
})

test('remaining travel is checked against the next trunk and static obstacles',()=>{
  const skier=rider()
  const second={...trunk,x:-radius,z:2}
  skier.velocity.set(1,0,10)
  const target={x:-radius+.4,z:4}
  const next=indexTrunks([trunk,second])(skier,target)
  assert.ok(Math.abs(next.z-(second.z-radius))<1e-10)
  assert.ok(skier.velocity.length()<1e-10)
  skier.setStaticObstacleBoxes([{minX:-2,maxX:-1.3,minZ:2,maxZ:3}])
  skier.velocity.set(1,0,10)
  assert.ok(collide(skier,target).z<=1.4)
})

for(const direction of [-1,1])test(`steering ${direction} clears the trunk consistently from rest at 30, 60 and 120 Hz`,()=>{
  const distances=[],speeds=[]
  for(const hz of [30,60,120]){
    const skier=rider()
    skier.skiSteerAngle=.46*direction
    for(let i=0;i<2*hz;i++){
      const {position:p,velocity:v}=skier
      v.x+=3/hz
      const speed=v.length()
      const next=collide(skier,{x:p.x+v.x/hz,z:p.z+v.z/hz})
      assert.ok(v.length()<=speed+1e-10)
      assert.ok(Math.hypot(next.x,next.z)>=radius-1e-10)
      assert.ok(next.x>=p.x-1e-10,'no reflection')
      assert.ok((next.z-p.z)*direction>0,'progress in the selected direction')
      p.set(next.x,0,next.z)
      if(i+1===hz){
        distances.push(p.z*direction)
        speeds.push(v.length())
      }
    }
    assert.ok(skier.position.z*direction>radius&&skier.position.x>0,'clear of trunk after two seconds')
  }
  assert.ok(Math.min(...distances)>.25)
  assert.ok(Math.max(...distances)-Math.min(...distances)<.01,`one-second travel (m): ${distances}`)
  assert.ok(Math.max(...speeds)-Math.min(...speeds)<.01,`one-second speed (m/s): ${speeds}`)
})

test('centered downhill hits clear the trunk even without input',()=>{
  for(const hz of [30,60,120])for(const steer of [-.4,0,.4]){
    const skier=rider()
    skier.skiSteerAngle=steer
    skier.position.x-=.05
    skier.velocity.x=12
    for(let i=0;i<hz;i++){
      const {position:p,velocity:v}=skier
      v.x+=4/hz
      const next=collide(skier,{x:p.x+v.x/hz,z:p.z+v.z/hz})
      assert.ok(next.x>=p.x-1e-8&&Math.hypot(next.x,next.z)>=radius-1e-8)
      if(!i)assert.ok(v.length()>3&&v.length()<5)
      p.set(next.x,0,next.z)
    }
    assert.ok(skier.position.x>0&&Math.abs(skier.position.z)>radius)
  }
})

test('a centimetre of offset cannot override deliberate steering on a near-centred hit',()=>{
  for(const hz of [30,60,120])for(const direction of [-1,1]){
    const skier=rider()
    const {position:p,velocity:v}=skier
    p.set(-radius-.006,0,-direction*.01)
    v.x=1.1
    skier.skiSteerAngle=.46*direction
    for(let i=0;i<2*hz;i++){
      if(i)v.x+=3/hz
      const speed=v.length()
      const next=collide(skier,{x:p.x+v.x/hz,z:p.z+v.z/hz})
      assert.ok(v.length()<=speed+1e-10)
      assert.ok(Math.hypot(next.x,next.z)>=radius-1e-10)
      assert.ok(direction*(next.z-p.z)>0,'slide towards the steering input')
      p.set(next.x,0,next.z)
    }
    assert.ok(p.x>radius,'pass the trunk within two seconds')
  }
})
