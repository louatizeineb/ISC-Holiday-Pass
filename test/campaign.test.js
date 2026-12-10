const { test } = require('node:test')
const assert = require('node:assert/strict')
const { mkdtemp, rm, writeFile } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const path = require('node:path')
const { DatabaseSync } = require('node:sqlite')
const { boot } = require('./harness')

test('a closed campaign keeps its rewards and can be followed by a new one', async (t) => {
  const app = await boot(t)
  const admin = await app.client().login('admin')
  const staff = await app.client().login('staff')
  const settings = await admin('team/admin/settings')
  await admin('team/admin/settings', { ...settings, campaign: { ...settings.campaign, dailyLimit: 10 } })
  const student = app.client()
  const me = await student.join('Rania')
  const at = 'team/student/' + me.id
  for (let i = 0; i < 3; i++) await staff(at + '/visit', app.visit())

  await staff('team/admin/close', {}, 403)
  await admin('team/admin/campaign', { name: 'Trop tôt' }, 409)
  const waiting = student('me/changes?since=' + encodeURIComponent((await student('me')).revision))
  await admin('team/admin/close', {})
  await waiting
  await admin('team/admin/close', {}, 409)
  assert.equal((await student('me')).campaign.closed, true)
  await staff(at + '/visit', app.visit(), 409)
  await app.client()('join', { name: 'Tard', consent: true }, 409)
  assert.equal((await staff(at + '/redeem', { round: 0, visits: 3 })).available.length, 0)

  await admin('team/admin/campaign', { name: '' }, 400)
  await admin('team/admin/campaign', { name: 'Vacances de printemps' })
  const fresh = await student('me')
  assert.equal(fresh.campaign.name, 'Vacances de printemps')
  assert.equal(fresh.campaign.closed, false)
  assert.equal(fresh.visits, 0)
  assert.equal(fresh.card.length, 3, 'tiers carry over')
  assert.equal(fresh.today.limit, 10)
  assert.equal((await staff(at + '/visit', app.visit())).visits, 1)
  await app.client().join('Nouveau')

  const now = await admin('team/admin')
  assert.equal(now.campaigns.length, 2)
  assert.equal(now.students.find((row) => row.id === me.id).visits, 1)
  const before = await admin('team/admin?campagne=' + now.campaigns[1].id)
  assert.equal(before.campaign.current, false)
  assert.equal(before.students.find((row) => row.id === me.id).visits, 3)
  assert.equal(before.tiers[0].given, 1)
  await admin('team/admin?campagne=99', null, 404)
})

