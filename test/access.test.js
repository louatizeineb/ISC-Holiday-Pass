const { test } = require('node:test')
const assert = require('node:assert/strict')
const { mkdtemp, rm } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const path = require('node:path')
const { boot } = require('./harness')

test('a phone number owns one pass, however it is typed', async (t) => {
  const app = await boot(t)
  await app.client().join('Yasmine', { phone: '22 333 444' })
  for (const phone of ['22333444', '+216 22 333 444', '0021622333444', '22-333-444']) {
    const refused = await app.client()('join', { name: 'Yasmine', phone, consent: true }, 409)
    assert.equal(refused.code, 'phone_exists')
  }
  await app.client().join('Sans numéro')
  await app.client().join('Sans numéro')
  const report = await (await app.client().login('admin'))('team/admin')
  assert.equal(report.students.length, 3)
})

test('signing up again from a browser that has a pass keeps that pass', async (t) => {
  const app = await boot(t)
  const student = app.client()
  const me = await student.join('Omar')
  await student('join', { name: 'Omar bis', consent: true })
  assert.equal((await student('me')).id, me.id)
  await app.client()('join', { name: 'Sans accord' }, 400)
})

test('staff re-link a lost pass with a one-time code', async (t) => {
  const app = await boot(t)
  const first = app.client()
  const me = await first.join('Nour', { phone: '98 765 432' })
  const staff = await app.client().login('staff')
  await staff('team/student/' + me.id + '/visit', app.visit(8000))

  const found = await staff('team/search?q=98765')
  assert.equal(found.length, 1)
  assert.equal(found[0].id, me.id)
  assert.equal(found[0].phone, '•• ••• 432', 'staff see only the end of the number')
  assert.equal((await staff('team/search?q=nou'))[0].id, me.id)
  assert.equal((await staff('team/search?q=ISC-' + me.id))[0].id, me.id)
  assert.deepEqual(await staff('team/search?q=zz'), [])
  await app.client()('team/search?q=nou', null, 401)
  await app.client()('team/student/' + me.id + '/recovery', { origin: app.base }, 401)

  const stale = await staff('team/student/' + me.id + '/recovery', { origin: app.base })
  const issued = await staff('team/student/' + me.id + '/recovery', { origin: app.base })
  assert.match(issued.code, /^\d{6}$/)

  const phone = app.client()
  await phone('me', null, 401)
  await phone('recover', { code: '12' }, 400)
  if (stale.code !== issued.code) await phone('recover', { code: stale.code }, 400)
  await phone('recover', { code: issued.code })
  const back = await phone('me')
  assert.equal(back.id, me.id)
  assert.equal(back.visits, 1)
  assert.equal((await first('me')).id, me.id, 'the first browser keeps working')
  await app.client()('recover', { code: issued.code }, 400)
})

test('guessing recovery codes is cut off', async (t) => {
  const app = await boot(t)
  const guesser = app.client()
  for (let i = 0; i < 8; i++) await guesser('recover', { code: String(100000 + i) }, 400)
  await guesser('recover', { code: '100009' }, 429)
})

test('a pass kept in localStorage by the first release moves to a cookie', async (t) => {
  const app = await boot(t)
  const original = app.client()
  await original.join('Ancien')
  const secret = original.jar.get('isc_pass')
  const upgraded = app.client()
  await upgraded('me', null, 200, { 'x-pass': secret })
  assert.equal(upgraded.jar.get('isc_pass'), secret)
  assert.equal((await upgraded('me')).name, 'Ancien')
})

test('forgetting a pass on a device does not delete it', async (t) => {
  const app = await boot(t)
  const student = app.client()
  const me = await student.join('Partagé')
  await student('me/forget', {})
  await student('me', null, 401)
  const staff = await app.client().login('staff')
  assert.equal((await staff('team/student/' + me.id)).name, 'Partagé')
})

