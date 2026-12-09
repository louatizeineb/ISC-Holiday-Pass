// Local rehearsal instance, independent of the café database and credentials.
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const dir = process.env.DEMO_DATA_DIR || fs.mkdtempSync(path.join(os.tmpdir(), 'isc-holiday-demo-'))
Object.assign(process.env, {
  ISC_LOCAL_DEMO: '1',
  HOST: '127.0.0.1',
  PORT: process.env.DEMO_PORT || '3100',
  DATA_DIR: dir,
  STAFF_KEY: 'service-demo',
  ADMIN_KEY: 'admin-demo',
})
console.log('Student demo: http://127.0.0.1:' + process.env.PORT)
console.log('Team demo: /equipe/ · service-demo or admin-demo')
console.log('Both phones side by side: /simulation')
require('./server')
if (process.env.DEMO_EMPTY !== '1') require('./simulation/seed')(dir)
