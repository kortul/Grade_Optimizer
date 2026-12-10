import {
  Fn, float, vec2, vec3, vec4, floor, fract, dot, mix, smoothstep,
  abs, exp, max, normalize, positionWorld, uniform,
  instancedBufferAttribute, positionLocal, texture, uv, sin, cos
} from 'three/tsl';

// TSL port of the original weather volume fields. The cloud plane integrates
// six vertical density samples and preserves the original coverage / wind /
// solar-light controls without ShaderMaterial or custom GLSL.
const hash21 = Fn(([p]) => {
  const q = fract(vec3(p.x,p.y,p.x).mul(0.1031)).toVar();
  q.addAssign(dot(q,q.yzx.add(33.33)));
  return fract(q.x.add(q.y).mul(q.z));
});

const noise2 = Fn(([p]) => {
  const i = floor(p);
  const f = fract(p).toVar();
  f.assign(f.mul(f).mul(float(3).sub(f.mul(2))));
  const a = hash21(i);
  const b = hash21(i.add(vec2(1,0)));
  const c = hash21(i.add(vec2(0,1)));
  const d = hash21(i.add(vec2(1,1)));
  return mix(mix(a,b,f.x),mix(c,d,f.x),f.y);
});

function buildCloudVolumeNode(u){
  return Fn(() => {
    const drift=vec2(
      u.time.mul(float(0.014).add(u.wind.mul(0.00020))),
      u.time.mul(float(0.006).add(u.wind.mul(0.00010)))
    );
    const p=positionWorld.xz.mul(0.00029).sub(drift);
    const broad=noise2(p);
    const medium=noise2(p.mul(2.03).add(vec2(17.1,9.2)));
    const fine=noise2(p.mul(4.13).add(vec2(-8.4,13.7)));
    const fbm=broad.mul(0.54).add(medium.mul(0.30)).add(fine.mul(0.16));
    const detail=noise2(p.mul(3.25).add(vec2(11.7,-4.1)));
    const erosion=noise2(p.mul(7.1).sub(drift.mul(1.45)).add(vec2(4.8,16.2)));
    const threshold=float(0.72).sub(u.coverage.mul(0.43));
    const carved=fbm.add(detail.sub(0.5).mul(0.19)).sub(erosion.sub(0.5).mul(0.10));
    const field=smoothstep(threshold,threshold.add(0.21),carved);
    const wisps=float(1).sub(smoothstep(0.24,0.52,fbm))
      .mul(smoothstep(0.60,0.91,detail))
      .mul(smoothstep(0.035,0.30,u.coverage));
    const baseHeight=float(0.11).add(noise2(p.mul(0.34).add(vec2(3.4,8.1))).mul(0.13));
    const topHeight=float(0.75).add(noise2(p.mul(0.47).add(vec2(-7.3,4.8))).mul(0.21));
    const integratedDensity=float(0).toVar();
    const upperLit=float(0).toVar();
    for(let i=0;i<6;i++){
      const h=float((i+0.5)/6);
      const lowerShape=smoothstep(baseHeight,baseHeight.add(0.16),h);
      const upperShape=float(1).sub(smoothstep(topHeight.sub(0.15),topHeight,h));
      const verticalShape=lowerShape.mul(upperShape);
      const billow=float(0.80).add(detail.mul(0.30))
        .add(float(1).sub(abs(h.sub(0.52))).mul(0.12));
      const mainLayer=field.mul(verticalShape).mul(billow);
      const cirrusLayer=wisps.mul(smoothstep(0.56,0.82,h))
        .mul(float(1).sub(smoothstep(0.91,0.99,h))).mul(0.16);
      const sampleDensity=mainLayer.add(cirrusLayer);
      integratedDensity.addAssign(sampleDensity.div(6));
      upperLit.addAssign(sampleDensity.mul(smoothstep(0.42,0.88,h)).div(6));
    }
    const shadowA=mix(fbm,detail,0.32);
    const shadowB=mix(detail,erosion,0.46);
    const shadowDensity=smoothstep(threshold,threshold.add(0.16),shadowA)
      .add(smoothstep(threshold,threshold.add(0.16),shadowB).mul(0.55));
    const sunlightTransmittance=exp(shadowDensity.mul(-0.24));
    const alpha=float(1).sub(exp(integratedDensity.mul(-13.5)))
      .mul(float(0.23).add(u.coverage.mul(0.46))).clamp(0,0.72);
    const viewDirection=normalize(u.cameraPosition.sub(positionWorld));
    const lightDirection=normalize(u.sunDirection).negate();
    const forwardScatter=max(viewDirection.dot(lightDirection),0).pow(7);
    const topLighting=upperLit.div(max(integratedDensity,0.001)).clamp(0,1);
    const edge=smoothstep(0.015,0.20,field)
      .mul(float(1).sub(smoothstep(0.60,0.98,field)));
    const rimLight=edge.mul(float(0.18).add(forwardScatter.mul(0.82)))
      .mul(float(0.20).add(u.daylight.mul(0.80)));
    const underside=mix(vec3(0.055,0.080,0.135),vec3(0.27,0.34,0.43),u.daylight);
    const sunlit=u.sunColor.mul(float(0.40).add(sunlightTransmittance.mul(0.66)));
    const lightingBlend=float(0.16).add(u.daylight.mul(0.48))
      .add(topLighting.mul(0.28)).clamp(0,0.94);
    const cloudColor=mix(underside,sunlit,lightingBlend).mul(
      float(0.72).add(sunlightTransmittance.mul(0.38))
    ).add(u.sunColor.mul(
      rimLight.mul(0.32).add(forwardScatter.mul(u.rayStrength).mul(1.45))
    ));
    const twilightColor=mix(cloudColor,vec3(1.0,0.48,0.42),
      u.twilight.mul(float(0.08).add(field.mul(0.14))));
    return vec4(twilightColor,alpha);
  })();
}

function buildGroundFogVolumeNode(u){
  return Fn(() => {
    const drift=vec2(
      u.time.mul(float(0.020).add(u.wind.mul(0.00026))),
      u.time.mul(float(0.009).add(u.wind.mul(0.00012)))
    );
    const p=positionWorld.xz.mul(0.00105).sub(drift);
    const broad=noise2(p.mul(0.82));
    const detail=noise2(p.mul(3.2).add(vec2(7.4,2.2)));
    const patches=smoothstep(0.28,0.68,broad.add(detail.sub(0.5).mul(0.17)));
    const integratedDensity=patches.mul(0.302).mul(float(0.88).add(detail.mul(0.12)));
    const lightA=noise2(p.add(u.sunDirection.xz.mul(0.20)));
    const lightB=noise2(p.add(u.sunDirection.xz.mul(0.44)));
    const transmittance=exp(lightA.add(lightB).mul(-0.22));
    const alpha=float(1).sub(exp(integratedDensity.mul(-15.0)))
      .mul(u.density).clamp(0,0.46);
    const viewDirection=normalize(u.cameraPosition.sub(positionWorld));
    const lightDirection=normalize(u.sunDirection).negate();
    const viewSun=max(viewDirection.dot(lightDirection),0).pow(2);
    const nightFog=vec3(0.14,0.19,0.28);
    const dayFog=vec3(0.72,0.81,0.86);
    const baseColor=mix(nightFog,dayFog,u.daylight);
    const sunlitColor=u.sunColor.mul(float(0.72).add(transmittance.mul(0.22)));
    const fogColor=mix(baseColor,sunlitColor,
      u.twilight.mul(0.24).add(viewSun.mul(0.08)));
    return vec4(fogColor,alpha);
  })();
}

/*
 * Grade Optimizer — sky, AI cloud atlas and volumetric weather.
 * Volumetric clouds retain the original activation threshold for all cloud presets.
 */

export const VOLUMETRIC_CLOUD_MIN_COVERAGE = 0.015;
export function shouldRenderVolumetricClouds(coverage, enabled = true) {
  const value = Number(coverage);
  return !!enabled && Number.isFinite(value) && value > VOLUMETRIC_CLOUD_MIN_COVERAGE;
}

