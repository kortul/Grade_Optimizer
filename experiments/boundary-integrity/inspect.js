'use strict';
const $ = (id) => document.getElementById(id);
const { route, side, station, filter, plot, zoom, sections } = Object.fromEntries(
  ['route', 'side', 'station', 'filter', 'plot', 'zoom', 'sections'].map((k) => [k, $(k)]),
);
let data,
  rows,
  line,
  current,
  local,
  yaw = 0.4,
  pitch = 0.52;
const gold = '#ffcb69',
  pink = '#ff8392',
  mint = '#78e1dd',
  purple = '#baa2ff';
const fmt = (n) => (n == null ? '—' : n.toFixed(5));
function options(el, items) {
  el.replaceChildren(...items.map(([v, t]) => new Option(t, v)));
}
$('file').onchange = async (e) => {
  data = JSON.parse(await e.target.files[0].text());
  options(
    route,
    [...new Set(data.rows.map((p) => p.route))].map((n) => [n, n]),
  );
  $('panel').hidden = false;
  jump('H3', 'right', 44);
};
function jump(n, s, i) {
  route.value = n;
  side.value = s;
  filter.value = 0;
  list(i);
}
$('h').onclick = () => jump('H3', 'right', 44);
$('b').onclick = () => jump('B3', 'left', 57);
function list(i) {
  line = data.rows.filter((p) => p.route === route.value && p.side === side.value);
  rows = line.filter((p) => p.bin >= +filter.value);
  options(
    station,
    rows.map((r) => [
      r.i,
      '№ ' + r.i + ' · ' + (r.gap ? 'нет покрытия' : (1000 * r.delta).toFixed(2) + ' мм'),
    ]),
  );
  if (i != null) station.value = i;
  show();
}
for (const el of [route, side, filter]) el.onchange = () => list();
station.onchange = show;
for (const [id, d] of [
  ['prev', -1],
  ['next', 1],
])
  $(id).onclick = () => {
    if (rows.length) {
      station.selectedIndex = (station.selectedIndex + d + rows.length) % rows.length;
      show();
    }
  };
