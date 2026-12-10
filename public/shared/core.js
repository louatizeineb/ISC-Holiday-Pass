export const $ = (selector, root = document) => root.querySelector(selector)
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)]

export const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )

// Dinars are written with three decimals in Tunisia, or none when round.
export const dinars = (millimes) =>
  (millimes / 1000).toLocaleString(
    'fr-FR',
    millimes % 1000 ? { minimumFractionDigits: 3, maximumFractionDigits: 3 } : { maximumFractionDigits: 0 },
  )
export const money = (millimes) => dinars(millimes) + ' DT'
export const count = (n) => Number(n).toLocaleString('fr-FR')
export const plural = (n, one, many) => count(n) + ' ' + (n === 1 ? one : many)
export const ordinal = (n) => (n === 1 ? '1re' : n + 'e')

const parse = (value) => new Date(value.includes('T') ? value : value.replace(' ', 'T') + 'Z')
export const when = (value) =>
  parse(value).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
export const clock = (value) => parse(value).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
export const dayLabel = (value) => parse(value).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })
export const localDay = (value) => {
  const d = value instanceof Date ? value : parse(value)
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
}

export async function api(url, body, headers = {}) {
  let res
  try {
    res = await fetch('/api/' + url, {
      method: body ? 'POST' : 'GET',
      headers: { 'content-type': 'application/json', ...headers },
      body: body ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw Object.assign(Error('Pas de connexion. Vérifiez le réseau et réessayez.'), { status: 0 })
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok)
    throw Object.assign(Error(data.error || 'Le service ne répond pas. Réessayez dans un instant.'), {
      status: res.status,
      code: data.code,
    })
  return data
}

export const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches

// Every coffee ring borrows one of five uneven edges, so no two side by side
// look alike and a full card stays cheap to draw.
function stains() {
  if (document.getElementById('stains')) return
  document.body.insertAdjacentHTML(
    'beforeend',
    `<svg id="stains" width="0" height="0" aria-hidden="true" style="position:absolute">${[3, 17, 24, 38, 45]
      .map(
        (seed, i) =>
          `<filter id="stain${i}" x="-15%" y="-15%" width="130%" height="130%"><feTurbulence type="fractalNoise" baseFrequency=".05" numOctaves="3" seed="${seed}" result="n"/><feDisplacementMap in="SourceGraphic" in2="n" scale="5" xChannelSelector="R" yChannelSelector="G"/></filter>`,
      )
      .join('')}</svg>`,
  )
}

// The mark a cup leaves on paper: a pale band, a darker outer edge, gaps.
export function ring(n = 1, strong = 1.25) {
  stains()
  const dx = (n % 3) - 1
  const o = (value) => Math.min(1, value * strong).toFixed(2)
  return `<svg class="ring" viewBox="0 0 100 100" aria-hidden="true"><g filter="url(#stain${n % 5})" transform="rotate(${(n * 67) % 360} 50 50)" fill="none" stroke-linecap="round"><circle cx="50" cy="50" r="39" stroke="#a35a1f" stroke-width="3.4" stroke-opacity="${o(0.3)}" stroke-dasharray="150 8 60 5 14 8"/><circle cx="50" cy="50" r="41" stroke="#5c2f10" stroke-width="1.3" stroke-opacity="${o(0.8)}" stroke-dasharray="104 9 62 15 40 6 12 10"/><circle cx="50" cy="50" r="37.2" stroke="#7a4117" stroke-width=".7" stroke-opacity="${o(0.55)}" stroke-dasharray="40 30 70 18 22 54"/><circle cx="${52 + dx * 2}" cy="${51 - dx}" r="43.5" stroke="#7a4117" stroke-width=".9" stroke-opacity="${o(0.4)}" stroke-dasharray="34 240" stroke-dashoffset="${n * 63}"/><circle cx="${90 + (n % 4)}" cy="${72 + (n % 6)}" r="1.5" fill="#5c2f10" fill-opacity=".7"/><circle cx="${94 + (n % 3)}" cy="${66 + (n % 5)}" r=".8" fill="#5c2f10" fill-opacity=".6"/></g></svg>`
}

// "Un café offert" fits in a ring as "café". Anything longer says "offert".
export function rewardWord(reward) {
  const word = String(reward)
    .trim()
    .replace(/^(?:une?|les?|la|des|du|l[’'])\s*/i, '')
    .replace(/\s+(?:offert|gratuit)e?s?$/i, '')
    .trim()
    .toLowerCase()
  return word && word.length <= 11 && word.split(/\s+/).length <= 2 ? word : 'offert'
}

// The card: one slot per visit. A visit leaves a ring and its date; a reward
// visit carries the reward's name in handwriting.
export function rings({ size, done, rewards, dates = [], fresh = 0, mini = false }) {
  let html = ''
  for (let n = 1; n <= size; n++) {
    const reward = rewards.get(n)
    const made = n <= done
    const word = reward ? rewardWord(reward) : ''
    const date = made ? dates[n - 1] || '' : ''
    html += `<li class="${[made && 'is-done', reward && 'is-reward', n === fresh && 'is-fresh'].filter(Boolean).join(' ')}">${made ? ring(n, n === fresh ? 1.5 : 1.25) : '<span class="ring-slot"></span>'}<i aria-hidden="true"${word.length > 8 ? ' class="is-long"' : ''}>${reward ? esc(word) : made ? '' : n}</i>${mini ? '' : `<small aria-hidden="true">${n === fresh ? 'aujourd’hui' : esc(date)}</small>`}<span class="sr-only">Visite ${n}${made ? ', faite' + (date ? ' le ' + esc(date) : '') : ''}${reward ? ', récompense : ' + esc(reward) : ''}</span></li>`
  }
  return `<ol class="rings${mini ? ' rings--mini' : ''}" aria-label="Carte de ${size} visites, ${done} faites">${html}</ol>`
}

// The dates of the counted visits on the card in progress, oldest first.
export function cardDates(p) {
  return p.history
    .filter((visit) => visit.counted)
    .slice(0, p.position)
    .reverse()
    .map((visit) => parse(visit.at).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }))
}
export const cardRewards = (tiers) => new Map(tiers.map((tier) => [tier.visits, tier.reward]))

// The café's coaster. Whatever sits on it (the QR code) is the pass.
let rims = 0
export function coaster(inner, words) {
  const names = words.filter(Boolean).map((word) => String(word).trim())
  let unit = names.join(' ✦\uFE0E ') + ' ✦\uFE0E '
  if (unit.length > 96) unit = names[0] + ' ✦\uFE0E '
  const text = unit.repeat(Math.max(1, Math.round(72 / unit.length)))
  const size = Math.max(8, Math.min(14, 640 / (text.length * 0.66)))
  const id = 'rim' + ++rims
  return `<span class="coaster"><svg viewBox="0 0 248 248" aria-hidden="true"><circle cx="124" cy="124" r="123" fill="#fff"/><circle cx="124" cy="124" r="118.5" fill="none" stroke="#1c1b18" stroke-width="1.5"/><circle cx="124" cy="124" r="96" fill="none" stroke="#1c1b18" stroke-width=".75"/><defs><path id="${id}" d="M124 124m-103 0a103 103 0 1 1 206 0a103 103 0 1 1-206 0"/></defs><text font-size="${size.toFixed(1)}"><textPath href="#${id}" textLength="640" lengthAdjust="spacing">${esc(text)}</textPath></text></svg>${inner}</span>`
}

export const loading = (label = 'Chargement') =>
  `<div class="loading" role="status"><i></i><i></i><i></i><span class="sr-only">${label}</span></div>`

export const notice = (message, { quiet = false } = {}) =>
  `<div class="notice${quiet ? ' notice--quiet' : ''}"><span>${message}</span></div>`

export const header = (title) =>
  `<header class="topbar"><span class="topbar-title">${esc(title)}</span><button type="button" class="topbar-link" data-menu aria-haspopup="dialog">Menu</button></header>`

export const hero = (title, lead = '', more = '') =>
  `<div class="hero"><h1>${title}</h1>${lead ? `<p class="hero-lead">${lead}</p>` : ''}${more}</div>`

export const strip = '<div class="strip" aria-hidden="true"></div>'

export const footer = (owner, links) =>
  `<footer class="site-footer"><p>${esc(owner)}</p><nav class="footer-links" aria-label="Informations">${links}</nav></footer>`

export function sheet(html, { label = '' } = {}) {
  const dialog = document.createElement('dialog')
  dialog.className = 'sheet'
  if (label) dialog.setAttribute('aria-label', label)
  dialog.innerHTML = `<div class="sheet-inner"><div class="sheet-bar no-print"><button type="button" class="topbar-link" data-close>Fermer</button></div><div class="sheet-body">${html}</div></div>`
  document.body.append(dialog)
  dialog.addEventListener('click', (event) => {
    if (event.target.closest('[data-close]') || event.target === dialog) dialog.close()
  })
  dialog.addEventListener('close', () => dialog.remove())
  dialog.showModal()
  return dialog
}

export function openMenu(items, foot = '') {
  const dialog = document.createElement('dialog')
  dialog.className = 'menu'
  dialog.setAttribute('aria-label', 'Menu')
  dialog.innerHTML = `<div class="menu-inner"><div class="topbar"><span class="topbar-title">Menu</span><button type="button" class="topbar-link" data-close>Fermer</button></div><ul class="menu-list">${items
    .map((item) =>
      item.href
        ? `<li><a href="${esc(item.href)}"${item.current ? ' aria-current="page"' : ''}>${esc(item.label)}</a></li>`
        : `<li><button type="button" data-act="${esc(item.act)}">${esc(item.label)}</button></li>`,
    )
    .join('')}</ul><p class="menu-foot">${foot}</p></div>`
  document.body.append(dialog)
  dialog.addEventListener('click', (event) => {
    const act = event.target.closest('[data-act]')?.dataset.act
    if (event.target.closest('[data-close], a') || act) dialog.close()
    if (act) items.find((item) => item.act === act).run()
  })
  dialog.addEventListener('close', () => dialog.remove())
  dialog.showModal()
}

export function toast(message, ms = 4000) {
  $('.toast')?.remove()
  const el = document.createElement('div')
  el.className = 'toast'
  el.setAttribute('role', 'status')
  el.innerHTML = `<div>${message}</div>`
  document.body.append(el)
  setTimeout(() => {
    el.classList.add('is-leaving')
    setTimeout(() => el.remove(), 320)
  }, ms)
}

// Runs a form once at a time and reports what went wrong next to the button.
export function submit(form, run) {
  form.addEventListener('submit', async (event) => {
    event.preventDefault()
    const button = event.submitter || $('[type=submit]', form)
    if (button?.getAttribute('aria-busy') === 'true') return
    const alert = $('[role=alert]', form)
    if (alert) alert.innerHTML = ''
    button?.setAttribute('aria-busy', 'true')
    try {
      await run(new FormData(form, event.submitter || undefined), event.submitter)
    } catch (error) {
      if (alert) alert.innerHTML = notice(esc(error.message))
      else toast(esc(error.message))
    } finally {
      button?.removeAttribute('aria-busy')
    }
  })
}

export const alertSlot = '<div role="alert"></div>'

export async function copy(text) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

export const mapLink = (cafe) =>
  cafe.mapUrl ||
  (cafe.address
    ? 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(cafe.name + ', ' + cafe.address)
    : '')
