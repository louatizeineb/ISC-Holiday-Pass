import { $, $$, cardDates, cardRewards, coaster, copy, esc, footer, hero, money, ordinal, plural, reducedMotion, ring, rings, sheet, toast, when } from '/shared/core.js'
import { cafeBlock } from '/student/home.js'

const itemsLabel = (visit) => visit.items.map((item) => item.qty + ' × ' + esc(item.name)).join(', ')
const RECENT = 6
let allPassages = false

const rim = (p) => [p.cafe.name, p.campaign.name]

// The one sentence under the card: where the student stands.
function standing(p) {
  if (!p.available.length && p.pending.length)
    return p.pending.length === 1 ? 'Récompense gagnée ! Elle vous attend au comptoir à partir de demain.' : p.pending.length + ' récompenses gagnées ! Elles vous attendent au comptoir à partir de demain.'
  if (p.available.length) return p.available.length === 1 ? 'Une récompense vous attend au comptoir.' : p.available.length + ' récompenses vous attendent au comptoir.'
  if (p.campaign.closed) return p.visits ? 'La campagne est terminée. Merci d’être passé !' : 'La campagne est terminée. Gardez votre pass, il servira pour la prochaine.'
  const ahead =
    p.next.remaining === 1
      ? `Encore une visite avant votre récompense : ${esc(p.next.reward)}.`
      : `Encore ${plural(p.next.remaining, 'visite', 'visites')} avant votre récompense : ${esc(p.next.reward)}.`
  return p.visits ? ahead : 'Votre première visite vous attend. ' + ahead
}

const invited = (n) =>
  n === 0
    ? 'Envoyez-lui votre lien : il crée son pass en vingt secondes.'
    : n === 1
      ? 'Un ami a créé son pass grâce à vous.'
      : n + ' amis ont créé leur pass grâce à vous.'

function card(p) {
  if (!p.size) return ''
  const count =
    (p.round ? `Carte n° ${p.round + 1} : ` : '') + `${plural(p.position, 'visite', 'visites')} sur ${p.size}`
  return `<p class="count">${count}</p>${rings({ size: p.size, done: p.position, rewards: cardRewards(p.card), dates: cardDates(p) })}`
}

const waiting = (p) =>
  p.available.map((reward) => `<div class="hand"><span><small>À retirer au comptoir</small>${esc(reward.reward)}</span></div>`).join('') +
  p.pending.map((reward) => `<div class="hand hand--later"><span><small>À retirer à partir de demain</small>${esc(reward.reward)}</span></div>`).join('')

const isPending = (p, tier) => p.pending.some((reward) => reward.round === p.round && reward.visits === tier.visits)

function tierRows(p) {
  return p.card
    .map((tier) => {
      const state = tier.redeemed
        ? 'Retiré. Régalez-vous !'
        : tier.earned
          ? isPending(p, tier)
            ? 'Gagné aujourd’hui : à retirer à partir de demain.'
            : 'Débloqué : demandez-le au comptoir.'
          : p.campaign.closed
            ? `À la ${ordinal(tier.visits)} visite.`
            : tier.visits - p.position === 1
              ? 'À votre prochaine visite.'
              : `Dans ${tier.visits - p.position} visites.`
      return `<li class="${tier.earned && !tier.redeemed ? 'is-ready' : ''}"><b>${ordinal(tier.visits)}</b><span>${esc(tier.reward)}<small>${state}</small></span></li>`
    })
    .join('')
}

