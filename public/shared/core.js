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

// Icons are drawn like the banners are set: on a pixel grid.
const ICONS = {
  trophy: [
    '....############....',
    '....############....',
    '.##################.',
    '.#..############..#.',
    '.#..############..#.',
    '.##.############.##.',
    '....############....',
    '.....##########.....',
    '......########......',
    '........####........',
    '.........##.........',
    '.........##.........',
    '......########......',
    '.....##########.....',
  ],
  reward: [
    '...#####...',
    '..#######..',
    '.#########.',
    '.###.##.##.',
    '.#########.',
    '..#######..',
    '..#######..',
    '...#####...',
    '...#####...',
    '....###....',
    '....###....',
    '.....#.....',
    '...#####...',
    '..#######..',
  ],
  cup: [
    '...#..#..#....',
    '..#..#..#.....',
    '...#..#..#....',
    '..............',
    '###########...',
    '#############.',
    '###########.#.',
    '###########.#.',
    '############..',
    '###########...',
    '.#########....',
    '..#######.....',
    '..............',
    '##############',
  ],
  check: [
    '...........##',
    '..........###',
    '.........###.',
    '........###..',
    '##.....###...',
    '###...###....',
    '.###.###.....',
    '..#####......',
    '...###.......',
    '....#........',
  ],
  pin: [
    '..#####..',
    '.#######.',
    '###...###',
    '###...###',
    '###...###',
    '.#######.',
    '.#######.',
    '..#####..',
    '..#####..',
    '...###...',
    '...###...',
    '....#....',
  ],
  alert: ['.##.', '.##.', '.##.', '.##.', '.##.', '....', '.##.', '.##.'],
  back: ['...#.....', '..##.....', '.########', '#########', '.########', '..##.....', '...#.....'],
  lock: [
    '..#####..',
    '.##...##.',
    '.#.....#.',
    '.#.....#.',
    '#########',
    '#########',
    '####.####',
    '####.####',
    '#########',
    '#########',
  ],
  qr: [
    '#######.#.#.#######',
    '#.....#..##.#.....#',
    '#.###.#.#.#.#.###.#',
    '#.###.#.##..#.###.#',
    '#.###.#..#..#.###.#',
    '#.....#.#.#.#.....#',
    '#######.#.#.#######',
    '........##.........',
    '#.##.##..#.##.#.##.',
    '.#..#..##.#..##.#.#',
    '##.#.###..##.#..##.',
    '........#.#.##.#..#',
    '#######..##.#.##.#.',
    '#.....#.#..##...###',
    '#.###.#.##.#.##.#..',
    '#.###.#..#.##.#.##.',
    '#.###.#.#.#..##..##',
    '#.....#.##.#.#.##.#',
    '#######.#.##.##.#.#',
  ],
}

export function pixel(name, { unit = 5, still = false } = {}) {
  const rows = ICONS[name]
  const width = rows[0].length
  const body = rows
    .map((row, y) => {
      let rects = ''
      for (const run of row.matchAll(/#+/g))
        rects += `<rect x="${run.index * unit}" y="${y * unit}" width="${run[0].length * unit}" height="${unit}"/>`
      return `<g class="px-row" style="transition-delay:${600 + (rows.length - 1 - y) * 40}ms">${rects}</g>`
    })
    .join('')
  return `<svg class="px${still ? ' px--still' : ''}" width="${width * unit}" height="${rows.length * unit}" viewBox="0 0 ${width * unit} ${rows.length * unit}" aria-hidden="true">${body}</svg>`
}

export const banner = (text, variant) =>
  `<div class="banner-wrap" aria-hidden="true"><span class="banner-text ${variant}">${esc(text)}</span></div>`

export const frameBorders =
  '<span class="frame-border frame-border--top" aria-hidden="true"></span><span class="frame-border frame-border--right" aria-hidden="true"></span><span class="frame-border frame-border--bottom" aria-hidden="true"></span><span class="frame-border frame-border--left" aria-hidden="true"></span>'

export const frame = (inner, variant = '') => `<div class="frame ${variant}">${frameBorders}${inner}</div>`

export const stepRow = (disc, title, body = '') =>
  `<article class="step-row"><span class="step-rule" aria-hidden="true"></span><span class="step-disc">${disc}</span><h3 class="step-title">${title}</h3>${body}</article>`

export const loading = (label = 'Chargement') =>
  `<div class="loading" role="status"><i></i><i></i><i></i><span class="sr-only">${label}</span></div>`

export const notice = (message, { quiet = false, icon = 'alert' } = {}) =>
  `<div class="notice${quiet ? ' notice--quiet' : ''}">${icon ? pixel(icon, { unit: 2, still: true }) : ''}<span>${message}</span></div>`

export const header = (role) =>
  `<header class="site-header"><button type="button" class="menu-btn" data-menu aria-haspopup="dialog"><span class="menu-glyph" aria-hidden="true"><span></span><span></span><span></span></span><span class="menu-label">Menu</span></button><span class="header-role">${esc(role)}</span></header>`

export const footer = (owner, links) =>
  `<footer class="site-footer">${banner('HOLIDAY PASS', 'banner-footer')}<div class="footer-legal-row"><p>${esc(owner)}</p><nav class="footer-links" aria-label="Informations">${links}</nav></div></footer>`

// Things below the fold draw themselves when they scroll into view. Once a
// screen is live, updates arrive already drawn.
let observer
export function settle(root = document) {
  const targets = $$('.frame, .step-row, .ticket--reward, .site-footer, .px', root)
  if (reducedMotion() || document.body.classList.contains('is-live') || !('IntersectionObserver' in window)) {
    for (const el of targets) el.classList.add('is-visible')
    return
  }
  observer ??= new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue
        const el = entry.target
        const index = el.classList.contains('step-row') ? [...el.parentNode.children].indexOf(el) : 0
        setTimeout(() => el.classList.add('is-visible'), Math.min(index, 6) * 80)
        observer.unobserve(el)
      }
    },
    { threshold: 0.15 },
  )
  for (const el of targets) observer.observe(el)
}

export function sheet(html, { slab = false, label = '' } = {}) {
  const dialog = document.createElement('dialog')
  dialog.className = 'sheet' + (slab ? ' sheet--slab' : '')
  if (label) dialog.setAttribute('aria-label', label)
  dialog.innerHTML = `<div class="sheet-inner"><div class="sheet-bar no-print"><button type="button" class="close-btn" data-close aria-label="Fermer">Fermer</button></div><div class="sheet-body">${html}</div></div>`
  document.body.append(dialog)
  dialog.addEventListener('click', (event) => {
    if (event.target.closest('[data-close]') || event.target === dialog) dialog.close()
  })
  dialog.addEventListener('close', () => dialog.remove())
  dialog.showModal()
  settle(dialog)
  return dialog
}

export function openMenu(items, foot = '') {
  const dialog = document.createElement('dialog')
  dialog.className = 'menu'
  dialog.setAttribute('aria-label', 'Menu')
  dialog.innerHTML = `<div class="menu-inner"><div class="site-header"><button type="button" class="menu-btn" data-close><span class="menu-label">Fermer</span></button></div><ul class="menu-list">${items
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