export function calculateSnowfallVisualIntensity(snowfall) {
  const value=Number(snowfall);
  if(!Number.isFinite(value))return 0;
  return Math.pow(Math.max(0,Math.min(1,value)),0.82);
}

export function calculateSnowParticleCount(snowfall,baseCount=2600) {
  const count=Number(baseCount);
  if(!Number.isFinite(count)||count<=0)return 0;
  return Math.round(count*calculateSnowfallVisualIntensity(snowfall));
}

export function calculateSnowStreakFactor(wind) {
  const speed=Number(wind);
  if(!Number.isFinite(speed))return 0;
  return Math.max(0,Math.min(1,(speed-10)/30));
}

export class WeatherSystem {
  static PRESETS = {
    clear:    { label: 'Ясно', clouds: 0.00, snowfall: 0.00, wind: 2,  visibility: 1.00 },
    light:    { label: 'Лёгкая облачность', clouds: 0.18, snowfall: 0.00, wind: 3,  visibility: 0.99 },
    snow:     { label: 'Снегопад', clouds: 0.78, snowfall: 0.68, wind: 14, visibility: 0.52 },
    blizzard: { label: 'Метель', clouds: 1.00, snowfall: 1.00, wind: 50, visibility: 0.18 }
  };

  constructor({ THREE, scene, camera, hemisphere, sun, fogNear = 1800, fogFar = 9000 }) {
    this.THREE = THREE;
    this.scene = scene;
    this.camera = camera;
    this.hemisphere = hemisphere;
    this.sun = sun;
    this.baseFogNear = fogNear;
    this.baseFogFar = fogFar;
    this.sunDirection = new THREE.Vector3(0, 1, 0);
    this.cameraPosition = new THREE.Vector3();
    // Snow is camera-space geometry, but the camera itself is not part of the
    // scene graph. A separate scene-root rig follows the camera transform so
    // the renderer always traverses and draws the snowfall / wind streaks.
    this.cameraWeatherRig = new THREE.Group();
    this.cameraWeatherRig.name = 'GO_CameraWeatherRig';
    this.scene.add(this.cameraWeatherRig);
    this.cameraWeatherRig.position.copy(camera.position);
    this.cameraWeatherRig.quaternion.copy(camera.quaternion);
    this.elapsed = 0;
    this.params = { ...WeatherSystem.PRESETS.light, preset: 'light', groundFog: false, volumetrics: true };
    // Keep expensive volumetric passes out of the first terrain-loading frames.
    this.sceneReady = false;
    // Temporary presentation override; it never mutates saved weather settings.
    this.cloudsVisible = true;
    // Temporary optimizer override; it never changes saved weather settings.
    this.volumetricsVisible = true;
    this.lastSkyColors = null;
    this.nightCloudColor = new THREE.Color(0x536477);
    this.dayCloudColor = new THREE.Color(0xf2f5f7);
    this.mutedCloudColor = new THREE.Color(0xc4d0d9);

    // Use a texture-backed sky dome for reliable output across WebGPU drivers.
    // WebGPU applies tone mapping and output color conversion at the end of the
    // render pipeline, including to materials that set toneMapped=false.
    this.skyCanvas = document.createElement('canvas');
    this.skyCanvas.width = 2048;
    this.skyCanvas.height = 1024;
    this.skyContext = this.skyCanvas.getContext('2d', { alpha: false });
    this.skyTexture = new THREE.CanvasTexture(this.skyCanvas);
    this.skyTexture.colorSpace = THREE.SRGBColorSpace;
    this.skyTexture.mapping = THREE.UVMapping;
    this.skyTexture.minFilter = THREE.LinearFilter;
    this.skyTexture.magFilter = THREE.LinearFilter;

    this.previousSceneBackground = this.scene.background;
    this.skyBackgroundColor = new THREE.Color(0x01030a);
    this.scene.background = this.skyBackgroundColor;
    this.skyDomeGeometry = new THREE.SphereGeometry(16000, 48, 32);
    this.skyDomeMaterial = new THREE.MeshBasicMaterial({
      map: this.skyTexture,
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
      fog: false,
      toneMapped: true
    });
    this.skyDome = new THREE.Mesh(this.skyDomeGeometry, this.skyDomeMaterial);
    this.skyDome.name = 'GO_WorldSkyDome';
    this.skyDome.frustumCulled = false;
    this.skyDome.renderOrder = -1100;
    this.skyDome.position.copy(camera.position);
    this.scene.add(this.skyDome);

    this.sunTexture = this.makeSunTexture();
    this.sunMaterial = new THREE.SpriteMaterial({
      map: this.sunTexture,
      color: 0xfff0d1,
      transparent: true,
      opacity: 0.62,
      blending: THREE.NormalBlending,
      depthWrite: false,
      depthTest: true,
      fog: false,
      toneMapped: false
    });
    this.sunGlow = new THREE.Sprite(this.sunMaterial);
    this.sunGlow.name = 'GO_SunGlow';
    this.sunGlow.scale.set(1760, 1760, 1);
    this.sunGlow.renderOrder = -950;
    this.scene.add(this.sunGlow);

    this.cloudFallbackTexture = this.makeCloudTexture();
    this.cloudMaterials = Array.from({ length: 9 }, () => new THREE.SpriteMaterial({
      map: this.cloudFallbackTexture, color: 0xffffff, transparent: true,
      opacity: 0.68, alphaTest: 0.012, depthWrite: false, depthTest: true,
      fog: false, toneMapped: false
    }));
    this.cloudAtlasTexture = new THREE.TextureLoader().load(
      new URL('./assets/cloud-atlas.v1.svg', import.meta.url).href,
      texture => {
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.minFilter = THREE.LinearMipmapLinearFilter;
        texture.magFilter = THREE.LinearFilter;
        texture.generateMipmaps = true;
        this.cloudMaterials.forEach((material,index) => {
          const map = texture.clone();
          const column = index % 3, row = Math.floor(index / 3);
          map.wrapS = THREE.ClampToEdgeWrapping;
          map.wrapT = THREE.ClampToEdgeWrapping;
          map.repeat.set(1/3,1/3);
          map.offset.set(column/3,1-(row+1)/3);
          map.colorSpace = THREE.SRGBColorSpace;
          map.minFilter = THREE.LinearMipmapLinearFilter;
          map.magFilter = THREE.LinearFilter;
          map.generateMipmaps = true;
          map.needsUpdate = true;
          material.map = map;
          material.needsUpdate = true;
        });
      },
      undefined,
      error => console.warn('AI cloud atlas load failed; keeping procedural fallback.',error)
    );
    this.clouds = [];
    let seed = 0x5a17c9;
    const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const goldenAngle = Math.PI * (3-Math.sqrt(5));
    for(let i=0;i<48;i++){
      const azimuth=i*goldenAngle+random()*0.28;
      const elevation=0.055+random()*0.33;
      const radius=8300+random()*1500;
      const horizontal=Math.cos(elevation)*radius;
      const offset=new THREE.Vector3(Math.cos(azimuth)*horizontal,Math.sin(elevation)*radius,Math.sin(azimuth)*horizontal);
      const cloudType=Math.floor(random()*this.cloudMaterials.length);
      const sprite=new THREE.Sprite(this.cloudMaterials[cloudType]);
      sprite.name='GO_Cloud_'+String(i+1).padStart(2,'0');
      const width=1050+random()*1650;
      const height=width*(0.54+random()*0.12);
      sprite.scale.set(width,height,1);
      sprite.renderOrder=-890;
      sprite.visible=false;
      this.scene.add(sprite);
      this.clouds.push({sprite,offset,baseX:offset.x,baseZ:offset.z,phase:random()*Math.PI*2,cloudType});
    }

    this.cloudVolumeUniforms={
      time:uniform(0),coverage:uniform(this.params.clouds),wind:uniform(this.params.wind),
      daylight:uniform(1),twilight:uniform(0),rayStrength:uniform(0),
      sunDirection:uniform(this.sunDirection.clone()),
      sunColor:uniform(new THREE.Color(0xfff0d1)),
      cameraPosition:uniform(camera.position.clone())
    };
    this.cloudVolumeGeometry=new THREE.PlaneGeometry(24000,24000);
    this.cloudVolumeMaterial=new THREE.MeshBasicNodeMaterial({
      transparent:true,depthWrite:false,depthTest:true,
      side:THREE.DoubleSide,toneMapped:false,alphaTest:0.008
    });
    const cloudOutput=buildCloudVolumeNode(this.cloudVolumeUniforms);
    this.cloudVolumeMaterial.colorNode=cloudOutput.rgb;
    this.cloudVolumeMaterial.opacityNode=cloudOutput.a;
    this.cloudVolume=new THREE.Mesh(this.cloudVolumeGeometry,this.cloudVolumeMaterial);
    this.cloudVolume.name='GO_VolumetricCloudLayer';
    this.cloudVolume.rotation.x=-Math.PI/2;
    this.cloudVolume.position.y=2700;
    this.cloudVolume.frustumCulled=false;
    this.cloudVolume.renderOrder=-900;
    this.scene.add(this.cloudVolume);
    // Optional low-altitude mist. The group starts hidden and follows the scene focus.
    this.groundFogTexture = this.makeGroundFogTexture();
    this.groundFogMaterial = new THREE.SpriteMaterial({
      map: this.groundFogTexture, color: 0xd6e4eb, transparent: true,
      opacity: 0.16, depthWrite: false, depthTest: true,
      fog: false, toneMapped: true
    });
    this.groundFogGroup = new THREE.Group();
    this.groundFogGroup.name = 'GO_GroundFog';
    this.groundFogGroup.visible = false;
    this.scene.add(this.groundFogGroup);
    this.groundFogSprites = [];
    this.groundFogAnchor = new THREE.Vector3();
    for (let i = 0; i < 12; i++) {
      const angle = i * goldenAngle + random() * 0.45;
      const radius = 280 + random() * 1850;
      const offset = new THREE.Vector3(
        Math.cos(angle) * radius, 7 + random() * 26, Math.sin(angle) * radius
      );
      const sprite = new THREE.Sprite(this.groundFogMaterial);
      sprite.name = 'GO_GroundFog_' + String(i + 1).padStart(2, '0');
      sprite.scale.set(850 + random() * 1150, 150 + random() * 170, 1);
      sprite.renderOrder = 2;
      sprite.visible = false;
      this.groundFogGroup.add(sprite);
      this.groundFogSprites.push({ sprite, offset, drift: 0.08 + random() * 0.14 });
    }

    this.groundFogVolumeUniforms={
      time:uniform(0),density:uniform(0.46),wind:uniform(this.params.wind),
      daylight:uniform(1),twilight:uniform(0),
      sunDirection:uniform(this.sunDirection.clone()),
      sunColor:uniform(new THREE.Color(0xfff0d1)),
      cameraPosition:uniform(camera.position.clone())
    };
    this.groundFogVolumeGeometry=new THREE.PlaneGeometry(9000,9000);
    this.groundFogVolumeMaterial=new THREE.MeshBasicNodeMaterial({
      transparent:true,depthWrite:false,depthTest:true,side:THREE.DoubleSide,
      toneMapped:false,alphaTest:0.008
    });
    const groundFogOutput=buildGroundFogVolumeNode(this.groundFogVolumeUniforms);
    this.groundFogVolumeMaterial.colorNode=groundFogOutput.rgb;
    this.groundFogVolumeMaterial.opacityNode=groundFogOutput.a;
    this.groundFogVolume=new THREE.Mesh(this.groundFogVolumeGeometry,this.groundFogVolumeMaterial);
    this.groundFogVolume.name='GO_VolumetricGroundFog';
    this.groundFogVolume.rotation.x=-Math.PI/2;
    this.groundFogVolume.position.y=55;
    this.groundFogVolume.frustumCulled=false;
    this.groundFogVolume.renderOrder=3;
    this.groundFogVolume.visible=false;
    this.scene.add(this.groundFogVolume);
    this.createNightSky();

    this.snowTexture = this.makeSnowTexture();
    // Particles live in camera space and are seeded inside the visible frustum.
    // This keeps snowfall visible from every camera angle without a large world-space volume.
    this.snowCount = 2600;
    this.snowPositions = new Float32Array(this.snowCount * 3);
    this.snowVelocity = new Float32Array(this.snowCount * 2);
    const snowTanHalfFov = Math.tan(THREE.MathUtils.degToRad(camera.fov * 0.5));
    for (let i = 0; i < this.snowCount; i++) {
      const j = i * 3;
      const depth = 8 + random() * 62;
      const halfHeight = depth * snowTanHalfFov * 0.92;
      const halfWidth = halfHeight * (camera.aspect || 1) * 0.92;
      this.snowPositions[j] = (random() * 2 - 1) * halfWidth;
      this.snowPositions[j + 1] = (random() * 2 - 1) * halfHeight;
      this.snowPositions[j + 2] = -depth;
      this.snowVelocity[i * 2] = 0.55 + random() * 0.8;
      this.snowVelocity[i * 2 + 1] = (random() - 0.5) * 0.45;
    }
    // Each flake is one instanced camera-facing quad. Its initial camera-space
    // position, velocity, size and phase remain static GPU attributes; TSL animates
    // the vertices without uploading 2,600 positions from JavaScript every frame.
    const snowQuad=new THREE.PlaneGeometry(1,1);
    this.snowGeometry=new THREE.InstancedBufferGeometry();
    this.snowGeometry.setIndex(snowQuad.index.clone());
    this.snowGeometry.setAttribute('position',snowQuad.attributes.position.clone());
    this.snowGeometry.setAttribute('uv',snowQuad.attributes.uv.clone());
    snowQuad.dispose();

    this.snowSize=new Float32Array(this.snowCount);
    this.snowPhases=new Float32Array(this.snowCount);
    for(let i=0;i<this.snowCount;i++){
      this.snowSize[i]=0.65+random()*0.9;
      this.snowPhases[i]=random()*Math.PI*2;
    }
    const snowCenterAttribute=new THREE.InstancedBufferAttribute(this.snowPositions,3).setUsage(THREE.StaticDrawUsage);
    const snowMotionAttribute=new THREE.InstancedBufferAttribute(this.snowVelocity,2).setUsage(THREE.StaticDrawUsage);
    const snowSizeAttribute=new THREE.InstancedBufferAttribute(this.snowSize,1).setUsage(THREE.StaticDrawUsage);
    const snowPhaseAttribute=new THREE.InstancedBufferAttribute(this.snowPhases,1).setUsage(THREE.StaticDrawUsage);
    this.snowGeometry.setAttribute('aCenter',snowCenterAttribute);
    this.snowGeometry.setAttribute('aMotion',snowMotionAttribute);
    this.snowGeometry.setAttribute('aSize',snowSizeAttribute);
    this.snowGeometry.setAttribute('aPhase',snowPhaseAttribute);
    this.snowGeometry.instanceCount=0;

    this.snowUniforms={
      time:uniform(0),fallSpeed:uniform(10),lateralSpeed:uniform(0.012),
      tanHalfFov:uniform(snowTanHalfFov),aspect:uniform(camera.aspect||1),
      snowfall:uniform(0),opacity:uniform(0.92)
    };
    const aCenter=instancedBufferAttribute(snowCenterAttribute,'vec3');
    const aMotion=instancedBufferAttribute(snowMotionAttribute,'vec2');
    const aSize=instancedBufferAttribute(snowSizeAttribute,'float');
    const aPhase=instancedBufferAttribute(snowPhaseAttribute,'float');
    const snowPositionNode=Fn(()=>{
      const depth=max(float(8),aCenter.z.negate());
      const halfHeight=depth.mul(this.snowUniforms.tanHalfFov).mul(0.92);
      const halfWidth=halfHeight.mul(this.snowUniforms.aspect).mul(0.92);
      const wrappedY=fract(
        aCenter.y
          .sub(this.snowUniforms.time.mul(this.snowUniforms.fallSpeed).mul(float(0.95).add(aMotion.y)))
          .add(halfHeight).div(halfHeight.mul(2))
      ).mul(halfHeight.mul(2)).sub(halfHeight);
      const wrappedX=fract(
        aCenter.x
          .add(this.snowUniforms.time.mul(this.snowUniforms.lateralSpeed).mul(aMotion.x))
          .add(halfWidth).div(halfWidth.mul(2))
      ).mul(halfWidth.mul(2)).sub(halfWidth);
      const flakeSize=depth.mul(0.0055).mul(aSize)
        .mul(float(0.82).add(this.snowUniforms.snowfall.mul(0.58)));
      const x=wrappedX
        .add(sin(this.snowUniforms.time.mul(0.72).add(aPhase)).mul(0.045))
        .add(positionLocal.x.mul(flakeSize));
      const y=wrappedY
        .add(cos(this.snowUniforms.time.mul(0.58).add(aPhase.mul(1.31))).mul(0.035))
        .add(positionLocal.y.mul(flakeSize));
      return vec3(x,y,aCenter.z);
    })();
    const snowTextureNode=texture(this.snowTexture,uv());
    this.snowMaterial=new THREE.MeshBasicNodeMaterial({
      transparent:true,alphaTest:0.015,depthWrite:false,depthTest:true,
      side:THREE.DoubleSide,fog:false,toneMapped:false
    });
    this.snowMaterial.positionNode=snowPositionNode;
    this.snowMaterial.colorNode=snowTextureNode.rgb.mul(vec3(0.94,0.97,1.0));
    this.snowMaterial.opacityNode=snowTextureNode.a
      .mul(this.snowUniforms.opacity)
      .mul(float(0.82).add(sin(this.snowUniforms.time.mul(1.15).add(aPhase)).mul(0.18)));
    this.snow=new THREE.Mesh(this.snowGeometry,this.snowMaterial);
    this.snow.name='GO_Snowfall_GPU';
    this.snow.frustumCulled=false;
    this.snow.renderOrder=1000;
    this.activeSnowflakes=0;
    this.snow.visible=false;
    this.cameraWeatherRig.add(this.snow);

    this.streakCount = 320;
    this.streakPositions = new Float32Array(this.streakCount * 6);
    for (let i = 0; i < this.streakCount; i++) {
      const j = i * 6;
      const depth = 9 + random() * 60;
      const halfHeight = depth * snowTanHalfFov * 0.90;
      const halfWidth = halfHeight * (camera.aspect || 1) * 0.90;
      const x = (random() * 2 - 1) * halfWidth;
      const y = (random() * 2 - 1) * halfHeight;
      const z = -depth;
      this.streakPositions[j] = x;
      this.streakPositions[j + 1] = y;
      this.streakPositions[j + 2] = z;
      this.streakPositions[j + 3] = x + 0.12;
      this.streakPositions[j + 4] = y + 0.55;
      this.streakPositions[j + 5] = z;
    }
    this.streakGeometry = new THREE.BufferGeometry();
    this.streakGeometry.setAttribute('position', new THREE.BufferAttribute(this.streakPositions, 3).setUsage(THREE.DynamicDrawUsage));
    this.streakMaterial = new THREE.LineBasicMaterial({
      color: 0xf4f9ff, transparent: true, opacity: 0.28,
      depthWrite: false, depthTest: true, fog: false
    });
    this.streaks = new THREE.LineSegments(this.streakGeometry, this.streakMaterial);
    this.streaks.name = 'GO_WindDrivenSnowStreaks';
    this.streaks.frustumCulled = false;
    this.streaks.renderOrder = 1001;
    this.streakGeometry.setDrawRange(0, 0);
    this.cameraWeatherRig.add(this.streaks);

    this.applyWeather(this.params);
    this.drawSky({
      top: new THREE.Color(0x4b83b8),
      horizon: new THREE.Color(0xd6e5ef),
      bottom: new THREE.Color(0x94a9b8),
      sunColor: new THREE.Color(0xfff2d9),
      sunStrength: 1
    });
  }

