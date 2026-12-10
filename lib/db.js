const { DatabaseSync } = require('node:sqlite')
const fs = require('node:fs')
const path = require('node:path')

function tx(db, fn) {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = fn()
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

const dayOf = (date, timeZone) =>
  new Intl.DateTimeFormat('en-CA', { timeZone }).format(date)

const phoneKey = (phone) => {
  let digits = String(phone ?? '').replace(/\D/g, '')
  if (digits.startsWith('00')) digits = digits.slice(2)
  if (digits.length === 11 && digits.startsWith('216')) digits = digits.slice(3)
  return digits
}

// The shape the first release shipped with. Fresh and existing databases
// both pass through it so there is a single upgrade path to test.
function firstRelease(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS students(id TEXT PRIMARY KEY, secret TEXT UNIQUE, name TEXT NOT NULL, phone TEXT, created TEXT DEFAULT CURRENT_TIMESTAMP, redeemed TEXT);
    CREATE TABLE IF NOT EXISTS visits(receipt TEXT PRIMARY KEY, student TEXT REFERENCES students(id), amount INTEGER NOT NULL, at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE INDEX IF NOT EXISTS visits_student ON visits(student);
    CREATE TABLE IF NOT EXISTS season(id INTEGER PRIMARY KEY, closed INTEGER DEFAULT 0);
    INSERT OR IGNORE INTO season(id) VALUES(1);
    CREATE TABLE IF NOT EXISTS customer_info(student TEXT PRIMARY KEY, referral TEXT UNIQUE NOT NULL, inviter TEXT, scanned TEXT, note TEXT DEFAULT '');
    CREATE INDEX IF NOT EXISTS customer_inviter ON customer_info(inviter);
    CREATE TABLE IF NOT EXISTS order_lines(receipt TEXT PRIMARY KEY, items TEXT NOT NULL);
    INSERT OR IGNORE INTO customer_info(student,referral) SELECT id,lower(hex(randomblob(12))) FROM students;`)
  const columns = db.prepare('PRAGMA table_info(students)').all()
  if (!columns.some((column) => column.name === 'source'))
    db.exec('ALTER TABLE students ADD COLUMN source TEXT')
}

// Cafés, campaigns and tiers become rows. One campaign and two cafés exist
// today; adding more later is an INSERT, not a schema change.
function campaigns(db, { timeZone, legacyRewardVisits, demo }) {
  const existing = db.prepare('SELECT count(*) n FROM students').get().n > 0
  db.exec(`
    CREATE TABLE cafes(id INTEGER PRIMARY KEY, name TEXT NOT NULL, address TEXT NOT NULL DEFAULT '', map_url TEXT NOT NULL DEFAULT '');
    CREATE TABLE campaigns(id INTEGER PRIMARY KEY, name TEXT NOT NULL, origin_cafe INTEGER NOT NULL REFERENCES cafes(id), cafe INTEGER NOT NULL REFERENCES cafes(id), daily_limit INTEGER NOT NULL DEFAULT 1, min_amount INTEGER NOT NULL DEFAULT 1000, started TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, closed TEXT);
    CREATE TABLE tiers(campaign INTEGER NOT NULL REFERENCES campaigns(id), visits INTEGER NOT NULL, reward TEXT NOT NULL, PRIMARY KEY(campaign, visits));
    CREATE TABLE menu_items(id INTEGER PRIMARY KEY AUTOINCREMENT, cafe INTEGER NOT NULL REFERENCES cafes(id), name TEXT NOT NULL, price INTEGER NOT NULL, category TEXT NOT NULL DEFAULT '', position INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE redemptions(student TEXT NOT NULL REFERENCES students(id), campaign INTEGER NOT NULL REFERENCES campaigns(id), round INTEGER NOT NULL, tier_visits INTEGER NOT NULL, reward TEXT NOT NULL, at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(student, campaign, round, tier_visits));
    CREATE TABLE sessions(token TEXT PRIMARY KEY, role TEXT NOT NULL, until INTEGER NOT NULL);
    CREATE TABLE recovery_codes(code TEXT PRIMARY KEY, student TEXT NOT NULL REFERENCES students(id), until INTEGER NOT NULL);
    CREATE TABLE meta(key TEXT PRIMARY KEY, value TEXT NOT NULL);
    ALTER TABLE students ADD COLUMN phone_key TEXT;
    ALTER TABLE students ADD COLUMN consent TEXT;
    ALTER TABLE students ADD COLUMN deleted TEXT;
    ALTER TABLE visits ADD COLUMN campaign INTEGER REFERENCES campaigns(id);
    ALTER TABLE visits ADD COLUMN day TEXT;
    ALTER TABLE visits ADD COLUMN counted INTEGER NOT NULL DEFAULT 1;
    INSERT INTO cafes(id,name) VALUES(1,'Le café de l’ISC'),(2,'Le deuxième café');
    INSERT INTO campaigns(id,name,origin_cafe,cafe) VALUES(1,'Holiday Pass',1,2);
    INSERT INTO meta(key,value) VALUES('configured','0'),('contact','');`)

  const tier = db.prepare('INSERT INTO tiers(campaign,visits,reward) VALUES(1,?,?)')
  if (existing) {
    tier.run(legacyRewardVisits, 'Un article offert')
    db.prepare(
      `INSERT INTO redemptions(student,campaign,round,tier_visits,reward,at)
       SELECT id,1,0,?,'Un article offert',redeemed FROM students WHERE redeemed IS NOT NULL`,
    ).run(legacyRewardVisits)
    if (db.prepare('SELECT closed FROM season').get()?.closed)
      db.exec('UPDATE campaigns SET closed=CURRENT_TIMESTAMP WHERE id=1')
    const setDay = db.prepare('UPDATE visits SET campaign=1, day=? WHERE receipt=?')
    for (const visit of db.prepare('SELECT receipt,at FROM visits').all())
      setDay.run(dayOf(new Date(visit.at.replace(' ', 'T') + 'Z'), timeZone), visit.receipt)
    const setKey = db.prepare('UPDATE students SET phone_key=? WHERE id=?')
    const seen = new Set()
    for (const student of db.prepare('SELECT id,phone FROM students ORDER BY created,rowid').all()) {
      const key = phoneKey(student.phone)
      if (key.length < 8 || seen.has(key)) continue
      seen.add(key)
      setKey.run(key, student.id)
    }
  } else {
    for (const [visits, reward] of [
      [3, 'Un café offert'],
      [5, 'Une pâtisserie offerte'],
      [10, 'Un petit-déjeuner offert'],
    ])
      tier.run(visits, reward)
    if (demo)
      db.exec(`UPDATE cafes SET address='12 rue d’Exemple, Tunis' WHERE id=2`)
  }
  const item = db.prepare('INSERT INTO menu_items(cafe,name,price,category,position) VALUES(2,?,?,?,?)')
  ;[
    ['Espresso', 3000, 'Cafés'],
    ['Cappuccino', 5500, 'Cafés'],
    ['Latte glacé', 6500, 'Cafés'],
    ['Citronnade', 5000, 'Boissons'],
    ['Croissant', 3500, 'Pâtisseries'],
    ['Cookie chocolat', 4000, 'Pâtisseries'],
  ].forEach(([name, price, category], position) => item.run(name, price, category, position))
  db.exec(`
    CREATE UNIQUE INDEX students_phone ON students(phone_key) WHERE phone_key IS NOT NULL;
    CREATE INDEX visits_campaign ON visits(campaign, student);
    DROP TABLE season;`)
}

// Two rules the owner chooses per campaign: whether the counter types the
// bill, and whether a reward waits for the day after it was earned.
function counterRules(db) {
  db.exec(`
    ALTER TABLE campaigns ADD COLUMN ask_amount INTEGER NOT NULL DEFAULT 1;
    ALTER TABLE campaigns ADD COLUMN reward_wait INTEGER NOT NULL DEFAULT 0;`)
}

const migrations = [firstRelease, campaigns, counterRules]

function open(dir, options) {
  fs.mkdirSync(dir, { recursive: true })
  const db = new DatabaseSync(path.join(dir, 'pass.sqlite'))
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;')
  let version = db.prepare('PRAGMA user_version').get().user_version
  while (version < migrations.length) {
    tx(db, () => {
      migrations[version](db, options)
      db.exec('PRAGMA user_version=' + ++version)
    })
  }
  return db
}

module.exports = { open, tx, dayOf, phoneKey }
