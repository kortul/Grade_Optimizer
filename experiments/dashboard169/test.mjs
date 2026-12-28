import test from 'node:test'
import assert from 'node:assert/strict'
import { example } from './fixtures.mjs'
import { format, inspect } from './adapter.mjs'
import { inStage } from './geometry.mjs'
import { unpack } from '../../startup-worker.v75.mjs'
import fs from 'node:fs'
const run = (n) => example(n, 0, 'AA')
test('local quantity independent of geographic control and zero preserved', async () => {
  const rows = await run(0)
  assert.equal((await run(7))[3].registration, 'unknown')
  assert.equal(rows[3].value, 423500)
  assert.equal((await run(7))[3].value, 423500)
  assert.equal((await run(6))[3].value, 0)
  assert.equal(format(0), '0')
  assert.equal(format(12345.678), '12\u00a0345,68')
  assert.equal(format(null), '—')
})
for (const [n, warning] of [
  [1, 'Частичное покрытие'],
  [3, 'Требуется обновление'],
  [4, 'Несовместимая база'],
  [5, 'Версия расчёта не поддерживается'],
]) {
  test(warning, async () => {
    const rows = await run(n)
    assert.equal(rows[3].warning, warning)
    assert.equal(rows[3].value, null)
    assert.equal(rows[4].value, 9120)
  })
}
test('missing and unsupported packages fail closed', async () => {
  for (const n of [2, 11])
    assert.ok((await run(n)).every((r) => r.value === null))
  assert.equal(inspect('fill', null, { value: 15 }, '').value, null)
  assert.equal((await run(9))[0].status, 'Локальный сценарий')
  assert.equal((await run(10))[0].status, 'Предварительная оценка')
})
test('real queue ownership and isolated entry', async () => {
  const { payload } = await unpack(
    fs.readFileSync(
      new URL(
        '../../clients/alpine-resort/data/centerlines-v75.bin',
        import.meta.url,
      ),
    ),
  )
  assert.deepEqual(
    [0, 1, 2].map((n) => inStage(payload.curves, n).length),
    [22, 27, 44],
  )
  assert.doesNotMatch(
    fs.readFileSync(new URL('../../index.html', import.meta.url), 'utf8'),
    /dashboard169/,
  )
})