  createNightSky() {
    const THREE=this.THREE;
    let seed=0x72a19d;
    const random=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};
    const count=2300,positions=new Float32Array(count*3),sizes=new Float32Array(count),phases=new Float32Array(count),colors=new Float32Array(count*3);
    for(let i=0;i<count;i++){
      const y=0.035+random()*0.965,angle=random()*Math.PI*2,horizontal=Math.sqrt(Math.max(0,1-y*y)),radius=9300;
      positions[i*3]=Math.cos(angle)*horizontal*radius;
      positions[i*3+1]=y*radius;
      positions[i*3+2]=Math.sin(angle)*horizontal*radius;
      sizes[i]=0.62+Math.pow(random(),2.25)*2.05;
      phases[i]=random()*Math.PI*2;
      const temperature=random();
      const color=temperature<0.16?[0.69,0.81,1.0]:temperature>0.86?[1.0,0.84,0.66]:[0.86,0.92,1.0];
      colors[i*3]=color[0];colors[i*3+1]=color[1];colors[i*3+2]=color[2];
    }
    this.starsGeometry=new THREE.BufferGeometry();
    this.starsGeometry.setAttribute('position',new THREE.BufferAttribute(positions,3));
    this.starsGeometry.setAttribute('aSize',new THREE.BufferAttribute(sizes,1));
    this.starsGeometry.setAttribute('aPhase',new THREE.BufferAttribute(phases,1));
    this.starsGeometry.setAttribute('color',new THREE.BufferAttribute(colors,3));
    this.starsGeometry.setAttribute('color',new THREE.BufferAttribute(colors,3));
    this.starsMaterial=new THREE.PointsMaterial({
      color:0xffffff,size:2.25,sizeAttenuation:false,vertexColors:true,
      transparent:true,opacity:0,depthWrite:false,depthTest:true,
      blending:THREE.AdditiveBlending,toneMapped:false
    });
    this.stars=new THREE.Points(this.starsGeometry,this.starsMaterial);
    this.stars.name='GO_StarField';this.stars.frustumCulled=false;this.stars.renderOrder=-1000;
    this.scene.add(this.stars);

