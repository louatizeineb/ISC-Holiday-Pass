import { $, $$, banner, copy, esc, footer, frame, money, ordinal, pixel, plural, reducedMotion, sheet, stepRow, toast, when } from '/shared/core.js'
import { cafeFrame } from '/student/home.js'

const itemsLabel = (visit) => visit.items.map((item) => item.qty + ' × ' + esc(item.name)).join(', ')
const list = (names) => names.map(esc).join(', ')
const RECENT = 6
let allPassages = false

function headline(p) {
  const waiting = p.available.map((reward) => reward.reward)
  const title = p.visits
    ? 'Déjà ' + plural(p.visits, 'visite', 'visites') + ' !'
    : p.campaign.closed
      ? 'La campagne est terminée'
      : 'Votre première visite vous attend'
  let note
  if (waiting.length) note = 'À retirer au comptoir : ' + list(waiting) + '.'
  else if (p.campaign.closed)
    note = p.visits ? 'La campagne est terminée. Merci d’être passé !' : 'Gardez votre pass, il servira pour la prochaine.'
  else {
    const ahead = `Encore ${plural(p.next.remaining, 'visite', 'visites')} avant votre récompense : ${esc(p.next.reward)}.`
    note = p.today.reached ? 'Visite du jour comptée. ' + ahead : ahead
  }
  return { title, note }
}

const invited = (n) =>
  n === 0
    ? 'Envoyez-lui votre lien : il crée son pass en vingt secondes.'
    : n === 1
      ? 'Un ami a créé son pass grâce à vous.'
      : n + ' amis ont créé leur pass grâce à vous.'

function stamps(p) {
  if (!p.size) return ''
  const tiers = new Set(p.card.map((tier) => tier.visits))
  let html = ''
  for (let n = 1; n <= p.size; n++) {
    const classes = ['stamp', n <= p.position && 'is-done', tiers.has(n) && 'is-tier']
    html += `<li class="${classes.filter(Boolean).join(' ')}"><span aria-hidden="true">${n}</span><span class="sr-only">Visite ${n}${n <= p.position ? ', faite' : ''}${tiers.has(n) ? ', récompense' : ''}</span></li>`
  }
  return `<ol class="stamps" aria-label="Carte de ${p.size} visites, ${p.position} faites">${html}</ol>`
}

function tierRows(p) {
  const earlier = p.available
    .filter((reward) => reward.round < p.round)
    .map((reward) =>
      stepRow(pixel('check', { unit: 1, still: true }), esc(reward.reward), '<p class="step-body">Gagné sur votre carte précédente. À retirer au comptoir.</p>'),
    )
  const card = p.card.map((tier) => {
    const body = tier.redeemed
      ? 'Retiré. Régalez-vous !'
      : tier.earned
        ? 'Débloqué : demandez-le au comptoir.'
        : `À votre ${ordinal(tier.visits)} visite.${p.campaign.closed ? '' : ` Encore ${tier.visits - p.position}.`}`
    return stepRow(tier.visits, esc(tier.reward), `<p class="step-body">${body}</p>`)
  })
  return earlier.concat(card).join('')
}

function rewardTicket(p) {
  if (p.available.length)
    return `<div class="ticket ticket--reward is-inverted"><span class="ticket-heading">${p.available.length > 2 ? p.available.length + ' récompenses' : list(p.available.map((r) => r.reward))}</span><span class="ticket-note">à retirer au comptoir</span></div>`
  if (p.campaign.closed)
    return `<div class="ticket ticket--reward"><span class="ticket-heading">À la prochaine</span><span class="ticket-note">la campagne est terminée</span></div>`
  return `<div class="ticket ticket--reward"><span class="ticket-heading">${esc(p.next.reward)}</span><span class="ticket-note">dans ${plural(p.next.remaining, 'visite', 'visites')}</span></div>`
}