test('team sessions survive a redeploy and end on logout', async (t) => {
  const app = await boot(t)
  const staff = await app.client().login('staff')
  const admin = await app.client().login('admin')
  await app.restart()
  assert.equal((await staff('team/session')).role, 'staff')
  assert.equal((await admin('team/session')).role, 'admin')
  await staff('team/logout', {})
  await staff('team/session', null, 401)
  await app.restart()
  await staff('team/session', null, 401)
  assert.equal((await admin('team/session')).role, 'admin')
})

test('wrong codes lock out one address, not the whole café', async (t) => {
  const app = await boot(t, { TRUST_PROXY: '1' })
  const guesser = app.client({ 'x-forwarded-for': '203.0.113.9' })
  for (let i = 0; i < 12; i++) await guesser('login', { key: 'wrong-' + i }, 401)
  await guesser('login', { key: 'staff-test' }, 429)
  const barista = app.client({ 'x-forwarded-for': '198.51.100.4' })
  await barista('login', { key: 'staff-test' })
  assert.equal((await barista('team/session')).role, 'staff')
})

test('behind a proxy, X-Real-IP separates visitors even when X-Forwarded-For does not', async (t) => {
  const app = await boot(t, { TRUST_PROXY: '1' })
  const guesser = app.client({ 'x-real-ip': '203.0.113.9', 'x-forwarded-for': '10.0.0.1' })
  for (let i = 0; i < 12; i++) await guesser('login', { key: 'wrong-' + i }, 401)
  await guesser('login', { key: 'staff-test' }, 429)
  await app.client({ 'x-real-ip': '198.51.100.4', 'x-forwarded-for': '10.0.0.1' })('login', { key: 'staff-test' })
})

test('X-Real-IP is ignored when no proxy is declared', async (t) => {
  const app = await boot(t)
  for (let i = 0; i < 12; i++) await app.client({ 'x-real-ip': '203.0.113.' + i })('login', { key: 'wrong-' + i }, 401)
  await app.client({ 'x-real-ip': '198.51.100.4' })('login', { key: 'staff-test' }, 429)
})

test('sign-ups from one address are rate limited', async (t) => {
  const app = await boot(t)
  for (let i = 0; i < 119; i++) await app.client().join('Élève ' + i)
  await app.client().join('Lina', { phone: '22 333 444' })
  await app.client()('join', { name: 'Trop', consent: true }, 429)
})

test('probing which numbers have a pass is rate limited', async (t) => {
  const app = await boot(t)
  await app.client().join('Lina', { phone: '22 333 444' })
  for (let i = 0; i < 119; i++) await app.client()('join', { name: 'Curieux', phone: '22333444', consent: true }, 409)
  await app.client()('join', { name: 'Curieux', phone: '22333444', consent: true }, 429)
})

test('a burst of wrong codes is forgotten after the window, not extended by each try', async (t) => {
  const { limiter } = require('../lib/http')
  const tries = limiter({ max: 3, windowMs: 200 })
  for (let i = 0; i < 3; i++) {
    tries.hit('a')
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  assert.equal(tries.blocked('a'), true)
  await new Promise((resolve) => setTimeout(resolve, 60))
  assert.equal(tries.blocked('a'), false)
})

test('changing an access code signs out whoever used the old one', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'isc-pass-keys-'))
  const before = await boot(t, {}, dir)
  const staff = await before.client().login('staff')
  const owner = await before.client().login('admin')
  const after = await boot(t, { STAFF_KEY: 'nouveau-code' }, dir)
  // Close both SQLite connections before removing their shared directory on Windows.
  t.after(() => rm(dir, { recursive: true, force: true }))
  const cookie = (client) => ({ cookie: 'isc_team=' + client.jar.get('isc_team') })
  assert.equal((await fetch(after.base + '/api/team/session', { headers: cookie(staff) })).status, 401)
  assert.equal((await fetch(after.base + '/api/team/session', { headers: cookie(owner) })).status, 200)
})
