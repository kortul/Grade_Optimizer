import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';


function terrain(mesh, low, high, bounds) {
  const geometry = new T.BufferGeometry();
  const attr = new T.Float32BufferAttribute(mesh.positions, 3);
  geometry.setAttribute('position', attr);
  if (mesh.indices?.length) geometry.setIndex(Array.from(mesh.indices));
  geometry.computeVertexNormals();
  const colors = new Float32Array(attr.count * 3);
  const base = new T.Color(low), top = new T.Color(high), color = new T.Color();
  const range = bounds.max.y - bounds.min.y || 1;
  for (let j = 0; j < attr.count; j++) {
    color.lerpColors(base, top, (attr.getY(j) - bounds.min.y) / range).toArray(colors, j * 3);
  }
  geometry.setAttribute('color', new T.BufferAttribute(colors, 3));
  return new T.Mesh(geometry, new T.MeshStandardMaterial({
    vertexColors: true, roughness: .93, side: T.DoubleSide, polygonOffset: true,
    polygonOffsetFactor: 1, polygonOffsetUnits: 1
  }));
}

function release(group) {
  group.traverse(object => {
    object.geometry?.dispose();
    object.material?.dispose();
  });
  group.clear();
}

export function viewer(el) {
  const Renderer = T.WebGPURenderer || T.WebGLRenderer;
  const renderer = new Renderer({ antialias: true, forceWebGL: true });
  const canvas = renderer.domElement;
  canvas.style.cssText = 'display:block;width:100%;height:100%;cursor:grab';
  const frame = document.createElement('div');
  frame.style.cssText = 'position:relative;width:100%;height:100%;overflow:hidden';
  const slider = document.createElement('div');
  slider.style.cssText = 'position:absolute;inset:0 auto 0 50%;width:32px;transform:translateX(-50%);cursor:ew-resize;touch-action:none;user-select:none;background:linear-gradient(to right,transparent 15px,#fff 15px 17px,transparent 17px);filter:drop-shadow(0 1px 3px #14243470)';
  slider.innerHTML = '<span style="display:grid;place-items:center;position:absolute;top:50%;transform:translateY(-50%);background:white;color:#19354a;font:700 19px/1 sans-serif;width:32px;height:32px;border-radius:50%">↔</span>';
  slider.tabIndex = 0;
  slider.setAttribute('role', 'slider');
  slider.setAttribute('aria-label', 'Граница сравнения');
  slider.setAttribute('aria-valuemin', '5');
  slider.setAttribute('aria-valuemax', '95');
  slider.setAttribute('aria-valuenow', '50');
  slider.hidden = true;
  // Screen-space marker stays legible at any zoom, even for buried design points.
  const marker = document.createElement('span');
  marker.setAttribute('role', 'img');
  marker.setAttribute('aria-label', 'Выбранная точка');
  marker.style.cssText = 'position:absolute;pointer-events:none;transform:translate(-50%,-50%);width:22px;height:22px;border-radius:50%;border:3px solid white;background:radial-gradient(circle,#fa442c 3px,transparent 4px);box-shadow:0 0 0 3px #fa442c,0 2px 12px #001524aa';
  const reset = document.createElement('button');
  reset.type = 'button';
  reset.textContent = '↶ Вернуть вид';
  reset.style.cssText = 'position:absolute;right:12px;bottom:12px;box-shadow:0 2px 10px #00152466';
  reset.onclick = restore;
  marker.hidden = reset.hidden = true;
  frame.append(canvas, marker, slider, reset);
  el.append(frame);
  const scene = new T.Scene();
  scene.background = new T.Color(0x162632);
  const sun = new T.DirectionalLight(0xfff6df, 2.65);
  sun.position.set(-65, 50, -12);
  const layers = new T.Group();
  scene.add(layers, sun, new T.HemisphereLight(0xf1fbff, 0x879fb4, 1.35));
  const camera = new T.PerspectiveCamera(36, 1, .1, 2000);
  const controls = new OrbitControls(camera, canvas);
  controls.maxPolarAngle = Math.PI * .495;
  let ready = false, disposed = false, raf = 0;
  let width = 1, height = 1, ratio = .5, split = false;
  let left, right, radius = 0, meshA, meshB;
  let previousView;
  const selected = new T.Vector3();
  const projected = new T.Vector3();
  const linesGroup = new T.Group();
  function draw() {
    raf = 0;
    if (!ready || disposed || !left) return;
    if (previousView) {
      camera.updateMatrixWorld();
      projected.copy(selected).project(camera);
      const x = (projected.x + 1) / 2;
      marker.hidden = Math.abs(projected.z) > 1 || Math.abs(projected.y) > 1 ||
        x < (split ? ratio : 0) || x > 1;
      marker.style.left = x * 100 + '%';
      marker.style.top = (1 - projected.y) * 50 + '%';
    }
    if (split) {
      const edge = Math.round(width * ratio);
      renderer.setScissorTest(true);
      left.visible = true;
      right.visible = linesGroup.visible = false;
      renderer.setScissor(0, 0, edge, height);
      renderer.render(scene, camera);
      left.visible = false;
      right.visible = linesGroup.visible = true;
      renderer.setScissor(edge, 0, width - edge, height);
      renderer.render(scene, camera);
      renderer.setScissorTest(false);
    } else {
      left.visible = right.visible = linesGroup.visible = true;
      renderer.render(scene, camera);
    }
  }
  function invalidate() {
    if (!raf && !disposed) raf = requestAnimationFrame(draw);
  }
  controls.addEventListener('change', invalidate);
  const observer = new ResizeObserver(() => {
    width = Math.max(1, frame.clientWidth);
    height = Math.max(1, frame.clientHeight);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    invalidate();
  });
  observer.observe(frame);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  Promise.resolve(renderer.init?.()).then(() => {
    if (disposed) return renderer.dispose();
    ready = true;
    invalidate();
  }).catch(error => {
    console.error(error);
    if (!disposed) frame.textContent = 'Не удалось запустить 3D. Проверьте поддержку WebGL 2.';
  });
  function divide(value) {
    ratio = T.MathUtils.clamp(value, .05, .95);
    slider.style.left = ratio * 100 + '%';
    slider.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
    invalidate();
  }
  slider.onpointerdown = e => slider.setPointerCapture(e.pointerId);
  slider.onpointermove = e => {
    if (slider.hasPointerCapture(e.pointerId)) divide((e.clientX - frame.getBoundingClientRect().left) / width);
  };
  slider.onkeydown = e => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      divide(ratio + (e.key === 'ArrowLeft' ? -.02 : .02));
    }
  };
  function update(a, b, mode, lines = []) {
    restore();
    split = mode === 'split';
    slider.hidden = !split;
    if (!left || meshA !== a.mesh || meshB !== b.mesh) {
      layers.remove(linesGroup);
      release(layers);
      meshA = a.mesh;
      meshB = b.mesh;
      const bounds = new T.Box3().setFromArray(meshA.positions).union(new T.Box3().setFromArray(meshB.positions));
      left = terrain(meshA, 0x33578c, 0x8dd6ff, bounds);
      right = terrain(meshB, 0x167b76, 0x95f6c4, bounds);
      const grid = new T.GridHelper(bounds.getSize(new T.Vector3()).length * 2, 40, 0x47616d, 0x293f4b);
      grid.position.copy(bounds.getCenter(new T.Vector3()));
      grid.position.y = bounds.min.y - .1;
      layers.add(left, right, linesGroup, grid);
      const size = bounds.getBoundingSphere(new T.Sphere());
      if (!radius || size.radius > radius * 2 || controls.target.distanceTo(size.center) > radius) {
        radius = size.radius || 1;
        controls.target.copy(size.center);
        camera.position.set(.84, 1, 1.3).normalize().multiplyScalar(radius * 3.1 * Math.max(1, frame.clientHeight / (frame.clientWidth || 1))).add(size.center);
        camera.near = radius * .001;
        camera.far = radius * 100;
        camera.updateProjectionMatrix();
        controls.minDistance = radius * .015;
        controls.maxDistance = radius * 20;
        controls.update();
      }
    }
    left.material.transparent = !split;
    left.material.opacity = split ? 1 : .36;
    left.material.depthWrite = split;
    left.material.depthTest = split;
    left.material.wireframe = !split;
    left.material.needsUpdate = true;
    release(linesGroup);
    const segments = [];
    for (const line of lines || []) {
      for (let j = 1; j < line.length; j++) segments.push(...line[j - 1], ...line[j]);
    }
    if (segments.length) {
      const geometry = new T.BufferGeometry();
      geometry.setAttribute('position', new T.Float32BufferAttribute(segments, 3));
      const paths = new T.LineSegments(geometry, new T.LineBasicMaterial({ color: 0xffc457, transparent: true, depthTest: false }));
      paths.renderOrder = 2;
      linesGroup.add(paths);
    }
    invalidate();
  }
  function restore() {
    if (!previousView) return;
    controls.target.copy(previousView.target);
    camera.position.copy(previousView.position);
    divide(previousView.ratio);
    previousView = undefined;
    reset.hidden = marker.hidden = true;
    controls.update();
  }
  function focus(point) {
    if (disposed || !left || point?.length !== 3 || !point.every(Number.isFinite)) return;
    previousView ??= { position: camera.position.clone(), target: controls.target.clone(), ratio };
    selected.fromArray(point);
    reset.hidden = false;
    if (split) divide(Math.min(.25, ratio));
    const direction = camera.position.clone().sub(controls.target).normalize();
    controls.target.copy(selected);
    camera.position.copy(controls.target).addScaledVector(direction, radius * .72);
    controls.update();
    invalidate();
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    previousView = undefined;
    reset.onclick = slider.onpointerdown = slider.onpointermove = slider.onkeydown = null;
    cancelAnimationFrame(raf);
    observer.disconnect();
    controls.removeEventListener('change', invalidate);
    controls.dispose();
    release(layers);
    if (ready) renderer.dispose();
    frame.remove();
  }
  return { update, focus, dispose };
}