function passages(p) {
  if (!p.history.length)
    return '<p class="section-note">Rien encore. Votre première visite s’affichera ici dès qu’elle sera enregistrée.</p>'
  const older = p.history.length - RECENT
  return `<p class="section-note">${plural(p.history.length, 'addition', 'additions')}, ${money(p.total)} en tout.</p><ul class="rows">${p.history
    .map(
      (visit, i) =>
        `<li class="row"${i >= RECENT && !allPassages ? ' hidden' : ''}><span class="row-main">${when(visit.at)}<span class="row-sub">${visit.items.length ? itemsLabel(visit) : 'Au comptoir'}${visit.counted ? '' : ' · visite du jour déjà comptée'}</span></span><span class="row-end">${money(visit.amount)}</span></li>`,
    )
    .join('')}</ul>${older > 0 && !allPassages ? `<button type="button" class="link more" id="olderPassages"><span>Voir les ${plural(older, 'passage plus ancien', 'passages plus anciens')}</span></button>` : ''}`
}

function menu(p) {
  if (!p.menu.length) return ''
  const groups = new Map()
  for (const item of p.menu) {
    const key = item.category || 'À la carte'
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(item)
  }
  return `<section class="section" id="menu" aria-label="La carte"><h2 class="section-title">La carte</h2><ul class="rows">${[...groups]
    .map(([category, items]) =>
      items
        .map(
          (item, i) =>
            `<li class="row"><span class="row-main">${esc(item.name)}${i === 0 ? `<span class="row-sub">${esc(category)}</span>` : ''}</span><span class="row-end">${money(item.price)}</span></li>`,
        )
        .join(''),
    )
    .join('')}</ul></section>`
}

export function pass(p) {
  const arrived = p.scanned && Date.now() - Date.parse(p.scanned) < 10 * 60 * 1000
  const { title, note } = headline(p)
  return `<main>
    <section class="hero" aria-label="Mon pass">
      ${banner('HOLIDAY PASS', 'banner-hero')}
      <div class="hero-inner">
        <h1 class="hero-title reveal-mask"><span class="reveal-line">ISC</span></h1>
        <p class="hero-pass-name reveal-mask beside-sticker"><span class="reveal-line">${esc(p.campaign.name)}</span></p>
        <p class="hero-student reveal-mask beside-sticker"><span class="reveal-line">de ${esc(p.name)}</span></p>
        <div class="ticket-group">
          <button type="button" class="ticket ticket--pass ticket--hero" id="present" aria-label="Afficher mon QR code en grand">
            <span class="ticket-heading">Mon pass</span>
            <span class="qr-frame"><span class="qr-paper"><img class="qr-img" src="${p.qr}" alt="" /></span></span>
            <span class="ticket-note" aria-live="polite">${arrived ? 'Pass reconnu au comptoir' : 'à montrer au comptoir'}</span>
          </button>
        </div>
      </div>
      <a href="#carte" class="sticker" aria-label="${plural(p.visits, 'visite', 'visites')} : voir ma carte">
        <span class="sticker-count" aria-hidden="true">${p.visits}</span>
        <span class="sticker-label" aria-hidden="true">${p.visits === 1 ? 'visite' : 'visites'}</span>
      </a>
    </section>
    <section class="slab slab--banners" id="carte" aria-label="Ma carte">
      <div class="guide-line guide-line--left" aria-hidden="true"></div>
      <div class="guide-line guide-line--right" aria-hidden="true"></div>
      ${banner('HOLIDAY PASS', 'banner-slab-top')}
      ${frame(pixel('trophy') + `<h2 class="frame-title">${title}</h2><p class="frame-note">${note}</p>`)}
      ${stamps(p)}
      <div class="steps-list">${tierRows(p)}</div>
      ${banner('HOLIDAY PASS', 'banner-slab-bottom')}
    </section>
    <section class="reward-strip" aria-label="${p.available.length ? 'Récompense à retirer' : 'Prochaine récompense'}">
      ${pixel('reward')}
      ${rewardTicket(p)}
    </section>
    <section class="slab slab--tight slab--ruled" id="cafe" aria-label="Le café">
      ${cafeFrame(p.cafe, 'frame--flush')}
    </section>
    <section class="section" id="passages" aria-label="Mes passages">
      <h2 class="section-title">Mes passages</h2>
      ${passages(p)}
    </section>
    ${menu(p)}
    <section class="section" id="inviter" aria-label="Inviter un ami">
      <h2 class="section-title">Inviter un ami</h2>
      <p class="section-note">${invited(p.invited)}</p>
      <button type="button" class="link" id="share"><span>Partager mon lien</span></button>
    </section>
  </main>${footer(p.cafe.name, '<a href="/confidentialite"><span class="underline-link">Confidentialité</span></a>')}`
}

