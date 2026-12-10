const { test } = require('node:test')
const assert = require('node:assert/strict')
const jsQR = require('jsqr')
const { PNG } = require('pngjs')
const { boot } = require('./harness')

const decode = (dataUrl) => {
  const img = PNG.sync.read(Buffer.from(dataUrl.split(',')[1], 'base64'))
  return jsQR(new Uint8ClampedArray(img.data), img.width, img.height)?.data
}

test('sign-up, scan, payment and live update survive a restart', async (t) => {
  const app = await boot(t)
  assert.match(await (await fetch(app.base)).text(), /Holiday Pass/)
  const page = await (await fetch(app.base)).text()
  assert.doesNotMatch(page, /team\/|vendor\/jsqr|equipe\//)
  assert.match(await (await fetch(app.base + '/equipe/')).text(), /team\/main\.js/)

  const student = app.client()
  await student('me', null, 401)
  await student('join', { name: 'Inès', phone: '12345678' }, 400)
  const me = await student.join('Inès', { phone: '22 333 444', source: 'isc' })
  assert.equal(me.next.remaining, 3)
  assert.equal(me.name, 'Inès')
  assert.equal(decode(me.qr), 'ISC-' + me.id)
  assert.equal((await student('public')).hasPass, true)

  const path = 'team/student/' + me.id
  await app.client()(path, null, 401)
  await student('team/admin', null, 401)
  const staff = await app.client().login('staff')
  const admin = await app.client().login('admin')
  await staff('team/admin', null, 403)
  await student('team/pass-link', { origin: app.base }, 401)
  const handoff = await staff('team/pass-link', { origin: app.base })
  assert.equal(decode(handoff.qr), app.base + '/#retrouver')
  assert.equal(handoff.url, app.base + '/#retrouver')
  await staff('team/admin/signup-sign', { origin: app.base }, 403)
  assert.equal(decode((await admin('team/admin/signup-sign', { origin: app.base })).qr), app.base + '/?origine=isc')

  const changes = student('me/changes?since=' + encodeURIComponent(me.revision))
  assert.equal((await staff(path + '/scan', {})).visits, 0)
  assert.notEqual((await changes).revision, me.revision)

  const latte = me.menu.find((item) => item.name === 'Latte glacé')
  const order = app.visit(6500, { [latte.id]: 1 })
  const paid = await staff(path + '/visit', order)
  assert.deepEqual(paid.recorded, { counted: true, amount: 6500 })
  assert.equal(paid.next.remaining, 2)
  assert.equal((await staff(path + '/visit', order)).history.length, 1, 'a retried receipt is not charged twice')
  await staff(path + '/visit', { ...order, amount: 7000 }, 409)
  await staff(path + '/visit', { receipt: 'nope', amount: 5000 }, 400)
  await staff(path + '/visit', app.visit(5000, { 9999: 1 }), 400)

  await admin('team/admin/customer/' + me.id, { note: 'Table en terrasse' })
  await staff('team/admin/customer/' + me.id, null, 403)
  assert.equal((await admin('team/admin/customer/' + me.id)).note, 'Table en terrasse')
  assert.equal((await admin('team/admin/activity'))[0].id, me.id)

  const friend = await app.client().join('Autre', { invite: me.referral })
  assert.notEqual(friend.id, me.id)
  const mine = await student('me')
  assert.equal(mine.invited, 1)
  assert.equal(mine.history[0].items[0].name, 'Latte glacé')
  assert.equal(mine.note, undefined)
  assert.equal(mine.phone, undefined)

  const report = await admin('team/admin')
  assert.equal(report.students.find((row) => row.id === me.id).total, 6500)
  assert.equal(report.students.find((row) => row.id === me.id).source, 'isc')
  assert.equal(report.ledger.length, 1)

  await app.restart()
  const after = await student('me')
  assert.equal(after.visits, 1)
  assert.equal(after.total, 6500)
})

test('one counted visit per student per day, and the bill is still kept', async (t) => {
  const app = await boot(t)
  const me = await app.client().join('Sami')
  const staff = await app.client().login('staff')
  const path = 'team/student/' + me.id

  assert.equal((await staff(path)).today.reached, false)
  await staff(path + '/visit', app.visit(1), 400)
  await staff(path + '/visit', app.visit(999), 400)
  assert.equal((await staff(path + '/visit', app.visit(4000))).recorded.counted, true)

  const second = await staff(path + '/visit', app.visit(3000))
  assert.equal(second.recorded.counted, false)
  assert.equal(second.visits, 1)
  assert.equal(second.total, 7000)
  assert.equal(second.today.reached, true)
  assert.equal(second.history[0].counted, false)

  const { DatabaseSync } = require('node:sqlite')
  const db = new DatabaseSync(require('node:path').join(app.dir, 'pass.sqlite'))
  db.exec("UPDATE visits SET day='2000-01-01'")
  db.close()
  const nextDay = await staff(path + '/visit', app.visit(3000))
  assert.equal(nextDay.recorded.counted, true)
  assert.equal(nextDay.visits, 2)

  const report = await (await app.client().login('admin'))('team/admin')
  assert.equal(report.students[0].visits, 2)
  assert.equal(report.students[0].payments, 3)
  assert.equal(report.students[0].total, 10000)
})

test('tiers are earned by visit count, handed over once, and the card restarts', async (t) => {
  const app = await boot(t)
  const admin = await app.client().login('admin')
  const staff = await app.client().login('staff')
  const settings = await admin('team/admin/settings')
  assert.equal(settings.configured, false)
  await staff('team/admin/settings', settings, 403)
  const saved = await admin('team/admin/settings', {
    ...settings,
    campaign: { ...settings.campaign, dailyLimit: 10 },
    tiers: [
      { visits: 4, reward: 'Un jus pressé' },
      { visits: 2, reward: 'Un expresso' },
    ],
  })
  assert.equal(saved.configured, true)
  assert.deepEqual((await app.client()('public')).tiers, [
    { visits: 2, reward: 'Un expresso' },
    { visits: 4, reward: 'Un jus pressé' },
  ])

  const me = await app.client().join('Lina')
  const path = 'team/student/' + me.id
  const pay = () => staff(path + '/visit', app.visit())
  await pay()
  await staff(path + '/redeem', { round: 0, visits: 2 }, 409)
  const two = await pay()
  assert.deepEqual(two.available, [{ round: 0, visits: 2, reward: 'Un expresso' }])
  assert.equal(two.next.reward, 'Un jus pressé')
  const handed = await staff(path + '/redeem', { round: 0, visits: 2 })
  assert.deepEqual(handed.available, [])
  assert.equal(handed.card[0].redeemed, true)
  await staff(path + '/redeem', { round: 0, visits: 2 }, 409)

  await pay()
  const full = await pay()
  assert.equal(full.position, 4)
  assert.equal(full.next.newCard, true)
  const restarted = await pay()
  assert.equal(restarted.round, 1)
  assert.equal(restarted.position, 1)
  assert.deepEqual(restarted.available, [{ round: 0, visits: 4, reward: 'Un jus pressé' }])
  const again = await pay()
  assert.deepEqual(again.available.map((r) => r.round + ':' + r.visits), ['0:4', '1:2'])

  const report = await admin('team/admin')
  assert.deepEqual(report.tiers, [
    { visits: 2, reward: 'Un expresso', given: 1, waiting: 1 },
    { visits: 4, reward: 'Un jus pressé', given: 0, waiting: 1 },
  ])
  assert.deepEqual(report.students[0].ready, ['Un jus pressé', 'Un expresso'])
})

test('once a reward is handed over, its step can be renamed but not moved', async (t) => {
  const app = await boot(t)
  const admin = await app.client().login('admin')
  const staff = await app.client().login('staff')
  const settings = await admin('team/admin/settings')
  const steps = (first) => [
    { visits: first, reward: 'Un café offert' },
    { visits: 5, reward: 'Une pâtisserie' },
  ]
  await admin('team/admin/settings', { ...settings, campaign: { ...settings.campaign, dailyLimit: 10 }, tiers: steps(2) })
  const me = await app.client().join('Lina')
  const path = 'team/student/' + me.id
  await staff(path + '/visit', app.visit())
  await admin('team/admin/settings', { ...(await admin('team/admin/settings')), tiers: steps(3) })
  for (let i = 0; i < 2; i++) await staff(path + '/visit', app.visit())
  await staff(path + '/redeem', { round: 0, visits: 3 })

  const now = await admin('team/admin/settings')
  await admin('team/admin/settings', { ...now, tiers: steps(2) }, 409)
  await admin('team/admin/settings', { ...now, tiers: [...steps(3), { visits: 8, reward: 'Un brunch' }] }, 409)
  const renamed = await admin('team/admin/settings', { ...now, tiers: [{ visits: 3, reward: 'Un thé offert' }, now.tiers[1]] })
  assert.equal(renamed.tiers[0].reward, 'Un thé offert')
  assert.deepEqual((await staff(path)).available, [])
})

test('settings refuse what would break the café', async (t) => {
  const app = await boot(t)
  const admin = await app.client().login('admin')
  const good = await admin('team/admin/settings')
  const bad = (change) => admin('team/admin/settings', { ...good, ...change }, 400)
  await bad({ tiers: [] })
  await bad({ tiers: [{ visits: 3, reward: 'A' }, { visits: 3, reward: 'B' }] })
  await bad({ tiers: [{ visits: 0, reward: 'A' }] })
  await bad({ tiers: [{ visits: 3, reward: '' }] })
  await bad({ cafe: { ...good.cafe, name: '' } })
  await bad({ cafe: { ...good.cafe, mapUrl: 'javascript:alert(1)' } })
  await bad({ menu: [{ name: 'Thé', price: 0 }] })
  await bad({ campaign: { ...good.campaign, dailyLimit: 0 } })
  const saved = await admin('team/admin/settings', {
    ...good,
    contact: 'cafe@example.tn',
    cafe: { name: 'Café Jasmin', address: '3 rue des Fleurs', mapUrl: 'https://maps.example/x' },
    menu: [{ name: 'Thé à la menthe', price: 2500, category: 'Thés' }],
  })
  assert.equal(saved.menu[0].name, 'Thé à la menthe')
  const seen = await app.client()('public')
  assert.deepEqual(seen.cafe, { name: 'Café Jasmin', address: '3 rue des Fleurs', mapUrl: 'https://maps.example/x' })
  assert.equal(seen.contact, 'cafe@example.tn')
})

test('when the café does not type the bill, a visit needs no amount', async (t) => {
  const app = await boot(t)
  const admin = await app.client().login('admin')
  const settings = await admin('team/admin/settings')
  assert.equal(settings.campaign.askAmount, true, 'the bill is asked until the owner says otherwise')
  await admin('team/admin/settings', { ...settings, campaign: { ...settings.campaign, askAmount: 'non' } }, 400)
  const saved = await admin('team/admin/settings', { ...settings, campaign: { ...settings.campaign, askAmount: false } })
  assert.equal(saved.campaign.askAmount, false)

  const me = await app.client().join('Lina')
  const staff = await app.client().login('staff')
  assert.equal((await staff('team/session')).rules.askAmount, false)
  const path = 'team/student/' + me.id
  const first = await staff(path + '/visit', { receipt: crypto.randomUUID() })
  assert.equal(first.recorded.counted, true)
  assert.equal(first.recorded.amount, 0)
  assert.equal(first.visits, 1)
  assert.equal(first.total, 0)
  await staff(path + '/visit', { receipt: crypto.randomUUID(), amount: -1 }, 400)

  await admin('team/admin/settings', { ...saved, campaign: { ...saved.campaign, askAmount: true } })
  await staff(path + '/visit', { receipt: crypto.randomUUID() }, 400)
})

test('a reward can wait for the day after it was earned', async (t) => {
  const app = await boot(t)
  const admin = await app.client().login('admin')
  const settings = await admin('team/admin/settings')
  assert.equal(settings.campaign.rewardWait, false, 'rewards are handed over the same day until the owner says otherwise')
  await admin('team/admin/settings', {
    ...settings,
    campaign: { ...settings.campaign, dailyLimit: 10, rewardWait: true },
    tiers: [{ visits: 2, reward: 'Un café offert' }],
  })

  const student = app.client()
  const me = await student.join('Hedi')
  const staff = await app.client().login('staff')
  const path = 'team/student/' + me.id
  await staff(path + '/visit', app.visit())
  const earned = await staff(path + '/visit', app.visit())
  assert.deepEqual(earned.available, [])
  assert.deepEqual(earned.pending, [{ round: 0, visits: 2, reward: 'Un café offert' }])
  assert.equal(earned.card[0].earned, true)
  await staff(path + '/redeem', { round: 0, visits: 2 }, 409)
  assert.equal((await student('me')).pending.length, 1)

  const { DatabaseSync } = require('node:sqlite')
  const db = new DatabaseSync(require('node:path').join(app.dir, 'pass.sqlite'))
  db.exec("UPDATE visits SET day='2000-01-01'")
  db.close()
  const nextDay = await staff(path)
  assert.deepEqual(nextDay.pending, [])
  assert.deepEqual(nextDay.available, [{ round: 0, visits: 2, reward: 'Un café offert' }])
  assert.equal((await staff(path + '/redeem', { round: 0, visits: 2 })).redeemed, 1)

  await admin('team/admin/close', {})
  await admin('team/admin/campaign', { name: 'Printemps' })
  assert.equal((await admin('team/admin/settings')).campaign.rewardWait, true, 'a new campaign keeps the rule')
})
