import { extract, hashes } from "../experiments/export188/source.mjs";

async function load(path) {
  const r = await fetch("../clients/alpine-resort/" + path + ".json", {
    cache: "no-store",
  });
  const b = await r.arrayBuffer();
  if (
    Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", b)), (v) =>
      v.toString(16).padStart(2, "0"),
    ).join("") !== hashes[path]
  )
    throw Error("Ревизия геометрии изменилась");
  return JSON.parse(new TextDecoder().decode(b));
}
try {
  const ref = await (
    await fetch("../experiments/concerns181/report.json")
  ).json();
  if (ref.revision !== "e10ce0724b6da2ec275ea660a419caebd221ae58")
    throw Error("Проверьте версию анализа");
  const { curves } = await load("data/slope-curves"),
    { slopes } = await load("slope-optimization");

  const axes = {},
    edges = {},
    paths = {},
    buffers = [];
  const result = extract(curves, slopes, ref, null, (id, m) => {
    const a = (axes[id] = new Float64Array(m.nodes.length * 4));
    buffers.push(a.buffer);
    paths[id] = [];
    const step = Math.ceil(m.nodes.length / 1200);
    m.nodes.forEach(({ p, s }, i) => {
      a.set([...p.slice(0, 3), s], 4 * i);
      if (
        i % step === 0 ||
        i === m.nodes.length - 1 ||
        ![i - 1, i, i + 1].every((j) => Number.isFinite(m.nodes[j]?.p[1]))
      )
        paths[id].push([...p, s]);
    });
    edges[id] = m.widths.map(({ l, b }) => [l, b]);
  });
  postMessage({ ...result, axes, edges, paths }, buffers);
} catch (e) {
  postMessage({ error: e.message });
}
