import { point } from "../experiments/sections184/core.mjs";
export function disposeGroup(group) {
  group.removeFromParent();
  for (const child of group.children) {
    child.geometry.dispose();
    child.material.dispose();
  }
  group.clear();
}
export function terrainScene(T, scene, camera, canvas, annotation, ground) {
  const group = new T.Group();
  group.name = "Светлое · рельеф";
  let marker;
  const material = (options) =>
    annotation(T.MeshBasicNodeMaterial, {
      depthTest: false,
      depthWrite: false,
      transparent: true,
      fog: false,
      side: T.DoubleSide,
      ...options,
    });
  function add(mesh, order) {
    mesh.renderOrder = order;
    group.add(mesh);
    scene.add(group);
  }
  function clear() {
    disposeGroup(group);
    marker = null;
  }
  function mark(p) {
    if (!marker && p) {
      marker = new T.Mesh(
        new T.SphereGeometry(1, 16, 10),
        material({ color: 0xffff44 }),
      );
      add(marker, 1330);
    }
    if (!marker) return;
    marker.visible = !!p;
    if (p) {
      marker.position.fromArray(p);
      marker.scale.setScalar(
        Math.max(0.5, camera.position.distanceTo(marker.position) * 0.007),
      );
    }
  }
  function paint({ cells, h }, coverage, tolerance=0.1) {
    clear();
    const positions = new Float32Array(cells.length * 3),
      colors = new Float32Array(positions.length),
      indices = [];
    const tint = new T.Color();
    let j = 0;
    for (let i = 0; i < cells.length; i += 4) {
      const x = cells[i],
        y = cells[i + 1],
        z = cells[i + 2],
        d = cells[i + 3];
      tint.set(
        !Number.isFinite(d)
          ? 0x9398ac
          : coverage
            ? 0x24d4bc
            : d < -tolerance
              ? 0x228aff
              : d <= tolerance
                ? 0xeeeeee
                : d < 10
                  ? 0xffbe47
                  : 0xf34925,
      );
      const k = i,
        r = h / 2;
      for (const [u, v] of [
        [-r, -r],
        [r, -r],
        [r, r],
        [-r, r],
      ]) {
        positions.set([x + u, y, z + v], j);
        tint.toArray(colors, j);
        j += 3;
      }
      indices.push(k, k + 1, k + 2, k, k + 2, k + 3);
    }
    const geometry = new T.BufferGeometry();
    geometry.setAttribute("position", new T.BufferAttribute(positions, 3));
    geometry.setAttribute("color", new T.BufferAttribute(colors, 3));
    geometry.setIndex(indices);
    add(
      new T.Mesh(geometry, material({ vertexColors: true, opacity: 0.66 })),
      1320,
    );
  }
  function section({ line, a, b }) {
    clear();
    for (const layer of [a, b]) {
      const coords = [];
      for (const [s, t, y, Y] of layer.parts) {
        const [x, z] = point(line, s),
          [X, Z] = point(line, t);
        coords.push(x, y, z, X, Y, Z);
      }
      if (!coords.length) continue;
      const geo = new T.BufferGeometry();
      geo.setAttribute("position", new T.Float32BufferAttribute(coords, 3));
      add(
        new T.LineSegments(
          geo,
          annotation(T.LineBasicNodeMaterial, {
            color: layer === a ? 0xffffff : 0xff6933,
            depthTest: false,
            depthWrite: false,
            transparent: true,
          }),
        ),
        1325,
      );
    }
  }
  function listen(callback, signal) {
    let down;
    canvas.addEventListener(
      "pointerdown",
      (e) => {
        down = e;
      },
      { signal },
    );
    canvas.addEventListener(
      "click",
      (e) => {
        if (
          !down ||
          Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) > 5 ||
          !ground()
        )
          return;
        const rect = canvas.getBoundingClientRect(),
          ray = new T.Raycaster();
        ray.setFromCamera(
          {
            x: (2 * (e.clientX - rect.left)) / rect.width - 1,
            y: 1 - (2 * (e.clientY - rect.top)) / rect.height,
          },
          camera,
        );
        // Only take plan coordinates. Both elevations are queried on the checked TINs.
        const hit = ray.intersectObject(ground(), true)[0];
        if (hit) callback([hit.point.x, hit.point.z]);
      },
      { signal },
    );
  }
  return { clear, mark, paint, section, listen };
}