test('exports open in a spreadsheet without running formulas', async (t) => {
  const app = await boot(t)
  const admin = await app.client().login('admin')
  const me = await app.client().join('=cmd|calc', { phone: '55 111 222' })
  await app.client().join('Léa; "la grande"')
  await admin('team/student/' + me.id + '/visit', app.visit(12500))
  const students = await admin('team/admin/export/etudiants.csv')
  assert.ok(students.startsWith('Pass;Prénom;'))
  const raw = await fetch(app.base + '/api/team/admin/export/etudiants.csv', { headers: { cookie: 'isc_team=' + admin.jar.get('isc_team') } })
  assert.deepEqual([...new Uint8Array(await raw.arrayBuffer()).slice(0, 3)], [0xef, 0xbb, 0xbf], 'Excel needs the BOM to read accents')
  assert.match(students, /;'=cmd\|calc;55 111 222;/)
  assert.match(students, /;"Léa; ""la grande""";/)
  const payments = await admin('team/admin/export/paiements.csv')
  assert.match(payments, /;12,500;oui\r\n$/)
  await (await app.client().login('staff'))('team/admin/export/etudiants.csv', null, 403)
})

test('erasing a student removes the person and keeps the till total', async (t) => {
  const app = await boot(t)
  const admin = await app.client().login('admin')
  const student = app.client()
  const me = await student.join('Karim', { phone: '20 100 200' })
  await admin('team/student/' + me.id + '/visit', app.visit(9000))
  await admin('team/admin/customer/' + me.id + '/erase', {})
  await student('me', null, 401)
  await admin('team/student/' + me.id, null, 404)
  const report = await admin('team/admin')
  assert.equal(report.students.length, 0)
  assert.equal(report.ledger[0].amount, 9000)
  assert.equal(report.ledger[0].name, 'Pass supprimé')
  assert.deepEqual(await admin('team/search?q=Karim'), [])
  await app.client().join('Karim', { phone: '20 100 200' })
})

test('a database from the first release is carried over', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'isc-pass-legacy-'))
  const old = new DatabaseSync(path.join(dir, 'pass.sqlite'))
  old.exec(`
    CREATE TABLE students(id TEXT PRIMARY KEY, secret TEXT UNIQUE, name TEXT NOT NULL, phone TEXT, created TEXT DEFAULT CURRENT_TIMESTAMP, redeemed TEXT, source TEXT);
    CREATE TABLE visits(receipt TEXT PRIMARY KEY, student TEXT REFERENCES students(id), amount INTEGER NOT NULL, at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE season(id INTEGER PRIMARY KEY, closed INTEGER DEFAULT 0);
    INSERT INTO season(id,closed) VALUES(1,1);
    CREATE TABLE customer_info(student TEXT PRIMARY KEY, referral TEXT UNIQUE NOT NULL, inviter TEXT, scanned TEXT, note TEXT DEFAULT '');
    CREATE TABLE order_lines(receipt TEXT PRIMARY KEY, items TEXT NOT NULL);
    INSERT INTO students(id,secret,name,phone,created,redeemed,source) VALUES
      ('AAAAAAAAAAAAAAAA','secret-a','Amine','22 333 444','2026-12-01 09:00:00','2026-12-05 10:00:00','isc'),
      ('BBBBBBBBBBBBBBBB','secret-b','Amine bis','+21622333444','2026-12-02 09:00:00',NULL,NULL),
      ('CCCCCCCCCCCCCCCC','secret-c','Sarah','','2026-12-03 09:00:00',NULL,'isc');
    INSERT INTO customer_info(student,referral,note) VALUES('AAAAAAAAAAAAAAAA','ref-a','Fidèle'),('BBBBBBBBBBBBBBBB','ref-b',''),('CCCCCCCCCCCCCCCC','ref-c','');
    INSERT INTO visits(receipt,student,amount,at) VALUES
      ('00000000000000000000000000000001','AAAAAAAAAAAAAAAA',5000,'2026-12-01 23:30:00'),
      ('00000000000000000000000000000002','AAAAAAAAAAAAAAAA',6000,'2026-12-03 10:00:00'),
      ('00000000000000000000000000000003','AAAAAAAAAAAAAAAA',7000,'2026-12-04 10:00:00'),
      ('00000000000000000000000000000004','CCCCCCCCCCCCCCCC',3000,'2026-12-04 11:00:00');
    INSERT INTO order_lines(receipt,items) VALUES('00000000000000000000000000000002','[{"id":"latte","name":"Latte glacé","price":6000,"qty":1}]');`)
  old.close()

  const app = await boot(t, { REWARD_VISITS: '3' }, dir)
  t.after(() => rm(dir, { recursive: true, force: true }))
  const amine = await app.client()('me', null, 200, { 'x-pass': 'secret-a' })
  assert.equal(amine.visits, 3)
  assert.equal(amine.total, 18000)
  assert.equal(amine.campaign.closed, true)
  assert.deepEqual(amine.card, [{ visits: 3, reward: 'Un article offert', earned: true, redeemed: true }])
  assert.deepEqual(amine.available, [])
  assert.equal(amine.history.at(-1).day, '2026-12-02', 'days follow the café clock, not UTC')
  assert.equal(amine.history[1].items[0].name, 'Latte glacé')

  const admin = await app.client().login('admin')
  assert.equal((await admin('team/admin/customer/AAAAAAAAAAAAAAAA')).note, 'Fidèle')
  await admin('team/admin/campaign', { name: 'Saison 2' })
  const refused = await app.client()('join', { name: 'Encore Amine', phone: '22333444', consent: true }, 409)
  assert.equal(refused.code, 'phone_exists')
  await app.restart()
  assert.equal((await admin('team/admin')).students.length, 3)
})

test('the owner can download a backup that opens as a database', async (t) => {
  const app = await boot(t)
  const admin = await app.client().login('admin')
  await app.client().join('Lina', { phone: '22 333 444' })
  const res = await fetch(app.base + '/api/team/admin/backup', { headers: { cookie: 'isc_team=' + admin.jar.get('isc_team') } })
  assert.equal(res.status, 200)
  const dir = await mkdtemp(path.join(tmpdir(), 'isc-pass-backup-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = path.join(dir, 'copy.sqlite')
  await writeFile(file, Buffer.from(await res.arrayBuffer()))
  const copy = new DatabaseSync(file)
  assert.deepEqual(copy.prepare('SELECT name FROM students').all().map((row) => row.name), ['Lina'])
  copy.close()
  await (await app.client().login('staff'))('team/admin/backup', null, 403)
})
