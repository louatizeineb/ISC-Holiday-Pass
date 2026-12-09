const express = require('express')
const { DatabaseSync } = require('node:sqlite')
const { randomBytes, timingSafeEqual, createHash } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const qr = require('qrcode')
const app = express()
const dir = process.env.DATA_DIR || path.join(__dirname, 'data')
fs.mkdirSync(dir, { recursive: true })
const db = new DatabaseSync(path.join(dir, 'pass.sqlite'))
db.exec(`PRAGMA journal_mode=WAL;
 CREATE TABLE IF NOT EXISTS students(id TEXT PRIMARY KEY, secret TEXT UNIQUE, name TEXT NOT NULL, phone TEXT, created TEXT DEFAULT CURRENT_TIMESTAMP, redeemed TEXT);
 CREATE TABLE IF NOT EXISTS visits(receipt TEXT PRIMARY KEY, student TEXT REFERENCES students(id), amount INTEGER NOT NULL, at TEXT DEFAULT CURRENT_TIMESTAMP);
 CREATE INDEX IF NOT EXISTS visits_student ON visits(student);
 CREATE TABLE IF NOT EXISTS season(id INTEGER PRIMARY KEY, closed INTEGER DEFAULT 0);
 INSERT OR IGNORE INTO season(id) VALUES(1);`)
const token = () => randomBytes(24).toString('hex')
const keys = {}
for (const role of ['staff', 'admin']) {
  keys[role] = process.env[role.toUpperCase() + '_KEY'] || token()
  if (!process.env[role.toUpperCase() + '_KEY'])
    console.log(role + ' local access key: ' + keys[role])
}
const sessions = new Map(),
  attempts = new Map()
setInterval(() => {
  for (const map of [sessions, attempts])
    for (const [k, v] of map) if (v.until < Date.now()) map.delete(k)
}, 60000).unref()
const closed = () => !!db.prepare('SELECT closed FROM season').get().closed
const fail = (status, msg) => Object.assign(new Error(msg), { status })
const list = db.prepare(
  `SELECT s.id,s.name,s.phone,s.created,s.redeemed,count(v.receipt) visits,coalesce(sum(v.amount),0) total,max(v.at) latest FROM students s LEFT JOIN visits v ON s.id=v.student GROUP BY s.id ORDER BY s.created DESC`,
)
const profile = (id) => {
  const s = db
    .prepare('SELECT id,name,redeemed FROM students WHERE id=?')
    .get(id)
  if (!s) throw fail(404, 'Passeport introuvable.')
  return {
    ...s,
    closed: closed(),
    history: db
      .prepare(
        'SELECT at,amount FROM visits WHERE student=? ORDER BY rowid DESC',
      )
      .all(id),
  }
}
app.use(express.json({ limit: '8kb' }))
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store')
  next()
})
app.get('/api/season', (req, res) => res.json({ closed: closed() }))
app.post('/api/join', (req, res) => {
  if (closed()) throw fail(409, 'Les inscriptions sont closes.')
  const { name, phone = '' } = req.body
  if (
    typeof name !== 'string' ||
    !name.trim() ||
    name.length > 60 ||
    typeof phone !== 'string' ||
    phone.length > 30
  )
    throw fail(400, 'Vérifiez vos coordonnées.')
  const id = randomBytes(8).toString('hex').toUpperCase(),
    secret = token()
  db.prepare('INSERT INTO students(id,secret,name,phone) VALUES(?,?,?,?)').run(
    id,
    secret,
    name.trim(),
    phone.trim(),
  )
  res.json({ secret })
})
app.get('/api/me', async (req, res) => {
  const s = db
    .prepare('SELECT id FROM students WHERE secret=?')
    .get(req.get('x-pass') || '')
  if (!s) throw fail(401, 'Passeport introuvable sur cet appareil.')
  res.json({
    ...profile(s.id),
    qr: await qr.toDataURL('ISC-' + s.id, { width: 320, margin: 4 }),
  })
})
const digest = (s) => createHash('sha256').update(s).digest()
app.post('/api/login', (req, res) => {
  const { role, key } = req.body
  const ip = req.ip,
    a = attempts.get(ip)
  if (a?.n >= 12 && a.until > Date.now())
    throw fail(429, 'Réessayez dans quelques minutes.')
  if (
    !['staff', 'admin'].includes(role) ||
    typeof key !== 'string' ||
    !timingSafeEqual(digest(key), digest(keys[role]))
  ) {
    attempts.set(ip, {
      n: (a?.until > Date.now() ? a.n : 0) + 1,
      until: Date.now() + 300000,
    })
    throw fail(401, 'Code d’accès incorrect.')
  }
  const session = token()
  sessions.set(session, { role, until: Date.now() + 8 * 3600000 })
  res.json({ session })
})
app.use('/api/team', (req, res, next) => {
  const s = sessions.get(req.get('x-session'))
  if (!s || s.until < Date.now())
    throw fail(401, 'Connectez-vous pour continuer.')
  req.role = s.role
  next()
})
app.post('/api/team/logout', (req, res) => {
  sessions.delete(req.get('x-session'))
  res.json({ ok: true })
})
app.get('/api/team/student/:id', (req, res) => res.json(profile(req.params.id)))
app.post('/api/team/student/:id/visit', (req, res) => {
  const { receipt, amount } = req.body,
    id = req.params.id
  if (
    typeof receipt !== 'string' ||
    !/^[a-f0-9-]{32,36}$/i.test(receipt) ||
    !Number.isSafeInteger(amount) ||
    amount < 1 ||
    amount > 100000000
  )
    throw fail(400, 'Montant ou référence invalide.')
  const old = db.prepare('SELECT * FROM visits WHERE receipt=?').get(receipt)
  if (old && (old.student !== id || old.amount !== amount))
    throw fail(409, 'Cette référence est déjà utilisée.')
  if (!old) {
    profile(id)
    if (closed()) throw fail(409, 'La période des achats est terminée.')
    db.prepare('INSERT INTO visits(receipt,student,amount) VALUES(?,?,?)').run(
      receipt,
      id,
      amount,
    )
  }
  res.json(profile(id))
})
app.post('/api/team/student/:id/redeem', (req, res) => {
  const p = profile(req.params.id)
  if (!p.closed || !p.history.length || p.redeemed)
    throw fail(409, 'Cette commande offerte est indisponible.')
  db.prepare('UPDATE students SET redeemed=CURRENT_TIMESTAMP WHERE id=?').run(
    p.id,
  )
  res.json(profile(p.id))
})
app.use('/api/team/admin', (req, res, next) => {
  if (req.role !== 'admin') throw fail(403, 'Accès administrateur requis.')
  next()
})
app.get('/api/team/admin', (req, res) =>
  res.json({
    closed: closed(),
    students: list.all(),
    ledger: db
      .prepare(
        'SELECT s.name,v.student,v.amount,v.at FROM visits v JOIN students s ON s.id=v.student ORDER BY v.rowid DESC',
      )
      .all(),
  }),
)
app.post('/api/team/admin/close', (req, res) => {
  db.exec('UPDATE season SET closed=1')
  res.json({ closed: true })
})
app.get('/vendor/jsqr.js', (req, res) => res.sendFile(require.resolve('jsqr')))
app.use(express.static(path.join(__dirname, 'public')))
app.use((err, req, res, next) => {
  if (!err.status) console.error(err)
  res
    .status(err.status || 500)
    .json({ error: err.status ? err.message : 'Erreur du serveur.' })
})
const server = app.listen(Number(process.env.PORT || 3000), () =>
  console.log('ISC Holiday Pass listening on port ' + server.address().port),
)
