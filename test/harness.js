const assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const { mkdtemp, rm } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const path = require('node:path')
const { once } = require('node:events')

// One real server per test on a throwaway database. `client()` is a browser:
// it keeps the cookies the server sets.
async function boot(t, env = {}, dir) {
  const owned = !dir
  dir ??= await mkdtemp(path.join(tmpdir(), 'isc-pass-test-'))
  let child, base
  async function start() {
    child = spawn(process.execPath, ['--no-warnings', 'server.js'], {
      cwd: path.join(__dirname, '..'),
      env: { ...process.env, PORT: '0', HOST: '127.0.0.1', DATA_DIR: dir, STAFF_KEY: 'staff-test', ADMIN_KEY: 'admin-test', REWARD_VISITS: '', TRUST_PROXY: '', ISC_LOCAL_DEMO: '', ...env },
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
    if (owned) await rm(dir, { recursive: true, force: true })
  })
  await start()

  function client(headers = {}) {
    const jar = new Map()
    async function send(url, body, expected = 200, extra = {}) {
      const res = await fetch(base + '/api/' + url, {
        method: body ? 'POST' : 'GET',
        headers: {
          'Content-Type': 'application/json',
          cookie: [...jar].map(([k, v]) => k + '=' + v).join('; '),
          ...headers,
          ...extra,
        },
        body: body ? JSON.stringify(body) : undefined,
      })
      for (const line of res.headers.getSetCookie()) {
        const [pair] = line.split(';')
        const at = pair.indexOf('=')
        if (pair.slice(at + 1)) jar.set(pair.slice(0, at), pair.slice(at + 1))
        else jar.delete(pair.slice(0, at))
      }
      const text = await res.text()
      assert.equal(res.status, expected, url + ' → ' + text)
      return res.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text
    }
    send.jar = jar
    send.login = async (role) => {
      await send('login', { role, key: role + '-test' })
      return send
    }
    send.join = async (name, more = {}) => {
      await send('join', { name, consent: true, ...more })
      return send('me')
    }
    return send
  }
  const visit = (amount = 5000, items) => ({ receipt: crypto.randomUUID(), amount, ...(items ? { items } : {}) })
  return { client, visit, dir, restart: async () => (await stop(), await start()), get base() { return base } }
}

module.exports = { boot }