function passages(p) {
  if (!p.history.length)
    return '<p class="section-note">Rien encore. Votre première visite s’affichera ici dès qu’elle sera enregistrée.</p>'
  const older = p.history.length - RECENT
  const summary = p.total ? `${plural(p.history.length, 'addition', 'additions')}, ${money(p.total)} en tout.` : plural(p.history.length, 'passage', 'passages') + '.'
  return `<p class="section-note">${summary}</p><ul class="rows">${p.history
    .map(
      (visit, i) =>
        `<li class="row"${i >= RECENT && !allPassages ? ' hidden' : ''}><span class="row-main">${when(visit.at)}<span class="row-sub">${visit.items.length ? itemsLabel(visit) : 'Au comptoir'}${visit.counted ? '' : ', visite du jour déjà comptée'}</span></span>${visit.amount ? `<span class="row-end">${money(visit.amount)}</span>` : ''}</li>`,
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

// A pass is a web page: without this step a student has nothing to find
// it by a week later. Shown until they say it is done.
const KEPT = 'pass-kept'
function kept() {
  try {
    return localStorage.getItem(KEPT) === '1'
  } catch {
    return false
  }
}
const iOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent)
const homeScreen = () =>
  iOS()
    ? 'Dans Safari : touchez Partager, puis « Sur l’écran d’accueil ».'
    : /Android/.test(navigator.userAgent)
      ? 'Dans Chrome : ouvrez le menu ⋮, puis « Ajouter à l’écran d’accueil ».'
      : 'Dans le menu de votre navigateur : « Ajouter à l’écran d’accueil » ou aux favoris.'

const keep = () =>
  kept()
    ? ''
    : `<section class="section" id="garder" aria-label="Garder mon pass">
      <h2 class="section-title">Gardez votre pass</h2>
      <p class="section-note">Il vit sur cette page, sans appli. Deux gestes pour le retrouver au comptoir.</p>
      <ol class="steps">
        <li><b>1</b><span>Gardez cette page ouverte au comptoir<small>Vous verrez le scan, puis la confirmation de votre addition. ${homeScreen()}</small></span></li>
        <li><b>2</b><span>Gardez aussi le QR en photo<small>La photo sert au scan. Pour voir votre solde, revenez sur cette page.</small></span></li>
      </ol>
      <div class="section-actions"><button type="button" class="btn" id="saveQr">Enregistrer le QR code</button><button type="button" class="link" id="keptDone"><span>C’est fait</span></button></div>
    </section>`

// iOS only offers « Enregistrer l’image » through the share sheet; a plain
// download lands in Files, where nobody looks at the counter.
async function saveQr(p) {
  const name = 'holiday-pass.png'
  try {
    const file = new File([await (await fetch(p.qr)).blob()], name, { type: 'image/png' })
    if (iOS() && navigator.canShare?.({ files: [file] })) return await navigator.share({ files: [file] })
  } catch (error) {
    if (error.name === 'AbortError') return
  }
  const link = Object.assign(document.createElement('a'), { href: p.qr, download: name })
  document.body.append(link)
  link.click()
  link.remove()
  toast('QR code enregistré dans vos téléchargements.')
}

export function pass(p) {
  const arrived = p.scanned && Date.now() - Date.parse(p.scanned) < 10 * 60 * 1000
  return `<main>
    ${hero('Bonjour ' + esc(p.name), `<span aria-live="polite">${arrived ? 'Pass reconnu au comptoir.' : 'Montrez ce code au comptoir à chaque visite.'}</span>`)}
    <button type="button" class="table" id="present" aria-label="Afficher mon QR code en grand">
      ${coaster(`<img src="${p.qr}" alt="" />`, rim(p))}
    </button>
    <section class="section" id="carte" aria-label="Ma carte">
      ${card(p)}
      <p class="next">${standing(p)}</p>
      ${p.today.reached && !p.campaign.closed && !p.available.length && !p.pending.length ? '<p class="section-note">La visite du jour est comptée.</p>' : ''}
      ${waiting(p)}
    </section>
    ${keep()}
    <section class="section" id="recompenses" aria-label="Les récompenses">
      <h2 class="section-title">Les récompenses</h2>
      <ol class="steps">${tierRows(p)}</ol>
      <p class="section-note">Carte pleine ? La visite suivante en ouvre une nouvelle.</p>
    </section>
    ${cafeBlock(p.cafe)}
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
  </main>${footer(p.cafe.name, '<a href="/confidentialite">Confidentialité</a>')}`
}

export function wirePass(p) {
  $('#present').onclick = () => {
    const dialog = sheet(
      `<div class="present"><h2 class="section-title">${esc(p.name)}</h2><div class="table">${coaster(`<img src="${p.qr}" alt="QR code de mon pass" />`, rim(p))}</div><p class="pass-number">ISC-${esc(p.id)}</p><p class="section-note">Si le scan hésite, montez la luminosité de l’écran.</p><button type="button" class="link" id="presentSave"><span>Enregistrer l’image</span></button></div>`,
      { label: 'Mon QR code' },
    )
    dialog.dataset.present = ''
    $('#presentSave', dialog).onclick = () => saveQr(p)
  }
  if ($('#saveQr')) {
    $('#saveQr').onclick = () => saveQr(p)
    $('#keptDone').onclick = () => {
      try {
        localStorage.setItem(KEPT, '1')
      } catch {}
      $('#garder').remove()
    }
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
    `<span class="landing-ring">${ring(p.visits, 1.5)}<span class="landing-count">${p.visits}<small>${p.visits === 1 ? 're' : 'e'}</small></span></span>` +
    `<h2>${unlocked ? (isPending(p, unlocked) ? 'Récompense gagnée' : 'Récompense débloquée') : 'Visite enregistrée'}</h2>` +
    `<p>${
      unlocked
        ? esc(unlocked.reward) + (isPending(p, unlocked) ? '. À retirer à partir de demain.' : '. Demandez-la au comptoir.')
        : `${visit.amount ? money(visit.amount) + '. ' : ''}Encore ${plural(p.next.remaining, 'visite', 'visites')} avant votre récompense : ${esc(p.next.reward)}.`
    }</p>` +
    '<span class="landing-hint">Touchez pour continuer</span>'
  document.body.append(el)
  navigator.vibrate?.(unlocked ? [60, 60, 120] : 60)
  const leave = () => {
    if (el.classList.contains('is-leaving')) return
    el.classList.add('is-leaving')
    setTimeout(() => el.remove(), reducedMotion() ? 0 : 220)
    $('.rings li:nth-child(' + p.position + ')')?.classList.add('is-new')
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
  if (p.campaign.id !== before.campaign.id) return toast('Nouvelle campagne : une carte toute neuve vous attend.')
  if (p.redeemed > before.redeemed) return toast('Récompense remise. Régalez-vous !')
  if (scanned) return toast(p.visits ? `Pass reconnu. Content de vous revoir, ${esc(p.name)} !` : `Pass reconnu. Bienvenue, ${esc(p.name)} !`)
  if (p.campaign.closed && !before.campaign.closed) return toast('La campagne est terminée. Vos récompenses restent à retirer.')
}
