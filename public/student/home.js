import { $, alertSlot, api, cardRewards, esc, footer, hero, mapLink, notice, ordinal, plural, rings, strip, submit } from '/shared/core.js'

const legal = (info) =>
  footer(info.cafe.name, '<a href="/confidentialite">Confidentialité</a><a href="#retrouver">J’ai déjà un pass</a>')

export function cafeBlock(cafe, lead = '') {
  const link = mapLink(cafe)
  return `<section class="section" id="cafe" aria-label="Le café">
    ${lead ? `<p class="count">${lead}</p>` : ''}
    <h2 class="section-title">${esc(cafe.name)}</h2>
    <p class="section-note">${cafe.address ? esc(cafe.address) : 'Demandez l’adresse au comptoir.'}</p>
    ${link ? `<a class="link" href="${esc(link)}" target="_blank" rel="noopener"><span>Voir l’itinéraire</span></a>` : ''}
  </section>`
}

export const tierRows = (tiers) =>
  tiers.map((tier) => `<li><b>${ordinal(tier.visits)}</b><span>${esc(tier.reward)}<small>À votre ${ordinal(tier.visits)} visite.</small></span></li>`).join('')

// The headline is the offer: the first reward and what it takes. A name
// too long for a headline is in the list below.
function offer(info) {
  const first = info.tiers[0]
  if (!first || info.campaign.closed) return ''
  const reward = first.reward.length <= 28 ? first.reward[0].toLowerCase() + first.reward.slice(1) : 'une récompense'
  return `${plural(first.visits, 'visite', 'visites')},<br />${esc(reward)}`
}

export function home(info) {
  const closed = info.campaign.closed
  const headline = offer(info)
  const size = info.tiers.at(-1)?.visits ?? 0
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
        <button type="submit" class="btn">Créer mon pass<small>en 20 secondes</small></button>
        <a class="link" href="#retrouver"><span>J’ai déjà un pass</span></a>
      </form>`
  return `<main>
    ${headline ? hero(headline, `${esc(info.campaign.name)}, votre pass fidélité des vacances. Sans appli à télécharger.`) : hero(esc(info.campaign.name), 'Votre pass fidélité des vacances. Sans appli à télécharger.')}
    <div class="table table--short" aria-hidden="true"></div>
    <section class="section" aria-label="Inscription">
      <h2 class="section-title">Créer mon pass</h2>
      ${form}
    </section>
    <section class="section" id="recompenses" aria-label="Les récompenses">
      <h2 class="section-title">Votre carte</h2>
      <p class="section-note">Montrez votre pass à chaque passage : chaque visite laisse un rond sur la carte. ${info.campaign.dailyLimit === 1 ? 'Une visite comptée' : info.campaign.dailyLimit + ' visites comptées au plus'} par jour.</p>
      ${size ? rings({ size, done: 0, rewards: cardRewards(info.tiers) }) : ''}
      <ol class="steps">${tierRows(info.tiers)}</ol>
      <p class="section-note">Carte pleine ? La visite suivante en ouvre une nouvelle.</p>
    </section>
    ${cafeBlock(info.cafe, 'Pendant les vacances, ça se passe ici')}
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
    ${hero('Retrouver mon pass', 'Ouvrez votre pass dans le navigateur utilisé à l’inscription. Sur un autre navigateur ou téléphone, demandez un code à l’équipe.')}
    ${strip}
    <section class="section" aria-label="Saisir le code">
      <form class="form" id="recuperation" style="margin-top:0" novalidate>
        <label class="field field--code" for="code">Code à 6 chiffres
          <input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]*" maxlength="6" placeholder="000000" required />
        </label>
        ${alertSlot}
        <button type="submit" class="btn">Retrouver mon pass</button>
        <a class="link" href="#formulaire"><span>Je n’ai pas encore de pass</span></a>
      </form>
    </section>
    <section class="section" aria-label="Comment obtenir un code">
      <h2 class="section-title">Comment obtenir le code</h2>
      <ol class="steps">
        <li><b>1</b><span>Passez au comptoir<small>${esc(info.cafe.name)}${info.cafe.address ? ', ' + esc(info.cafe.address) : ''}.</small></span></li>
        <li><b>2</b><span>Donnez votre prénom<small>Ou le numéro de téléphone indiqué à l’inscription.</small></span></li>
        <li><b>3</b><span>Saisissez le code<small>Il est valable dix minutes. Vous pouvez aussi scanner le QR code que l’équipe vous montre.</small></span></li>
      </ol>
    </section>
  </main>${footer(info.cafe.name, '<a href="/confidentialite">Confidentialité</a>')}`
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
