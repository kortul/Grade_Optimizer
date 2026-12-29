import { extract, hashes } from "../export188/source.mjs";
import { catalog, profile } from "../passport170/model.js";
async function load(path) {
  const r = await fetch("../../clients/alpine-resort/" + path + ".json", {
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
  const ref = await (await fetch("../concerns181/report.json")).json();
  if (ref.revision !== "e10ce0724b6da2ec275ea660a419caebd221ae58")
    throw Error("Проверьте версию анализа");
  const { curves } = await load("data/slope-curves"),
    { slopes } = await load("slope-optimization");
  const result = extract(curves, slopes, ref);
  // Thin only the drawing paths. Retain both endpoints and gap boundaries.
  const paths = {};
  for (const q of ["queue1", "queue2"])
    for (const item of catalog(curves, slopes, q)) {
      const id = item.owner + "-" + item.curve.id;
      if (paths[id]) continue;
      const { nodes } = profile({ curve: item.curve });
      paths[id] = nodes
        .filter(
          ({ p }, i) =>
            i % Math.ceil(nodes.length / 1200) === 0 ||
            i === nodes.length - 1 ||
            ![nodes[i - 1], nodes[i], nodes[i + 1]].every((n) =>
              Number.isFinite(n?.p[1]),
            ),
        )
        .map(({ s, p }) => [...p, s]);
    }
  postMessage({ ...result, paths });
} catch (e) {
  postMessage({ error: e.message });
}
