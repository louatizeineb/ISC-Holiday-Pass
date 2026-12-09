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
if (
  !db
    .prepare('PRAGMA table_info(students)')
    .all()
    .some((column) => column.name === 'source')
) {
  db.exec('ALTER TABLE students ADD COLUMN source TEXT')
}
const menu = [
  { id: 'espresso', name: 'Espresso', price: 3000, category: 'Cafés' },
  { id: 'cappuccino', name: 'Cappuccino', price: 5500, category: 'Cafés' },
  { id: 'latte', name: 'Latte glacé', price: 6500, category: 'Cafés' },
  { id: 'citron', name: 'Citronnade', price: 5000, category: 'Boissons' },
  { id: 'croissant', name: 'Croissant', price: 3500, category: 'Pâtisseries' },
  {
    id: 'cookie',
    name: 'Cookie chocolat',
    price: 4000,
    category: 'Pâtisseries',
  },
]
db.exec(`CREATE TABLE IF NOT EXISTS customer_info(student TEXT PRIMARY KEY, referral TEXT UNIQUE NOT NULL, inviter TEXT, scanned TEXT, note TEXT DEFAULT '');
 CREATE INDEX IF NOT EXISTS customer_inviter ON customer_info(inviter);
 CREATE TABLE IF NOT EXISTS order_lines(receipt TEXT PRIMARY KEY, items TEXT NOT NULL);
 INSERT OR IGNORE INTO customer_info(student,referral) SELECT id,lower(hex(randomblob(12))) FROM students;`)
const signals = new (require('node:events').EventEmitter)()
signals.setMaxListeners(0)
const versions = new Map(),
  boot = randomBytes(8).toString('hex')
const revision = (id) =>
  boot + ':' + (versions.get(id) || 0) + ':' + Number(closed())
function notifyStudent(id) {
  versions.set(id, (versions.get(id) || 0) + 1)
  signals.emit(id)
}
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
const target = Number(process.env.REWARD_VISITS || 3)
if (!Number.isSafeInteger(target) || target < 1)
  throw Error('REWARD_VISITS doit être un entier positif.')