export function wirePass(p) {
  $('#present').onclick = () => {
    const dialog = sheet(
      `<div class="present"><h2 class="section-title">${esc(p.name)}</h2><span class="qr-frame"><span class="qr-paper"><img class="qr-img" src="${p.qr}" alt="QR code de mon pass" /></span></span><p class="pass-number">ISC-${esc(p.id)}</p><p class="section-note">Si le scan hésite, montez la luminosité de l’écran.</p><a class="link" download="holiday-pass.png" href="${p.qr}"><span>Enregistrer l’image</span></a></div>`,
      { label: 'Mon QR code' },
    )
    dialog.dataset.present = ''
  }
  const older = $('#olderPassages')
  if (older)
    older.onclick = () => {
      allPassages = true
      for (const row of $$('#passages .row[hidden]')) row.hidden = false
      older.hidden = true
    }
  $('#share').onclick = async () => {
    const url = new URL('/', location.origin)
    url.searchParams.set('invitation', p.referral)
    try {
      if (navigator.share) await navigator.share({ title: p.campaign.name, url: url.href })
      else if (await copy(url.href)) toast('Lien copié. Collez-le dans un message.')
      else prompt('Copiez votre lien :', url.href)
    } catch (error) {
      if (error.name !== 'AbortError') toast('Le partage n’a pas abouti. Réessayez.')
    }
  }
}

function land(p) {
  const visit = p.history[0]
  const unlocked = p.card.find((tier) => tier.visits === p.position)
  const el = document.createElement('button')
  el.type = 'button'
  el.className = 'landing'
  el.setAttribute('aria-live', 'assertive')
  el.innerHTML =
    frame(
      pixel('trophy') +
        `<p class="landing-count">${p.visits}<small>${p.visits === 1 ? 're' : 'e'} visite</small></p>` +
        `<h2 class="frame-title">${unlocked ? 'Récompense débloquée' : 'Visite enregistrée'}</h2>` +
        `<p class="frame-note">${
          unlocked
            ? esc(unlocked.reward) + '. Demandez-la au comptoir.'
            : `${money(visit.amount)}. Encore ${plural(p.next.remaining, 'visite', 'visites')} avant votre récompense : ${esc(p.next.reward)}.`
        }</p>`,
    ) + '<span class="landing-hint">Touchez pour continuer</span>'
  document.body.append(el)
  requestAnimationFrame(() => el.querySelectorAll('.frame, .px').forEach((node) => node.classList.add('is-visible')))
  navigator.vibrate?.(unlocked ? [60, 60, 120] : 60)
  const leave = () => {
    if (el.classList.contains('is-leaving')) return
    el.classList.add('is-leaving')
    setTimeout(() => el.remove(), reducedMotion() ? 0 : 220)
    const fresh = $('.stamp.is-done:nth-child(' + p.position + ')')
    fresh?.classList.add('is-new')
    $('#carte')?.scrollIntoView({ block: 'start', behavior: reducedMotion() ? 'auto' : 'smooth' })
  }
  el.onclick = leave
  setTimeout(leave, 6000)
  el.focus()
}

// Says what just changed at the counter. A counted visit takes the whole
// screen; everything else is a line at the top.
export function announce(before, p) {
  const open = $('dialog[open]')
  const paid = p.history.length > before.history.length
  const scanned = p.scanned && p.scanned !== before.scanned
  if ((paid || scanned) && open) open.close()
  if (paid && p.history[0].counted) return land(p)
  if (paid) return toast(`Addition enregistrée : ${money(p.history[0].amount)}. La visite du jour était déjà comptée.`, 6000)
  if (p.available.length < before.available.length) return toast('Récompense remise. Régalez-vous !')
  if (scanned) return toast(p.visits ? `Pass reconnu. Content de vous revoir, ${esc(p.name)} !` : `Pass reconnu. Bienvenue, ${esc(p.name)} !`)
  if (p.campaign.id !== before.campaign.id) return toast('Nouvelle campagne : une carte toute neuve vous attend.')
  if (p.campaign.closed && !before.campaign.closed) return toast('La campagne est terminée. Vos récompenses restent à retirer.')
}
