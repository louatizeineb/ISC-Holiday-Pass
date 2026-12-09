const { test } = require('node:test')
const assert = require('node:assert/strict')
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

test('a proxy that only sends X-Real-IP still separates visitors', async (t) => {
  const app = await boot(t, { TRUST_PROXY: '1' })
  const guesser = app.client({ 'x-real-ip': '203.0.113.9' })
  for (let i = 0; i < 12; i++) await guesser('login', { key: 'wrong-' + i }, 401)
  await guesser('login', { key: 'staff-test' }, 429)
  await app.client({ 'x-real-ip': '198.51.100.4' })('login', { key: 'staff-test' })
})

test('X-Real-IP is ignored when no proxy is declared', async (t) => {
  const app = await boot(t)
  for (let i = 0; i < 12; i++) await app.client({ 'x-real-ip': '203.0.113.' + i })('login', { key: 'wrong-' + i }, 401)
  await app.client({ 'x-real-ip': '198.51.100.4' })('login', { key: 'staff-test' }, 429)
})

test('sign-ups from one address are rate limited', async (t) => {
  const app = await boot(t)
  for (let i = 0; i < 40; i++) await app.client().join('Élève ' + i)
  await app.client()('join', { name: 'Trop', consent: true }, 429)
})
