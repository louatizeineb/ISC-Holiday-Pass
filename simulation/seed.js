// Sample students and visits for `npm run demo`, so the dashboard has
// something to show. Never loaded by the real server.
const { DatabaseSync } = require('node:sqlite')
const path = require('node:path')
const { randomBytes } = require('node:crypto')

const NAMES = ['Amine', 'Sarah', 'Mehdi', 'Lina', 'Omar', 'Nour', 'Khalil', 'Rania', 'Ines', 'Youssef', 'Meriem', 'Aziz', 'Salma', 'Hamza', 'Yasmine', 'Skander', 'Farah', 'Malek', 'Emna', 'Rayen', 'Syrine', 'Wassim', 'Dorra', 'Ghaith', 'Mariem', 'Iheb', 'Nesrine', 'Bilel', 'Chaima', 'Fedi', 'Oumaima', 'Anis', 'Rim', 'Zied', 'Hiba', 'Nader', 'Asma', 'Selim', 'Maha', 'Tarek', 'Eya', 'Karim', 'Sana', 'Adam', 'Leila', 'Moez']

module.exports = function seed(dir) {
  const db = new DatabaseSync(path.join(dir, 'pass.sqlite'))
  if (db.prepare('SELECT count(*) n FROM students').get().n) return db.close()
  let state = 20261209
  const random = () => (state = (state * 1664525 + 1013904223) >>> 0) / 2 ** 32
  const pick = (list) => list[Math.floor(random() * list.length)]
  const menu = db.prepare('SELECT id,name,price FROM menu_items ORDER BY position').all()
  const stamp = (date) => date.toISOString().slice(0, 19).replace('T', ' ')
  const cafeDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Tunis' })
  const now = Date.now()
  const hex = (bytes) => randomBytes(bytes).toString('hex')
  const opening = (ago, share) => {
    const date = new Date(now - ago * 86400000)
    date.setHours(8, 0, 0, 0)
    return new Date(date.getTime() + share * 10.5 * 3600000)
  }
  db.exec('BEGIN')
  db.prepare('UPDATE campaigns SET started=? WHERE id=1').run(stamp(new Date(now - 14 * 86400000)))
  NAMES.forEach((name, i) => {
    const id = hex(8).toUpperCase()
    const firstDay = 13 - (i % 13)
    const joined = new Date(now - firstDay * 86400000 - random() * 6 * 3600000)
    const phone = i % 3 ? '2' + String(1000000 + Math.floor(random() * 8999999)) : ''
    db.prepare('INSERT INTO students(id,secret,name,phone,phone_key,source,consent,created) VALUES(?,?,?,?,?,?,?,?)').run(id, hex(24), name, phone, phone || null, i % 5 === 4 ? null : 'isc', stamp(joined), stamp(joined))
    db.prepare('INSERT INTO customer_info(student,referral) VALUES(?,?)').run(id, hex(12))
    const visits = [0, 0, 1, 1, 2, 3, 3, 4, 5, 6][Math.floor(random() * 10)]
    const days = new Set()
    while (days.size < Math.min(visits, firstDay + 1)) days.add(Math.floor(random() * (firstDay + 1)))
    ;[...days]
      .sort((a, b) => b - a)
      .forEach((ago, n) => {
        const at = ago ? opening(ago, random()) : new Date(now - 60000 * (5 + random() * 50))
        const lines = [pick(menu), ...(random() > 0.5 ? [pick(menu)] : [])].map((item) => ({ ...item, qty: 1 }))
        const receipt = hex(16)
        db.prepare('INSERT INTO visits(receipt,student,amount,at,campaign,day,counted) VALUES(?,?,?,?,1,?,1)').run(receipt, id, lines.reduce((sum, line) => sum + line.price, 0), stamp(at), cafeDay.format(at))
        db.prepare('INSERT INTO order_lines(receipt,items) VALUES(?,?)').run(receipt, JSON.stringify(lines))
        if (n === 2 && random() > 0.35)
          db.prepare("INSERT INTO redemptions(student,campaign,round,tier_visits,reward,at) VALUES(?,1,0,3,'Un café offert',?)").run(id, stamp(at))
      })
  })
  db.exec('COMMIT')
  db.close()
}
