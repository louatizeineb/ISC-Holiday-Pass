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
  const { secret } = await req('join', { name: 'Inès', phone: '12345' })
  const me = await req('me', null, { 'x-pass': secret })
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
  const visit = { receipt: crypto.randomUUID(), amount: 6500 }
  await req(student + '/visit', visit, staff)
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
  const other = await req('join', { name: 'Autre' })
  const empty = await req('me', null, { 'x-pass': other.secret })
  await req('team/admin/close', {}, admin)
  await req('team/student/' + empty.id + '/redeem', {}, staff, 409)
  await req(
    student + '/visit',
    { receipt: crypto.randomUUID(), amount: 100 },
    staff,
    409,
  )
  assert.ok((await req(student + '/redeem', {}, staff)).redeemed)
  await req(student + '/redeem', {}, staff, 409)
  await stop()
  await start()
  const after = await req('me', null, { 'x-pass': secret })
  assert.equal(after.history.length, 2)
  assert.ok(after.closed && after.redeemed)
})
