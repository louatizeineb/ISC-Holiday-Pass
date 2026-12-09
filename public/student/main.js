import { $, api, esc, header, loading, notice, openMenu, settle, sheet, toast, footer, banner } from '/shared/core.js'
import { home, wireHome, recover, wireRecover } from '/student/home.js'
import { pass, wirePass, announce } from '/student/pass.js'

const app = $('#app')
const params = new URLSearchParams(location.search)

let current // the pass on screen, or undefined
let watching = false
let retryIn = 0
let token = 0

// The first release kept the pass in localStorage. Hand it to the server
// once so it becomes a cookie that survives a storage purge.
function legacyHeaders() {
  try {
    const secret = localStorage.getItem('pass')
    return secret ? { 'x-pass': secret } : {}
  } catch {
    return {}
  }
}
function forgetLegacy() {
  try {
    localStorage.removeItem('pass')
  } catch {}
}

const fetchPass = () => api('me', undefined, legacyHeaders())

function show(html) {
  app.innerHTML = html
  settle(app)
  requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.add('is-live')))
}

async function render({ fresh = false } = {}) {
  const run = ++token
  if (fresh) {
    document.body.classList.remove('is-live')
    app.innerHTML = loading()
  }
  try {
    const next = await fetchPass()
    if (run !== token) return
    forgetLegacy()
    retryIn = 0
    const before = current
    current = next
    const scroll = window.scrollY
    show(header('Étudiant') + pass(next))
    wirePass(next, { forget })
    if (before) {
      window.scrollTo(0, scroll)
      announce(before, next)
    }
    watch()
  } catch (error) {
    if (run !== token) return
    if (error.status === 401) {
      current = undefined
      forgetLegacy()
      return renderWelcome()
    }
    // A pass already on screen stays there through a redeploy or a tunnel:
    // the QR code must still be showable at the counter.
    if (current && !fresh) {
      retryIn = Math.min((retryIn || 1500) * 2, 30000)
      return setTimeout(() => current && render(), retryIn)
    }
    current = undefined
    showError(error)
  }
}

async function renderWelcome() {
  const run = ++token
  try {
    const info = await api('public')
    if (run !== token) return
    if (location.hash === '#retrouver') {
      show(header('Étudiant') + recover(info))
      wireRecover({ onDone: () => render({ fresh: true }), code: params.get('code'), replaces: info.hasPass })
      params.delete('code')
    } else {
      show(header('Étudiant') + home(info))
      wireHome(info, {
        invite: params.get('invitation'),
        source: params.get('origine'),
        onDone: () => render({ fresh: true }),
      })
    }
  } catch (error) {
    if (run === token) showError(error)
  }
}

function showError(error) {
  show(
    header('Étudiant') +
      `<main><section class="hero">${banner('HOLIDAY PASS', 'banner-hero')}<div class="hero-inner"><h1 class="hero-title">Oups</h1><div class="form">${notice(esc(error.message))}<div class="ticket-group"><button type="button" class="ticket is-inverted" id="again"><span class="ticket-heading">Réessayer</span></button></div></div></div></section></main>` +
      footer('ISC Holiday Pass', '<a href="/confidentialite"><span class="underline-link">Confidentialité</span></a>'),
  )
  $('#again').onclick = () => render({ fresh: true })
}

async function watch() {
  if (watching || !current) return
  watching = true
  try {
    while (current) {
      const state = await api('me/changes?since=' + encodeURIComponent(current.revision))
      if (!current) break
      if (state.revision !== current.revision) await render()
    }
  } catch {
    setTimeout(() => current && render(), 2500)
  } finally {
    watching = false
  }
}

function forget() {
  const dialog = sheet(
    `<h2 class="section-title">Retirer le pass de cet appareil ?</h2><p class="section-note">Vos visites et vos récompenses restent enregistrées. Pour retrouver le pass ici ou ailleurs, demandez un code au comptoir.</p><div class="ticket-group"><button type="button" class="ticket is-inverted" id="confirmForget"><span class="ticket-heading">Retirer le pass</span><span class="ticket-note">de cet appareil seulement</span></button></div><button type="button" class="link" data-close><span>Garder mon pass</span></button>`,
    { label: 'Retirer le pass' },
  )
  $('#confirmForget', dialog).onclick = async () => {
    try {
      await api('me/forget', {})
      forgetLegacy()
      current = undefined
      dialog.close()
      history.replaceState(null, '', '/')
      render({ fresh: true })
    } catch (error) {
      toast(esc(error.message))
    }
  }
}

document.addEventListener('click', (event) => {
  if (!event.target.closest('[data-menu]')) return
  if (current)
    openMenu(
      [
        { href: '#app', label: 'Mon pass' },
        { href: '#carte', label: 'Ma carte' },
        { href: '#cafe', label: 'Le café' },
        { href: '#passages', label: 'Mes passages' },
        { href: '#inviter', label: 'Inviter un ami' },
        { href: '/confidentialite', label: 'Confidentialité' },
        { act: 'forget', label: 'Retirer ce pass', run: forget },
      ],
      'Pass n° ISC-' + esc(current.id),
    )
  else
    openMenu([
      { href: '/#formulaire', label: 'Créer mon pass' },
      { href: '/#recompenses', label: 'Les récompenses' },
      { href: '/#retrouver', label: 'J’ai déjà un pass' },
      { href: '/confidentialite', label: 'Confidentialité' },
    ])
})

window.addEventListener('hashchange', () => {
  if (!current && (location.hash === '#retrouver' || location.hash === '' || location.hash === '#formulaire'))
    renderWelcome()
})
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && current && !$('dialog[open]')) render()
})

// A recovery link from the counter works even when this browser already
// holds another pass.
if (params.get('code')) {
  history.replaceState(null, '', '/#retrouver')
  renderWelcome()
} else render()