const closed = () => !!db.prepare('SELECT closed FROM season').get().closed
const fail = (status, msg) => Object.assign(new Error(msg), { status })
const list = db.prepare(
  `SELECT s.id,s.name,s.source,s.phone,s.created,s.redeemed,count(v.receipt) visits,coalesce(sum(v.amount),0) total,max(v.at) latest FROM students s LEFT JOIN visits v ON s.id=v.student GROUP BY s.id ORDER BY s.created DESC`,
)
const profile = (id) => {
  const s = db
    .prepare(
      'SELECT s.id,s.name,s.redeemed,c.scanned,c.referral,(SELECT count(*) FROM customer_info WHERE inviter=s.id) invited FROM students s JOIN customer_info c ON c.student=s.id WHERE s.id=?',
    )
    .get(id)
  if (!s) throw fail(404, 'Passeport introuvable.')
  const history = db
    .prepare(
      "SELECT v.at,v.amount,coalesce(l.items,'[]') items FROM visits v LEFT JOIN order_lines l ON l.receipt=v.receipt WHERE v.student=? ORDER BY v.rowid DESC",
    )
    .all(id)
    .map((row) => ({ ...row, items: JSON.parse(row.items) }))
  return {
    ...s,
    menu,
    revision: revision(id),
    closed: closed(),
    history,
    target,
    remaining: Math.max(0, target - history.length),
    total: history.reduce((sum, v) => sum + v.amount, 0),
  }
}
app.use(express.json({ limit: '8kb' }))
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store')
  next()
})
const localDemo=process.env.ISC_LOCAL_DEMO === '1' && process.env.HOST === '127.0.0.1'
app.get('/api/season', (req, res) => res.json({ closed: closed(), target, demo: localDemo }))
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
  const inviter =
    typeof req.body.invite === 'string'
      ? db
          .prepare('SELECT student FROM customer_info WHERE referral=?')
          .get(req.body.invite)?.student
      : null
  db.exec('BEGIN')
  try {
    db.prepare(
      'INSERT INTO students(id,secret,name,phone,source) VALUES(?,?,?,?,?)',
    ).run(
      id,
      secret,
      name.trim(),
      phone.trim(),
      req.body.source === 'isc' ? 'isc' : null,
    )
    db.prepare(
      'INSERT INTO customer_info(student,referral,inviter) VALUES(?,?,?)',
    ).run(id, randomBytes(12).toString('hex'), inviter || null)
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
  if (inviter) notifyStudent(inviter)
  res.json({ secret })
})
if (localDemo) {
  app.get('/simulation', (req,res)=>res.sendFile('phone.html',{root:path.join(__dirname,'simulation')}))
  app.get('/simulation/phone.js',(req,res)=>res.sendFile('phone.js',{root:path.join(__dirname,'simulation')}))
  app.get('/simulation/pass/:id',(req,res)=>res.sendFile('index.html',{root:path.join(__dirname,'public')}))
}
app.use('/api/me', (req, res, next) => {
  if(localDemo && req.get('x-demo-id')){
    const session=sessions.get(req.get('x-session'))
    if(!session || session.until<Date.now())throw fail(401,'Rouvrez le simulateur pour continuer.')
    req.studentId=req.get('x-demo-id')
    return next()
  }
  const s = db
    .prepare('SELECT id FROM students WHERE secret=?')
    .get(req.get('x-pass') || '')
  if (!s) throw fail(401, 'Passeport introuvable sur cet appareil.')
  req.studentId = s.id
  next()
})
app.get('/api/me/changes', (req, res) => {
  const id = req.studentId
  if (req.query.since !== revision(id))
    return res.json({ revision: revision(id) })
  const finish = () => res.json({ revision: revision(id) })
  const timer = setTimeout(finish, 20000)
  signals.once(id, finish)
  signals.once('season', finish)
  res.on('close', () => {
    clearTimeout(timer)
    signals.off(id, finish)
    signals.off('season', finish)
  })
})
app.get('/api/me', async (req, res) => {
  const s = { id: req.studentId }
  res.json({
    ...profile(s.id),
    qr: await qr.toDataURL('ISC-' + s.id, { width: 320, margin: 4 }),
  })
})
const digest = (s) => createHash('sha256').update(s).digest()
app.post('/api/login', (req, res) => {
  const { key } = req.body
  const ip = req.ip,
    a = attempts.get(ip)
  if (a?.n >= 12 && a.until > Date.now())
    throw fail(429, 'Réessayez dans quelques minutes.')
  const role =
    typeof key === 'string' &&
    ['admin', 'staff'].find((r) =>
      timingSafeEqual(digest(key), digest(keys[r])),
    )
  if (!role || (req.body.role && req.body.role !== role)) {
    attempts.set(ip, {
      n: (a?.until > Date.now() ? a.n : 0) + 1,
      until: Date.now() + 300000,
    })
    throw fail(401, 'Code d’accès incorrect.')
  }
  const session = token()
  sessions.set(session, { role, until: Date.now() + 8 * 3600000 })
  res.json({ session, role })
})
app.use('/api/team', (req, res, next) => {
  const s = sessions.get(req.get('x-session'))
  if (!s || s.until < Date.now())
    throw fail(401, 'Connectez-vous pour continuer.')
  req.role = s.role
  next()
})
app.get('/api/team/session', (req, res) => res.json({ role: req.role }))
app.post('/api/team/logout', (req, res) => {
  sessions.delete(req.get('x-session'))
  res.json({ ok: true })
})
app.get('/api/team/student/:id', (req, res) => res.json(profile(req.params.id)))
app.post('/api/team/student/:id/scan', (req, res) => {
  const id = req.params.id
  if (
    !db
      .prepare('UPDATE customer_info SET scanned=? WHERE student=?')
      .run(new Date().toISOString(), id).changes
  )
    throw fail(404, 'Passeport introuvable.')
  notifyStudent(id)
  res.json(profile(id))
})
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
  const quantities = req.body.items ?? {}
  if (
    !quantities ||
    typeof quantities !== 'object' ||
    Array.isArray(quantities) ||
    Object.entries(quantities).some(
      ([id, n]) =>
        !menu.some((item) => item.id === id) ||
        !Number.isInteger(n) ||
        n < 1 ||
        n > 99,
    )
  )
    throw fail(400, 'Articles invalides.')
  const lines = menu
    .filter((item) => quantities[item.id])
    .map(({ id, name, price }) => ({ id, name, price, qty: quantities[id] }))
  const saved = JSON.stringify(lines)
  const old = db
    .prepare(
      "SELECT v.*,coalesce(l.items,'[]') items FROM visits v LEFT JOIN order_lines l ON v.receipt=l.receipt WHERE v.receipt=?",
    )
    .get(receipt)
  if (
    old &&
    (old.student !== id || old.amount !== amount || old.items !== saved)
  )
    throw fail(409, 'Cette référence est déjà utilisée.')
  if (!old) {
    profile(id)
    if (closed()) throw fail(409, 'La période des achats est terminée.')
    db.exec('BEGIN')
    try {
      db.prepare(
        'INSERT INTO visits(receipt,student,amount) VALUES(?,?,?)',
      ).run(receipt, id, amount)
      db.prepare('INSERT INTO order_lines(receipt,items) VALUES(?,?)').run(
        receipt,
        saved,
      )
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
    notifyStudent(id)
  }
  res.json(profile(id))
})
app.post('/api/team/student/:id/redeem', (req, res) => {
  const p = profile(req.params.id)
  if (p.remaining > 0 || p.redeemed)
    throw fail(409, 'Cet article offert est indisponible.')
  db.prepare('UPDATE students SET redeemed=CURRENT_TIMESTAMP WHERE id=?').run(
    p.id,
  )
  notifyStudent(p.id)
  res.json(profile(p.id))
})
app.use('/api/team/admin', (req, res, next) => {
  if (req.role !== 'admin') throw fail(403, 'Accès administrateur requis.')
  next()
})
app.get('/api/team/admin/activity', (req, res) =>
  res.json(
    db
      .prepare(
        'SELECT s.id,s.name,c.scanned FROM customer_info c JOIN students s ON s.id=c.student WHERE scanned IS NOT NULL ORDER BY scanned DESC LIMIT 5',
      )
      .all(),
  ),
)
app.get('/api/team/admin/customer/:id', (req, res) => {
  const p = profile(req.params.id)
  res.json({
    ...p,
    note: db.prepare('SELECT note FROM customer_info WHERE student=?').get(p.id)
      .note,
  })
})
app.post('/api/team/admin/customer/:id', (req, res) => {
  const { note } = req.body
  if (typeof note !== 'string' || note.length > 400)
    throw fail(400, 'Note limitée à 400 caractères.')
  if (
    !db
      .prepare('UPDATE customer_info SET note=? WHERE student=?')
      .run(note.trim(), req.params.id).changes
  )
    throw fail(404, 'Profil introuvable.')
  res.json({ ok: true })
})
app.post('/api/team/admin/signup-sign', async (req, res) => {
  const origin = req.body?.origin
  if (typeof origin !== 'string' || !URL.canParse(origin))
    throw fail(400, 'Adresse du site invalide.')
  const site = new URL(origin)
  if (!['http:', 'https:'].includes(site.protocol) || site.origin !== origin)
    throw fail(400, 'Adresse du site invalide.')
  const url = new URL('/?origine=isc', site).href
  res.json({ url, qr: await qr.toDataURL(url, { width: 640, margin: 4 }) })
})
app.get('/api/team/admin', (req, res) =>
  res.json({
    closed: closed(),
    target,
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
  signals.emit('season')
  res.json({ closed: true })
})
app.get('/vendor/jsqr.js', (req, res) => res.sendFile(require.resolve('jsqr'), {dotfiles:'allow'}))
app.use(express.static(path.join(__dirname, 'public')))
app.use((err, req, res, next) => {
  if (!err.status) console.error(err)
  res
    .status(err.status || 500)
    .json({ error: err.status ? err.message : 'Erreur du serveur.' })
})
const server = app.listen(
  Number(process.env.PORT || 3000),
  process.env.HOST,
  () =>
    console.log('ISC Holiday Pass listening on port ' + server.address().port),
)
