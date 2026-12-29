import {
  examples,
  parse,
  mismatch,
  results,
  labels,
  units,
} from "./draft177.mjs";
export function scenario(text) {
  const d = parse(text),
    p = examples.find((x) => x.source.objectId === d.source.objectId);
  const stale = mismatch(d, p).length > 0;
  const result = stale
    ? { state: "Устаревшая или неизвестная ревизия", values: {} }
    : results(p, d);
  const name =
    /^[а-яёА-ЯЁa-zA-Z0-9 .+=@()-]{1,60}$/u.test(d.name) &&
    !/(token|secret|github|ghp|[a-z0-9]{20})/i.test(d.name)
      ? d.name
      : "Локальный сценарий";
  return [
    {
      name: "ДЕМО Сценарии",
      cols: [
        "Локальный черновик",
        "Публикация",
        "Показатель",
        "Ед.",
        "Исходное",
        "Изменено",
        "Результат",
        "Статус",
      ],
      values: Object.keys(labels).map((k) => [
        name,
        stale
          ? "Не подтверждена"
          : p.source.publicationId +
            " / " +
            p.source.sourceRevision +
            " / " +
            p.source.objectId,
        labels[k],
        units[k] || "м³",
        stale ? null : results(p).values[k],
        d.overrides[k],
        result.values[k],
        result.state || "Совместим · локально",
      ]),
    },
  ];
}
export function delta(a, b) {
  for (const key of [
    "baseline",
    "geometry",
    "revision",
    "scope",
    "unit",
    "method",
    "coverage",
    "metric",
  ])
    if (!a[key] || a[key] !== b[key]) throw Error("Несовместимые данные");
  if (a.coverage !== "Полное" || ![a.value, b.value].every(Number.isFinite))
    throw Error("Нет покрытия");
  const diff = b.value - a.value;
  return [
    a.metric,
    a.value,
    b.value,
    diff,
    a.value === 0 ? null : (100 * diff) / a.value,
    a.unit,
    "Совместимы",
    a.coverage,
    a.value === 0
      ? "База равна нулю, процент не определён"
      : "Синтетические данные",
  ];
}
export function demo(kind) {
  const source = {
    baseline: "ДЕМО · природный рельеф",
    geometry: "g1",
    revision: "r1",
    scope: "Очередь 1",
    unit: "м³",
    method: "Учебный пример",
    coverage: "Полное",
  };
  const info = {
    name: "ДЕМО Источники",
    cols: ["Поле", "Синтетические данные · не для проекта"],
    values: [
      ["База", source.baseline],
      ["Ревизия", "r1 · g1"],
      [
        "Метод",
        "Заданные примеры, без расчёта по рельефу. Разность B − A. Процент относительно A.",
      ],
      [
        "Ограничения",
        "Пустые поля не определены. Итог и этапы не суммировать.",
      ],
    ],
  };
  if (kind === "comparison")
    return [
      {
        name: "ДЕМО Сравнение вариантов",
        cols: [
          "Очередь 1",
          "Вариант A",
          "Вариант B",
          "B − A",
          "Изменение, %",
          "Ед.",
          "Статус",
          "Покрытие",
          "Примечание",
        ],
        values: [
          ["Насыпь", 120, 100],
          ["Выемка", 50, 70],
          ["Привоз", 0, 10],
        ].map(([metric, a, b]) =>
          delta(
            { ...source, metric, value: a },
            { ...source, metric, value: b },
          ),
        ),
      },
      info,
    ];
  return [
    {
      name: "ДЕМО Насыпи",
      cols: ["Объект", "Этап", "Объём, м³", "Основание"],
      values: [
        ["Н-01", "Очередь 1", 120, "Природный рельеф"],
        ["Н-01", "Дополнение 2", 40, "После очереди 1"],
        ["Н-01", "Итог", 160, "Природный рельеф"],
      ],
    },
    {
      name: "ДЕМО Земляные работы",
      cols: [
        "Этап",
        "Насыпь, м³",
        "Выемка, м³",
        "Сохранено, м³",
        "Вывоз, м³",
        "Привоз, м³",
        "Повторно, м³",
        "Исключения",
      ],
      values: [
        ["Очередь 1", 120, 50, 0, 10, 80, 40, "Вне контура"],
        ["Дополнение 2", 40, 20, 120, 0, 20, 20, "Вне контура"],
        ["Итог", 160, 70, 120, 10, 100, 60, "Вне контура"],
      ],
    },
    info,
  ];
}
