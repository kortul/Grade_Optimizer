import { demo, calculate, section } from "./engine.mjs";
import { load } from "../sections184/sources.mjs";
import { grid } from "../heatmap173/engine.mjs";
let S;
onmessage = async ({ data: { id, line, h } }) => {
  try {
    if (line) return postMessage({ profile: section(S, line) });
    if (+id) {
      postMessage({ progress: "Проверка рельефа и ревизий…" });
      const [n, b] = await Promise.all([load(0), load(+id)]);
      const g = grid(n, b, +id < 3 ? 5 : 1);
      g.sources = g.sources.map(({ id, revision, publication }) => ({
        id,
        revision,
        publication,
      }));
      return postMessage({ g }, [g.a.buffer, g.b.buffer]);
    }
    S = demo(id);
    const { g, report } = calculate(S, h);
    const other =
      id === "gap"
        ? null
        : calculate(demo(id === "A" ? "B" : "A"), h).report.volumes.E;
    postMessage({ g, report, other }, [g.a.buffer, g.b.buffer, g.first.buffer]);
  } catch (e) {
    postMessage({ error: e.message });
  }
};
