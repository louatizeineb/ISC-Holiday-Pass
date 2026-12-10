const { tx } = require('./db')
const { progress } = require('./rewards')
const { fail, token } = require('./http')

const text = (value, max, label, { required = true } = {}) => {
  if (typeof value !== 'string' || value.trim().length > max || (required && !value.trim()))
    throw fail(400, label + (required ? ' : entre 1 et ' : ' : au plus ') + max + ' caractères.')
  return value.trim()
}
const integer = (value, min, max, label) => {
  if (!Number.isSafeInteger(value) || value < min || value > max)
    throw fail(400, label + ' : un nombre entre ' + min + ' et ' + max + '.')
  return value
}
const flag = (value, current, label) => {
  if (value === undefined) return !!current
  if (typeof value !== 'boolean') throw fail(400, label + ' : oui ou non.')
  return value
}

module.exports = function createAdmin(store) {
  const { db } = store

  function settings() {
    const c = store.campaign()
    return {
      configured: store.meta('configured') === '1',
      contact: store.meta('contact'),
      campaign: { name: c.name, dailyLimit: c.daily_limit, minAmount: c.min_amount, askAmount: !!c.ask_amount, rewardWait: !!c.reward_wait, closed: !!c.closed },
      origin: { name: store.cafe(c.origin_cafe).name },
      cafe: store.cafe(c.cafe),
      tiers: store.tiersOf(c.id),
      menu: store.menuOf(c.cafe),
    }
  }

  function saveSettings(body) {
    if (!body || typeof body !== 'object') throw fail(400, 'Réglages invalides.')
    const c = store.campaign()
    const name = text(body.campaign?.name, 40, 'Nom de la campagne')
    const dailyLimit = integer(body.campaign?.dailyLimit, 1, 10, 'Visites comptées par jour')
    const minAmount = integer(body.campaign?.minAmount, 1, 1000000, 'Montant minimum')
    const askAmount = flag(body.campaign?.askAmount, c.ask_amount, 'Saisie de l’addition')
    const rewardWait = flag(body.campaign?.rewardWait, c.reward_wait, 'Remise le lendemain')
    const origin = text(body.origin?.name, 40, 'Nom du café de départ')
    const cafeName = text(body.cafe?.name, 40, 'Nom du café d’arrivée')
    const address = text(body.cafe?.address, 120, 'Adresse', { required: false })
    const mapUrl = text(body.cafe?.mapUrl, 300, 'Lien de la carte', { required: false })
    if (mapUrl && !(URL.canParse(mapUrl) && /^https?:$/.test(new URL(mapUrl).protocol)))
      throw fail(400, 'Lien de la carte : une adresse qui commence par https://')
    const contact = text(body.contact, 80, 'Contact', { required: false })
    if (!Array.isArray(body.tiers) || !body.tiers.length || body.tiers.length > 8)
      throw fail(400, 'Paliers : entre 1 et 8 récompenses.')
    const tiers = body.tiers.map((tier) => ({
      visits: integer(tier?.visits, 1, 60, 'Nombre de visites d’un palier'),
      reward: text(tier?.reward, 60, 'Nom de la récompense'),
    }))
    if (new Set(tiers.map((tier) => tier.visits)).size !== tiers.length)
      throw fail(400, 'Paliers : deux récompenses ne peuvent pas demander le même nombre de visites.')
    if (!Array.isArray(body.menu) || body.menu.length > 60) throw fail(400, 'Carte : au plus 60 articles.')
    const menu = body.menu.map((item) => ({
      name: text(item?.name, 40, 'Nom d’un article'),
      price: integer(item?.price, 1, 1000000, 'Prix d’un article'),
      category: text(item?.category ?? '', 30, 'Catégorie', { required: false }),
    }))
    const current = store.tiersOf(c.id).map((tier) => tier.visits)
    const sameSteps = current.length === tiers.length && tiers.every((tier) => current.includes(tier.visits))
    // Handed-over rewards are remembered by step, so moving a step would
    // offer them a second time.
    if (!sameSteps && db.prepare('SELECT 1 FROM redemptions WHERE campaign=?').get(c.id))
      throw fail(
        409,
        'Des récompenses ont déjà été remises : le nombre de visites des paliers ne change plus pendant cette campagne. Vous pouvez renommer les récompenses, ou terminer la campagne et en ouvrir une nouvelle.',
      )
    tx(db, () => {
      db.prepare('UPDATE campaigns SET name=?,daily_limit=?,min_amount=?,ask_amount=?,reward_wait=? WHERE id=?').run(name, dailyLimit, minAmount, askAmount ? 1 : 0, rewardWait ? 1 : 0, c.id)
      db.prepare('UPDATE cafes SET name=? WHERE id=?').run(origin, c.origin_cafe)
      db.prepare('UPDATE cafes SET name=?,address=?,map_url=? WHERE id=?').run(cafeName, address, mapUrl, c.cafe)
      db.prepare('DELETE FROM tiers WHERE campaign=?').run(c.id)
      const tier = db.prepare('INSERT INTO tiers(campaign,visits,reward) VALUES(?,?,?)')
      for (const t of tiers) tier.run(c.id, t.visits, t.reward)
      db.prepare('DELETE FROM menu_items WHERE cafe=?').run(c.cafe)
      const item = db.prepare('INSERT INTO menu_items(cafe,name,price,category,position) VALUES(?,?,?,?,?)')
      menu.forEach((m, position) => item.run(c.cafe, m.name, m.price, m.category, position))
      store.setMeta('contact', contact)
      store.setMeta('configured', '1')
    })
    store.notifyAll()
    return settings()
  }

  function dashboard(campaignId) {
    const c = campaignId ? store.campaignById(campaignId) : store.campaign()
    const tiers = store.tiersOf(c.id)
    const redeemed = new Map()
    const given = new Map(tiers.map((tier) => [tier.visits, 0]))
    for (const row of db.prepare('SELECT student,round,tier_visits FROM redemptions WHERE campaign=?').all(c.id)) {
      if (!redeemed.has(row.student)) redeemed.set(row.student, new Set())
      redeemed.get(row.student).add(row.round + ':' + row.tier_visits)
      if (given.has(row.tier_visits)) given.set(row.tier_visits, given.get(row.tier_visits) + 1)
    }
    const waiting = new Map(tiers.map((tier) => [tier.visits, 0]))
    const students = db
      .prepare(
        `SELECT s.id,s.name,s.phone,s.source,s.created,
           coalesce(sum(v.counted),0) visits,count(v.receipt) payments,coalesce(sum(v.amount),0) total,max(v.at) latest
         FROM students s LEFT JOIN visits v ON v.student=s.id AND v.campaign=?
         WHERE s.deleted IS NULL GROUP BY s.id ORDER BY latest IS NULL, latest DESC, s.created DESC, s.rowid DESC`,
      )
      .all(c.id)
      .map((student) => {
        const p = progress(tiers, student.visits, redeemed.get(student.id))
        for (const reward of p.available) waiting.set(reward.visits, waiting.get(reward.visits) + 1)
        return {
          ...student,
          isNew: student.created >= c.started,
          ready: p.available.map((reward) => reward.reward),
          next: p.next?.remaining ?? null,
        }
      })
    return {
      configured: store.meta('configured') === '1',
      campaign: { id: c.id, name: c.name, started: c.started, closed: c.closed, current: c.id === store.campaign().id, askAmount: !!c.ask_amount },
      campaigns: db.prepare('SELECT id,name,started,closed FROM campaigns ORDER BY id DESC').all(),
      cafe: store.cafe(c.cafe),
      origin: store.cafe(c.origin_cafe),
      tiers: tiers.map((tier) => ({ ...tier, given: given.get(tier.visits), waiting: waiting.get(tier.visits) })),
      students,
      ledger: db
        .prepare(
          `SELECT s.name,s.deleted IS NOT NULL gone,v.student,v.amount,v.at,v.day,v.counted FROM visits v JOIN students s ON s.id=v.student
           WHERE v.campaign=? ORDER BY v.at DESC, v.rowid DESC`,
        )
        .all(c.id),
    }
  }

  function close() {
    const c = store.campaign()
    if (c.closed) throw fail(409, 'Cette campagne est déjà terminée.')
    db.prepare('UPDATE campaigns SET closed=CURRENT_TIMESTAMP WHERE id=?').run(c.id)
    store.notifyAll()
  }

  // A new campaign starts every card at zero and keeps cafés, tiers and
  // rules from the one before.
  function startCampaign({ name }) {
    const previous = store.campaign()
    if (!previous.closed) throw fail(409, 'Terminez la campagne en cours avant d’en ouvrir une autre.')
    const title = text(name, 40, 'Nom de la campagne')
    tx(db, () => {
      const { lastInsertRowid: id } = db
        .prepare('INSERT INTO campaigns(name,origin_cafe,cafe,daily_limit,min_amount,ask_amount,reward_wait) VALUES(?,?,?,?,?,?,?)')
        .run(title, previous.origin_cafe, previous.cafe, previous.daily_limit, previous.min_amount, previous.ask_amount, previous.reward_wait)
      db.prepare('INSERT INTO tiers(campaign,visits,reward) SELECT ?,visits,reward FROM tiers WHERE campaign=?').run(id, previous.id)
    })
    store.notifyAll()
  }

  function customer(id) {
    const p = store.profile(id)
    const row = db.prepare('SELECT s.phone,s.created,s.source,c.note FROM students s JOIN customer_info c ON c.student=s.id WHERE s.id=?').get(id)
    return { ...p, ...row }
  }

  function saveNote(id, note) {
    if (typeof note !== 'string' || note.length > 400) throw fail(400, 'Note limitée à 400 caractères.')
    if (!db.prepare('UPDATE customer_info SET note=? WHERE student=?').run(note.trim(), id).changes)
      throw fail(404, 'Pass introuvable.')
  }

  // Erasure on request: the person disappears, the café keeps its totals.
  function erase(id) {
    store.profile(id)
    tx(db, () => {
      db.prepare(
        `UPDATE students SET name='Pass supprimé',phone='',phone_key=NULL,secret=?,deleted=CURRENT_TIMESTAMP WHERE id=?`,
      ).run(token(), id)
      db.prepare(`UPDATE customer_info SET note='',inviter=NULL,scanned=NULL WHERE student=?`).run(id)
      db.prepare('DELETE FROM recovery_codes WHERE student=?').run(id)
    })
    store.notifyStudent(id)
  }

  const stamp = (value) => (value ? value.replace('T', ' ').slice(0, 16) : '')
  const dt = (millimes) => (millimes / 1000).toFixed(3).replace('.', ',')

  function exportStudents(campaignId) {
    const d = dashboard(campaignId)
    return [
      ['Pass', 'Prénom', 'Téléphone', 'Inscrit le (UTC)', 'Origine', 'Visites comptées', 'Paiements', 'Total (DT)', 'Dernier passage (UTC)', 'Récompenses à remettre'],
      ...d.students.map((s) => [
        'ISC-' + s.id,
        s.name,
        s.phone,
        stamp(s.created),
        s.source === 'isc' ? 'Affiche ISC' : '',
        s.visits,
        s.payments,
        dt(s.total),
        stamp(s.latest),
        s.ready.join(', '),
      ]),
    ]
  }

  function exportPayments(campaignId) {
    const d = dashboard(campaignId)
    return [
      ['Date (UTC)', 'Jour au café', 'Pass', 'Prénom', 'Montant (DT)', 'Visite comptée'],
      ...d.ledger.map((v) => [stamp(v.at), v.day, 'ISC-' + v.student, v.name, dt(v.amount), v.counted ? 'oui' : 'non']),
    ]
  }

  const activity = () =>
    db
      .prepare(
        `SELECT s.id,s.name,c.scanned FROM customer_info c JOIN students s ON s.id=c.student
         WHERE c.scanned IS NOT NULL AND s.deleted IS NULL ORDER BY c.scanned DESC LIMIT 6`,
      )
      .all()

  return { settings, saveSettings, dashboard, close, startCampaign, customer, saveNote, erase, exportStudents, exportPayments, activity }
}