    this.moonTexture=this.makeMoonTexture();
    this.moonGlowTexture=this.makeMoonGlowTexture();
    this.moonGlowMaterial=new THREE.SpriteMaterial({
      map:this.moonGlowTexture,color:0x91a9d2,transparent:true,opacity:0,
      depthWrite:false,depthTest:false,fog:false,toneMapped:false
    });
    this.moonGlow=new THREE.Sprite(this.moonGlowMaterial);
    this.moonGlow.name='GO_MoonGlow';this.moonGlow.scale.set(1450,1450,1);
    this.moonGlow.renderOrder=-956;this.moonGlow.visible=false;this.scene.add(this.moonGlow);
    this.moonMaterial=new THREE.SpriteMaterial({
      map:this.moonTexture,color:0xf1f3f6,transparent:true,opacity:0,
      depthWrite:false,depthTest:true,fog:false,toneMapped:false
    });
    this.moon=new THREE.Sprite(this.moonMaterial);
    this.moon.name='GO_Moon';this.moon.scale.set(360,360,1);
    this.moon.renderOrder=-954;this.moon.visible=false;this.scene.add(this.moon);
    this.moonDirection=new THREE.Vector3(0,1,0);
  }

  makeMoonTexture() {
    const canvas=document.createElement('canvas');canvas.width=canvas.height=256;
    const ctx=canvas.getContext('2d');ctx.clearRect(0,0,256,256);
    ctx.save();ctx.beginPath();ctx.arc(128,128,113,0,Math.PI*2);ctx.clip();
    const face=ctx.createRadialGradient(88,76,8,128,128,126);
    face.addColorStop(0,'#f0f2ed');face.addColorStop(0.52,'#ccd3dc');face.addColorStop(1,'#8e9bad');
    ctx.fillStyle=face;ctx.fillRect(0,0,256,256);
    let seed=0x4f1bb5;const random=()=>{seed=(seed*1664525+1013904223)>>>0;return seed/4294967296;};
    for(let i=0;i<58;i++){
      const x=18+random()*220,y=18+random()*220,r=2.5+random()*12,shade=Math.round(108+random()*48);
      ctx.fillStyle='rgba('+shade+','+(shade+8)+','+(shade+20)+','+(0.08+random()*0.16)+')';
      ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill();
      ctx.strokeStyle='rgba(255,255,255,0.12)';ctx.lineWidth=1.2;ctx.stroke();
    }
    ctx.restore();
    const texture=new this.THREE.CanvasTexture(canvas);texture.colorSpace=this.THREE.SRGBColorSpace;return texture;
  }

  makeMoonGlowTexture() {
    const canvas=document.createElement('canvas');canvas.width=canvas.height=256;
    const ctx=canvas.getContext('2d');
    const glow=ctx.createRadialGradient(128,128,4,128,128,126);
    glow.addColorStop(0,'rgba(190,211,255,0.38)');
    glow.addColorStop(0.18,'rgba(160,190,242,0.16)');
    glow.addColorStop(0.55,'rgba(130,164,220,0.045)');
    glow.addColorStop(1,'rgba(130,164,220,0)');
    ctx.fillStyle=glow;ctx.fillRect(0,0,256,256);
    const texture=new this.THREE.CanvasTexture(canvas);texture.colorSpace=this.THREE.SRGBColorSpace;return texture;
  }

  colorCss(color) {
    return color.getStyle(this.THREE.SRGBColorSpace);
  }

  makeSunTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 256;
    const ctx = canvas.getContext('2d');
    const g = ctx.createRadialGradient(128, 128, 2, 128, 128, 126);
    g.addColorStop(0, 'rgba(255,255,246,1)');
    g.addColorStop(0.12, 'rgba(255,244,218,0.95)');
    g.addColorStop(0.30, 'rgba(255,219,161,0.36)');
    g.addColorStop(0.62, 'rgba(255,194,128,0.08)');
    g.addColorStop(1, 'rgba(255,190,120,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 256, 256);
    const texture = new this.THREE.CanvasTexture(canvas);
    texture.colorSpace = this.THREE.SRGBColorSpace;
    return texture;
  }

  makeCloudTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 512;
    const ctx = canvas.getContext('2d');
    let seed = 0x5f31a7;
    const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

    // Connected cumulus banks with cool shaded undersides and bright upper lobes.
    for (let bank = 0; bank < 7; bank++) {
      const cx = 70 + random() * 884;
      const cy = 170 + random() * 165;
      const spreadX = 95 + random() * 105;
      const spreadY = 34 + random() * 28;
      const puffs = 7 + Math.floor(random() * 8);
      const base = ctx.createLinearGradient(0, cy - 45, 0, cy + 125);
      base.addColorStop(0, 'rgba(255,255,255,0)');
      base.addColorStop(0.28, 'rgba(242,248,252,0.22)');
      base.addColorStop(0.72, 'rgba(160,181,199,0.24)');
      base.addColorStop(1, 'rgba(160,181,199,0)');
      ctx.fillStyle = base;
      ctx.beginPath();
      ctx.ellipse(cx, cy + 34, spreadX * 1.35, spreadY * 1.25, 0, 0, Math.PI * 2);
      ctx.fill();

      for (let puff = 0; puff < puffs; puff++) {
        const x = cx + (random() - 0.5) * spreadX * 2.15;
        const y = cy + (random() - 0.5) * spreadY * 1.35;
        const rx = 24 + random() * (36 + spreadX * 0.34);
        const ry = 20 + random() * (24 + spreadY * 0.55);
        const shade = ctx.createRadialGradient(x + rx * 0.12, y + ry * 0.5, 1, x, y + ry * 0.28, Math.max(rx, ry) * 1.22);
        shade.addColorStop(0, 'rgba(108,132,153,0.28)');
        shade.addColorStop(0.58, 'rgba(151,171,189,0.16)');
        shade.addColorStop(1, 'rgba(170,190,207,0)');
        ctx.fillStyle = shade;
        ctx.beginPath();
        ctx.ellipse(x, y + ry * 0.2, rx * 1.1, ry * 0.9, 0, 0, Math.PI * 2);
        ctx.fill();

        const light = ctx.createRadialGradient(x - rx * 0.24, y - ry * 0.38, 1, x, y, Math.max(rx, ry) * 1.18);
        light.addColorStop(0, 'rgba(255,255,255,0.86)');
        light.addColorStop(0.36, 'rgba(252,254,255,0.78)');
        light.addColorStop(0.68, 'rgba(229,239,247,0.42)');
        light.addColorStop(1, 'rgba(215,229,239,0)');
        ctx.fillStyle = light;
        ctx.beginPath();
        ctx.ellipse(x, y - ry * 0.12, rx, ry, (random() - 0.5) * 0.22, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    const texture = new this.THREE.CanvasTexture(canvas);
    texture.colorSpace = this.THREE.SRGBColorSpace;
    texture.minFilter = this.THREE.LinearMipmapLinearFilter;
    texture.magFilter = this.THREE.LinearFilter;
    texture.generateMipmaps = true;
    return texture;
  }

  makeGodRayTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 768;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, 768, 768);
    ctx.globalCompositeOperation = 'lighter';
    const rays = [
      { x: 35, width: 28, alpha: 0.13 }, { x: 115, width: 36, alpha: 0.17 },
      { x: 205, width: 26, alpha: 0.12 }, { x: 315, width: 42, alpha: 0.18 },
      { x: 455, width: 30, alpha: 0.13 }, { x: 570, width: 38, alpha: 0.16 },
      { x: 720, width: 25, alpha: 0.12 }
    ];
    for (const ray of rays) {
      const g = ctx.createLinearGradient(384, 384, ray.x, 748);
      g.addColorStop(0, 'rgba(255,245,220,0)');
      g.addColorStop(0.16, 'rgba(255,242,211,' + (ray.alpha * 0.78) + ')');
      g.addColorStop(0.62, 'rgba(255,235,199,' + (ray.alpha * 0.52) + ')');
      g.addColorStop(1, 'rgba(255,230,190,0)');
      ctx.fillStyle = g;
      ctx.shadowBlur = 24;
      ctx.shadowColor = 'rgba(255,236,199,0.12)';
      ctx.beginPath();
      ctx.moveTo(384, 384);
      ctx.lineTo(ray.x - ray.width, 748);
      ctx.lineTo(ray.x + ray.width, 748);
      ctx.closePath();
      ctx.fill();
    }
    ctx.shadowBlur = 0;
    const halo = ctx.createRadialGradient(384, 384, 4, 384, 384, 290);
    halo.addColorStop(0, 'rgba(255,244,220,0.22)');
    halo.addColorStop(0.34, 'rgba(255,238,207,0.08)');
    halo.addColorStop(1, 'rgba(255,235,205,0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, 768, 768);
    const texture = new this.THREE.CanvasTexture(canvas);
    texture.colorSpace = this.THREE.SRGBColorSpace;
    texture.minFilter = this.THREE.LinearFilter;
    texture.magFilter = this.THREE.LinearFilter;
    return texture;
  }

  makeGroundFogTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 1024;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    let seed = 0x31d9a7;
    const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    for (let i = 0; i < 26; i++) {
      const x = 25 + random() * 974;
      const y = 68 + random() * 132;
      const rx = 65 + random() * 135;
      const ry = 9 + random() * 28;
      const g = ctx.createRadialGradient(x, y, 1, x, y, Math.max(rx, ry));
      g.addColorStop(0, 'rgba(220,233,239,0.24)');
      g.addColorStop(0.42, 'rgba(209,226,235,0.15)');
      g.addColorStop(0.78, 'rgba(190,212,225,0.055)');
      g.addColorStop(1, 'rgba(190,212,225,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(x, y, rx, ry, (random() - 0.5) * 0.05, 0, Math.PI * 2);
      ctx.fill();
    }
    const texture = new this.THREE.CanvasTexture(canvas);
    texture.colorSpace = this.THREE.SRGBColorSpace;
    texture.minFilter = this.THREE.LinearMipmapLinearFilter;
    texture.magFilter = this.THREE.LinearFilter;
    texture.generateMipmaps = true;
    return texture;
  }

  makeSnowTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 32;
    const ctx = canvas.getContext('2d');
    const g = ctx.createRadialGradient(16, 16, 0, 16, 16, 15);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.3, 'rgba(255,255,255,0.88)');
    g.addColorStop(0.72, 'rgba(225,240,250,0.28)');
    g.addColorStop(1, 'rgba(225,240,250,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 32, 32);
    const texture = new this.THREE.CanvasTexture(canvas);
    texture.colorSpace = this.THREE.SRGBColorSpace;
    return texture;
  }

  drawSky({top,horizon,bottom,sunColor,sunStrength=1,sunPower=1,sunDirection,sunVisible=true,twilight=0,atmosphereStrength=1}) {
    const ctx=this.skyContext;if(!ctx)return;
    // Keep a useful daylight/twilight fallback if the dome itself fails to draw.
    this.skyBackgroundColor.copy(horizon);
    const atmosphere=this.THREE.MathUtils.clamp(Number(atmosphereStrength),0,1);
    const last=this.lastSkyColors;
    const sunAzimuth=sunDirection?Math.atan2(sunDirection.z,sunDirection.x):0;
    const azimuthDelta=last&&Number.isFinite(last.sunAzimuth)
      ?Math.abs(Math.atan2(Math.sin(sunAzimuth-last.sunAzimuth),Math.cos(sunAzimuth-last.sunAzimuth)))
      :Math.PI;
    const colorDelta=!last||Math.max(
      Math.abs(top.r-last.top.r),Math.abs(top.g-last.top.g),Math.abs(top.b-last.top.b),
      Math.abs(horizon.r-last.horizon.r),Math.abs(horizon.g-last.horizon.g),Math.abs(horizon.b-last.horizon.b),
      Math.abs(bottom.r-last.bottom.r),Math.abs(bottom.g-last.bottom.g),Math.abs(bottom.b-last.bottom.b)
    )>0.0012;
    const skyColorChanged=colorDelta||Math.abs((last?.twilight??-1)-twilight)>0.006||azimuthDelta>0.045;
    if(skyColorChanged){
      const zenith=top.clone().multiplyScalar(0.76);
      const upperMid=top.clone().lerp(horizon,0.27);
      const upperGlow=top.clone().lerp(horizon,0.48);
      const middle=top.clone().lerp(horizon,0.64);
      const rose=horizon.clone().lerp(new this.THREE.Color(0xd97891),twilight*0.62);
      const coral=horizon.clone().lerp(new this.THREE.Color(0xff875f),twilight*0.88);
      const warmHaze=new this.THREE.Color(0xffc18b);
      const horizonBand=horizon.clone().lerp(warmHaze,twilight*0.34);
      const lower=horizon.clone().lerp(bottom,0.46);
      const deepLower=bottom.clone().multiplyScalar(0.92);
      const gradient=ctx.createLinearGradient(0,0,0,this.skyCanvas.height);
      gradient.addColorStop(0.00,this.colorCss(zenith));
      gradient.addColorStop(0.13,this.colorCss(top));
      gradient.addColorStop(0.28,this.colorCss(upperMid));
      gradient.addColorStop(0.375,this.colorCss(upperGlow));
      gradient.addColorStop(0.425,this.colorCss(middle));
      gradient.addColorStop(0.465,this.colorCss(rose));
      gradient.addColorStop(0.505,this.colorCss(coral));
      gradient.addColorStop(0.545,this.colorCss(horizonBand));
      gradient.addColorStop(0.605,this.colorCss(horizon));
      gradient.addColorStop(0.76,this.colorCss(lower));
      gradient.addColorStop(1.00,this.colorCss(deepLower));
      ctx.fillStyle=gradient;ctx.fillRect(0,0,this.skyCanvas.width,this.skyCanvas.height);

      // Keep only a faint atmospheric edge at the horizon; the alpine daytime sky stays clear and blue.
      const hazeAlpha=(0.006+sunStrength*0.010+twilight*0.045)*atmosphere;
      const haze=ctx.createLinearGradient(0,this.skyCanvas.height*0.39,0,this.skyCanvas.height*0.64);
      haze.addColorStop(0,'rgba(255,255,255,0)');
      haze.addColorStop(0.46,'rgba(255,230,216,'+hazeAlpha+')');
      haze.addColorStop(0.72,'rgba(226,237,246,'+(hazeAlpha*0.42)+')');
      haze.addColorStop(1,'rgba(255,255,255,0)');
      ctx.fillStyle=haze;ctx.fillRect(0,this.skyCanvas.height*0.38,this.skyCanvas.width,this.skyCanvas.height*0.28);

      // Equirectangular X follows solar azimuth; repeat the glow at both seams.
      if(sunDirection){
        const sunU=((sunAzimuth/(Math.PI*2))+0.5+1)%1;
        const sunX=sunU*this.skyCanvas.width;
        const horizonY=this.skyCanvas.height*0.505;
        const radius=this.skyCanvas.height*0.34;
        const lowSun=1-this.THREE.MathUtils.smoothstep(sunDirection.y,0.08,0.58);
        const scatter=this.THREE.MathUtils.clamp(lowSun*(0.045+twilight*0.24)+twilight*0.035,0,0.19)*atmosphere;
        if(scatter>0.001){
          ctx.save();
          ctx.globalCompositeOperation='screen';
          for(const wrap of [-this.skyCanvas.width,0,this.skyCanvas.width]){
            const centerX=sunX+wrap;
            ctx.save();
            ctx.translate(centerX,horizonY);
            ctx.scale(1.75,0.62);
            const glow=ctx.createRadialGradient(0,0,0,0,0,radius);
            glow.addColorStop(0,'rgba(255,246,225,'+scatter+')');
            glow.addColorStop(0.16,'rgba(255,209,178,'+(scatter*0.66)+')');
            glow.addColorStop(0.48,'rgba(255,178,150,'+(scatter*0.24)+')');
            glow.addColorStop(1,'rgba(255,170,145,0)');
            ctx.fillStyle=glow;
            ctx.fillRect(-radius,-radius,radius*2,radius*2);
            ctx.restore();
          }
          ctx.restore();
        }
      }
      this.skyTexture.needsUpdate=true;
      this.lastSkyColors={top:top.clone(),horizon:horizon.clone(),bottom:bottom.clone(),twilight,sunAzimuth};
    }

    this.sunMaterial.color.copy(sunColor);
    const sunDiscStrength=Math.max(sunStrength,twilight*0.72);
    const normalizedSunPower=this.THREE.MathUtils.clamp(Number(sunPower),0,3);
    const visibleCloudCoverage=this.cloudsVisible?this.params.clouds:0;
    this.sunMaterial.opacity=this.THREE.MathUtils.clamp(sunDiscStrength*normalizedSunPower*(1-visibleCloudCoverage*0.54)*(0.64+twilight*0.26),0,0.95);
    this.sunGlow.scale.setScalar(1640+twilight*1240+(1-sunStrength)*160);
    const nightStrength=sunDirection?1-this.THREE.MathUtils.smoothstep(sunDirection.y,-0.10,0.18):0;
    const cloudDayMix=this.THREE.MathUtils.clamp(sunStrength*1.35+0.06,0.06,1);
    const cloudTint=this.nightCloudColor.clone().lerp(this.dayCloudColor,cloudDayMix);
    cloudTint.lerp(new this.THREE.Color(0xff9b83),twilight*0.30);
    cloudTint.lerp(horizon,0.05+this.params.clouds*0.10);
    this.cloudMaterials.forEach(material=>material.color.copy(cloudTint));
    this.starsMaterial.opacity=nightStrength;
    if(sunDirection){
      this.sunDirection.copy(sunDirection).normalize();
      this.moonDirection.copy(this.sunDirection).negate();
      this.sunGlow.visible=!!sunVisible&&(sunStrength>0.025||twilight>0.20);
      this.sunGlow.position.copy(this.camera.position).addScaledVector(this.sunDirection,10600);
      const cover=this.cloudsVisible?this.params.clouds:0;
      const cloudGate=this.THREE.MathUtils.smoothstep(cover,0.07,0.34)*(1-this.THREE.MathUtils.smoothstep(cover,0.76,0.96));
      this.volumetricRayStrength=this.THREE.MathUtils.clamp(cloudGate*sunStrength*normalizedSunPower*(0.42+twilight*0.55),0,0.82);
      const cloudUniforms=this.cloudVolumeUniforms;
      cloudUniforms.sunDirection.value.copy(this.sunDirection);
      cloudUniforms.sunColor.value.copy(sunColor);
      cloudUniforms.daylight.value=sunStrength;
      cloudUniforms.twilight.value=twilight;
      cloudUniforms.rayStrength.value=this.params.volumetrics&&this.volumetricsVisible?this.volumetricRayStrength:0;
      const fogUniforms=this.groundFogVolumeUniforms;
      fogUniforms.sunDirection.value.copy(this.sunDirection);
      fogUniforms.sunColor.value.copy(sunColor);
      fogUniforms.daylight.value=sunStrength;
      fogUniforms.twilight.value=twilight;
    }else{
      this.sunGlow.visible=false;this.volumetricRayStrength=0;
      this.cloudVolumeUniforms.rayStrength.value=0;
    }
    this.moon.visible=nightStrength>0.04&&this.moonDirection.y>-0.02;
    this.moonGlow.visible=this.moon.visible;
    const moonFade=this.THREE.MathUtils.smoothstep(this.moonDirection.y,-0.02,0.16);
    this.moonMaterial.opacity=nightStrength*moonFade*0.95;
    this.moonGlowMaterial.opacity=nightStrength*moonFade*0.62;
    const volumetrics=this.params.volumetrics!==false;
    this.cloudVolume.visible=this.cloudsVisible&&this.volumetricsVisible&&this.sceneReady&&
      shouldRenderVolumetricClouds(this.params.clouds,volumetrics);
  }

  getLighting() {
    const visibleCloudCoverage=this.cloudsVisible?this.params.clouds:0;
    return {
      direct: this.THREE.MathUtils.clamp(1 - visibleCloudCoverage * 0.56 - this.params.snowfall * 0.12, 0.28, 1),
      ambient: 1 + visibleCloudCoverage * 0.17 + this.params.snowfall * 0.06,
      sky: 1 - visibleCloudCoverage * 0.22 - this.params.snowfall * 0.08
    };
  }

  getSettings() {
    return {
      preset:this.params.preset,clouds:this.params.clouds,snowfall:this.params.snowfall,
      wind:this.params.wind,groundFog:!!this.params.groundFog,volumetrics:this.params.volumetrics!==false
    };
  }

  applyWeather(next) {
    this.params={
      ...this.params,...next,
      clouds:this.THREE.MathUtils.clamp(Number(next.clouds??this.params.clouds),0,1),
      snowfall:this.THREE.MathUtils.clamp(Number(next.snowfall??this.params.snowfall),0,1),
      wind:this.THREE.MathUtils.clamp(Number(next.wind??this.params.wind),0,60),
      visibility:this.THREE.MathUtils.clamp(Number(next.visibility??this.params.visibility??1),0.15,1),
      groundFog:!!(next.groundFog??this.params.groundFog),
      volumetrics:next.volumetrics===undefined?this.params.volumetrics!==false:!!next.volumetrics
    };
    const coverage=this.params.clouds,volumetrics=this.params.volumetrics;
    const active=Math.round(coverage*this.clouds.length);
    this.clouds.forEach((cloud,index)=>{cloud.sprite.visible=this.cloudsVisible&&index<active;});
    this.cloudMaterials.forEach(material=>{material.opacity=volumetrics?0.12+coverage*0.12:0.50+coverage*0.30;});
    this.cloudVolumeUniforms.coverage.value=coverage;
    this.cloudVolumeUniforms.wind.value=this.params.wind;
    this.cloudVolume.visible=this.cloudsVisible&&this.volumetricsVisible&&this.sceneReady&&
      shouldRenderVolumetricClouds(coverage,volumetrics);

    const snowfallIntensity=calculateSnowfallVisualIntensity(this.params.snowfall);
    const flakes=calculateSnowParticleCount(this.params.snowfall,this.snowCount);
    this.activeSnowflakes=flakes;
    this.snowGeometry.instanceCount=flakes;
    this.snow.visible=flakes>0;
    this.snowUniforms.opacity.value=0.82+snowfallIntensity*0.16;
    this.snowUniforms.snowfall.value=snowfallIntensity;
    
    const streakFactor=calculateSnowStreakFactor(this.params.wind);
    this.activeStreaks=Math.round(this.streakCount*snowfallIntensity*streakFactor);
    this.streaks.visible=this.activeStreaks>0;
    this.streakGeometry.setDrawRange(0,this.activeStreaks*2);
    this.streakMaterial.opacity=0.18+streakFactor*0.36;

    this.groundFogGroup.visible=this.volumetricsVisible&&this.params.groundFog&&!volumetrics;
    this.groundFogSprites.forEach(({sprite})=>{sprite.visible=this.volumetricsVisible&&this.params.groundFog&&!volumetrics;});
    this.groundFogMaterial.opacity=volumetrics?0.16:0.24;
    this.groundFogVolumeUniforms.density.value=0.38+coverage*0.16;
    this.groundFogVolumeUniforms.wind.value=this.params.wind;
    this.groundFogVolume.visible=this.volumetricsVisible&&this.sceneReady&&this.params.groundFog&&volumetrics;
    const fog=this.scene.fog;
    if(fog&&fog.isFog){
      const visibility=this.params.visibility*(1-coverage*0.12)*(1-this.params.snowfall*0.42);
      fog.near=this.baseFogNear*(0.72+visibility*0.28);
      fog.far=this.baseFogFar*(0.34+visibility*0.66);
    }
  }

  setPreset(name) {
    const preset = WeatherSystem.PRESETS[name];
    if (!preset) return false;
    this.applyWeather({ ...preset, preset: name });
    return true;
  }

  setGroundFog(enabled) {
    this.applyWeather({ groundFog: !!enabled });
    return this.params.groundFog;
  }

  setVolumetrics(enabled) {
    this.applyWeather({ volumetrics: !!enabled });
    return this.params.volumetrics;
  }

  setSceneReady(ready) {
    this.sceneReady = !!ready;
    const volumetrics=this.params.volumetrics!==false;
    this.cloudVolume.visible=this.cloudsVisible&&this.volumetricsVisible&&this.sceneReady&&
      shouldRenderVolumetricClouds(this.params.clouds,volumetrics);
    this.groundFogVolume.visible=this.volumetricsVisible&&this.sceneReady&&this.params.groundFog&&volumetrics;
  }

  setCloudsVisible(visible) {
    this.cloudsVisible = !!visible;
    const active = Math.round(this.params.clouds * this.clouds.length);
    this.clouds.forEach((cloud,index) => {
      cloud.sprite.visible = this.cloudsVisible && index < active;
    });
    const volumetrics=this.params.volumetrics!==false;
    this.cloudVolume.visible=this.cloudsVisible&&this.volumetricsVisible&&this.sceneReady&&
      shouldRenderVolumetricClouds(this.params.clouds,volumetrics);
    return this.cloudsVisible;
  }

  setVolumetricsVisible(visible) {
    this.volumetricsVisible=!!visible;
    if(!this.volumetricsVisible){
      this.cloudVolume.visible=false;
      this.groundFogVolume.visible=false;
      this.groundFogGroup.visible=false;
      this.groundFogSprites.forEach(({sprite})=>{sprite.visible=false;});
    }else{
      const volumetrics=this.params.volumetrics!==false;
      this.cloudVolume.visible=this.cloudsVisible&&this.sceneReady&&
        shouldRenderVolumetricClouds(this.params.clouds,volumetrics);
      this.groundFogVolume.visible=this.sceneReady&&this.params.groundFog&&volumetrics;
      this.groundFogGroup.visible=this.params.groundFog&&!volumetrics;
      this.groundFogSprites.forEach(({sprite})=>{sprite.visible=this.params.groundFog&&!volumetrics;});
    }
    return this.volumetricsVisible;
  }

  setCustom(values) {
    const clouds = this.THREE.MathUtils.clamp(Number(values.clouds ?? this.params.clouds), 0, 1);
    const snowfall = this.THREE.MathUtils.clamp(Number(values.snowfall ?? this.params.snowfall), 0, 1);
    const wind = this.THREE.MathUtils.clamp(Number(values.wind ?? this.params.wind), 0, 60);
    const visibility = Math.max(0.2, 1 - clouds * 0.14 - snowfall * 0.48 - Math.max(0, wind - 8) * 0.003);
    this.applyWeather({ ...values, clouds, snowfall, wind, visibility, preset: 'custom' });
  }

  update(deltaSeconds, cameraPosition, groundReference) {
    const dt = Math.min(Math.max(deltaSeconds || 0, 0), 0.05);
    this.elapsed += dt;
    if (cameraPosition) this.cameraPosition.copy(cameraPosition);
    else this.camera.getWorldPosition(this.cameraPosition);
    this.camera.getWorldQuaternion(this.cameraWeatherRig.quaternion);
    this.cameraWeatherRig.position.copy(this.cameraPosition);
    // The renderer updates world matrices before drawing; avoid an extra forced subtree walk here.
    this.sunGlow.position.copy(this.cameraPosition).addScaledVector(this.sunDirection,10600);
    // Keep the sky shell, star field and moon centered on the camera in
    // world translation only. Their orientation and celestial directions
    // remain fixed in world space as the user looks around.
    this.skyDome.position.copy(this.cameraPosition);
    this.stars.position.copy(this.cameraPosition);
    this.moonGlow.position.copy(this.cameraPosition).addScaledVector(this.moonDirection,9200);
    this.moon.position.copy(this.cameraPosition).addScaledVector(this.moonDirection,9180);
    
    if(this.cloudVolume.visible){
      this.cloudVolume.position.set(this.cameraPosition.x,Math.max(this.cameraPosition.y+1900,2450),this.cameraPosition.z);
      this.cloudVolumeUniforms.time.value=this.elapsed;
      this.cloudVolumeUniforms.wind.value=this.params.wind;
      this.cloudVolumeUniforms.coverage.value=this.params.clouds;
      this.cloudVolumeUniforms.cameraPosition.value.copy(this.cameraPosition);
    }
    if(this.volumetricsVisible&&this.params.groundFog){
      const reference=groundReference||this.cameraPosition;
      this.groundFogAnchor.copy(reference);
      if(reference===cameraPosition)this.groundFogAnchor.y-=18;
      this.groundFogVolume.position.set(this.groundFogAnchor.x,this.groundFogAnchor.y+58,this.groundFogAnchor.z);
      this.groundFogVolumeUniforms.time.value=this.elapsed;
      this.groundFogVolumeUniforms.wind.value=this.params.wind;
      this.groundFogVolumeUniforms.cameraPosition.value.copy(this.cameraPosition);
      if(!this.params.volumetrics){
        for(const layer of this.groundFogSprites){
          layer.offset.x+=dt*(1.2+this.params.wind*0.20)*layer.drift;
          layer.offset.z+=dt*(0.35+this.params.wind*0.08)*layer.drift;
          if(layer.offset.x>2400)layer.offset.x-=4800;
          if(layer.offset.x< -2400)layer.offset.x+=4800;
          if(layer.offset.z>2400)layer.offset.z-=4800;
          if(layer.offset.z< -2400)layer.offset.z+=4800;
          layer.sprite.position.copy(this.groundFogAnchor).add(layer.offset);
        }
      }
    }

    const wind = this.params.wind;
    const drift = wind * dt * 1.7;
    const breeze = wind * dt * 0.34;
    for (const cloud of this.clouds) {
      cloud.offset.x += drift;
      cloud.offset.z += breeze;
      if (cloud.offset.x > 10400) cloud.offset.x -= 20800;
      if (cloud.offset.x < -10400) cloud.offset.x += 20800;
      if (cloud.offset.z > 10400) cloud.offset.z -= 20800;
      if (cloud.offset.z < -10400) cloud.offset.z += 20800;
      if (cloud.sprite.visible) cloud.sprite.position.copy(this.cameraPosition).add(cloud.offset);
    }

    // Snow is a camera-space layer: every active flake starts in front of the lens
    // and remains inside the view frustum. This avoids invisible particles behind
    // the camera and keeps the effect stable while skiing or flying.
    if (this.activeSnowflakes > 0) {
      this.snow.quaternion.identity();
      this.streaks.quaternion.identity();
      const snowfallIntensity=calculateSnowfallVisualIntensity(this.params.snowfall);
      const fall=10+snowfallIntensity*20+wind*0.18;
      const lateral=wind*0.060+0.015;
      const tanHalfFov=Math.tan(this.THREE.MathUtils.degToRad(this.camera.fov*0.5));
      const aspect=this.camera.aspect||1;
      this.snowUniforms.time.value=this.elapsed;
      this.snowUniforms.fallSpeed.value=fall;
      this.snowUniforms.lateralSpeed.value=lateral;
      this.snowUniforms.tanHalfFov.value=tanHalfFov;
      this.snowUniforms.aspect.value=aspect;
      this.snowUniforms.snowfall.value=snowfallIntensity;
      if (this.activeStreaks > 0) {
        const streakFall = fall * 1.55;
        for (let i = 0; i < this.activeStreaks; i++) {
          const j = i * 6;
          const depth = Math.max(9, -this.streakPositions[j + 2]);
          const halfHeight = depth * tanHalfFov * 0.90;
          const halfWidth = halfHeight * aspect * 0.90;
          // Integrate velocities in metres per second to avoid frame-rate-dependent jumps.
          this.streakPositions[j] += lateral * 1.6 * dt;
          this.streakPositions[j + 1] -= streakFall * dt;
          if (this.streakPositions[j + 1] < -halfHeight) {
            this.streakPositions[j + 1] = halfHeight;
            this.streakPositions[j] = (Math.random() * 2 - 1) * halfWidth;
          }
          if (this.streakPositions[j] > halfWidth) this.streakPositions[j] -= halfWidth * 2;
          if (this.streakPositions[j] < -halfWidth) this.streakPositions[j] += halfWidth * 2;
          const streakLength = 0.7 + wind * 0.040;
          this.streakPositions[j + 3] = this.streakPositions[j] + 0.10 + wind * 0.002;
          this.streakPositions[j + 4] = this.streakPositions[j + 1] + streakLength;
          this.streakPositions[j + 5] = this.streakPositions[j + 2];
        }
        this.streakGeometry.attributes.position.needsUpdate = true;
      }
    }
  }

  dispose() {
    this.scene.remove(this.sunGlow);
    this.scene.remove(this.groundFogGroup);
    this.scene.remove(this.cloudVolume);
    this.scene.remove(this.groundFogVolume);
    this.scene.remove(this.stars);
    this.scene.remove(this.moon);
    this.scene.remove(this.moonGlow);
    this.scene.remove(this.skyDome);
    this.clouds.forEach(({sprite})=>this.scene.remove(sprite));
    this.scene.remove(this.cameraWeatherRig);
    if(this.scene.background===this.skyBackgroundColor)this.scene.background=this.previousSceneBackground??null;
    this.skyDomeGeometry.dispose();
    this.skyDomeMaterial.dispose();
    this.skyTexture.dispose();
    this.sunMaterial.dispose();this.sunTexture.dispose();
    this.cloudMaterials.forEach(material=>{
      if(material.map&&material.map!==this.cloudFallbackTexture)material.map.dispose();
      material.dispose();
    });
    this.cloudAtlasTexture.dispose();this.cloudFallbackTexture.dispose();
    this.cloudVolumeGeometry.dispose();this.cloudVolumeMaterial.dispose();
    this.groundFogVolumeGeometry.dispose();this.groundFogVolumeMaterial.dispose();
    this.groundFogMaterial.dispose();this.groundFogTexture.dispose();
    this.starsGeometry.dispose();this.starsMaterial.dispose();
    this.moonTexture.dispose();this.moonGlowTexture.dispose();
    this.moonMaterial.dispose();this.moonGlowMaterial.dispose();
    this.snowGeometry.dispose();this.snowMaterial.dispose();this.snowTexture.dispose();
    this.streakGeometry.dispose();this.streakMaterial.dispose();
  }

}
