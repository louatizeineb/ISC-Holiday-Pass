import { $, alertSlot, api, esc, hero, header, loading, notice, openMenu, strip, submit } from '/shared/core.js'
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
  window.scrollTo(0, 0)
  requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.add('is-live')))
}

function login(demo) {
  mount(
    `<header class="topbar"><span class="topbar-title">Équipe</span></header>
    <main>
      ${hero('Espace équipe', demo ? 'Démonstration locale : choisissez un rôle.' : 'Saisissez le code du service ou celui du gérant.')}
      ${strip}
      <section class="section">
      <form class="form" id="login" style="margin-top:0">
        ${
          demo
            ? `${alertSlot}<button type="submit" class="btn" name="key" value="service-demo">Ouvrir le service<small>scanner et encaisser</small></button>
               <button type="submit" class="btn btn--ink" name="key" value="admin-demo">Ouvrir la gestion<small>tableau de bord et réglages</small></button>`
            : `<label class="field" for="key">Code d’accès
                 <input id="key" name="key" type="password" autocomplete="current-password" enterkeyhint="go" required />
               </label>
               ${alertSlot}
               <button type="submit" class="btn">Entrer</button>`
        }
      </form>
      </section>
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
      mount(`${header(admin ? 'Comptoir, gérant' : 'Comptoir')}<div id="view" style="display:contents"></div>`, 'phone')
      unmount = mountScanner($('#view'), { demo: session.demo })
    }
  } catch (error) {
    if (run !== token) return
    mount(
      `<main class="section"><h1 class="section-title">Oups</h1><div class="form">${notice(esc(error.message))}<button type="button" class="btn" id="again">Réessayer</button></div></main>`,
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
