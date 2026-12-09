import { $, $$, alertSlot, banner, clock, count, dayLabel, esc, footer, frameBorders, localDay, money, notice, ordinal, plural, settle, sheet, stepRow, submit, toast, when } from '/shared/core.js'
import { teamApi } from '/team/api.js'
import { openCustomer } from '/team/customer.js'

const PAGE = 30
const FILTERS = [
  ['all', 'Tous'],
  ['ready', 'Récompense à remettre'],
  ['never', 'Pas encore venus'],
  ['back', 'Revenus'],
]

const percent = (n, total) => (total ? Math.round((100 * n) / total) : null)
const shiftDay = (day, by) => {
  const date = new Date(day + 'T12:00:00Z')
  date.setUTCDate(date.getUTCDate() + by)
  return date.toISOString().slice(0, 10)
}
const shortDay = (day) => new Date(day + 'T12:00:00Z').toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' })

export function mountDashboard(root) {
  let alive = true
  let data
  let campaign = ''
  let span = 14
  let filter = 'all'
  let query = ''
  let shown = PAGE
  let timer
  let request = 0

  const kpi = (label, value, unit, note) =>
    `<div class="kpi"><p class="kpi-label">${label}</p><p class="kpi-value">${value}${unit ? ` <span class="kpi-unit">${unit}</span>` : ''}</p><p class="kpi-note">${note}</p></div>`

  function numbers() {
    const students = data.students
    const counted = data.ledger.filter((visit) => visit.counted).length
    const payments = data.ledger.length
    const revenue = data.ledger.reduce((sum, visit) => sum + visit.amount, 0)
    const perBuyer = new Map()
    for (const visit of data.ledger) if (visit.counted) perBuyer.set(visit.student, (perBuyer.get(visit.student) || 0) + 1)
    const buyers = [...perBuyer.values()]
    const returning = buyers.filter((n) => n > 1).length
    const isc = students.filter((s) => s.source === 'isc')
    const moved = isc.filter((s) => s.visits > 0).length
    const rate = percent(moved, isc.length)
    const fresh = students.filter((s) => s.isNew).length
    return (
      kpi(
        'Étudiants inscrits',
        count(students.length),
        '',
        data.campaigns.length > 1 ? `dont ${count(fresh)} depuis le début de cette campagne` : `dont ${count(isc.length)} via l’affiche ISC`,
      ) +
      kpi(
        'Visites comptées',
        count(counted),
        '',
        payments > counted ? `${plural(payments, 'addition enregistrée', 'additions enregistrées')}, une visite par jour` : 'scannées au comptoir',
      ) +
      kpi(
        'Taux de transfert',
        rate === null ? '—' : rate,
        rate === null ? '' : '%',
        isc.length ? `${count(moved)} des ${plural(isc.length, 'inscrit', 'inscrits')} via l’affiche sont venus` : 'Aucune inscription via l’affiche pour l’instant',
      ) +
      kpi(
        'Fréquence de retour',
        buyers.length ? (counted / buyers.length).toLocaleString('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : '—',
        '',
        buyers.length ? `visites par étudiant venu · ${percent(returning, buyers.length)} % sont revenus` : 'visites par étudiant venu',
      ) +
      kpi(
        'Chiffre d’affaires',
        count(Math.round(revenue / 1000)),
        'DT',
        payments ? `panier moyen ${money(Math.round(revenue / payments / 100) * 100)}` : 'aucune addition pour l’instant',
      )
    )
  }

  function chart() {
    const byDay = new Map()
    for (const visit of data.ledger) {
      if (!visit.counted) continue
      byDay.set(visit.day, (byDay.get(visit.day) || 0) + 1)
    }
    const end = data.campaign.closed ? localDay(data.campaign.closed) : localDay(new Date())
    const days = Array.from({ length: span }, (_, i) => shiftDay(end, i - span + 1)).map((day) => ({ day, visits: byDay.get(day) || 0 }))
    const peak = days.reduce((best, d) => (d.visits > best.visits ? d : best), days[0])
    const describe = (d) => `${shortDay(d.day)} : ${plural(d.visits, 'visite', 'visites')}`
    const rest = peak.visits ? 'Meilleur jour · ' + describe(peak) : 'Aucune visite sur cette période.'
    return `<div class="chart-head"><div><h2 class="frame-title">Visites par jour</h2><p class="frame-note" id="readout" aria-live="polite" data-rest="${esc(rest)}">${esc(rest)}</p></div>
      <div class="chips" role="group" aria-label="Période">${[7, 14, 30].map((n) => `<button type="button" class="chip" data-span="${n}" aria-pressed="${n === span}">${n} jours</button>`).join('')}</div></div>
      <div class="bars${span > 14 || (span > 7 && peak.visits > 99) ? ' bars--dense' : ''}">${days
        .map(
          (d) =>
            `<button type="button" class="bar${d.visits ? '' : ' is-zero'}" aria-label="${esc(describe(d))}" data-read="${esc(describe(d))}"><span class="bar-value" aria-hidden="true">${d.visits || ''}</span><span class="bar-fill" style="height:${peak.visits ? (100 * d.visits) / peak.visits : 0}%"></span></button>`,
        )
        .join('')}</div>
      <div class="bar-axis" aria-hidden="true"><span>${shortDay(days[0].day)}</span><span>${shortDay(days.at(-1).day)}</span></div>`
  }

  const tiers = () =>
    data.tiers
      .map((tier) =>
        stepRow(
          tier.visits,
          esc(tier.reward),
          `<p class="step-body">Dès ${plural(tier.visits, 'visite', 'visites')}. ${plural(tier.given, 'remise', 'remises')}${tier.waiting ? ` · ${count(tier.waiting)} à remettre` : ''}.</p>`,
        ),
      )
      .join('')

  function ledger() {
    if (!data.ledger.length)
      return '<p class="section-note">Rien encore. Les additions s’afficheront ici dès le premier scan.</p>'
    const nth = new Map()
    const numbered = data.ledger
      .slice()
      .reverse()
      .map((visit) => {
        if (visit.counted) nth.set(visit.student, (nth.get(visit.student) || 0) + 1)
        return { ...visit, nth: visit.counted ? nth.get(visit.student) : null }
      })
      .reverse()
    return `<div class="table-scroll"><table class="table table--stack table--ledger"><thead><tr><th>Quand</th><th>Étudiant</th><th>Visite</th><th>Addition</th></tr></thead><tbody>${numbered
      .slice(0, 12)
      .map(
        (visit) =>
          `<tr><td class="nowrap">${localDay(visit.at) === localDay(new Date()) ? clock(visit.at) : when(visit.at)}</td><td>${visit.gone ? esc(visit.name) : `<button type="button" class="cell-link" data-customer="${visit.student}">${esc(visit.name)}</button>`}</td><td class="nowrap">${visit.nth ? ordinal(visit.nth) : 'déjà comptée'}</td><td class="nowrap">${money(visit.amount)}</td></tr>`,
      )
      .join('')}</tbody></table></div>`
  }

  function matches() {
    const q = query.trim().toLowerCase()
    const digits = q.replace(/\D/g, '')
    return data.students.filter((s) => {
      if (filter === 'ready' && !s.ready.length) return false
      if (filter === 'never' && s.visits) return false
      if (filter === 'back' && s.visits < 2) return false
      if (!q) return true
      return (
        s.name.toLowerCase().includes(q) ||
        ('isc-' + s.id.toLowerCase()).includes(q) ||
        (digits.length >= 3 && (s.phone || '').replace(/\D/g, '').includes(digits))
      )
    })
  }

  function students() {
    const rows = matches()
    if (!data.students.length)
      return '<p class="section-note">Personne encore. Affichez l’affiche au comptoir pour lancer les inscriptions.</p>'
    if (!rows.length) return `<div class="form">${notice('Aucun étudiant ne correspond à cette recherche.', { quiet: true })}</div>`
    return `<div class="table-scroll"><table class="table table--stack"><thead><tr><th>Étudiant</th><th>Téléphone</th><th>Visites</th><th>Total</th><th>Dernier passage</th><th>Récompense</th></tr></thead><tbody>${rows
      .slice(0, shown)
      .map(
        (s) =>
          `<tr><td><button type="button" class="cell-link" data-customer="${s.id}">${esc(s.name)}</button></td>
           <td class="nowrap stack-hide">${esc(s.phone) || '—'}</td>
           <td class="end nowrap">${count(s.visits)}<span class="stack-only"> ${s.visits > 1 ? 'visites' : 'visite'}</span></td>
           <td class="nowrap stack-full">${money(s.total)}${s.latest ? '<span class="stack-only"> · ' + when(s.latest) + '</span>' : ''}</td>
           <td class="nowrap stack-hide">${s.latest ? when(s.latest) : '—'}</td>
           <td class="stack-full">${s.ready.length ? s.ready.map((r) => `<span class="tag is-solid">${esc(r)}</span>`).join(' ') : s.visits ? `<span class="row-sub">dans ${plural(s.next, 'visite', 'visites')}</span>` : '<span class="row-sub">pas encore venu</span>'}</td></tr>`,
      )
      .join('')}</tbody></table></div>
      <p class="section-note num">${rows.length > shown ? `${count(shown)} sur ${count(rows.length)} affichés.` : plural(rows.length, 'étudiant', 'étudiants') + '.'}</p>
      ${rows.length > shown ? '<button type="button" class="link more" id="more"><span>Afficher les suivants</span></button>' : ''}`
  }

  function campaignBlock() {
    const c = data.campaign
    if (!c.current)
      return `<p class="section-note">Vous consultez une campagne passée, du ${dayLabel(c.started)} au ${dayLabel(c.closed)}.</p>`
    if (!c.closed)
      return `<p class="section-note">En cours depuis le ${dayLabel(c.started)}. La terminer arrête les inscriptions et les visites. Les récompenses déjà gagnées restent à remettre.</p>
        <button type="button" class="link" id="closeCampaign"><span>Terminer la campagne</span></button>`
    return `<p class="section-note">Terminée le ${dayLabel(c.closed)}. Une nouvelle campagne remet toutes les cartes à zéro et garde vos cafés, vos récompenses et vos règles. Les récompenses non retirées de celle-ci ne seront plus proposées.</p>
      <form class="form" id="newCampaign" style="max-width:420px" novalidate>
        <label class="field" for="campaignName">Nom de la nouvelle campagne
          <input id="campaignName" name="name" maxlength="40" placeholder="Vacances de printemps" required />
        </label>
        ${alertSlot}
        <div><button type="submit" class="ticket is-inverted"><span class="ticket-heading">Ouvrir la campagne</span></button></div>
      </form>`
  }

  function paint() {
    $('#kpis', root).innerHTML = numbers()
    $('#chart', root).innerHTML = frameBorders + chart()
    $('#tiers', root).innerHTML = tiers()
    $('#ledger', root).innerHTML = ledger()
    $('#students', root).innerHTML = students()
    $('#stamp', root).textContent = 'Mis à jour à ' + new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
    settle(root)
  }

  function layout() {
    const c = data.campaign
    const suffix = campaign ? '?campagne=' + campaign : ''
    root.innerHTML = `<section class="hero" aria-label="Chiffres">
        ${banner('TABLEAU DE BORD', 'banner-hero')}
        <div class="hero-inner">
          <h1 class="hero-title reveal-mask"><span class="reveal-line">ISC</span></h1>
          <p class="hero-pass-name reveal-mask"><span class="reveal-line">${esc(c.name)} en chiffres</span></p>
          <p class="hero-student reveal-mask" style="max-width:none"><span class="reveal-line">${c.closed ? 'Campagne terminée le ' + dayLabel(c.closed) : 'En cours depuis le ' + dayLabel(c.started)} · <span id="stamp"></span></span></p>
          ${
            data.campaigns.length > 1
              ? `<label class="field" style="max-width:320px;margin-top:24px" for="campaignPick">Campagne affichée<select id="campaignPick">${data.campaigns.map((row) => `<option value="${row.id}"${row.id === c.id ? ' selected' : ''}>${esc(row.name)}${row.closed ? '' : ' (en cours)'}</option>`).join('')}</select></label>`
              : ''
          }
          ${data.volatile ? `<div class="form" style="margin-top:24px">${notice('Les données ne sont pas sur un disque persistant : elles seront perdues au prochain déploiement. À corriger chez l’hébergeur avant d’ouvrir aux étudiants.')}</div>` : ''}
          ${data.configured ? '' : `<div class="form" style="margin-top:24px">${notice('Les noms des cafés, les récompenses et la carte sont encore des exemples. Remplacez-les avant d’imprimer l’affiche. <a href="#reglages" style="border-bottom:1px solid">Ouvrir les réglages</a>')}</div>`}
          <div class="kpi-grid" id="kpis"></div>
        </div>
      </section>
      <section class="slab slab--banners" aria-label="Visites et récompenses">
        ${banner('HOLIDAY PASS', 'banner-slab-top')}
        <div class="dash-grid">
          <div class="frame frame--left" id="chart"></div>
          <div>
            <div class="slab-intro"><h2 class="frame-title">Récompenses</h2><p class="frame-note">Une carte compte ${plural(data.tiers.at(-1)?.visits ?? 0, 'visite', 'visites')}, puis une nouvelle commence.</p></div>
            <div class="steps-list" id="tiers"></div>
          </div>
        </div>
        ${banner('HOLIDAY PASS', 'banner-slab-bottom')}
      </section>
      <section class="section" aria-label="Derniers passages">
        <div class="section-head"><h2 class="section-title">Derniers passages</h2><div class="section-actions"><a class="link" href="/api/team/admin/export/paiements.csv${suffix}" download><span>Exporter les paiements</span></a></div></div>
        <div id="ledger"></div>
      </section>
      <section class="section" aria-label="Étudiants">
        <div class="section-head"><h2 class="section-title">Étudiants</h2><div class="section-actions"><a class="link" href="/api/team/admin/export/etudiants.csv${suffix}" download><span>Exporter la liste</span></a></div></div>
        <div class="toolbar">
          <label class="field" for="search">Chercher un prénom, un numéro ou un pass<input id="search" type="search" autocomplete="off" enterkeyhint="search" /></label>
          <div class="chips" role="group" aria-label="Filtrer">${FILTERS.map(([key, label]) => `<button type="button" class="chip" data-filter="${key}" aria-pressed="${key === filter}">${label}</button>`).join('')}</div>
        </div>
        <div id="students"></div>
      </section>
      <section class="section" aria-label="Affiche">
        <h2 class="section-title">L’affiche</h2>
        <p class="section-note">À poser au comptoir : ${esc(data.origin.name)}. Son QR code crée le pass et permet de mesurer le taux de transfert.</p>
        <button type="button" class="link" id="poster"><span>Voir et imprimer l’affiche</span></button>
      </section>
      <section class="section" aria-label="Sauvegarde">
        <h2 class="section-title">La sauvegarde</h2>
        <p class="section-note">Une copie complète de la base : pass, visites, récompenses et réglages. Téléchargez-en une chaque semaine et gardez-la pour vous, elle contient les numéros de téléphone.</p>
        <a class="link" href="/api/team/admin/backup" download><span>Télécharger une sauvegarde</span></a>
      </section>
      <section class="section" aria-label="Campagne">
        <h2 class="section-title">La campagne</h2>
        ${campaignBlock()}
      </section>
      ${footer(data.cafe.name, '<a href="#reglages"><span class="underline-link">Réglages</span></a><a href="#scanner"><span class="underline-link">Scanner</span></a>')}`
    paint()
    $('#search', root).oninput = (event) => {
      query = event.target.value
      shown = PAGE
      $('#students', root).innerHTML = students()
    }
    const pick = $('#campaignPick', root)
    if (pick)
      pick.onchange = () => {
        campaign = Number(pick.value) === data.campaigns[0].id ? '' : pick.value
        load(true)
      }
    const form = $('#newCampaign', root)
    if (form)
      submit(form, async (values) => {
        await teamApi('team/admin/campaign', { name: values.get('name') })
        toast('Nouvelle campagne ouverte. Toutes les cartes repartent de zéro.')
        campaign = ''
        await load(true)
      })
  }

  async function load(full = false) {
    clearTimeout(timer)
    const run = ++request
    try {
      const next = await teamApi('team/admin' + (campaign ? '?campagne=' + campaign : ''))
      if (!alive || run !== request) return
      const first = !data
      data = next
      if (first || full) layout()
      else paint()
    } catch (error) {
      if (!alive || run !== request) return
      if (!data)
        root.innerHTML = `<section class="section"><h1 class="section-title">Tableau de bord</h1><div class="form">${notice(esc(error.message))}<div><button type="button" class="ticket is-inverted" id="again"><span class="ticket-heading">Réessayer</span></button></div></div></section>`
      else $('#stamp', root).textContent = 'Connexion perdue, nouvel essai en cours'
      if ($('#again', root)) $('#again', root).onclick = () => load()
    }
    if (alive) timer = setTimeout(() => !document.hidden && !$('dialog[open]') ? load() : (timer = setTimeout(() => load(), 5000)), 20000)
  }

  async function poster() {
    try {
      const { qr, url } = await teamApi('team/admin/signup-sign', { origin: location.origin })
      const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
      const dialog = sheet(
        `<article class="poster">${banner('HOLIDAY PASS', '')}<div class="poster-inner">
          <h2 class="hero-title">ISC</h2>
          <p class="hero-pass-name">${esc(data.campaign.name)}</p>
          <p class="hero-student">Pendant les vacances, rendez-vous ici : ${esc(data.cafe.name)}${data.cafe.address ? ', ' + esc(data.cafe.address) : ''}. Votre pass fidélité, sans appli à télécharger.</p>
          <div class="poster-qr"><img src="${qr}" alt="QR code d’inscription" /><div class="ticket is-inverted" style="width:150px"><span class="ticket-heading">Scannez,<br />c’est créé</span><span class="ticket-note">en 20 secondes</span></div></div>
          <ul class="poster-tiers">${data.tiers.map((tier) => `<li><b>${plural(tier.visits, 'visite', 'visites')}</b><span>${esc(tier.reward)}</span></li>`).join('')}</ul>
          <p class="poster-url">${esc(url)}</p>
        </div></article>
        <div class="form no-print">${local ? notice('Cette adresse est locale : le QR code ne marchera pas sur le téléphone des étudiants. Ouvrez le tableau de bord depuis l’adresse publique du site avant d’imprimer.') : ''}<div><button type="button" class="ticket is-inverted" id="print"><span class="ticket-heading">Imprimer</span></button></div></div>`,
        { label: 'Affiche' },
      )
      $('#print', dialog).onclick = () => window.print()
    } catch (error) {
      toast(esc(error.message))
    }
  }

  function closeCampaign() {
    const dialog = sheet(
      `<h2 class="section-title">Terminer « ${esc(data.campaign.name)} » ?</h2>
       <p class="section-note">Plus d’inscriptions ni de visites à partir de maintenant. Les étudiants gardent leur pass et peuvent encore retirer leurs récompenses. Vous pourrez ouvrir une nouvelle campagne ensuite.</p>
       <form class="form" id="confirmClose">${alertSlot}<div><button type="submit" class="ticket is-inverted"><span class="ticket-heading">Terminer la campagne</span></button></div><button type="button" class="link" data-close><span>Pas maintenant</span></button></form>`,
      { label: 'Terminer la campagne' },
    )
    submit($('#confirmClose', dialog), async () => {
      await teamApi('team/admin/close', {})
      dialog.close()
      toast('Campagne terminée.')
      await load(true)
    })
  }

  const onClick = (event) => {
    const target = event.target
    const customer = target.closest('[data-customer]')
    if (customer) return openCustomer(customer.dataset.customer, { onChange: () => load() })
    const spanChip = target.closest('[data-span]')
    if (spanChip) {
      span = Number(spanChip.dataset.span)
      $('#chart', root).innerHTML = frameBorders + chart()
      return
    }
    const filterChip = target.closest('[data-filter]')
    if (filterChip) {
      filter = filterChip.dataset.filter
      shown = PAGE
      for (const chip of $$('[data-filter]', root)) chip.setAttribute('aria-pressed', String(chip === filterChip))
      $('#students', root).innerHTML = students()
      return
    }
    if (target.closest('#more')) {
      shown += PAGE
      $('#students', root).innerHTML = students()
      return
    }
    if (target.closest('#poster')) return poster()
    if (target.closest('#closeCampaign')) return closeCampaign()
    const bar = target.closest('.bar')
    if (bar) $('#readout', root).textContent = bar.dataset.read
  }
  const onPoint = (event) => {
    const bar = event.target.closest?.('.bar')
    const readout = $('#readout', root)
    if (!readout) return
    if (bar) readout.textContent = bar.dataset.read
    else if (event.type === 'pointerout' || event.type === 'focusout') readout.textContent = readout.dataset.rest
  }
  root.addEventListener('click', onClick)
  for (const type of ['pointerover', 'pointerout', 'focusin', 'focusout']) root.addEventListener(type, onPoint)
  load()

  return () => {
    alive = false
    clearTimeout(timer)
    root.removeEventListener('click', onClick)
    for (const type of ['pointerover', 'pointerout', 'focusin', 'focusout']) root.removeEventListener(type, onPoint)
  }
}
