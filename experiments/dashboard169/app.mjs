import { createView } from './view.mjs'
import { stages, variants, format } from './adapter.mjs'
import { axes, inStage } from './geometry.mjs'
const $ = (id) => document.getElementById(id)
const demo = document.documentElement.hasAttribute('data-demo')
const view = createView(
  $('map'),
  (message) => ($('ready').textContent = message),
)
let lines,
  failed = false,
  stage = 0,
  archive = false,
  variant = 'AA',
  generation = 0,
  entry
function options(select, labels) {
  labels.forEach((text, i) => select.add(new Option(text, i)))
}
options($('stage'), stages)
function sync() {
  const state = view.snapshot()
  $('toggle').textContent = state.visible ? 'Скрыть оси' : 'Показать оси'
  $('back').hidden = !state.selected
  $('scope').textContent =
    stages[state.stage] +
    (state.selected
      ? ' · ' + (lines.find((r) => r.id === state.selected)?.name || 'Все оси')
      : '')
}
function restore() {
  view.restore()
  sync()
}
$('plus').onclick = () => view.zoom(1.25)
$('minus').onclick = () => view.zoom(0.8)
$('home').onclick = () => {
  restore()
  view.reset()
}
$('toggle').onclick = () => {
  view.update({ visible: !view.snapshot().visible })
  sync()
}
$('back').onclick = restore
entry = view.snapshot()
$('mode').onclick = () => {
  const opening = $('asidePanel').hidden
  if (opening) {
    entry = view.snapshot()
    view.stage(stage)
    render()
  } else {
    view.restore()
    view.update(entry)
  }
  $('asidePanel').hidden = !opening
  document.querySelector('main').classList.toggle('wide', !opening)
  $('mode').textContent = opening ? 'Обзор' : 'Анализ'
  document.querySelector('header b').textContent = opening ? 'АНАЛИЗ' : 'ОБЗОР'
  sync()
}
function element(parent, type, text) {
  const node = document.createElement(type)
  node.textContent = text
  parent.append(node)
  return node
}
function indicator(row) {
  const details = element($('list'), 'details', '')
  const summary = element(details, 'summary', '')
  element(summary, 'span', row.title)
  const value = element(summary, 'strong', format(row.value))
  element(value, 'em', ' ' + row.unit)
  element(summary, 'small', row.status)
  element(details, 'p', row.method)
  const dl = element(details, 'dl', '')
  for (const [label, text] of Object.entries({
    Этап: row.stage || stages[stage],
    Источник: row.source,
    Ревизия: row.revision,
    Покрытие: row.coverage,
    Условия: row.context,
  })) {
    element(dl, 'dt', label)
    element(dl, 'dd', text)
  }
  return details
}
function routeRow() {
  const routes = inStage(lines, stage)
  const details = indicator({
    title: 'Оси трасс',
    value: routes.length,
    unit: 'шт.',
    status: 'Проверено по модели',
    source: 'Оси трасс · модель 9ca624b',
    revision: '9ca624b · 35e5641d',
    coverage: 'Все оси выбранного этапа',
    context: 'Без проверки готовности трасс',
    method:
      [
        'Собственные и общие оси первой очереди.',
        'Только собственные оси второй очереди.',
        'Все оси второй очереди, включая общие.',
      ][stage] + ' Каждая ось учитывается один раз.',
  })
  if (!demo) details.open = true
  const select = element(details, 'select', '')
  select.setAttribute('aria-label', 'Выбор трассы')
  select.add(new Option('Все оси', '*'))
  for (const r of routes) select.add(new Option(r.name, r.id))
  const focus = () => {
    view.focus(select.value)
    sync()
  }
  element(details, 'button', 'Показать на рельефе').onclick = focus
  select.onchange = focus
  details.ontoggle = () => {
    if (!details.open) restore()
  }
}
function historyRows() {
  const selector = element($('list'), 'select', '')
  selector.setAttribute('aria-label', 'Вариант насыпи')
  for (const [id, title] of Object.entries(variants))
    selector.add(new Option(title + ' · ' + id, id))
  selector.value = variant
  selector.onchange = () => {
    variant = selector.value
    render()
  }
  element(
    $('list'),
    'p',
    'Насыпь H · H1–H5. На карте остаются оси выбранного этапа. Архивная модель не показана.',
  )
  const [fill, cut] = variant === 'AA' ? [872321, 289] : [881940, 3259]
  for (const [title, value] of [
    ['Насыпь', fill],
    ['Выемка', cut],
  ]) {
    indicator({
      title,
      value,
      unit: 'м³',
      stage: 'Не установлен',
      source: 'Архив H · ' + variants[variant],
      status: 'Историческое исследование',
      coverage: 'Участок H',
      revision: variant + ' · архив v5',
      method:
        'Предварительная оценка с шагом 0,8 м. Дата исследования не указана.',
      context: '11 уровней террас',
    })
  }
}
async function render() {
  const token = ++generation
  restore()
  for (const key of ['summary', 'history'])
    $(key).setAttribute('aria-pressed', String((key === 'history') === archive))
  $('stage').hidden = archive
  const list = $('list')
  list.replaceChildren()
  list.scrollTop = 0
  const warnings = []
  function warn() {
    $('warning').textContent = [...new Set(warnings)].join(' · ')
  }
  if (archive) {
    warnings.push('Архив H. Применимость к текущему проекту не подтверждена.')
    warn()
    historyRows()
    return
  }
  if (failed) warnings.push('Оси не загружены. Проверьте ревизию.')
  if (lines) routeRow()
  else if (!failed) element(list, 'p', 'Проверяем оси трасс…')
  if (!demo) {
    warnings.push('Нет публикации расчётов. Объёмы работ не подтверждены.')
    warn()
    if (lines)
      element(
        list,
        'p',
        'Выберите трассу в списке. Перетащите карту, чтобы повернуть рельеф.',
      )
    element(
      list,
      'p',
      'Для насыпи H доступны два архивных варианта в разделе «Насыпи».',
    )
    return
  }
  const n = $('sample').selectedIndex
  warnings.push('Учебные значения не связаны с рельефом.')

  warn()
  try {
    const rows = await fixtures.example(n, stage, 'AA')
    if (token !== generation) return
    if (rows.some((row) => row.registration === 'unknown'))
      warnings.push('Геопривязка неизвестна. Локальный масштаб подтверждён.')
    for (const row of rows) {
      if (row.warning) warnings.push(row.warning)
      indicator({
        ...row,
        status: 'Пример · ' + row.status,
        context: variants.AA + ' · ' + row.context,
      })
    }
  } catch {
    if (token === generation) warnings.push('Не удалось проверить пример')
  }
  if (token === generation) warn()
}
$('stage').onchange = () => {
  stage = $('stage').selectedIndex
  view.stage(stage)
  render()
}
$('history').onclick = () => {
  archive = true
  render()
}
$('summary').onclick = () => {
  if (demo && $('sample').selectedIndex === 8) $('sample').selectedIndex = 0
  archive = false
  render()
}
const fixtures = demo ? await import('./fixtures.mjs') : null
if (demo) {
  $('demo').hidden = false
  options($('sample'), fixtures.cases)
  $('sample').onchange = () => {
    archive = $('sample').selectedIndex === 8
    render()
  }
}
render()
axes()
  .then(
    (data) => {
      lines = data
      view.setLines(data)
    },
    () => {
      failed = true
    },
  )
  .then(() => {
    if (!archive && !$('asidePanel').hidden) render()
  })
