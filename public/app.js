function home(closed, target) {
  if (closed)
    return '<section class="panel"><h1>Inscriptions closes</h1><p>La saison Holiday Pass est terminée.</p></section>'
  return `<section class="hero signup"><div><h1>${target} ${target === 1 ? 'visite' : 'visites'},<br><em>un article offert.</em></h1><p>Présentez votre QR code à chaque achat au deuxième café.</p></div>
  <form id="join" class="stack"><h2>Créer mon pass</h2><label>Prénom<input name="name" autocomplete="given-name" maxlength="60" required></label><details><summary>Ajouter un téléphone (facultatif)</summary><input type="tel" name="phone" aria-label="Téléphone" maxlength="30" autocomplete="tel"></details>${alertBox}<button type="submit">Obtenir mon QR code →</button></form></section>`
}
function join() {
  action($('#join'), async (data) => {
    const { secret } = await api('join', {
      ...Object.fromEntries(data),
      invite: new URLSearchParams(location.search).get('invitation'),
      source: new URLSearchParams(location.search).get('origine'),
    })
    localStorage.setItem('pass', secret)
    render()
  })
}
let passRevision,
  lastScan,
  watching = false
function passport(p) {
  const recent = p.history[0]
  const arrived =
    p.scanned && Date.now() - Date.parse(p.scanned) < 10 * 60 * 1000
  const hello = arrived
    ? p.history.length
      ? 'Heureux de vous revoir'
      : 'Bienvenue au café'
    : p.history.length
      ? 'Bon retour'
      : 'Bienvenue'
  const link = new URL('/', location.origin)
  link.searchParams.set('invitation', p.referral)
  return `<section class="panel passgrid customer-pass"><button id="present" class="show-pass"><img class="qr" src="${p.qr}" alt=""><span>Agrandir mon QR code ↗</span></button>
 <div><small>Mon Holiday Pass</small><h2>${hello}, ${esc(p.name)}.</h2><p aria-live="polite">${arrived ? 'Votre pass a été reconnu au comptoir.' : 'Présentez votre QR code au comptoir.'}</p>${passNumber(p.id)}<p class="perk"><b>${reward(p)}</b></p><progress aria-label="Progression des visites" value="${Math.min(p.history.length, p.target)}" max="${p.target}"></progress><div class="pass-stats"><span><b>${p.history.length}</b> visites</span><span><b>${money(p.total)}</b> dépensés</span></div><a download="ISC-Holiday-Pass.png" href="${p.qr}">Enregistrer le QR code ↓</a></div></section>
 <section class="panel"><h2>Ma dernière commande</h2>${recent ? `<p><strong>${recent.items.length ? itemsLabel(recent) : 'Achat au café'}</strong></p><p>${date(recent.at)} · ${money(recent.amount)}</p>` : '<p>Votre première commande apparaîtra ici après le paiement.</p>'}</section>
 <details class="panel" id="carte"><summary>La carte du café</summary><div class="menu-list">${p.menu.map((x) => `<div><span>${esc(x.name)}</span><strong>${money(x.price)}</strong></div>`).join('')}</div></details>
 <details class="panel" id="history"><summary>Mes passages (${p.history.length})</summary>${ledger(p.history)}</details>
 <details class="panel" id="invite"><summary>Inviter un ami</summary><p>Chaque ami qui crée son pass avec ce lien compte comme une invitation. Inscrits : ${p.invited}.</p><input id="inviteLink" readonly aria-label="Lien d’invitation" value="${esc(link.href)}"><button id="share" class="ghost">Partager mon lien</button><p role="status" id="copied"></p></details>`
}
async function watchPass(secret) {
  if (watching) return
  watching = true
  try {
    while (localStorage.getItem('pass') === secret) {
      const state = await api(
        'me/changes?since=' + encodeURIComponent(passRevision),
        undefined,
        { 'x-pass': secret },
      )
      if (state.revision !== passRevision) await render()
    }
  } catch {
    setTimeout(() => {
      if (localStorage.getItem('pass') === secret) render()
    }, 2500)
  } finally {
    watching = false
  }
}
let revision = 0
async function render() {
  const current = ++revision
  try {
    const secret = localStorage.getItem('pass')
    if (secret) {
      const p = await api('me', undefined, { 'x-pass': secret })
      if (current === revision) {
        passRevision = p.revision
        if (p.scanned && p.scanned !== lastScan && dialog.open) dialog.close()
        lastScan = p.scanned
        const expanded = [...main.querySelectorAll('details[open]')].map(
          (el) => el.id,
        )
        main.innerHTML = passport(p)
        for (const id of expanded) document.getElementById(id).open = true
        $('#share').onclick = async () => {
          const url = $('#inviteLink').value
          try {
            if (navigator.share)
              await navigator.share({ title: 'Mon café ISC', url })
            else {
              await navigator.clipboard.writeText(url)
              $('#copied').textContent = 'Lien copié.'
            }
          } catch (err) {
            if (err.name !== 'AbortError') {
              $('#inviteLink').select()
              $('#copied').textContent = 'Copiez le lien sélectionné.'
            }
          }
        }
        watchPass(secret)
        $('#present').onclick = () =>
          modal(
            `<div class="present-pass"><h2>${esc(p.name)}</h2><img src="${p.qr}" alt="QR code du passeport">${passNumber(p.id)}</div>`,
          )
      }
    } else {
      const { closed, target } = await api('season')
      if (current !== revision) return
      main.innerHTML = home(closed, target)
      if (!closed) join()
    }
  } catch (error) {
    if (current !== revision) return
    if (error.status === 401) {
      localStorage.removeItem('pass')
      return render()
    }
    main.innerHTML =
      '<section class="panel stack"><p role="alert">' +
      esc(error.message) +
      '</p><button id="again">Réessayer</button></section>'
    $('#again').onclick = render
  }
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && !dialog.open && localStorage.getItem('pass')) render()
})
render()