$('save').onclick = () => {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify({ rows, local })], { type: 'application/json' }));
  link.download = route.value + '-' + side.value + '.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
};
function show() {
  current = rows[station.selectedIndex];
  const r = current,
    info = $('info');
  $('meshes').replaceChildren();
  $('save').disabled = !r;
  local = [];
  draw();
  if (!r) {
    info.textContent = 'Нет точек для этого фильтра';
    return;
  }
  const near = (f) =>
    [0, 2].every(
      (k) =>
        Math.min(...f.v.map((v) => v[k])) <= r.p[k] + 45 && Math.max(...f.v.map((v) => v[k])) >= r.p[k] - 45,
    );
  local = data.faces.filter(near);
  if (data.old.some((f) => f.mesh === r.ref.mesh))
    local.push(...data.old.filter(near).map((f) => ({ ...f, legacy: true })));
  info.replaceChildren();
  function add(tag, text, color) {
    const el = document.createElement(tag);
    el.textContent = text;
    if (color) el.style.color = color;
    info.append(el);
  }
  add('h2', r.route + ' / ' + (r.side === 'left' ? 'Левая' : 'Правая') + ' · № ' + r.i);
  add('strong', r.gap ? 'Нет покрытия' : 'Δ ' + fmt(r.delta) + ' м');
  add('p', 'Граница ' + fmt(r.p[1]) + ' м · до оси ≈ ' + r.offset.toFixed(2) + ' м');
  add('small', 'X ' + fmt(r.p[0]) + '   Z ' + fmt(r.p[2]) + ' м');
  add('p', 'Исходная поверхность · ' + fmt(r.ref.y) + ' м', purple);
  add('code', r.ref.mesh);
  if (r.gap) {
    add(
      'p',
      'До сетки в плане ' + fmt(r.gap.plan.distance) + ' м · в 3D ' + fmt(r.gap.space.distance) + ' м',
    );
    add('code', r.gap.plan.mesh + ' / ' + r.gap.plan.id);
  }
  for (const hit of r.hits) {
    const f = local.find((f) => f.id === hit.id && f.mesh === hit.mesh);
    add('p', fmt(hit.y) + ' м · ' + f.degrees.toFixed(2) + '° · № ' + f.face, colour(f));
    add('code', hit.mesh + ' / ' + hit.id);
  }
  add('p', 'Разность r187 − r160 · ' + (r.drift == null ? '—' : (1000 * r.drift).toFixed(5) + ' мм'));
  const layer = (f) => (f.legacy ? 'Сетка 01.12' : f.mesh);
  for (const name of new Set(local.map(layer))) {
    const label = document.createElement('label'),
      box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = name !== 'Сетка 01.12' || !!r.gap;
    box.onchange = draw;
    label.append(box, ' ' + name);
    $('meshes').append(label);
    local.filter((f) => layer(f) === name).forEach((f) => (f.box = box));
  }
  draw();
}
function colour(f) {
  return f.legacy ? purple : f.kind === 'angled' ? pink : mint;
}
function path(ctx, points, color, width, fill) {
  ctx.beginPath();
  for (const p of points) ctx.lineTo(...p);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  if (fill) {
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  }
  ctx.stroke();
}
function dot(c, p, color) {
  c.fillStyle = color;
  c.beginPath();
  c.arc(...p, 6, 0, 7);
  c.fill();
}
function draw() {
  const c = plot.getContext('2d'),
    s = sections.getContext('2d');
  c.clearRect(0, 0, 900, 455);
  s.clearRect(0, 0, 900, 200);
  if (!current) return;
  const { p, i, hits, gap } = current,
    k = 900 / zoom.value;
  function project([x, y, z]) {
    x -= p[0];
    y -= p[1];
    z -= p[2];
    const u = x * Math.cos(yaw) - z * Math.sin(yaw),
      v = x * Math.sin(yaw) + z * Math.cos(yaw);
    return [450 + k * u, 228 + k * (v * Math.sin(pitch) - y * Math.cos(pitch))];
  }
  const visible = local.filter((f) => f.box.checked);
  for (const f of visible) {
    const active = !f.legacy && (hits.some((h) => h.id === f.id) || gap?.plan.id === f.id);
    const col = colour(f);
    path(
      c,
      f.v.map(project),
      col + (active ? 'ff' : '65'),
      active ? 3 : 1,
      col + (active ? '77' : f.legacy ? '0c' : '22'),
    );
  }
  path(
    c,
    line.map((r) => project(r.p)),
    gold,
    3,
  );
  for (const h of hits) {
    const q = project([p[0], h.y, p[2]]);
    path(c, [project(p), q], 'white', 2);
    dot(c, q, colour(h));
  }
  if (gap) path(c, [project(p), project(gap.plan.q)], 'white', 3);
  dot(c, project(p), gold);
  c.font = 'bold 17px system-ui';
  c.fillStyle = gold;
  c.fillText('№ ' + i, 462, 250);
  path(
    c,
    [
      [22, 420],
      [22 + 2 * k, 420],
    ],
    'white',
    3,
  );
  c.fillStyle = 'white';
  c.fillText('2 м', 22, 410);
  for (let j = -1; j <= 1; j++) {
    const r = line[i + j];
    if (!r) continue;
    const mid = 450 + 300 * j;
    s.save();
    s.beginPath();
    s.rect(mid - 147, 0, 294, 200);
    s.clip();
    for (let n = -6; n <= 6; n++) {
      path(
        s,
        [
          [mid + n * 24, 34],
          [mid + n * 24, 180],
        ],
        '#26394d',
        1,
      );
      path(
        s,
        [
          [mid - 144, 108 + n * 24],
          [mid + 144, 108 + n * 24],
        ],
        '#26394d',
        1,
      );
    }
    const [x, y, z] = r.p,
      dx = (r.center[0] - x) / r.offset,
      dz = (r.center[2] - z) / r.offset;
    for (const f of visible) {
      const a = f.v.map(([X, Y, Z]) => [
        mid + 24 * ((X - x) * dx + (Z - z) * dz),
        108 - 24 * (Y - y),
        (X - x) * dz - (Z - z) * dx,
      ]);
      const cross = [];
      a.forEach((v, n) => {
        const w = a[(n + 1) % 3];
        if (v[2] < 0 !== w[2] < 0)
          cross.push([0, 1].map((t) => v[t] + ((w[t] - v[t]) * v[2]) / (v[2] - w[2])));
      });
      if (cross.length === 2) path(s, cross, colour(f), f.legacy ? 1 : 3);
    }
    if (r.top != null)
      path(
        s,
        [
          [mid, 108],
          [mid, 108 - r.delta * 24],
        ],
        'white',
        2,
      );
    dot(s, [mid, 108], gold);
    s.fillStyle = 'white';
    s.font = '17px system-ui';
    s.fillText(
      '№ ' + r.i + '   ' + (r.gap ? 'нет покрытия' : 'Δ ' + r.delta.toFixed(3) + ' м'),
      mid - 130,
      24,
    );
    s.restore();
  }
}
plot.onpointerdown = (e) => plot.setPointerCapture(e.pointerId);
plot.onpointermove = (e) => {
  if (plot.hasPointerCapture(e.pointerId)) {
    yaw += e.movementX * 0.01;
    pitch = Math.max(0, Math.min(Math.PI / 2, pitch + e.movementY * 0.01));
    draw();
  }
};
$('plan').onclick = () => {
  pitch = Math.PI / 2;
  yaw = 0;
  draw();
};
$('iso').onclick = () => {
  pitch = 0.52;
  yaw = 0.4;
  draw();
};
zoom.oninput = draw;
