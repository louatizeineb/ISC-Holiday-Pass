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
function login(closed,demo) {
  main.innerHTML =
    meta('Accès équipe', closed) +
    `<form id="login" class="stack panel narrow"><small>Espace réservé</small><h2>Espace équipe</h2><label>Code d’accès<input type="password" name="key" autocomplete="current-password" required></label>${alertBox}<button type="submit">Se connecter →</button></form>`
  if(demo){
    $('#login').innerHTML=`<small>Démonstration locale</small><h2>Espace équipe</h2><button name="key" value="service-demo">Ouvrir le service</button><button class="ghost" name="key" value="admin-demo">Ouvrir l’administration</button>${alertBox}`
  }
  action($('#login'), async (data) => {
    const v = version
    const { session, role } = await api('login', { key: data.get('key').trim() })
    sessionStorage.setItem('teamSession', session)
    location.hash = role === 'admin' ? 'gestion' : 'service'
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
    try {
      await teamApi('team/logout', {})
    } finally {
      sessionStorage.removeItem('teamSession')
      render()
    }
  }
}
async function lookup(value) {
  const id = value.trim().toUpperCase().replace(/^ISC-/, '')
  if (!/^[A-F0-9]{16}$/.test(id)) throw Error('Saisissez un code ISC valide.')
  const v = version,
    p = await teamApi('team/student/' + id + '/scan', {})
  if (v !== version) return
  stopCamera()
  student = p
  receipt = receiptId()
  service(p.closed)
}
let decoder
function loadDecoder(){
 if(!decoder)decoder=new Promise((resolve,reject)=>{
  const script=document.createElement('script')
  script.src='/vendor/jsqr.js'
  script.onload=resolve
  script.onerror=()=>{script.remove();decoder=null;reject(Error('Lecteur indisponible. Saisissez le numéro du pass.'))}
  document.head.append(script)
 })
 return decoder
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
    await loadDecoder()
    if(v!==version || !video.isConnected)return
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
    if ($('#fallback')) $('#fallback').open = true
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
      ? `<div class="panel narrow stack"><h2>${esc(p.name)}</h2><div>${p.history.length} visite(s) · ${money(p.total)} · ${reward(p)}${p.history[0]?.items.length ? '<p>Dernière commande : ' + itemsLabel(p.history[0]) + '</p>' : ''}</div>${notice ? `<strong role="status">${notice}</strong>` : ''}${!p.remaining && !p.redeemed ? `<form class="stack" id="redeem">${alertBox}<button type="submit">Remettre l’article offert</button></form>` : ''}${closed || notice ? '' : `<form class="stack" id="pay"><label>Montant payé (DT)<input inputmode="decimal" type="number" min=".001" step=".001" max="100000" name="amount" required></label><details id="order-items"><summary>Ajouter des articles</summary><fieldset class="order-menu"><legend>Articles consommés</legend>${p.menu.map((item) => `<label>${esc(item.name)} · ${money(item.price)}<input aria-label="Quantité : ${esc(item.name)}" type="number" min="0" max="99" step="1" inputmode="numeric" placeholder="0" data-item="${item.id}" name="${item.id}"></label>`).join('')}</fieldset></details>${alertBox}<button type="submit">Enregistrer le paiement</button></form>`}<button id="another" class="${notice ? '' : 'ghost'}">Scanner le prochain pass</button></div>`
      : `<section class="panel narrow stack"><h2>Enregistrer une visite</h2><button id="camera">Scanner le QR code</button><video hidden playsinline muted></video><div role="alert" id="scanMsg"></div><details id="fallback"><summary>Saisir un code manuellement</summary><form class="stack" id="manual"><label>Numéro du pass<input name="id" placeholder="ISC-…" required></label>${alertBox}<button class="ghost" type="submit">Rechercher le pass</button></form></details></section>`)
  wireLogout()
  if (!p) {
    $('#camera').onclick = camera
    action($('#manual'), (d) => lookup(d.get('id')))
    return
  }
  $('#another').onclick = () => {
    version++
    student = null
    service(closed)
    camera()
  }
  const pay = $('#pay')
  if (pay)
    pay.oninput = (e) => {
      if (!e.target.dataset.item) return
      const sum = p.menu.reduce(
        (total, item) =>
          total + item.price * Number(pay.elements[item.id].value || 0),
        0,
      )
      pay.elements.amount.value = sum ? (sum / 1000).toString() : ''
    }
  function save(form, path, body, msg) {
    action(form, async (d) => {
      const v = version,
        payload = body(d),
        result = await teamApi('team/student/' + p.id + '/' + path, payload)
      if (v === version) {
        student = result
        receipt = receiptId()
        service(
          result.closed,
          path === 'visit' ? money(payload.amount) + ' · ' + msg : msg,
        )
      }
    })
  }
  if ($('#pay'))
    save(
      $('#pay'),
      'visit',
      (d) => ({
        receipt,
        amount: Math.round(Number(d.get('amount')) * 1000),
        items: Object.fromEntries(
          p.menu
            .filter((x) => Number(d.get(x.id)) > 0)
            .map((x) => [x.id, Number(d.get(x.id))]),
        ),
      }),
      'Paiement enregistré.',
    )
  if ($('#redeem'))
    save($('#redeem'), 'redeem', () => ({}), 'Article offert retiré.')
}
function dashboard(d) {
  const s = d.students,
    visits = d.ledger.length,
    buyers = s.filter((r) => r.visits),
    returns = buyers.filter((r) => r.visits > 1).length,
    revenue = s.reduce((sum, r) => sum + r.total, 0),
    isc = s.filter((r) => r.source === 'isc'),
    transferred = isc.filter((r) => r.visits > 0).length
  const percent = (n, total) =>
    total ? Math.round((100 * n) / total) + ' %' : '—'
  const cards=rows=>rows.map(([label,value,note])=>`<div class="metric"><small>${label}</small><strong>${value}</strong>${note?`<p>${note}</p>`:''}</div>`).join('')
  main.innerHTML = teamTitle('Tableau de bord',d.closed)+
    `<section class="report"><div class="row"><h2>Cette saison</h2><button id="refresh" class="ghost">Actualiser ↻</button></div><div class="metrics">${cards([
      ['Ventes enregistrées',money(revenue)],['Visites payées',visits],['Pass créés',s.length],['Transfert ISC',percent(transferred,isc.length),transferred+' sur '+isc.length+' inscrits via le lien ISC']
    ])}</div><details class="more-metrics"><summary>Fidélité et panier moyen</summary><div class="metrics">${cards([
      ['Panier moyen',visits?money(revenue/visits):'—'],['Visites par acheteur',buyers.length?(visits/buyers.length).toLocaleString('fr-FR',{maximumFractionDigits:1}):'—'],['Acheteurs revenus',percent(returns,buyers.length),'Au moins deux visites']
    ])}</div></details></section>
    <section class="panel"><h2>Derniers pass scannés</h2><div id="activity" aria-live="polite"></div></section><section class="panel"><div class="row"><h2>Visites par jour</h2><label>Période <select id="window"><option value="7">7 jours</option><option value="30">30 jours</option></select></label></div><div id="trend"></div></section>
    <details class="panel"><summary>Suivi des récompenses</summary><small>Palier de fidélité · ${d.target} visites</small><h2>Articles offerts</h2><div class="rewardCounts"><span><b>${s.filter((r) => !r.redeemed && r.visits === d.target - 1).length}</b> à une visite du palier</span><span><b>${s.filter((r) => !r.redeemed && r.visits >= d.target).length}</b> à remettre</span><span><b>${s.filter((r) => r.redeemed).length}</b> déjà remis</span></div></details>
    <details class="panel"><summary>Inscription au comptoir ISC</summary><div class="stack"><p>Partagez ce lien au premier café pour mesurer combien de ses inscrits passent au deuxième.</p><input readonly aria-label="Lien d’inscription ISC" value="${esc(location.origin)}/?origine=isc" onclick="this.select()"><form id="signup-sign" class="stack">${alertBox}<button type="submit" class="ghost">Afficher l’affiche à imprimer</button></form></div></details><details class="panel"><summary>Profils étudiants</summary><div class="stack"><label>Récompense <select id="rewardFilter"><option value="all">Tous les profils</option><option value="ready">Article à remettre</option><option value="near">Une visite restante</option><option value="collected">Article déjà remis</option></select></label><label>Rechercher un étudiant<input type="search" id="search" placeholder="Prénom, téléphone ou numéro de pass"></label><div id="profiles" class="scroll"></div></div></details><details class="panel"><summary>Historique des paiements</summary><div class="stack">${ledger(d.ledger)}</div></details><details class="panel"><summary>Fin des vacances</summary><div class="stack"><p>${d.closed ? 'Les articles offerts peuvent être retirés au café.' : 'La clôture arrête les inscriptions et les paiements. Les articles déjà débloqués restent disponibles.'}</p>${d.closed ? '' : '<button id="closeSeason">Clôturer la saison</button>'}</div></details>`
  wireLogout()
  action($('#signup-sign'), async () => {
    const v = version
    const { qr, url } = await teamApi('team/admin/signup-sign', {
      origin: location.origin,
    })
    if (v !== version) return
    modal(
      `<article class="counter-sign"><small>ISC Holiday Pass</small><h2>Votre pause café offerte</h2><p>Scannez pour créer votre pass. Après ${d.target} visites payantes au deuxième café, un article vous est offert.</p><img src="${qr}" alt="QR d’inscription"><p class="sign-url">${esc(url)}</p></article><div class="sign-actions">${['localhost', '127.0.0.1', '[::1]'].includes(location.hostname) ? '<p>Ce lien est local. Ouvrez le site depuis son adresse publique avant d’imprimer pour les étudiants.</p>' : ''}<button id="print-sign">Imprimer l’affiche</button></div>`,
    )
    $('#print-sign').onclick = () => window.print()
  })
  const activity = $('#activity')
  async function updateActivity() {
    if (!activity.isConnected) return
    try {
      const scans = await teamApi('team/admin/activity')
      const html =
        scans
          .map(
            (row) =>
              `<button type="button" class="customer-link" data-customer="${row.id}">${esc(row.name)} <span>${new Date(row.scanned).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })} →</span></button>`,
          )
          .join('') || '<p>Les étudiants apparaissent ici dès leur scan.</p>'
      if (activity.dataset.content !== html) {
        activity.innerHTML = html
        activity.dataset.content = html
      }
    } catch {
      activity.textContent = 'Activité momentanément indisponible.'
      delete activity.dataset.content
    }
    if (activity.isConnected) setTimeout(updateActivity, 2000)
  }
  updateActivity()
  async function customerClick(event) {
    const id = event.target.closest('[data-customer]')?.dataset.customer
    if (!id) return
    const v = version
    try {
      const p = await teamApi('team/admin/customer/' + id)
      if (v !== version) return
      const counts = new Map()
      for (const order of p.history)
        for (const item of order.items)
          counts.set(item.name, (counts.get(item.name) || 0) + item.qty)
      const favorite = [...counts].sort((a, b) => b[1] - a[1])[0]
      modal(
        `<h2>${esc(p.name)}</h2><p>${p.history.length} visite(s) · ${money(p.total)} dépensés</p><p>Panier moyen : ${p.history.length ? money(p.total / p.history.length) : '—'} · Amis inscrits : ${p.invited}</p><p>Article le plus commandé : ${favorite ? esc(favorite[0]) : '—'}</p><p>${reward(p)}</p><form id="note" class="stack"><label>Note interne au café<textarea name="note" maxlength="400">${esc(p.note)}</textarea></label>${alertBox}<button type="submit">Enregistrer la note</button></form><details><summary>Commandes</summary>${ledger(p.history)}</details>`,
      )
      action($('#note'), async (data) => {
        await teamApi('team/admin/customer/' + id, { note: data.get('note') })
        dialog.close()
      })
    } catch (err) {
      if (v === version) modal('<p>' + esc(err.message) + '</p>')
    }
  }
  activity.onclick = customerClick
  $('#profiles').onclick = customerClick
  $('#refresh').onclick = render
  function plot() {
    const count = Number($('#window').value)
    const days = new Map()
    for (let i = count - 1; i >= 0; i--) {
      const day = new Date()
      day.setDate(day.getDate() - i)
      days.set(day.toLocaleDateString('fr-FR'), {
        label: day.toLocaleDateString('fr-FR', {
          day: 'numeric',
          month: 'short',
        }),
        visits: 0,
        total: 0,
      })
    }
    for (const entry of d.ledger) {
      const key = new Date(entry.at.replace(' ', 'T') + 'Z').toLocaleDateString(
        'fr-FR',
      )
      const day = days.get(key)
      if (day) {
        day.visits++
        day.total += entry.amount
      }
    }
    const values = [...days.values()]
    const peak = values.reduce((best, day) =>
      day.visits > best.visits ? day : best,
    )
    const describe = (day) =>
      day.label + ' · ' + day.visits + ' visite(s) · ' + money(day.total)
    $('#trend').innerHTML =
      `<p id="readout" aria-live="polite">${peak.visits ? 'Pic : ' + describe(peak) : 'Aucune visite sur cette période.'}</p><div class="bars">${values.map((day) => `<button aria-label="${describe(day)}" title="${describe(day)}" style="--bar:${(100 * day.visits) / (peak.visits || 1)}%"></button>`).join('')}</div><div class="row"><small>${values[0].label}</small><small>${values.at(-1).label}</small></div>`
    document.querySelectorAll('.bars button').forEach((bar, i) => {
      const inspect = () => ($('#readout').textContent = describe(values[i]))
      bar.onfocus = inspect
      bar.onpointerenter = inspect
      bar.onclick = inspect
    })
  }
  $('#window').onchange = plot
  plot()
  function profiles() {
    const q = $('#search').value.toLowerCase(),
      matches = s
        .filter((r) => {
          switch ($('#rewardFilter').value) {
            case 'near':
              return !r.redeemed && r.visits === d.target - 1
            case 'ready':
              return !r.redeemed && r.visits >= d.target
            case 'collected':
              return Boolean(r.redeemed)
            default:
              return true
          }
        })
        .filter((r) =>
          [r.name, r.phone, 'ISC-' + r.id].join(' ').toLowerCase().includes(q),
        )
    $('#profiles').innerHTML = matches.length
      ? `<table><tr><th>Étudiant</th><th>Téléphone</th><th>Visites</th><th>Total</th><th>Article offert</th></tr>${matches.map((r) => `<tr><td><button class="ghost" data-customer="${r.id}">${esc(r.name)}</button><br>${passNumber(r.id)}</td><td>${esc(r.phone) || '—'}</td><td>${r.visits}</td><td>${money(r.total)}</td><td>${r.redeemed ? 'Retiré' : r.visits < d.target ? 'Objectif non atteint' : 'Disponible'}</td></tr>`).join('')}</table>`
      : '<p>Aucun profil.</p>'
  }
  profiles()
  $('#search').oninput = profiles
  $('#rewardFilter').onchange = profiles
  if ($('#closeSeason'))
    $('#closeSeason').onclick = () => {
      modal(
        `<form id="confirm" class="stack"><h2>Clôturer la saison ?</h2><p>Cette action est définitive. Les étudiants ayant atteint le nombre de visites requis pourront retirer leur article offert.</p>${alertBox}<button type="submit">Confirmer la clôture</button></form>`,
      )
      action($('#confirm'), async () => {
        await teamApi('team/admin/close', {})
        dialog.close()
        render()
      })
    }
}

