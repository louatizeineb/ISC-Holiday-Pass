import { $, alertSlot, api, banner, esc, footer, frame, mapLink, notice, ordinal, pixel, stepRow, submit } from '/shared/core.js'

const legal = (info) =>
  footer(
    info.cafe.name,
    '<a href="/confidentialite"><span class="underline-link">Confidentialité</span></a><a href="#retrouver"><span class="underline-link">J’ai déjà un pass</span></a>',
  )

export function cafeFrame(cafe, variant = '', lead = '') {
  const link = mapLink(cafe)
  return frame(
    pixel('pin', { unit: 5 }) +
      (lead ? `<p class="frame-note">${lead}</p>` : '') +
      `<h2 class="frame-title frame-title--big">${esc(cafe.name)}</h2>` +
      `<p class="frame-note">${cafe.address ? esc(cafe.address) : 'Demandez l’adresse au comptoir.'}</p>` +
      (link
        ? `<a class="link" href="${esc(link)}" target="_blank" rel="noopener"><span>Voir l’itinéraire</span></a>`
        : ''),
    variant,
  )
}

export const tierRows = (tiers) =>
  tiers
    .map((tier) =>
      stepRow(tier.visits, esc(tier.reward), `<p class="step-body">À votre ${ordinal(tier.visits)} visite.</p>`),
    )
    .join('') +
  stepRow(
    '+',
    'Et ça repart',
    '<p class="step-body">Carte pleine ? La visite suivante en ouvre une nouvelle.</p>',
  )

export function home(info) {
  const closed = info.campaign.closed
  const form = closed
    ? `<div class="form">${notice('Les inscriptions sont closes pour le moment. Si vous avez déjà un pass, il reste valable.', { quiet: true })}<a class="link" href="#retrouver"><span>Retrouver mon pass</span></a></div>`
    : `<form class="form" id="formulaire" novalidate>
        <label class="field" for="prenom">Prénom
          <input id="prenom" name="name" autocomplete="given-name" maxlength="40" enterkeyhint="next" required />
        </label>
        <label class="field" for="telephone">Téléphone (facultatif)
          <input id="telephone" name="phone" type="tel" inputmode="tel" autocomplete="tel" maxlength="30" enterkeyhint="done" aria-describedby="telHint" />
          <span class="field-hint" id="telHint">Il sert à retrouver votre pass si vous changez de téléphone. Jamais de publicité.</span>
        </label>
        <label class="consent" for="accord">
          <input type="checkbox" id="accord" name="consent" required />
          <span>J’accepte que ces informations servent à mon pass fidélité. <a href="/confidentialite">En savoir plus</a></span>
        </label>
        ${alertSlot}
        <div class="ticket-group">
          <button type="submit" class="ticket ticket--hero is-inverted">
            <span class="ticket-heading">Créer<br />mon pass</span>
            <span class="ticket-note">en 20 secondes</span>
          </button>
        </div>
        <a class="link" href="#retrouver"><span>J’ai déjà un pass</span></a>
      </form>`
  return `<main>
    <section class="hero" aria-label="Inscription">
      ${banner('HOLIDAY PASS', 'banner-hero')}
      <div class="hero-inner">
        <h1 class="hero-title reveal-mask"><span class="reveal-line">ISC</span></h1>
        <p class="hero-pass-name reveal-mask"><span class="reveal-line">${esc(info.campaign.name)}</span></p>
        <p class="hero-student reveal-mask"><span class="reveal-line">Votre pass fidélité des vacances. Sans appli à télécharger.</span></p>
        ${form}
      </div>
    </section>
    <section class="slab slab--banners" id="recompenses" aria-label="Le café et les récompenses">
      <div class="guide-line guide-line--left" aria-hidden="true"></div>
      <div class="guide-line guide-line--right" aria-hidden="true"></div>
      ${banner('HOLIDAY PASS', 'banner-slab-top')}
      ${cafeFrame(info.cafe, '', 'Pendant les vacances, ça se passe ici')}
      <div class="slab-intro">
        <h2 class="frame-title">Vos récompenses</h2>
        <p class="frame-note">Montrez votre pass à chaque passage. ${info.campaign.dailyLimit === 1 ? 'Une visite comptée' : info.campaign.dailyLimit + ' visites comptées au plus'} par jour.</p>
      </div>
      <div class="steps-list">${tierRows(info.tiers)}</div>
      ${banner('HOLIDAY PASS', 'banner-slab-bottom')}
    </section>
  </main>${legal(info)}`
}

