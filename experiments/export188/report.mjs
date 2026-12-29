import { names } from "../passport170/model.js";
export const stages = {
  all: "Все очереди",
  queue1: "Очередь 1",
  queue2: "Очередь 2",
  shared: "Общие трассы",
};
export const available = (data, stage) =>
  data.routes.filter(
    (r) =>
      stage === "all" ||
      r.queues.includes(stage) ||
      (stage === "shared" && r.queues.length > 1),
  );
const coverage = { full: "Полное", partial: "Частичное", none: "Нет данных" };
const missing = "Нет подтверждённой пары границ по всей оси";
export function prepare(
  data,
  { stage = "all", ids, include = ["routes"], detail } = {},
) {
  const pool = available(data, stage),
    rows = pool.filter((x) => !ids || ids.includes(x.id));
  if (!rows.length || new Set(rows.map((x) => x.id)).size !== rows.length)
    throw Error("Проверьте выбор трасс");
  const tables = [],
    add = (name, cols, values) => {
      if (values.length) tables.push({ name, cols: cols.split("|"), values });
    };
  const n = (q) => rows.filter((r) => r.queues.includes(q)).length;
  const sum = (k) =>
    rows.every((r) => Number.isFinite(r[k]))
      ? rows.reduce((a, r) => a + r[k], 0)
      : null;
  const warnings = [
    [
      "Высоты",
      "Местные отметки. Географическая привязка и абсолютные высоты не подтверждены.",
    ],
    [
      "Проверки",
      "Предварительный анализ, без сертификации безопасности. Габариты пересечений не проверены.",
    ],
    [
      "Объёмы",
      "Нет подтверждённой публикации Maya для земляных работ и сравнения.",
    ],
  ];
  for (const r of rows) {
    if (!r.minimum) warnings.push([r.id, missing]);
    if (r.coverage.axis !== "full")
      warnings.push([r.id, "Ось измерена частично"]);
  }
  const summary = [
    ["Проект", "Светлое · Ленинградская область"],
    ["Выборка", stages[stage]],
    ["Вариант", "Опубликованные оси и границы"],
    ["Дата отчёта, UTC", new Date().toISOString()],
    ["Ревизия данных", data.revision],
    ["Доступно в выборке", pool.length],
    ["Выбрано уникальных трасс", rows.length],
    ["По курорту без повторов", data.routes.length],
    ["В очереди 1 из выбранных", n("queue1")],
    ["В очереди 2 из выбранных", n("queue2")],
    ["Общие из выбранных", rows.filter((r) => r.queues.length > 1).length],
    ["Длина в плане, м", sum("length")],
    ["Длина спуска, м", sum("ski")],
    ["С парными сечениями", rows.filter((r) => r.minimum).length],
    ["Без парных сечений", rows.filter((r) => !r.minimum).length],
    [
      "Макс. старт, м (местн.)",
      Math.max(...rows.map((r) => r.start).filter(Number.isFinite)),
    ],
    [
      "Мин. финиш, м (местн.)",
      Math.min(...rows.map((r) => r.finish).filter(Number.isFinite)),
    ],
    ...warnings.slice(0, 3),
  ];
  add("Сводка", "Показатель|Значение для выбранных трасс", summary);
  if (include.includes("routes"))
    add(
      "Трассы",
      "Код|Трасса|Владелец|Доступна в очередях|Общая|Сложность|План, м|Спуск, м|Перепад, м|Старт, м|Финиш, м|Средний уклон, %|Макс. 20 м, %|Мин. ширина, м|Макс. ширина, м|Сечений|Ось|Статус сечений|Источник",
      rows.map((r) => [
        r.id,
        r.name,
        stages[r.owner],
        r.queues.map((q) => q.at(-1)).join(", "),
        r.queues.length > 1 ? "Да" : "Нет",
        names[r.difficulty],
        r.length,
        r.ski,
        r.drop,
        r.start,
        r.finish,
        r.avg,
        r.grades.find((x) => x.d === 20)?.max?.g,
        r.minimum?.w,
        r.maxWidth,
        r.coverage.width,
        coverage[r.coverage.axis],
        r.minimum ? "Проверены" : missing,
        data.revision,
      ]),
    );
  if (include.includes("grades"))
    add(
      "Продольные уклоны",
      "Код|Трасса|Окно, м|Экстремум|Начало, м|Конец, м|Уклон, °|Уклон, %|Падение, м|Покрытие",
      rows.flatMap((r) =>
        r.grades.flatMap((x) =>
          ["min", "max"].map((k) => [
            r.id,
            r.name,
            x.d,
            k === "min" ? "Минимум" : "Максимум",
            x[k]?.a,
            x[k]?.b,
            x[k]?.deg,
            x[k]?.g,
            x[k]?.drop,
            coverage[x.status],
          ]),
        ),
      ),
    );
  if (include.includes("width")) {
    if (JSON.stringify(data.hashes) !== JSON.stringify(detail?.hashes))
      throw Error("Устаревшая геометрия");
    add(
      "Ширина и поперечный уклон",
      "Код|Трасса|Станция, м|Ширина, м|Слева, м|Справа, м|Падение, м|Уклон, %|Уклон, °|Статус",
      rows.flatMap((r) => {
        const s = detail.sections[r.id] || [];
        if (s.length !== r.coverage.width)
          throw Error("Неполная выборка сечений");
        return s.map((x) => [r.id, r.name, ...x, "Пара проверена"]);
      }),
    );
  }
  const t = data.criteria;
  const rules = {
    Сужение: ["м", "≤ " + t.width + " м или потеря ≥ " + t.loss + " % за 20 м"],
    Поперечный: ["%", "По модулю ≥ " + t.cross + " %"],
    Перелом: ["°", "Изменение ≥ " + t.turn + "° по модулю"],
    Пологий: ["%", "0–" + t.flat + " %, от " + t.min + " м"],
    Обратный: ["%", "< 0 %, от " + t.min + " м"],
  };
  if (include.includes("hits"))
    add(
      "Участки для проверки",
      "Код|Трасса|Предварительная проверка|Начало, м|Конец, м|Длина, м|Значение|Ед.|Критерий|Основание|Покрытие|Пояснение",
      rows.flatMap((r) =>
        r.hits.map((h) => {
          const [unit, rule] = rules[h.type] || [
            "%",
            "Экстремум за " + h.d + " м",
          ];
          return [
            r.id,
            r.name,
            h.type,
            h.a,
            h.b,
            h.length,
            h.reason ? null : h.value,
            h.reason ? null : unit,
            h.reason || rule,
            h.reason
              ? "Нет измерения"
              : ["Сужение", "Поперечный"].includes(h.type)
                ? "Парные сечения"
                : "Профиль оси",
            h.reason ? "Нет данных" : coverage[r.coverage.axis],
            h.reason ||
              (h.exit ? "В зоне финиша · проверить" : "Проверить на профиле"),
          ];
        }),
      ),
    );
  if (include.includes("sources"))
    add("Исходные данные", "Источник|Ревизия или контрольная сумма SHA-256", [
      ["Данные", data.revision],
      ...Object.entries(data.hashes),
      ["Паспорт и проверки", "be8c82e0dd3e1f8c8130e453885c200932704c13"],
      ["Время публикации", "Не подтверждено"],
      [
        "Модель",
        "Идентификаторы проекта, планировки и базовой поверхности не опубликованы в наборе трасс.",
      ],
    ]);
  if (include.includes("methods"))
    add("Методика", "Измерение|Определение", [
      [
        "Состав",
        "Общие трассы доступны в обеих очередях. Суммы длин учитывают каждый код один раз.",
      ],
      [
        "План и спуск",
        "Длина оси по горизонтали и в пространстве соответственно. Станции от верхней точки.",
      ],
      [
        "Высоты",
        "Местные, без сдвига визуализации. Падение равно начальной отметке минус конечная.",
      ],
      [
        "Продольный уклон",
        "Падение в процентах от горизонтальной длины окна. Средний уклон и класс из паспорта #170.",
      ],
      [
        "Сечение",
        "Горизонтальная ширина. Падение слева направо по ходу спуска между границами, не местный градиент поверхности.",
      ],
      [
        "Проверки #181",
        "Допустимый разрыв " +
          t.gap +
          " м, финишная зона " +
          t.exit +
          " м. Перелом по смежным окнам 20 м.",
      ],
      [
        "Точность",
        "До двух знаков на экране. Пустая ячейка означает отсутствие значения. Проценты указаны в единицах %.",
      ],
    ]);
  add("Предупреждения", "Объект|Ограничение", warnings);
  return tables;
}
