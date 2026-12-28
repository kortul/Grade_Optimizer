import { localMismatch } from './selection.mjs'
export const stages = [
  'Очередь 1',
  'Очередь 2 · дополнительно',
  'Итоговый курорт',
]
export const variants = { AA: 'Вариант 1', AB: 'Вариант 2' }
export const metrics = {
  length: [
    'Длина спусков',
    'км',
    'Сумма длин по осям в 3D, включая общие участки',
  ],
  area: ['Зона катания', 'га', 'Объединение проекций коридоров без повторов'],
  drop: ['Перепад высот', 'м', 'Разность крайних локальных отметок'],
  fill: [
    'Насыпь',
    'м³',
    'Положительная разность поверхностей относительно базы',
  ],
  cut: ['Выемка', 'м³', 'Отрицательная разность поверхностей по модулю'],
}
export function format(value) {
  return value == null
    ? '—'
    : new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 }).format(value)
}
export function inspect(id, expected, row, digest) {
  const [title, unit, method] = metrics[id]
  const mismatch = localMismatch(expected, row, digest)
  let warning = ''
  if (row == null || row.value == null) warning = 'Недостаточно данных'
  else if (
    row.version !== 1 ||
    row.unit !== unit ||
    !Number.isFinite(row.value) ||
    row.value < 0 ||
    !['published', 'estimate', 'local'].includes(row.kind) ||
    !['full', 'partial'].includes(row.coverage)
  )
    warning = 'Неподдерживаемые данные'
  else if (mismatch)
    warning =
      {
        baselineId: 'Несовместимая база',
        referenceRevision: 'Изменилась база',
        calculationRevision: 'Версия расчёта не поддерживается',
        scale: 'Масштаб не подтверждён',
      }[mismatch] || 'Требуется обновление'
  else if (row.coverage === 'partial') warning = 'Частичное покрытие'
  return {
    title,
    unit,
    method,
    warning,
    value: warning ? null : row.value,
    status:
      warning ||
      {
        published: 'Проверено',
        estimate: 'Предварительная оценка',
        local: 'Локальный сценарий',
      }[row.kind],
    coverage:
      row?.coverage === 'full'
        ? 'Полное'
        : row?.coverage === 'partial'
          ? 'Частичное'
          : 'Неизвестно',
  }
}
