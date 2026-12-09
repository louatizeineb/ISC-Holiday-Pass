const { test } = require('node:test')
const assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const { mkdtemp, rm } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const path = require('node:path')
const { once } = require('node:events')
const jsQR = require('jsqr')
const { PNG } = require('pngjs')

test('student QR, visits, season close and single redemption survive restart', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'isc-pass-test-'))
  let child, base
  async function start() {
    child = spawn(process.execPath, ['server.js'], {
      env: {
        ...process.env,
        PORT: '0',
        REWARD_VISITS: '',
        DATA_DIR: dir,
        STAFF_KEY: 'staff-test',
        ADMIN_KEY: 'admin-test',
      },
      stdio: ['ignore', 'pipe', 'inherit'],
    })
    const [chunk] = await once(child.stdout, 'data')
    base = 'http://127.0.0.1:' + chunk.toString().match(/port (\d+)/)[1]
  }
  async function stop() {
    if (child?.exitCode === null) {
      const ended = once(child, 'exit')
      child.kill()
      await ended
    }
  }
  t.after(async () => {
    await stop()
    await rm(dir, { recursive: true, force: true })
  })
  await start()
  async function req(url, body, headers = {}, expected = 200) {
    const res = await fetch(base + '/api/' + url, {
      method: body ? 'POST' : 'GET',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: body ? JSON.stringify(body) : undefined,
    })
    const result = await res.json()
    assert.equal(res.status, expected, JSON.stringify(result))
    return result
  }
  assert.match(await (await fetch(base)).text(), /ISC Holiday Pass/)
  const { secret } = await req('join', {
    name: 'Inès',
    phone: '12345',
    source: 'isc',
  })
  const me = await req('me', null, { 'x-pass': secret })
  assert.equal(me.remaining, 3)
  const page = await (await fetch(base)).text()
  assert.doesNotMatch(page, /#service|#gestion|team.js|vendor\/jsqr|equipe\//)
  assert.match(await (await fetch(base + '/equipe/')).text(), /team.js/)
  await req('team/admin', null, { 'x-pass': secret }, 401)
  const img = PNG.sync.read(Buffer.from(me.qr.split(',')[1], 'base64'))
  assert.equal(
    jsQR(new Uint8ClampedArray(img.data), img.width, img.height).data,
    'ISC-' + me.id,
  )
  const student = 'team/student/' + me.id
  await req(student, null, {}, 401)
  const login = async (role) => ({
    'x-session': (await req('login', { role, key: role + '-test' })).session,
  })
  const staff = await login('staff'),
    admin = await login('admin')
  await req('team/admin', null, staff, 403)
  await req('team/admin/signup-sign', { origin: base }, staff, 403)
  const sign = await req('team/admin/signup-sign', { origin: base }, admin)
  const poster = PNG.sync.read(Buffer.from(sign.qr.split(',')[1], 'base64'))
  assert.equal(
    jsQR(new Uint8ClampedArray(poster.data), poster.width, poster.height).data,
    base + '/?origine=isc',
  )
  const changes = req(
    'me/changes?since=' + encodeURIComponent(me.revision),
    null,
    { 'x-pass': secret },
  )
  const scanned = await req(student + '/scan', {}, staff)
  assert.equal(scanned.history.length, 0)
  assert.notEqual((await changes).revision, me.revision)
  await req(
    'team/admin/customer/' + me.id,
    { note: 'Table en terrasse' },
    admin,
  )
  await req('team/admin/customer/' + me.id, null, staff, 403)
  assert.equal(
    (await req('team/admin/customer/' + me.id, null, admin)).note,
    'Table en terrasse',
  )
  assert.equal((await req('team/admin/activity', null, admin))[0].id, me.id)
  const visit = {
    receipt: crypto.randomUUID(),
    amount: 6500,
    items: { latte: 1 },
  }
  assert.equal((await req(student + '/visit', visit, staff)).remaining, 2)
  assert.equal((await req(student + '/visit', visit, staff)).history.length, 1)
  await req(
    student + '/visit',
    { receipt: crypto.randomUUID(), amount: 3250 },
    staff,
  )
  await req(student + '/redeem', {}, staff, 409)
  const report = await req('team/admin', null, admin)
  assert.equal(report.students[0].total, 9750)
  assert.equal(report.ledger.length, 2)
  assert.equal(report.students[0].source, 'isc')
  await req(
    student + '/visit',
    { receipt: crypto.randomUUID(), amount: 1000 },
    staff,
  )
  assert.ok((await req(student + '/redeem', {}, staff)).redeemed)
  await req(student + '/redeem', {}, staff, 409)
  const other = await req('join', { name: 'Autre', invite: me.referral })
  const empty = await req('me', null, { 'x-pass': other.secret })
  assert.equal((await req('team/session', null, admin)).role, 'admin')
  await req(
    'team/student/' + empty.id + '/visit',
    { receipt: crypto.randomUUID(), amount: 200 },
    admin,
  )
  const mine = await req('me', null, { 'x-pass': secret })
  assert.equal(mine.invited, 1)
  assert.equal(mine.history[2].items[0].name, 'Latte glacé')
  assert.equal(mine.note, undefined)
  assert.equal(mine.remaining, 0)
  assert.equal(mine.total, 10750)
  assert.equal(mine.history.length, 3)
  await req('team/admin/close', {}, admin)
  await req('team/student/' + empty.id + '/redeem', {}, staff, 409)
  await req(
    student + '/visit',
    { receipt: crypto.randomUUID(), amount: 100 },
    staff,
    409,
  )
  await req(student + '/redeem', {}, staff, 409)
  await stop()
  await start()
  const after = await req('me', null, { 'x-pass': secret })
  assert.equal(after.history.length, 3)
  assert.ok(after.closed && after.redeemed)
})
