import {terrainScene} from "./terrain-scene.mjs";
// Axes contain world x,y,z and downhill plan station. No display offsets in source.
export function point(axis, s) {
  let lo = 0,
    hi = axis.length / 4 - 1;
  while (hi - lo > 1) {
    let i = (lo + hi) >> 1;
    if (axis[i * 4 + 3] < s) lo = i;
    else hi = i;
  }
  const a = lo * 4,
    b = hi * 4,
    t = Math.min(
      1,
      Math.max(0, (s - axis[a + 3]) / (axis[b + 3] - axis[a + 3] || 1)),
    );
  return [0, 1, 2].map((j) => axis[a + j] + t * (axis[b + j] - axis[a + j]));
}
export function sceneAdapter(
  T,
  scene,
  camera,
  controls,
  canvas,
  annotation,
  Line2,
  LineGeometry,
  ground,
) {
  const group = new T.Group();
  group.name = "Светлое · выбор";
  let saved, lastAxis, lastInterval, marker;
  const pose = () => [camera.position.clone(), controls.target.clone()];
  function apply([position, target]) {
    if (![...position.toArray(), ...target.toArray()].every(Number.isFinite))
      throw Error("Некорректная камера");
    camera.position.copy(position);
    controls.target.copy(target);
    controls.update();
    camera.updateMatrixWorld();
  }
  function clear() {
    lastAxis = null;
    marker = null;
    group.removeFromParent();
    for (const obj of group.children) {
      obj.geometry.dispose();
      obj.material.dispose();
    }
    group.clear();
  }
  function line(points, color) {
    const geometry = new LineGeometry();
    geometry.setPositions(points.flat());
    const obj = new Line2(
      geometry,
      annotation(T.Line2NodeMaterial, {
        linewidth: color === 0xff7442 ? 6 : 3,
        worldUnits: false,
        lights: false,
        alphaToCoverage: false,
        color,
        fog: false,
        depthTest: false,
        depthWrite: false,
        transparent: true,
      }),
    );
    obj.renderOrder = 1300 + group.children.length;
    group.add(obj);
  }
  function show(axis, station, interval, edges, focus) {
    const rebuild = axis !== lastAxis || interval !== lastInterval;
    if (rebuild) clear();
    saved ??= pose();
    const path = (a, b) => {
      const points = [point(axis, a)];
      for (let i = 0; i < axis.length; i += 4)
        if (axis[i + 3] > a && axis[i + 3] < b)
          points.push([axis[i], axis[i + 1], axis[i + 2]]);
      return [...points, point(axis, b)];
    };
    const route = rebuild || focus ? path(0, axis.at(-1)) : null;
    if (rebuild) {
      lastAxis = axis;
      lastInterval = interval;
      line(route, 0x33efff);
      if (interval) line(path(interval.a, interval.b), 0xff7442);
      marker = new T.Mesh(
        new T.SphereGeometry(1.7, 12, 8),
        annotation(T.MeshBasicNodeMaterial, {
          fog: false,
          color: 0xffdf55,
          depthTest: false,
          transparent: true,
          depthWrite: false,
        }),
      );
      marker.renderOrder = 1310;
      group.add(marker);
      scene.add(group);
    } else if (group.children.at(-1) !== marker) {
      const old = group.children.at(-1);
      old.removeFromParent();
      old.geometry.dispose();
      old.material.dispose();
    }
    if (edges) line(edges, 0xffdf55);
    const p = point(axis, station);
    marker.position.fromArray(p);
    if (focus) {
      const box = new T.Box3().setFromPoints(
        (interval
          ? path(interval.a, interval.b)
          : focus === "station"
            ? [p]
            : route
        ).map((x) => new T.Vector3(...x)),
      );
      const target = box.getCenter(new T.Vector3()),
        dist = Math.max(
          95,
          (box.getSize(new T.Vector3()).length() * 1.35) /
            Math.min(1, camera.aspect),
        );
      apply([
        target
          .clone()
          .add(new T.Vector3(0.55, 1, 0.65).normalize().multiplyScalar(dist)),
        target,
      ]);
    }
  }
  function pick(callback, signal) {
    canvas.addEventListener(
      "dblclick",
      (e) =>
        callback((rows, paths) => {
          const rect = canvas.getBoundingClientRect();
          let best = 14,
            hit;
          const v = new T.Vector3();
          for (const { id } of rows)
            for (const p of paths[id]) {
              v.fromArray(p).project(camera);
              if (Math.abs(v.z) > 1) continue;
              const d = Math.hypot(
                ((v.x + 1) * rect.width) / 2 + rect.left - e.clientX,
                ((1 - v.y) * rect.height) / 2 + rect.top - e.clientY,
              );
              if (d < best) {
                best = d;
                hit = { id, s: p[3] };
              }
            }
          return hit;
        }),
      { signal },
    );
  }
  return {
    terrain: terrainScene(T,scene,camera,canvas,annotation,ground),
    show,
    clear,
    pose,
    apply,
    pick,
    restore() {
      clear();
      if (saved) apply(saved);
      saved = null;
    },
    forget() {
      clear();
      saved = null;
    },
    capture: () => canvas.toDataURL("image/jpeg", 0.9),
  };
}
