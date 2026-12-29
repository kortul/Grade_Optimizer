import { extract, hashes } from "./source.mjs";
async function load(path) {
  const r = await fetch("../../clients/alpine-resort/" + path + ".json");
  const bytes = await r.arrayBuffer();
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  if (
    Array.from(new Uint8Array(digest), (n) =>
      n.toString(16).padStart(2, "0"),
    ).join("") !== hashes[path]
  )
    throw Error("Ревизия геометрии изменилась");
  return JSON.parse(new TextDecoder().decode(bytes));
}
try {
  const ref = await (await fetch("../concerns181/report.json")).json();
  const { curves } = await load("data/slope-curves");
  const { slopes } = await load("slope-optimization");
  postMessage(extract(curves, slopes, ref));
} catch (e) {
  postMessage({ error: e.message });
}
