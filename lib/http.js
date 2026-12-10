const { createHash, randomBytes } = require('node:crypto')

const fail = (status, message, code) =>
  Object.assign(new Error(message), { status, code, shown: true })

const token = () => randomBytes(24).toString('hex')
const sha = (value) => createHash('sha256').update(value).digest('hex')

function cookies(req) {
  const jar = {}
  for (const part of (req.headers.cookie || '').split(';')) {
    const at = part.indexOf('=')
    if (at > 0) jar[part.slice(0, at).trim()] = part.slice(at + 1).trim()
  }
  return jar
}

// Counts events per key inside a sliding window. Memory only: a restart
// forgives everyone, which is the safe direction for a café.
function limiter({ max, windowMs }) {
  const hits = new Map()
  setInterval(() => {
    const now = Date.now()
    for (const [key, entry] of hits) if (entry.until < now) hits.delete(key)
  }, 60000).unref()
  const live = (key) => {
    const entry = hits.get(key)
    return entry && entry.until > Date.now() ? entry : null
  }
  return {
    blocked: (key) => (live(key)?.n ?? 0) >= max,
    hit(key) {
      const entry = live(key)
      if (entry) entry.n++
      else hits.set(key, { n: 1, until: Date.now() + windowMs })
    },
    clear: (key) => hits.delete(key),
  }
}

// Excel in French expects semicolons and a BOM. A leading = + - @ would run
// as a formula, and names are typed by students.
function csv(rows) {
  const cell = (value) => {
    let text = String(value ?? '')
    if (/^[=+\-@\t\r]/.test(text)) text = "'" + text
    return /[";\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text
  }
  return '\ufeff' + rows.map((row) => row.map(cell).join(';')).join('\r\n') + '\r\n'
}

module.exports = { fail, token, sha, cookies, limiter, csv }
