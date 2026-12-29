import { catalog, profile } from "../passport170/model.js";
import { prepare, screen, defaults } from "../concerns181/screen.js";

export const hashes = {
  "data/slope-curves":
    "96bf099b27addbfa18af1f13e2adae8dc22d45071966ea86af0a652f0c3bb5ce",
  "slope-optimization":
    "c88c6e89da0f5810597d149457aca79a1f3452b7b3ad208ddd6d1ec835d64df9",
};
export function extract(curves, slopes, ref, verify, inspect) {
  function check(ok) {
    if (!ok) throw Error("Проверьте ревизию и состав трасс");
  }
  const routes = [],
    sections = {},
    seen = new Map();
  for (const q of ["queue1", "queue2"])
    for (const item of catalog(curves, slopes, q)) {
      const id = item.owner + "-" + item.curve.id;
      check(/^[a-z0-9_-]+$/i.test(id));
      if (seen.has(id)) {
        check(seen.get(id).curve === item.curve);
        seen.get(id).route.queues.push(q);
        continue;
      }
      const m = profile(item),
        data = prepare(m),
        metrics = screen(data, defaults);
      const {
        key,
        name,
        owner,
        q: queue,
        ...expected
      } = ref.routes.find((x) => x.key === item.key);
      verify?.(JSON.parse(JSON.stringify(metrics)), expected);
      check(
        metrics.coverage.width === expected.coverage.width &&
          Math.abs(metrics.length - expected.length) < 1e-6,
      );
      const route = {
        id,
        name,
        owner,
        queues: [q],
        ...metrics,
        avg: m.analysis?.averageSlopePercent,
        start: m.nodes[0].p[1],
        finish: m.nodes.at(-1).p[1],
        drop: m.drop,
      };
      if (data.rows.length) {
        route.maxWidth = Math.max(...data.rows.map((x) => x.w));
        sections[id] = data.rows.map(({ s, w, dy, g, deg }, i) => {
          const { l, b } = m.widths[i];
          return [
            s,
            w,
            ...(m.reverse ? [l[1], b[1]] : [b[1], l[1]]),
            dy,
            g,
            deg,
          ];
        });
      }
      inspect?.(id, m);
      routes.push(route);
      seen.set(id, { curve: item.curve, route });
    }
  check(routes.length === ref.unique);

  return {
    data: { revision: ref.revision, hashes, routes, criteria: defaults },
    detail: { hashes, sections },
  };
}
