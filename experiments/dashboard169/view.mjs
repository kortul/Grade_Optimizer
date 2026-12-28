import { terrain } from './terrain.mjs'
import { read, inStage } from './geometry.mjs'
export function createView(root, report) {
  const [base, overlay] = root.querySelectorAll('canvas')
  const ctx = overlay.getContext('2d')
  const home = { x: 780, y: 90, z: -1180, yaw: -0.32, pitch: 0.85, zoom: 1 }
  let state = { ...home, stage: 0, visible: true, selected: null },
    previous,
    lines = [],
    w,
    h,
    frame,
    scene
  function draw() {
    frame = null
    const { x, y, z, pitch, yaw, zoom, stage, visible, selected } = state
    const scale = Math.min(w / 2120, h / 1740) * zoom
    scene?.draw(state, (2 * scale) / w, (2 * scale) / h)
    ctx.clearRect(0, 0, w, h)
    if (!visible) return
    const a = Math.cos(yaw),
      b = Math.sin(yaw),
      c = Math.cos(pitch),
      d = Math.sin(pitch)
    for (const route of inStage(lines, stage)) {
      if (selected && selected !== '*' && selected !== route.id) continue
      ctx.beginPath()
      for (const [u, v, t] of route.line) {
        ctx.lineTo(
          w / 2 + scale * ((u - x) * a - (t - z) * b),
          h / 2 + scale * (((u - x) * b + (t - z) * a) * d - (v - y) * c),
        )
      }
      ctx.lineWidth = selected ? 6 : 3.7
      ctx.strokeStyle = '#082034cc'
      ctx.stroke()
      ctx.lineWidth = selected ? 3 : 1.45
      ctx.strokeStyle = selected ? '#ffcd70' : '#59fff0'
      ctx.stroke()
    }
  }
  function update(changes) {
    Object.assign(state, changes)
    if (!frame) frame = requestAnimationFrame(draw)
  }
  new ResizeObserver(([entry]) => {
    ;({ width: w, height: h } = entry.contentRect)
    const ratio = Math.min(devicePixelRatio, 2)
    for (const el of [base, overlay]) {
      el.width = w * ratio
      el.height = h * ratio
    }
    ctx.scale(ratio, ratio)
    update({})
  }).observe(root)
  let drag
  overlay.onpointerdown = (e) => {
    overlay.setPointerCapture(e.pointerId)
    drag = [e.clientX, e.clientY, state.yaw, state.pitch]
  }
  overlay.onlostpointercapture = () => (drag = null)
  overlay.onpointermove = (e) => {
    if (drag)
      update({
        yaw: drag[2] + (e.clientX - drag[0]) * 0.006,
        pitch: Math.max(
          0.15,
          Math.min(1.57, drag[3] + (e.clientY - drag[1]) * 0.006),
        ),
      })
  }
  function zoom(factor) {
    update({ zoom: Math.min(10, Math.max(0.45, state.zoom * factor)) })
  }
  overlay.onwheel = (e) => {
    e.preventDefault()
    zoom(Math.exp(-e.deltaY * 0.001))
  }
  function restore() {
    if (previous) update(previous)
    previous = null
  }
  function focus(id) {
    previous ??= { ...state }
    const points = inStage(lines, state.stage)
      .filter((r) => id === '*' || id === r.id)
      .flatMap((r) => r.line)
    const ranges = [0, 1, 2].map((i) => {
      const values = points.map((p) => p[i])
      return [Math.min(...values), Math.max(...values)]
    })
    const [x, y, z] = ranges.map(([a, b]) => (a + b) / 2)
    update({
      x,
      y,
      z,
      yaw: 0,
      pitch: 1.22,
      zoom: Math.min(7, 1550 / Math.max(...ranges.map(([a, b]) => b - a))),
      visible: true,
      selected: id,
    })
  }
  const ready = []
  function status() {
    report(
      !scene
        ? '3D недоступно · схема осей'
        : ready[0] === false || (state.stage && ready[1] === false)
          ? 'Рельеф неполный'
          : ready[0] && (!state.stage || ready[1])
            ? 'Рельеф загружен'
            : 'Загрузка рельефа…',
    )
  }
  try {
    scene = terrain(base)
  } catch {
    scene = null
  }
  status()
  if (scene)
    ['slopes_stage1', 'stage_2'].forEach(async (name, i) => {
      try {
        scene.load(i, await read('models/' + name + '.glb'))
        ready[i] = true
      } catch {
        ready[i] = false
      }
      status()
      update({})
    })
  return {
    focus,
    restore,
    zoom,
    update,
    snapshot: () => ({ ...state }),
    reset: () => update(home),
    stage(stage) {
      restore()
      update({ stage })
      status()
    },
    setLines(data) {
      lines = data
      update({})
    },
  }
}
