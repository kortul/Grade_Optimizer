export const names = [
  "Естественный рельеф",
  "Очередь 1",
  "Очередь 2",
  "Насыпь H · Вариант 1",
  "Насыпь H · Вариант 2",
];
export const ids = [
  "natural",
  "slopes_stage1",
  "stage_2",
  "analysis_h_variant_1",
  "analysis_h_variant_2",
];
export function layers(i) {
  return i === 2 ? [1, 2] : i ? [i] : [];
}
export function localPair(a, b) {
  const id = a || b;
  return (a === 0 || b === 0) && [1, 2].includes(id)
    ? { id, reverse: b === 0 }
    : null;
}
export function divider(x) {
  return Math.max(0.05, Math.min(0.95, x));
}
export function passes({ mode, a, b, fraction }, width) {
  if (mode === "split" || mode === "wipe") {
    const cut = Math.round(
      width * (mode === "split" ? 0.5 : divider(fraction)),
    );
    return [
      [a, 0, cut],
      [b, cut, width - cut],
    ];
  }
  return [[mode === "a" ? a : b, 0, width]];
}
const hashes = [
  "2097c3ab56fa0f2fe482c05d7b0458b96154bab3a5c88e156609c34419969fb3",
  "1f5254169ac7dcb1342012841c7ee7f2f66dd314f898bafb0bdd1d68fd6ae799",
];
function release(root) {
  root?.removeFromParent();
  root?.traverse((m) => {
    m.geometry?.dispose();
    for (const mat of [m.material].flat().filter(Boolean)) {
      for (const value of Object.values(mat))
        if (value?.isTexture) value.dispose();
      mat.dispose();
    }
  });
}
async function historical(T, Loader, i, signal) {
  const file = i === 3 ? "aa" : "ab";
  const bytes = await fetch(
    new URL(
      "../clients/alpine-resort/models/analysis_" + file + ".glb",
      import.meta.url,
    ),
    { signal },
  ).then((r) => r.arrayBuffer());
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  if (
    Array.from(new Uint8Array(digest), (n) =>
      n.toString(16).padStart(2, "0"),
    ).join("") !== hashes[i - 3]
  )
    throw Error("Изменилась редакция H");
  const { scene } = await new Loader().parseAsync(bytes, "");
  scene.scale.setScalar(0.01);
  scene.traverse((m) => {
    if (!m.isMesh) return;
    m.material.dispose();
    const color = /Station/.test(m.name)
      ? 0x26425b
      : /Summit/.test(m.name)
        ? 0xffc56d
        : /Bench/.test(m.name)
          ? 0xaecfdf
          : /Terrace/.test(m.name)
            ? 0xeff6fa
            : 0x2d99ca;
    m.material = new T.MeshStandardMaterial({
      color,
      side: T.DoubleSide,
      flatShading: true,
    });
  });
  scene.visible = false;
  return scene;
}
export function comparisonRenderer(T, Loader, renderer, scene, camera, state) {
  let config, session;
  const studies = [];
  const linked = camera.clone();
  const canvas = renderer.domElement;
  function root(i) {
    return i === 0
      ? state.baseTerrain
      : i >= 3
        ? studies[i]
        : state.importedAssets.find((a) => a.id === ids[i])?.root;
  }
  function stop() {
    config = null;
    session?.abort();
    studies.forEach(release);
    studies.length = 0;
  }
  async function start() {
    stop();
    session = new AbortController();
    const { signal } = session;
    await Promise.all(
      [3, 4].map(async (i) => {
        const obj = await historical(T, Loader, i, signal);
        if (signal.aborted) return release(obj);
        studies[i] = obj;
        scene.add(obj);
      }),
    );
  }
  function focus(key, path) {
    const box = new T.Box3();
    if (key === "route")
      box.setFromPoints(path.map((p) => new T.Vector3(...p)));
    else if (key === "overview")
      box.setFromObject(root(1)).union(new T.Box3().setFromObject(root(2)));
    else if (key === "top")
      box.setFromObject(
        root(3)
          .getObjectsByProperty("isMesh", true)
          .find((m) => /Station/.test(m.name)),
      );
    else box.setFromObject(root(3)).union(new T.Box3().setFromObject(root(4)));
    const target = box.getCenter(new T.Vector3());
    const span =
      Math.max(100, box.getSize(new T.Vector3()).length()) /
      Math.min(1, camera.aspect);
    const offset = new T.Vector3(
      0.55,
      key === "valley" ? 0.16 : 0.86,
      0.8,
    ).multiplyScalar(span);
    return [target.clone().add(offset), target];
  }
  function draw() {
    if (!config || state.mode !== "overview" || state.optimizeMode)
      return false;
    const { x: w, y: h } = renderer.getSize(new T.Vector2());
    if (w < 2 || !h) return false;
    const viewport = renderer.getViewport(new T.Vector4()),
      scissor = renderer.getScissor(new T.Vector4()),
      test = renderer.getScissorTest(),
      clear = renderer.autoClear;
    const original = new Map();
    function show(obj, visible) {
      if (!obj) return;
      if (!original.has(obj)) original.set(obj, obj.visible);
      obj.visible = visible;
    }
    const half = config.mode === "split" ? linked : camera;
    try {
      for (const obj of [
        state.safetyFenceGroup,
        state.designGroup,
        state.slopeAnalysisGroup,
        state.labelsGroup,
        state.terrainLabelsGroup,
      ])
        show(obj, false);
      // Optics-only annotations write to a separate MRT attachment unavailable on the canvas.
      scene.traverseVisible((obj) => {
        if (obj.material?.mrtNode) show(obj, false);
      });
      root(2)?.traverse((obj) => {
        if (obj.userData.gradeOptimizerComponentQueue === "queue2")
          show(
            obj,
            obj.userData.gradeOptimizerComponentOriginalVisible !== false,
          );
      });
      show(root(0), true);
      for (const [id, x, width] of passes(config, w)) {
        const visible = layers(id);
        for (let i = 1; i <= 4; i++) show(root(i), visible.includes(i));
        for (const obj of state.importedAssets) {
          if (
            obj.meta?.phase === "analysis" ||
            (obj.meta?.category === "terrain" && obj.root !== root(0))
          )
            show(obj.root, false);
        }
        renderer.autoClear = x === 0;
        renderer.setScissorTest(width !== w);
        renderer.setScissor(x, 0, width, h);
        if (half !== camera) {
          half.copy(camera, false);
          half.aspect = w / (2 * h);
          half.updateProjectionMatrix();
          renderer.setViewport(x, 0, width, h);
        } else renderer.setViewport(0, 0, w, h);
        renderer.render(scene, half);
      }
      return true;
    } finally {
      original.forEach((v, obj) => (obj.visible = v));
      renderer.autoClear = clear;
      renderer.setViewport(viewport);
      renderer.setScissor(scissor);
      renderer.setScissorTest(test);
    }
  }
  return {
    active: () => !!config,
    start,
    stop,
    focus,
    draw,
    canvas,
    ready: (i) => !!root(i),
    set(value) {
      config = value;
    },
    camera: () => ({
      fov: camera.fov,
      zoom: camera.zoom,
      aspect: camera.aspect,
      quaternion: camera.quaternion.toArray(),
    }),
  };
}
