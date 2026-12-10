const { timingSafeEqual, createHash } = require('node:crypto')
const { rm } = require('node:fs')
const { tmpdir } = require('node:os')
const path = require('node:path')
const qr = require('qrcode')
const { fail, token, sha, cookies, limiter, csv } = require('./http')
const { dayOf } = require('./db')

const DAY = 86400000
const PASS_COOKIE = 'isc_pass'
const TEAM_COOKIE = 'isc_team'
const SESSION_DAYS = { staff: 30, admin: 7 }

module.exports = function routes(app, { store, admin, config }) {
  const { db } = store
  const cookie = (req, res, name, value, days) =>
    res.cookie(name, value, { httpOnly: true, sameSite: 'lax', secure: req.secure, path: '/', maxAge: days * DAY })

  // Railway documents X-Real-IP as the visitor's address and makes no promise
  // about X-Forwarded-For, so behind a declared proxy that header comes first.
  const address = (req) => (config.trustProxy && req.get('x-real-ip')) || req.ip

  const sessions = {
    create(role) {
      const value = token()
      db.prepare('INSERT INTO sessions(token,role,until) VALUES(?,?,?)').run(sha(value), role, Date.now() + SESSION_DAYS[role] * DAY)
      return value
    },
    role(value) {
      if (!value) return undefined
      const row = db.prepare('SELECT role,until FROM sessions WHERE token=?').get(sha(value))
      return row && row.until > Date.now() ? row.role : undefined
    },
    // A session in daily use never runs out in the middle of a service.
    renew(value, role) {
      const life = SESSION_DAYS[role] * DAY
      const { until } = db.prepare('SELECT until FROM sessions WHERE token=?').get(sha(value))
      if (until - Date.now() > life / 2) return false
      db.prepare('UPDATE sessions SET until=? WHERE token=?').run(Date.now() + life, sha(value))
      return true
    },
    remove: (value) => value && db.prepare('DELETE FROM sessions WHERE token=?').run(sha(value)),
  }
  // A changed access code signs out everyone who logged in with the old one.
  for (const role of ['staff', 'admin']) {
    const mark = sha(config.keys[role])
    if (store.meta('key:' + role) === mark) continue
    db.prepare('DELETE FROM sessions WHERE role=?').run(role)
    store.setMeta('key:' + role, mark)
  }
  setInterval(() => {
    db.prepare('DELETE FROM sessions WHERE until<?').run(Date.now())
    db.prepare('DELETE FROM recovery_codes WHERE until<?').run(Date.now())
  }, 3600000).unref()

  const loginFailures = limiter({ max: 12, windowMs: 5 * 60000 })
  const joins = limiter({ max: 120, windowMs: 10 * 60000 })
  const recoveryFailures = limiter({ max: 8, windowMs: 10 * 60000 })

  const siteOrigin = (origin) => {
    if (typeof origin !== 'string' || !URL.canParse(origin)) throw fail(400, 'Adresse du site invalide.')
    const site = new URL(origin)
    if (!['http:', 'https:'].includes(site.protocol) || site.origin !== origin)
      throw fail(400, 'Adresse du site invalide.')
    return site
  }

  app.get('/api/health', (req, res) => res.json({ ok: true }))
  app.get('/api/public', (req, res) =>
    res.json({
      ...store.publicInfo(),
      demo: config.demo,
      hasPass: !!store.studentBySecret(cookies(req)[PASS_COOKIE]),
    }),
  )

  app.post('/api/join', (req, res) => {
    const known = store.studentBySecret(cookies(req)[PASS_COOKIE])
    if (known) return res.json({ ok: true })
    if (joins.blocked(address(req))) throw fail(429, 'Trop d’inscriptions depuis ce réseau. Réessayez dans quelques minutes.')
    let secret
    try {
      secret = store.join(req.body ?? {})
    } catch (error) {
      // A refused number counts too, or the form tells anyone who has a pass.
      if (error.code === 'phone_exists') joins.hit(address(req))
      throw error
    }
    joins.hit(address(req))
    cookie(req, res, PASS_COOKIE, secret, 400)
    res.json({ ok: true })
  })

  app.post('/api/recover', (req, res) => {
    if (recoveryFailures.blocked(address(req))) throw fail(429, 'Trop d’essais. Demandez un nouveau code dans quelques minutes.')
    const secret = store.recover(req.body?.code)
    if (!secret) {
      recoveryFailures.hit(address(req))
      throw fail(400, 'Code incorrect ou expiré. Demandez-en un nouveau au comptoir.')
    }
    cookie(req, res, PASS_COOKIE, secret, 400)
    res.json({ ok: true })
  })

  app.use('/api/me', (req, res, next) => {
    // Passes created before cookies lived in localStorage and arrive once
    // in this header; the cookie set below replaces them.
    const legacy = req.get('x-pass')
    const secret = cookies(req)[PASS_COOKIE] || legacy
    const id = store.studentBySecret(secret)
    if (!id) {
      res.clearCookie(PASS_COOKIE, { path: '/' })
      throw fail(401, 'Aucun pass sur cet appareil.')
    }
    req.studentId = id
    req.passSecret = secret
    next()
  })
  app.get('/api/me/changes', (req, res) => {
    const id = req.studentId
    if (req.query.since !== store.revision(id)) return res.json({ revision: store.revision(id) })
    const finish = () => res.headersSent || res.json({ revision: store.revision(id) })
    const timer = setTimeout(finish, 20000)
    store.signals.once(id, finish)
    store.signals.once('all', finish)
    res.on('close', () => {
      clearTimeout(timer)
      store.signals.off(id, finish)
      store.signals.off('all', finish)
    })
  })
  app.get('/api/me', async (req, res) => {
    if (req.passSecret) cookie(req, res, PASS_COOKIE, req.passSecret, 400)
    res.json({
      ...store.profile(req.studentId),
      qr: await qr.toDataURL('ISC-' + req.studentId, {
        width: 640,
        margin: 2,
        color: { dark: '#1c1b18', light: '#ffffff' },
      }),
    })
  })
  app.post('/api/me/forget', (req, res) => {
    res.clearCookie(PASS_COOKIE, { path: '/' })
    res.json({ ok: true })
  })

  const digest = (value) => createHash('sha256').update(value).digest()
  app.post('/api/login', (req, res) => {
    const key = req.body?.key
    if (loginFailures.blocked(address(req))) throw fail(429, 'Trop d’essais. Réessayez dans quelques minutes.')
    const role =
      typeof key === 'string' &&
      ['admin', 'staff'].find((r) => timingSafeEqual(digest(key), digest(config.keys[r])))
    if (!role || (req.body.role && req.body.role !== role)) {
      loginFailures.hit(address(req))
      throw fail(401, 'Ce code n’est pas le bon.')
    }
    cookie(req, res, TEAM_COOKIE, sessions.create(role), SESSION_DAYS[role])
    res.json({ role })
  })

  app.use('/api/team', (req, res, next) => {
    const value = cookies(req)[TEAM_COOKIE]
    const role = sessions.role(value)
    if (!role) throw fail(401, 'Connectez-vous pour continuer.')
    if (sessions.renew(value, role)) cookie(req, res, TEAM_COOKIE, value, SESSION_DAYS[role])
    req.role = role
    next()
  })
  app.get('/api/team/session', (req, res) => {
    const c = store.campaign()
    res.json({ role: req.role, demo: config.demo, address: address(req), rules: { dailyLimit: c.daily_limit, minAmount: c.min_amount, askAmount: !!c.ask_amount, rewardWait: !!c.reward_wait, closed: !!c.closed } })
  })
  app.post('/api/team/logout', (req, res) => {
    sessions.remove(cookies(req)[TEAM_COOKIE])
    res.clearCookie(TEAM_COOKIE, { path: '/' })
    res.json({ ok: true })
  })
  app.get('/api/team/search', (req, res) => res.json(store.search(req.query.q)))
  app.post('/api/team/pass-link', async (req, res) => {
    const url = new URL('/#retrouver', siteOrigin(req.body?.origin)).href
    res.json({ url, qr: await qr.toDataURL(url, { width: 480, margin: 2, color: { dark: '#1c1b18', light: '#ffffff' } }) })
  })
  app.get('/api/team/student/:id', (req, res) => res.json(store.profile(req.params.id)))
  app.post('/api/team/student/:id/scan', (req, res) => res.json(store.scan(req.params.id)))
  app.post('/api/team/student/:id/visit', (req, res) => res.json(store.recordVisit(req.params.id, req.body ?? {})))
  app.post('/api/team/student/:id/redeem', (req, res) => res.json(store.redeem(req.params.id, req.body ?? {})))
  app.post('/api/team/student/:id/recovery', async (req, res) => {
    const site = siteOrigin(req.body?.origin)
    const issued = store.issueRecovery(req.params.id)
    const url = new URL('/?code=' + issued.code, site).href
    res.json({ ...issued, qr: await qr.toDataURL(url, { width: 480, margin: 2, color: { dark: '#1c1b18', light: '#ffffff' } }) })
  })

  app.use('/api/team/admin', (req, res, next) => {
    if (req.role !== 'admin') throw fail(403, 'Réservé au gérant.')
    next()
  })
  const campaignId = (req) => (req.query.campagne ? Number(req.query.campagne) : undefined)
  app.get('/api/team/admin', (req, res) => res.json({ ...admin.dashboard(campaignId(req)), volatile: config.volatile }))
  app.get('/api/team/admin/activity', (req, res) => res.json(admin.activity()))
  app.get('/api/team/admin/settings', (req, res) => res.json(admin.settings()))
  app.post('/api/team/admin/settings', (req, res) => res.json(admin.saveSettings(req.body)))
  app.post('/api/team/admin/close', (req, res) => {
    admin.close()
    res.json({ ok: true })
  })
  app.post('/api/team/admin/campaign', (req, res) => {
    admin.startCampaign(req.body ?? {})
    res.json({ ok: true })
  })
  app.get('/api/team/admin/customer/:id', (req, res) => res.json(admin.customer(req.params.id)))
  app.post('/api/team/admin/customer/:id', (req, res) => {
    admin.saveNote(req.params.id, req.body?.note)
    res.json({ ok: true })
  })
  app.post('/api/team/admin/customer/:id/erase', (req, res) => {
    admin.erase(req.params.id)
    res.json({ ok: true })
  })
  const download = (res, name, rows) =>
    res.set('Content-Disposition', 'attachment; filename="' + name + '"').type('text/csv; charset=utf-8').send(csv(rows))
  app.get('/api/team/admin/export/etudiants.csv', (req, res) =>
    download(res, 'holiday-pass-etudiants.csv', admin.exportStudents(campaignId(req))),
  )
  app.get('/api/team/admin/export/paiements.csv', (req, res) =>
    download(res, 'holiday-pass-paiements.csv', admin.exportPayments(campaignId(req))),
  )
  app.get('/api/team/admin/backup', (req, res, next) => {
    const file = path.join(tmpdir(), 'holiday-pass-' + token() + '.sqlite')
    db.prepare('VACUUM INTO ?').run(file)
    res.download(file, 'holiday-pass-' + dayOf(new Date(), config.timeZone) + '.sqlite', (error) => {
      rm(file, { force: true }, () => {})
      if (error && !res.headersSent) next(error)
    })
  })
  app.post('/api/team/admin/signup-sign', async (req, res) => {
    const url = new URL('/?origine=isc', siteOrigin(req.body?.origin)).href
    res.json({ url, qr: await qr.toDataURL(url, { width: 720, margin: 2, color: { dark: '#1c1b18', light: '#ffffff' } }) })
  })
}
