const { randomBytes, randomInt } = require('node:crypto')
const { EventEmitter } = require('node:events')
const { tx, dayOf, phoneKey } = require('./db')
const { progress } = require('./rewards')
const { fail, token, sha } = require('./http')

const RECOVERY_MINUTES = 10

module.exports = function createStore(db, { timeZone }) {
  const signals = new EventEmitter()
  signals.setMaxListeners(0)
  const boot = randomBytes(8).toString('hex')
  const versions = new Map()
  let shared = 0

  const revision = (id) => [boot, shared, versions.get(id) || 0].join(':')
  function notifyStudent(id) {
    versions.set(id, (versions.get(id) || 0) + 1)
    signals.emit(id)
  }
  // Settings, a closed campaign or a new one change every open pass.
  function notifyAll() {
    shared++
    signals.emit('all')
  }

  const today = () => dayOf(new Date(), timeZone)
  const campaign = () => db.prepare('SELECT * FROM campaigns ORDER BY id DESC LIMIT 1').get()
  const campaignById = (id) => {
    const row = db.prepare('SELECT * FROM campaigns WHERE id=?').get(id)
    if (!row) throw fail(404, 'Campagne introuvable.')
    return row
  }
  const tiersOf = (id) =>
    db.prepare('SELECT visits,reward FROM tiers WHERE campaign=? ORDER BY visits').all(id)
  const cafe = (id) => {
    const row = db.prepare('SELECT name,address,map_url FROM cafes WHERE id=?').get(id)
    return { name: row.name, address: row.address, mapUrl: row.map_url }
  }
  const menuOf = (cafeId) =>
    db.prepare('SELECT id,name,price,category FROM menu_items WHERE cafe=? ORDER BY position,id').all(cafeId)
  const meta = (key) => db.prepare('SELECT value FROM meta WHERE key=?').get(key)?.value ?? ''
  const setMeta = (key, value) =>
    db.prepare('INSERT INTO meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, value)

  function publicInfo() {
    const c = campaign()
    return {
      campaign: { name: c.name, closed: !!c.closed, dailyLimit: c.daily_limit },
      origin: { name: cafe(c.origin_cafe).name },
      cafe: cafe(c.cafe),
      tiers: tiersOf(c.id),
      contact: meta('contact'),
    }
  }

  const redeemedKeys = (student, campaignId) =>
    new Set(
      db
        .prepare('SELECT round,tier_visits FROM redemptions WHERE student=? AND campaign=?')
        .all(student, campaignId)
        .map((row) => row.round + ':' + row.tier_visits),
    )

  function profile(id) {
    const student = db
      .prepare(
        `SELECT s.id,s.name,c.scanned,c.referral,
           (SELECT count(*) FROM customer_info i JOIN students f ON f.id=i.student WHERE i.inviter=s.id AND f.deleted IS NULL) invited
         FROM students s JOIN customer_info c ON c.student=s.id WHERE s.id=? AND s.deleted IS NULL`,
      )
      .get(id)
    if (!student) throw fail(404, 'Pass introuvable.')
    const c = campaign()
    const history = db
      .prepare(
        `SELECT v.at,v.amount,v.day,v.counted,coalesce(l.items,'[]') items
         FROM visits v LEFT JOIN order_lines l ON l.receipt=v.receipt
         WHERE v.student=? AND v.campaign=? ORDER BY v.at DESC, v.rowid DESC`,
      )
      .all(id, c.id)
      .map((row) => ({ ...row, counted: !!row.counted, items: JSON.parse(row.items) }))
    const visits = history.filter((visit) => visit.counted).length
    const countedToday = history.filter((visit) => visit.counted && visit.day === today()).length
    const handed = redeemedKeys(id, c.id)
    return {
      ...student,
      revision: revision(id),
      campaign: { id: c.id, name: c.name, closed: !!c.closed, minAmount: c.min_amount, askAmount: !!c.ask_amount, rewardWait: !!c.reward_wait },
      cafe: cafe(c.cafe),
      menu: menuOf(c.cafe),
      visits,
      total: history.reduce((sum, visit) => sum + visit.amount, 0),
      today: { limit: c.daily_limit, reached: countedToday >= c.daily_limit },
      history,
      redeemed: handed.size,
      ...progress(tiersOf(c.id), visits, handed, c.reward_wait ? visits - countedToday : visits),
    }
  }

  function join({ name, phone = '', consent, invite, source }) {
    const c = campaign()
    if (c.closed) throw fail(409, 'Les inscriptions sont closes pour le moment.')
    if (typeof name !== 'string' || !name.trim() || name.trim().length > 40)
      throw fail(400, 'Indiquez votre prénom.')
    if (typeof phone !== 'string' || phone.length > 30) throw fail(400, 'Vérifiez votre numéro.')
    const key = phoneKey(phone)
    if (phone.trim() && (key.length < 8 || key.length > 15))
      throw fail(400, 'Ce numéro semble incomplet.')
    if (consent !== true) throw fail(400, 'Cochez la case pour créer votre pass.')
    if (key && db.prepare('SELECT 1 FROM students WHERE phone_key=?').get(key))
      throw fail(409, 'Ce numéro a déjà un pass.', 'phone_exists')
    const id = randomBytes(8).toString('hex').toUpperCase()
    const secret = token()
    const inviter =
      typeof invite === 'string'
        ? db.prepare('SELECT student FROM customer_info WHERE referral=?').get(invite)?.student
        : null
    tx(db, () => {
      db.prepare(
        'INSERT INTO students(id,secret,name,phone,phone_key,source,consent) VALUES(?,?,?,?,?,?,CURRENT_TIMESTAMP)',
      ).run(id, secret, name.trim(), phone.trim(), key || null, source === 'isc' ? 'isc' : null)
      db.prepare('INSERT INTO customer_info(student,referral,inviter) VALUES(?,?,?)').run(
        id,
        randomBytes(12).toString('hex'),
        inviter || null,
      )
    })
    if (inviter) notifyStudent(inviter)
    return secret
  }

  const studentBySecret = (secret) =>
    secret
      ? db.prepare('SELECT id FROM students WHERE secret=? AND deleted IS NULL').get(secret)?.id
      : undefined

  function scan(id) {
    profile(id)
    db.prepare('UPDATE customer_info SET scanned=? WHERE student=?').run(new Date().toISOString(), id)
    notifyStudent(id)
    return profile(id)
  }

  // When the café does not type the bill, a visit is recorded with no amount.
  function recordVisit(id, { receipt, amount, items = {} }) {
    const before = profile(id)
    const asks = before.campaign.askAmount
    if (!asks) amount ??= 0
    if (
      typeof receipt !== 'string' ||
      !/^[a-f0-9-]{32,36}$/i.test(receipt) ||
      !Number.isSafeInteger(amount) ||
      amount < (asks ? 1 : 0) ||
      amount > 100000000
    )
      throw fail(400, 'Montant ou référence invalide.')
    if (
      !items ||
      typeof items !== 'object' ||
      Array.isArray(items) ||
      Object.entries(items).some(
        ([itemId, n]) =>
          !before.menu.some((item) => String(item.id) === itemId) ||
          !Number.isInteger(n) ||
          n < 1 ||
          n > 99,
      )
    )
      throw fail(400, 'Articles invalides.')
    const saved = JSON.stringify(
      before.menu
        .filter((item) => items[item.id])
        .map(({ id: itemId, name, price }) => ({ id: itemId, name, price, qty: items[itemId] })),
    )
    const old = db
      .prepare(
        `SELECT v.student,v.amount,v.counted,coalesce(l.items,'[]') items
         FROM visits v LEFT JOIN order_lines l ON v.receipt=l.receipt WHERE v.receipt=?`,
      )
      .get(receipt)
    if (old) {
      if (old.student !== id || old.amount !== amount || old.items !== saved)
        throw fail(409, 'Cette référence est déjà utilisée.')
      return { ...before, recorded: { counted: !!old.counted, amount } }
    }
    if (before.campaign.closed) throw fail(409, 'La campagne est terminée : plus de visites à enregistrer.')
    if (asks && amount < before.campaign.minAmount)
      throw fail(400, 'Montant minimum : ' + before.campaign.minAmount / 1000 + ' DT.')
    const counted = !before.today.reached
    tx(db, () => {
      db.prepare('INSERT INTO visits(receipt,student,amount,campaign,day,counted) VALUES(?,?,?,?,?,?)').run(
        receipt,
        id,
        amount,
        before.campaign.id,
        today(),
        counted ? 1 : 0,
      )
      db.prepare('INSERT INTO order_lines(receipt,items) VALUES(?,?)').run(receipt, saved)
    })
    notifyStudent(id)
    return { ...profile(id), recorded: { counted, amount } }
  }

  function redeem(id, { round, visits }) {
    const p = profile(id)
    const reward = p.available.find((entry) => entry.round === round && entry.visits === visits)
    if (!reward) throw fail(409, 'Cette récompense n’est pas disponible.')
    db.prepare('INSERT INTO redemptions(student,campaign,round,tier_visits,reward) VALUES(?,?,?,?,?)').run(
      id,
      p.campaign.id,
      round,
      visits,
      reward.reward,
    )
    notifyStudent(id)
    return profile(id)
  }

  const maskPhone = (phone) => {
    const digits = String(phone || '').replace(/\D/g, '')
    return digits ? '•• ••• ' + digits.slice(-3) : ''
  }

  function search(query) {
    const q = String(query || '').trim()
    if (q.length < 2) return []
    const digits = phoneKey(q)
    const id = q.toUpperCase().replace(/^ISC-/, '')
    return db
      .prepare(
        `SELECT id,name,phone,created FROM students
         WHERE deleted IS NULL AND (name LIKE ? ESCAPE '\\' OR id=? OR (?<>'' AND phone_key LIKE ?))
         ORDER BY created DESC LIMIT 9`,
      )
      .all('%' + q.replace(/[\\%_]/g, '\\$&') + '%', id, digits.length >= 4 ? digits : '', '%' + digits + '%')
      .map((row) => ({ id: row.id, name: row.name, phone: maskPhone(row.phone), created: row.created }))
  }

  function issueRecovery(id) {
    profile(id)
    const code = String(randomInt(0, 1000000)).padStart(6, '0')
    const until = Date.now() + RECOVERY_MINUTES * 60000
    tx(db, () => {
      db.prepare('DELETE FROM recovery_codes WHERE student=? OR until<?').run(id, Date.now())
      db.prepare('INSERT INTO recovery_codes(code,student,until) VALUES(?,?,?)').run(sha(code), id, until)
    })
    return { code, until, minutes: RECOVERY_MINUTES }
  }

  // Single use: the code is deleted whether or not it was still valid.
  function recover(code) {
    if (typeof code !== 'string' || !/^\d{6}$/.test(code)) return undefined
    const row = db.prepare('DELETE FROM recovery_codes WHERE code=? RETURNING student,until').get(sha(code))
    if (!row || row.until < Date.now()) return undefined
    notifyStudent(row.student)
    return db.prepare('SELECT secret FROM students WHERE id=? AND deleted IS NULL').get(row.student)?.secret
  }

  return {
    db,
    signals,
    revision,
    notifyStudent,
    notifyAll,
    today,
    campaign,
    campaignById,
    tiersOf,
    cafe,
    menuOf,
    meta,
    setMeta,
    publicInfo,
    redeemedKeys,
    profile,
    join,
    studentBySecret,
    scan,
    recordVisit,
    redeem,
    search,
    issueRecovery,
    recover,
  }
}