export function wireHome(info, { invite, source, onDone }) {
  const form = $('#formulaire')
  if (!form) return
  submit(form, async (data) => {
    const name = data.get('name').trim()
    if (!name) {
      form.elements.name.focus()
      throw Error('Indiquez votre prénom.')
    }
    if (!form.elements.consent.checked) throw Error('Cochez la case pour créer votre pass.')
    try {
      await api('join', { name, phone: data.get('phone'), consent: true, invite, source })
    } catch (error) {
      if (error.code !== 'phone_exists') throw error
      $('[role=alert]', form).innerHTML =
        notice('Ce numéro a déjà un pass. Inutile d’en créer un second : retrouvez le vôtre.') +
        '<a class="link" href="#retrouver"><span>Retrouver mon pass</span></a>'
      return
    }
    onDone()
  })
}

export function recover(info) {
  return `<main>
    <section class="hero" aria-label="Retrouver mon pass">
      ${banner('HOLIDAY PASS', 'banner-hero')}
      <div class="hero-inner">
        <h1 class="hero-title reveal-mask"><span class="reveal-line">ISC</span></h1>
        <p class="hero-pass-name reveal-mask"><span class="reveal-line">Retrouver mon pass</span></p>
        <p class="hero-student reveal-mask"><span class="reveal-line">Nouveau téléphone ou pass disparu ? L’équipe vous donne un code au comptoir.</span></p>
        <form class="form" id="recuperation" novalidate>
          <label class="field field--code" for="code">Code à 6 chiffres
            <input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]*" maxlength="6" placeholder="000000" required />
          </label>
          ${alertSlot}
          <div class="ticket-group">
            <button type="submit" class="ticket is-inverted">
              <span class="ticket-heading">Retrouver<br />mon pass</span>
            </button>
          </div>
          <a class="link" href="#formulaire"><span>Je n’ai pas encore de pass</span></a>
        </form>
      </div>
    </section>
    <section class="slab slab--tight" aria-label="Comment obtenir un code">
      <div class="slab-intro"><h2 class="frame-title">Comment obtenir le code</h2></div>
      <div class="steps-list">
        ${stepRow(1, 'Passez au comptoir', `<p class="step-body">${esc(info.cafe.name)}${info.cafe.address ? ', ' + esc(info.cafe.address) : ''}.</p>`)}
        ${stepRow(2, 'Donnez votre prénom', '<p class="step-body">Ou le numéro de téléphone indiqué à l’inscription.</p>')}
        ${stepRow(3, 'Saisissez le code', '<p class="step-body">Il est valable dix minutes. Vous pouvez aussi scanner le QR code que l’équipe vous montre.</p>')}
      </div>
    </section>
  </main>${footer(info.cafe.name, '<a href="/confidentialite"><span class="underline-link">Confidentialité</span></a>')}`
}

export function wireRecover({ onDone, code, replaces }) {
  const form = $('#recuperation')
  const input = form.elements.code
  submit(form, async (data) => {
    const value = data.get('code').replace(/\D/g, '')
    if (value.length !== 6) {
      input.focus()
      throw Error('Le code compte 6 chiffres.')
    }
    await api('recover', { code: value })
    history.replaceState(null, '', '/')
    onDone()
  })
  input.addEventListener('input', () => {
    input.value = input.value.replace(/\D/g, '').slice(0, 6)
  })
  if (code && /^\d{6}$/.test(code)) {
    input.value = code
    if (replaces)
      $('[role=alert]', form).innerHTML = notice('Ce téléphone a déjà un pass. Valider ce code le remplace par celui du code.', { quiet: true })
    else form.requestSubmit()
  }
}
