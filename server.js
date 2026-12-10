const express = require('express')
const path = require('node:path')
const { open, dayOf } = require('./lib/db')
const { token } = require('./lib/http')
const createStore = require('./lib/store')
const createAdmin = require('./lib/admin')
const routes = require('./lib/routes')

const env = process.env
const config = {
  dataDir: env.DATA_DIR || path.join(__dirname, 'data'),
  timeZone: env.CAFE_TIMEZONE || 'Africa/Tunis',
  demo: env.ISC_LOCAL_DEMO === '1' && env.HOST === '127.0.0.1',
  // Number of reverse proxies in front of the app. Railway adds one; without
  // this every visitor shares the proxy's address and one bad guesser locks
  // the whole team out.
  trustProxy: Number(env.TRUST_PROXY || 0),
  keys: {},
}
// On Railway the container's own disk is wiped at every deploy: only a
// volume mounted over the data directory keeps the passes.
const volume = env.RAILWAY_VOLUME_MOUNT_PATH
config.volatile = !!env.RAILWAY_PROJECT_ID && !(volume && !path.relative(volume, config.dataDir).startsWith('..'))
if (config.volatile)
  console.warn('WARNING: no Railway volume is mounted on ' + config.dataDir + '. Every pass will be lost at the next deploy. See README, "Mise en ligne".')
if (!Number.isInteger(config.trustProxy) || config.trustProxy < 0)
  throw Error('TRUST_PROXY doit être un nombre entier de proxys.')
for (const role of ['staff', 'admin']) {
  const name = role.toUpperCase() + '_KEY'
  config.keys[role] = env[name] || token()
  if (!env[name]) console.log(role + ' local access key: ' + config.keys[role])
}
try {
  dayOf(new Date(), config.timeZone)
} catch {
  throw Error('CAFE_TIMEZONE inconnu : ' + config.timeZone)
}
// Only read once, to carry an existing single-reward season into tiers.
const legacyRewardVisits = Number(env.REWARD_VISITS || 3)
if (!Number.isSafeInteger(legacyRewardVisits) || legacyRewardVisits < 1)
  throw Error('REWARD_VISITS doit être un entier positif.')

const db = open(config.dataDir, { timeZone: config.timeZone, legacyRewardVisits, demo: config.demo })
const store = createStore(db, config)
const admin = createAdmin(store)

const app = express()
app.set('trust proxy', config.trustProxy)
app.disable('x-powered-by')
app.use(express.json({ limit: '32kb' }))
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    'X-Frame-Options': 'SAMEORIGIN',
  })
  next()
})
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store')
  next()
})
routes(app, { store, admin, config })

if (config.demo) {
  const simulation = path.join(__dirname, 'simulation')
  app.get('/simulation', (req, res) => res.sendFile('index.html', { root: simulation }))
}
app.get('/vendor/jsqr.js', (req, res) => res.sendFile(require.resolve('jsqr'), { dotfiles: 'allow' }))
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'] }))
app.use('/api', (req, res) => res.status(404).json({ error: 'Adresse inconnue.' }))
app.use((err, req, res, next) => {
  const status = err.status || err.statusCode || 500
  if (status >= 500) console.error(err)
  res.status(status).json({
    error: err.shown ? err.message : status < 500 ? 'Requête illisible.' : 'Erreur du serveur.',
    code: err.code,
  })
})

const server = app.listen(Number(env.PORT || 3000), env.HOST, () =>
  console.log('ISC Holiday Pass listening on port ' + server.address().port),
)
for (const signal of ['SIGTERM', 'SIGINT'])
  process.on(signal, () => {
    server.close(() => {
      db.close()
      process.exit(0)
    })
    server.closeAllConnections()
  })