async function teamApi(url, body) {
  try {
    return await api(url, body, {
      'x-session': sessionStorage.getItem('teamSession') || '',
    })
  } catch (err) {
    if (err.status === 401) {
      sessionStorage.removeItem('teamSession')
      render()
    }
    throw err
  }
}
async function render() {
  const v = ++version
  stopCamera()
  student = null
  if (dialog.open) dialog.close()
  const nav = $('nav')
  nav.innerHTML = ''
  main.innerHTML = ''
  try {
    const { closed,demo } = await api('season')
    let simulator=$('#simulatorLink')
    if(demo && !simulator){simulator=document.createElement('a');simulator.id='simulatorLink';simulator.href='/simulation';simulator.target='_blank';simulator.rel='noopener';simulator.textContent='Simuler le téléphone ↗';$('.head').append(simulator)}
    if (v !== version) return
    if (!sessionStorage.getItem('teamSession')) return login(closed,demo)
    const { role } = await teamApi('team/session')
    if (v !== version) return
    const report = role === 'admin' && location.hash !== '#service'
    nav.innerHTML =
      '<a href="#service">Scanner un pass</a>' +
      (role === 'admin' ? '<a href="#gestion">Tableau de bord</a>' : '')
    nav
      .querySelector(report ? '[href="#gestion"]' : '[href="#service"]')
      .classList.add('active')
    if (report) {
      const d = await teamApi('team/admin')
      if (v === version) dashboard(d)
    } else service(closed)
  } catch (err) {
    if (v !== version) return
    main.textContent = err.message
    const b = document.createElement('button')
    b.textContent = 'Réessayer'
    b.onclick = render
    main.append(b)
  }
}
window.addEventListener('hashchange', render)
window.addEventListener('pagehide', stopCamera)
render()
