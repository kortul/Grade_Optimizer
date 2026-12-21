import * as THREE from 'three/webgpu';

function featheredDisc() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, '#fff');
  gradient.addColorStop(0.5, 'rgba(255,255,255,0.52)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

// World-space snow puffs live independently of the camera after emission.
// A fixed pool and a single instanced draw keep the turn effect bounded.
export class SkierSnowEffects {
  constructor(scene) {
    const map = featheredDisc();
    const plane = new THREE.PlaneGeometry();
    const options = { map, transparent: true, depthWrite: false };
    this.contact = new THREE.Mesh(plane, new THREE.MeshBasicMaterial({
      ...options, color: 0x253e60, opacity: 0.36, polygonOffset: true,
      polygonOffsetFactor: -1, polygonOffsetUnits: -1
    }));
    this.contact.name = 'Skier ground contact';
    this.contact.scale.set(1.15, 2.45, 1);
    this.pool = Array.from({length: 48}, () => ({
      point: new THREE.Vector3(), velocity: new THREE.Vector3(), life: 0
    }));
    this.spray = new THREE.InstancedMesh(plane, new THREE.MeshBasicMaterial({
      ...options, color: 0xeaf5ff, opacity: 0.45
    }), this.pool.length);
    this.spray.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.spray.name = 'Ski edge powder';
    this.spray.frustumCulled = false;
    this.spray.visible = this.contact.visible = false;
    scene.add(this.contact, this.spray);
    this.size = new THREE.Vector3();
    this.right = new THREE.Vector3();
    this.matrix = new THREE.Matrix4();
    this.cursor = this.emission = 0;
  }

  update(skier, camera, dt, enabled, daylight) {
    const { skiRig, lastGroundNormal: normal } = skier;
    if (!enabled || !skier.active || skier.liftRide || !skiRig.visible ||
        skier.cameraPresentation !== 'third') {
      if (this.spray.visible) for (const p of this.pool) p.life = 0;
      this.spray.visible = this.contact.visible = false;
      this.emission = 0;
      return;
    }
    const grounded = skier.lastGroundContact && skier.airborneWorldY === null;
    this.contact.visible = grounded;
    if (grounded) {
      this.contact.position.copy(skiRig.position);
      this.contact.position.y -= skier.visualHeightOffset + skier.airborneHeight;
      this.contact.position.addScaledVector(normal, -0.032);
      this.contact.quaternion.copy(skiRig.quaternion);
      this.contact.rotateX(-Math.PI / 2);
      const turn = THREE.MathUtils.clamp(skier.skiSteerAngle / 0.46, -1, 1);
      const speed = THREE.MathUtils.clamp((skier.velocity.length() - 3) / 12, 0, 1);
      this.emission += dt * speed * Math.abs(turn) * 90;
      this.right.set(1, 0, 0).applyQuaternion(skiRig.quaternion);
      while (this.emission >= 1) {
        this.emission--;
        const p = this.pool[this.cursor++ % this.pool.length];
        p.point.copy(this.contact.position).addScaledVector(this.right, -Math.sign(turn) * 0.19);
        p.velocity.copy(skier.velocity).multiplyScalar(0.12 + Math.random() * 0.18)
          .addScaledVector(this.right, -turn * (1.5 + Math.random() * 2.3))
          .addScaledVector(normal, 0.9 + Math.random() * 1.7);
        p.life = p.duration = 0.24 + Math.random() * 0.24;
      }
    }
    let count = 0;
    for (const p of this.pool) {
      if (p.life <= 0 || (p.life -= dt) <= 0) continue;
      p.velocity.y -= 9.81 * dt;
      p.point.addScaledVector(p.velocity, dt);
      this.size.setScalar(0.38 * Math.sin(Math.PI * p.life / p.duration));
      this.spray.setMatrixAt(count++, this.matrix.compose(p.point, camera.quaternion, this.size));
    }
    this.spray.visible = count > 0;
    this.spray.count = count;
    if (count) {
      this.spray.material.opacity = 0.12 + 0.32 * THREE.MathUtils.clamp(daylight, 0, 1);
      this.spray.instanceMatrix.needsUpdate = true;
    }
  }
}
