const $ = (s) => document.querySelector(s)
const main = $('#app'),
  dialog = $('dialog')
const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ],
  )
const money = (v) =>
  (v / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 3 }) + ' DT'
const date = (v) =>
  new Date(v.replace(' ', 'T') + 'Z').toLocaleString('fr-FR', {
    dateStyle: 'short',
    timeStyle: 'short',
  })
const route = () => location.hash.slice(1) || 'accueil'
const role = () => (route() === 'gestion' ? 'admin' : 'staff')
const receiptId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('')
let version = 0,
  stream,
  student,
  receipt
function stopCamera() {
  stream?.getTracks().forEach((t) => t.stop())
  stream = null
}
async function api(url, body) {
  const res = await fetch('/api/' + url, {
    method: body ? 'POST' : 'GET',
    headers: {
      'content-type': 'application/json',
      'x-session': sessionStorage.getItem(role()) || '',
      'x-pass': localStorage.getItem('pass') || '',
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await res.json()
  if (!res.ok) {
    if (res.status === 401 && url.startsWith('team/'))
      sessionStorage.removeItem(role())
    throw Error(data.error)
  }
  return data
}
const meta = (label, closed) =>
  `<div class="meta"><span>ISC / ${label}</span><span class="status"><i></i>${closed ? 'Période de retrait' : 'Saison en cours'}</span></div>`
const icons = [
  '<rect x="2" y="5" width="20" height="15" rx="3"/><circle cx="9" cy="11" r="2"/><path d="M5 17q4-5 8 0m2-7h4m-4 4h3"/>',
  '<path d="M8 3H3v5m13-5h5v5M3 16v5h5m8 0h5v-5M3 12h18"/>',
  '<path d="M4 10h16v4H4zm2 4v7h12v-7m-6-4v11m0-11Q3 9 7 5q3-2 5 5 3-8 6-5 2 4-6 5z"/>',
]
function home(closed) {
  const saved = localStorage.getItem('pass')
  return (
    meta('Espace étudiant', closed) +
    `<section class="hero"><div><small>Le passeport étudiant</small><h1>Les vacances,<br><em>café compris.</em></h1><p>Un pass pour vos pauses au deuxième café. Cumulez vos visites et profitez d’une commande offerte en fin de saison.</p><button class="btn" id="start" ${closed && !saved ? 'disabled' : ''}>${saved ? 'Ouvrir mon passeport' : closed ? 'Inscriptions closes' : 'Créer mon passeport'} <span>↗</span></button></div><div class="ticket" aria-label="Illustration du passeport étudiant"><div class="ticketbody"><div class="row"><small>ISC · Club café</small><small>✦ Éd. vacances</small></div><h2>Holiday Pass</h2><img src="/cup.png" alt=""></div><div class="stub"><small>Passeport étudiant<br>ISC / HOLIDAY CLUB</small><div class="barcode"></div></div></div></section><div class="section"><small>Le programme</small><h2>Comment ça marche ?</h2></div><div class="cards">${[
      [
        'Créez votre pass',
        'Un prénom suffit pour recevoir votre QR code personnel.',
      ],
      [
        'Passez au café',
        'Présentez votre pass. Le serveur enregistre votre visite et le montant payé.',
      ],
      [
        'Savourez votre cadeau',
        'Dès un achat enregistré, une commande vous attend à la fin des vacances.',
      ],
    ]
      .map(
        ([title, sub], i) =>
          `<article class="card"><div class="row"><span class="glyph"><svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6">${icons[i]}</svg></span><small>Étape 0${i + 1}</small></div><h3>${title}</h3><p>${sub}</p></article>`,
      )
      .join('')}</div>`
  )
}
function modal(html) {
  $('#modal').innerHTML = html
  if (!dialog.open) dialog.showModal()
}
function action(form, fn) {
  form.onsubmit = async (e) => {
    e.preventDefault()
    const b =
      form.querySelector('[type=submit]') || form.querySelector('button')
    b.disabled = true
    try {
      await fn(new FormData(form))
    } catch (err) {
      form.querySelector('[role=alert]').textContent = err.message
    } finally {
      b.disabled = false
    }
  }
}
const alertBox = '<div role="alert" class="notice"></div>'
function join() {
  modal(
    `<form class="stack" id="join"><small>ISC Holiday Pass</small><h2>Votre passeport</h2><label>Prénom<input name="name" autocomplete="given-name" maxlength="60" required></label><label>Téléphone (facultatif)<input type="tel" name="phone" maxlength="30" autocomplete="tel"></label>${alertBox}<button type="submit">Créer mon passeport →</button></form>`,
  )
  action($('#join'), async (data) => {
    const { secret } = await api('join', Object.fromEntries(data))
    localStorage.setItem('pass', secret)
    dialog.close()
    location.hash = 'passeport'
  })
}
const reward = (p) =>
  p.redeemed
    ? 'Commande déjà retirée'
    : !p.history.length
      ? 'En attente du premier achat'
      : p.closed
        ? 'Commande offerte disponible'
        : 'Commande offerte en fin de saison'
const ledger = (rows) =>
  rows.length
    ? `<div class="scroll"><table><thead><tr><th>Date</th>${rows[0].name !== undefined ? '<th>Étudiant</th>' : ''}<th>Montant payé</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${date(r.at)}</td>${r.name !== undefined ? `<td>${esc(r.name)}</td>` : ''}<td>${money(r.amount)}</td></tr>`).join('')}</tbody></table></div>`
    : '<p class="muted">Aucun passage enregistré.</p>'
function passport(p) {
  return (
    meta('Mon passeport', p.closed) +
    `<section class="panel passgrid"><img class="qr" src="${p.qr}" alt="QR code individuel à présenter au serveur"><div><small>ISC Holiday Pass</small><h2>Bonjour, ${esc(p.name)}.</h2><p>Présentez ce code au deuxième café.</p><p><code>ISC-${p.id}</code></p><p><b>${p.history.length} visite(s)</b> · ${reward(p)}</p><a class="ghost btn" style="display:inline-block;margin-top:12px" download="ISC-Holiday-Pass.png" href="${p.qr}">Enregistrer le QR code ↓</a></div></section><section class="panel"><h2>Mes passages</h2>${ledger(p.history)}</section>`
  )
}
function login(closed) {
  main.innerHTML =
    meta('Accès équipe', closed) +
    `<form id="login" class="stack panel narrow"><small>Espace réservé</small><h2>${role() === 'admin' ? 'Administration' : 'Service café'}</h2><label>Code d’accès<input type="password" name="key" autocomplete="current-password" required></label>${alertBox}<button type="submit">Se connecter →</button></form>`
  action($('#login'), async (data) => {
    const r = role(),
      v = version
    const { session } = await api('login', { role: r, key: data.get('key') })
    sessionStorage.setItem(r, session)
    if (v === version) render()
  })
}
function teamTitle(title, closed) {
  return (
    meta('Équipe café', closed) +
    `<div class="row section"><h2>${title}</h2><button id="logout" class="ghost">Déconnexion</button></div>`
  )
}
function wireLogout() {
  $('#logout').onclick = async () => {
    const r = role()
    try {
      await api('team/logout', {})
    } finally {
      sessionStorage.removeItem(r)
      render()
    }
  }
}
async function lookup(value) {
  const id = value.trim().toUpperCase().replace(/^ISC-/, '')
  if (!/^[A-F0-9]{16}$/.test(id)) throw Error('Saisissez un code ISC valide.')
  const v = version,
    p = await api('team/student/' + id)
  if (v !== version) return
  stopCamera()
  student = p
  receipt = receiptId()
  service(p.closed)
}
async function camera() {
  stopCamera()
  const v = version,
    video = $('video')
  try {
    if (!navigator.mediaDevices?.getUserMedia)
      throw Error(
        'La caméra nécessite HTTPS. Utilisez le code du pass ci-dessous.',
      )
    const media = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' } },
      audio: false,
    })
    if (v !== version || !video.isConnected) {
      media.getTracks().forEach((t) => t.stop())
      return
    }
    stream = media
    video.hidden = false
    video.srcObject = media
    await video.play()
    const canvas = document.createElement('canvas'),
      ctx = canvas.getContext('2d', { willReadFrequently: true })
    async function frame() {
      if (stream !== media || !video.isConnected) return
      if (video.readyState >= 2) {
        canvas.width = 480
        canvas.height = Math.round((480 * video.videoHeight) / video.videoWidth)
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
        const img = ctx.getImageData(0, 0, canvas.width, canvas.height),
          code = jsQR(img.data, img.width, img.height)
        if (code) {
          stopCamera()
          video.hidden = true
          try {
            await lookup(code.data)
          } catch (err) {
            if ($('#scanMsg')) $('#scanMsg').textContent = err.message
          }
          return
        }
      }
      setTimeout(frame, 160)
    }
    frame()
  } catch (err) {
    stopCamera()
    if ($('#scanMsg'))
      $('#scanMsg').textContent =
        err.name === 'NotAllowedError'
          ? 'Accès caméra refusé. Saisissez le code du pass.'
          : err.message
  }
}
function service(closed, notice = '') {
  const p = student
  main.innerHTML =
    teamTitle('Service café', closed) +
    (p
      ? `<div class="panel narrow stack"><small>Passeport identifié</small><h2>${esc(p.name)}</h2><div>${p.history.length} visite(s) · ${reward(p)}</div>${notice ? `<strong role="status">${notice}</strong>` : ''}${closed ? (p.history.length && !p.redeemed ? `<form class="stack" id="redeem">${alertBox}<button type="submit">Confirmer la remise de la commande</button></form>` : '') : `<form class="stack" id="pay"><label>Montant payé (DT)<input inputmode="decimal" type="number" min=".001" step=".001" max="100000" name="amount" required></label>${alertBox}<button type="submit">Enregistrer le paiement</button></form>`}<button id="another" class="ghost">Scanner un autre pass</button></div>`
      : `<section class="panel narrow stack"><small>Contrôle du passeport</small><h2>Scanner un pass</h2><p>Visez le QR code présenté par l’étudiant.</p><button id="camera">Ouvrir la caméra</button><video hidden playsinline muted></video><div role="alert" id="scanMsg"></div><form class="stack" id="manual"><label>Ou saisir le numéro du pass<input name="id" placeholder="ISC-…" required></label>${alertBox}<button class="ghost" type="submit">Rechercher le pass</button></form></section>`)
  wireLogout()
  if (!p) {
    $('#camera').onclick = camera
    action($('#manual'), (d) => lookup(d.get('id')))
    return
  }
  $('#another').onclick = () => {
    student = null
    render()
  }
  function save(form, path, body, msg) {
    action(form, async (d) => {
      const v = version,
        result = await api('team/student/' + p.id + '/' + path, body(d))
      if (v === version) {
        student = result
        receipt = receiptId()
        service(result.closed, msg)
      }
    })
  }
  if ($('#pay'))
    save(
      $('#pay'),
      'visit',
      (d) => ({ receipt, amount: Math.round(Number(d.get('amount')) * 1000) }),
      'Paiement enregistré.',
    )
  if ($('#redeem'))
    save($('#redeem'), 'redeem', () => ({}), 'Commande offerte retirée.')
}
function dashboard(d) {
  const s = d.students,
    visits = d.ledger.length,
    buyers = s.filter((r) => r.visits),
    returns = buyers.filter((r) => r.visits > 1).length
  main.innerHTML =
    teamTitle('Tableau de bord', d.closed) +
    `<div class="metrics">${[
      ['Inscrits', s.length],
      ['Visites', visits],
      [
        'Taux de retour',
        (buyers.length ? Math.round((100 * returns) / buyers.length) : 0) +
          ' %',
      ],
      ['Total enregistré', money(s.reduce((n, r) => n + r.total, 0))],
      ['Commandes retirées', s.filter((r) => r.redeemed).length],
    ]
      .map(
        ([k, v]) =>
          `<div class="metric"><small>${k}</small><strong>${v}</strong></div>`,
      )
      .join(
        '',
      )}</div><p class="muted">Le taux de retour compte les acheteurs venus au moins deux fois.</p><section class="panel"><h2>Profils étudiants</h2><label>Rechercher un étudiant<input type="search" id="search" placeholder="Prénom, téléphone ou numéro de pass"></label><div id="profiles" class="scroll"></div></section><section class="panel"><h2>Historique des paiements</h2>${ledger(d.ledger)}</section><section class="panel stack"><h2>Fin des vacances</h2><p>${d.closed ? 'Les commandes offertes peuvent être retirées au café.' : 'La clôture arrête les inscriptions et les paiements et ouvre le retrait des commandes offertes.'}</p>${d.closed ? '' : '<button id="closeSeason">Clôturer la saison</button>'}</section>`
  wireLogout()
  function profiles() {
    const q = $('#search').value.toLowerCase(),
      matches = s.filter((r) =>
        [r.name, r.phone, 'ISC-' + r.id].join(' ').toLowerCase().includes(q),
      )
    $('#profiles').innerHTML = matches.length
      ? `<table><tr><th>Étudiant</th><th>Téléphone</th><th>Visites</th><th>Total</th><th>Commande offerte</th></tr>${matches.map((r) => `<tr><td>${esc(r.name)}<br><code>ISC-${r.id}</code></td><td>${esc(r.phone) || '—'}</td><td>${r.visits}</td><td>${money(r.total)}</td><td>${r.redeemed ? 'Retirée' : !r.visits ? '—' : d.closed ? 'Disponible' : 'Fin de saison'}</td></tr>`).join('')}</table>`
      : '<p>Aucun profil.</p>'
  }
  profiles()
  $('#search').oninput = profiles
  if ($('#closeSeason'))
    $('#closeSeason').onclick = () => {
      modal(
        `<form id="confirm" class="stack"><h2>Clôturer la saison ?</h2><p>Cette action est définitive. Les étudiants ayant effectué un achat pourront retirer leur commande offerte.</p>${alertBox}<button type="submit">Confirmer la clôture</button></form>`,
      )
      action($('#confirm'), async () => {
        await api('team/admin/close', {})
        dialog.close()
        render()
      })
    }
}
async function render() {
  const v = ++version,
    r = route()
  stopCamera()
  student = null
  if (dialog.open) dialog.close()
  document
    .querySelectorAll('nav a')
    .forEach((a) =>
      a.classList.toggle(
        'active',
        a.hash === '#' + (r === 'passeport' ? 'accueil' : r),
      ),
    )
  try {
    const { closed } = await api('season')
    if (v !== version) return
    if (r === 'passeport') {
      const p = await api('me')
      if (v === version) main.innerHTML = passport(p)
    } else if (['service', 'gestion'].includes(r)) {
      if (!sessionStorage.getItem(role())) login(closed)
      else if (r === 'service') service(closed)
      else {
        const d = await api('team/admin')
        if (v === version) dashboard(d)
      }
    } else {
      main.innerHTML = home(closed)
      $('#start').onclick = () =>
        localStorage.getItem('pass') ? (location.hash = 'passeport') : join()
    }
  } catch (err) {
    if (v !== version) return
    main.innerHTML = `<section class="panel stack"><h2>Accès indisponible</h2><p>${esc(err.message)}</p><button id="again">Réessayer</button><a href="#accueil">Retour à l’accueil</a></section>`
    $('#again').onclick = render
  }
}
window.addEventListener('hashchange', render)
window.addEventListener('pagehide', stopCamera)
render()
