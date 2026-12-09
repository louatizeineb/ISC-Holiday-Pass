import { $, alertSlot, api, banner, esc, frameBorders, header, loading, notice, openMenu, pixel, settle, submit } from '/shared/core.js'
import { onExpired } from '/team/api.js'
import { mountScanner } from '/team/scanner.js'

const app = $('#app')
let session // { role, demo }
let unmount = () => {}
let token = 0

onExpired(() => {
  if (!session) return
  session = undefined
  render()
})

function mount(html, layout) {
  unmount()
  unmount = () => {}
  app.className = layout
  document.body.classList.remove('is-live')
  app.innerHTML = html
  settle(app)
  window.scrollTo(0, 0)
  requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.add('is-live')))
}

function login(demo) {
  mount(
    `<header class="site-header slab"><span class="menu-label">Équipe</span><span class="header-role">Accès réservé</span></header>
    <main class="scan">
      ${banner('ÉQUIPE', 'scan-banner')}
      <form class="scan-pad form" id="login">
        <div class="frame frame--left" style="margin:0">${frameBorders}
          ${pixel('lock', { unit: 4 })}
          <h1 class="frame-title frame-title--big" style="margin-top:20px">Espace équipe</h1>
          <p class="frame-note">${demo ? 'Démonstration locale : choisissez un rôle.' : 'Saisissez le code du service ou celui du gérant.'}</p>
        </div>
        ${
          demo
            ? `${alertSlot}<button type="submit" class="ticket ticket--wide" name="key" value="service-demo"><span class="ticket-heading">Ouvrir le service</span><span class="ticket-note">scanner et encaisser</span></button>
               <button type="submit" class="ticket ticket--wide" name="key" value="admin-demo"><span class="ticket-heading">Ouvrir la gestion</span><span class="ticket-note">tableau de bord et réglages</span></button>`
            : `<label class="field" for="key">Code d’accès
                 <input id="key" name="key" type="password" autocomplete="current-password" enterkeyhint="go" required />
               </label>
               ${alertSlot}
               <button type="submit" class="ticket ticket--wide"><span class="ticket-heading">Entrer</span></button>`
        }
      </form>
    </main>`,
    'phone',
  )
  submit($('#login'), async (data) => {
    const key = String(data.get('key') || '').trim()
    if (!key) throw Error('Saisissez votre code.')
    const { role } = await api('login', { key })
    location.hash = role === 'admin' ? 'tableau' : 'scanner'
    render()
  })
}

function menu() {
  const view = location.hash || '#scanner'
  const admin = session.role === 'admin'
  openMenu(
    [
      { href: '#scanner', label: 'Scanner', current: view === '#scanner' },
      ...(admin
        ? [
            { href: '#tableau', label: 'Tableau de bord', current: view === '#tableau' },
            { href: '#reglages', label: 'Réglages', current: view === '#reglages' },
          ]
        : []),
      ...(session.demo ? [{ href: '/simulation', label: 'Simulation' }] : []),
      {
        act: 'logout',
        label: 'Se déconnecter',
        run: async () => {
          await api('team/logout', {}).catch(() => {})
          session = undefined
          render()
        },
      },
    ],
    admin ? 'Connecté en tant que gérant.' : 'Connecté au service.',
  )
}

async function render() {
  const run = ++token
  try {
    if (!session) {
      app.innerHTML = loading()
      try {
        session = await api('team/session')
      } catch (error) {
        if (error.status !== 401) throw error
        const info = await api('public')
        if (run === token) login(info.demo)
        return
      }
      if (run !== token) return
    }
    const admin = session.role === 'admin'
    const view = admin ? location.hash || '#tableau' : '#scanner'
    if (view === '#tableau' && admin) {
      const { mountDashboard } = await import('/team/dashboard.js')
      if (run !== token) return
      mount(header('Gérant') + '<main id="view">' + loading() + '</main>', 'wide')
      unmount = mountDashboard($('#view'))
    } else if (view === '#reglages' && admin) {
      const { mountSettings } = await import('/team/settings.js')
      if (run !== token) return
      mount(header('Gérant') + '<main id="view">' + loading() + '</main>', 'wide')
      unmount = mountSettings($('#view'))
    } else {
      mount(`<div class="slab">${header(admin ? 'Gérant' : 'Service')}</div><div id="view" style="display:contents"></div>`, 'phone')
      unmount = mountScanner($('#view'), { demo: session.demo })
    }
  } catch (error) {
    if (run !== token) return
    mount(
      `<main class="section"><h1 class="section-title">Oups</h1><div class="form">${notice(esc(error.message))}<button type="button" class="ticket is-inverted" id="again"><span class="ticket-heading">Réessayer</span></button></div></main>`,
      'phone',
    )
    $('#again').onclick = render
  }
}

document.addEventListener('click', (event) => {
  if (event.target.closest('[data-menu]') && session) menu()
})
window.addEventListener('hashchange', render)
render()
