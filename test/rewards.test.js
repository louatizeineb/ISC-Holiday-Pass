const { test } = require('node:test')
const assert = require('node:assert/strict')
const { progress } = require('../lib/rewards')

const tiers = [
  { visits: 3, reward: 'Café' },
  { visits: 5, reward: 'Pâtisserie' },
]

test('a new pass has nothing to collect and aims at the first tier', () => {
  const p = progress(tiers, 0)
  assert.deepEqual(p.available, [])
  assert.deepEqual(p.next, { visits: 3, reward: 'Café', remaining: 3 })
  assert.equal(p.position, 0)
})

test('reaching a tier makes its reward available until it is handed over', () => {
  assert.deepEqual(progress(tiers, 3).available, [{ round: 0, visits: 3, reward: 'Café' }])
  assert.deepEqual(progress(tiers, 4, new Set(['0:3'])).available, [])
  assert.equal(progress(tiers, 4).next.remaining, 1)
})

test('a full card stays full, then the next visit opens a new one', () => {
  const full = progress(tiers, 5, new Set(['0:3']))
  assert.equal(full.position, 5)
  assert.deepEqual(full.available, [{ round: 0, visits: 5, reward: 'Pâtisserie' }])
  assert.deepEqual(full.next, { visits: 3, reward: 'Café', remaining: 3, newCard: true })
  const again = progress(tiers, 6, new Set(['0:3']))
  assert.equal(again.round, 1)
  assert.equal(again.position, 1)
  assert.equal(again.card.every((tier) => !tier.earned), true)
  assert.deepEqual(again.available, [{ round: 0, visits: 5, reward: 'Pâtisserie' }])
  assert.equal(progress(tiers, 8, new Set(['0:3', '0:5'])).available[0].round, 1)
})

test('no tiers means no card', () => {
  assert.equal(progress([], 4).size, 0)
})

test('a reward earned by a visit that is not ready yet waits in pending', () => {
  const p = progress(tiers, 3, new Set(), 2)
  assert.deepEqual(p.available, [])
  assert.deepEqual(p.pending, [{ round: 0, visits: 3, reward: 'Café' }])
  assert.deepEqual(progress(tiers, 3, new Set(), 3).pending, [])
  const second = progress(tiers, 8, new Set(['0:3']), 7)
  assert.deepEqual(second.available, [{ round: 0, visits: 5, reward: 'Pâtisserie' }])
  assert.deepEqual(second.pending, [{ round: 1, visits: 3, reward: 'Café' }])
})
