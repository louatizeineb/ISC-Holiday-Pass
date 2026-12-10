import { $, $$, esc, footer, hero, notice, strip, toast } from '/shared/core.js'
import { teamApi } from '/team/api.js'

const tierLine = (tier = { visits: '', reward: '' }) =>
  `<li class="line line--tier">
     <label class="field">Visites<input name="tierVisits" type="number" inputmode="numeric" min="1" max="60" value="${esc(tier.visits)}" required /></label>
     <label class="field">Récompense<input name="tierReward" maxlength="60" value="${esc(tier.reward)}" placeholder="Un café offert" required /></label>
     <button type="button" class="icon-btn" data-remove aria-label="Retirer ce palier">×</button>
   </li>`

const menuLine = (item = { name: '', price: '', category: '' }) =>
  `<li class="line line--menu">
     <label class="field">Article<input name="itemName" maxlength="40" value="${esc(item.name)}" required /></label>
     <label class="field">Prix (DT)<input name="itemPrice" inputmode="decimal" value="${item.price === '' ? '' : String(item.price / 1000).replace('.', ',')}" required /></label>
     <label class="field field--category">Catégorie<input name="itemCategory" maxlength="30" value="${esc(item.category)}" /></label>
     <button type="button" class="icon-btn" data-remove aria-label="Retirer cet article">×</button>
   </li>`

const price = (text) => Math.round(Number(String(text).trim().replace(',', '.')) * 1000)

export function mountSettings(root) {
  let alive = true
  let dirty = false

  function layout(s) {
    root.innerHTML = `${hero('Vos cafés, vos règles', 'Tout ce que voient les étudiants et l’équipe se règle ici. Les changements s’appliquent dès l’enregistrement, sur tous les téléphones.')}
      ${strip}
      <section class="section" aria-label="Réglages">
          ${s.configured ? '' : `<div style="max-width:760px;margin-bottom:28px">${notice('Ces valeurs sont des exemples. Remplacez-les par les vôtres, puis enregistrez.')}</div>`}
          <form class="settings" id="settings" novalidate>
            <fieldset>
              <legend>La campagne</legend>
              <div class="grid-2">
                <label class="field">Nom affiché sur le pass<input name="campaign" maxlength="40" value="${esc(s.campaign.name)}" required /></label>
                <label class="field">Contact pour les demandes sur les données<input name="contact" maxlength="80" value="${esc(s.contact)}" placeholder="E-mail ou téléphone du café" /></label>
              </div>
            </fieldset>
            <fieldset>
              <legend>Les cafés</legend>
              <p class="legend-note">Les étudiants s’inscrivent au premier et viennent au second.</p>
              <div class="grid-2">
                <label class="field">Café de départ, près de l’ISC<input name="origin" maxlength="40" value="${esc(s.origin.name)}" required /></label>
                <label class="field">Café d’arrivée<input name="cafe" maxlength="40" value="${esc(s.cafe.name)}" required /></label>
                <label class="field">Adresse du café d’arrivée<input name="address" maxlength="120" value="${esc(s.cafe.address)}" placeholder="Numéro, rue, ville" /></label>
                <label class="field">Lien vers la carte (facultatif)<input name="mapUrl" type="url" inputmode="url" maxlength="300" value="${esc(s.cafe.mapUrl)}" placeholder="https://maps.app.goo.gl/…" /><span class="field-hint">Sans lien, l’itinéraire part de l’adresse.</span></label>
              </div>
            </fieldset>
            <fieldset>
              <legend>Les récompenses</legend>
              <p class="legend-note">Une récompense par palier de visites. Après le dernier palier, la carte est pleine et la visite suivante en ouvre une nouvelle. Tant qu’aucune récompense n’a été remise, changer un palier recalcule toutes les cartes. Ensuite, seuls les noms se changent jusqu’à la campagne suivante.</p>
              <ul class="line-list" id="tiers">${s.tiers.map(tierLine).join('')}</ul>
              <button type="button" class="link" id="addTier"><span>Ajouter un palier</span></button>
            </fieldset>
            <fieldset>
              <legend>Les règles</legend>
              <div class="choice" role="radiogroup" aria-labelledby="askTitle">
                <p class="choice-title" id="askTitle">Au comptoir, l’équipe saisit-elle l’addition ?</p>
                <label><input type="radio" name="askAmount" value="1"${s.campaign.askAmount ? ' checked' : ''} /><span>Oui, à chaque visite<small>Vous suivez ce que le pass rapporte, et vous pouvez fixer une addition minimum.</small></span></label>
                <label><input type="radio" name="askAmount" value="0"${s.campaign.askAmount ? '' : ' checked'} /><span>Non, un scan suffit<small>Plus rapide aux heures de pointe. Le tableau de bord compte les visites, sans les montants.</small></span></label>
              </div>
              <div class="choice" role="radiogroup" aria-labelledby="waitTitle">
                <p class="choice-title" id="waitTitle">Quand une récompense est-elle remise ?</p>
                <label><input type="radio" name="rewardWait" value="0"${s.campaign.rewardWait ? '' : ' checked'} /><span>Le jour où elle est gagnée<small>L’étudiant peut la demander tout de suite.</small></span></label>
                <label><input type="radio" name="rewardWait" value="1"${s.campaign.rewardWait ? ' checked' : ''} /><span>À partir du lendemain<small>L’étudiant revient pour en profiter.</small></span></label>
              </div>
              <div class="grid-2">
                <label class="field">Visites comptées par jour et par étudiant<input name="dailyLimit" type="number" inputmode="numeric" min="1" max="10" value="${s.campaign.dailyLimit}" required /><span class="field-hint">Au-delà, la carte ne gagne plus de rond dans la journée.</span></label>
                <label class="field" id="minField"${s.campaign.askAmount ? '' : ' hidden'}>Addition minimum pour une visite (DT)<input name="minAmount" inputmode="decimal" value="${String(s.campaign.minAmount / 1000).replace('.', ',')}" required /></label>
              </div>
            </fieldset>
            <fieldset>
              <legend>La carte</legend>
              <p class="legend-note">Elle s’affiche sur le pass et sert au comptoir pour détailler une addition. Vous pouvez la laisser vide.</p>
              <ul class="line-list" id="menu">${s.menu.map(menuLine).join('')}</ul>
              <button type="button" class="link" id="addItem"><span>Ajouter un article</span></button>
            </fieldset>
            <fieldset>
              <legend>Les codes d’accès</legend>
              <p class="legend-note">Le code du service et celui du gérant se changent chez l’hébergeur, dans les variables STAFF_KEY et ADMIN_KEY. Changez-les si une personne quitte l’équipe : tous ceux qui utilisaient l’ancien code sont déconnectés.</p>
            </fieldset>
            <div class="save-bar">
              <button type="submit" class="btn btn--auto">Enregistrer</button>
              <div class="save-status" role="alert" id="saveStatus"></div>
            </div>
          </form>
      </section>
      ${footer(s.cafe.name, '<a href="#tableau">Tableau de bord</a><a href="#scanner">Scanner</a>')}`
    const form = $('#settings', root)
    const status = $('#saveStatus', root)
    form.addEventListener('input', () => {
      $('#minField', root).hidden = form.elements.askAmount.value !== '1'
      dirty = true
      status.textContent = 'Modifications non enregistrées.'
    })
    form.addEventListener('click', (event) => {
      const remove = event.target.closest('[data-remove]')
      if (remove) {
        remove.closest('.line').remove()
        form.dispatchEvent(new Event('input'))
      }
    })
    $('#addTier', root).onclick = () => {
      $('#tiers', root).insertAdjacentHTML('beforeend', tierLine())
      $('#tiers', root).lastElementChild.querySelector('input').focus()
    }
    $('#addItem', root).onclick = () => {
      $('#menu', root).insertAdjacentHTML('beforeend', menuLine())
      $('#menu', root).lastElementChild.querySelector('input').focus()
    }
    form.addEventListener('submit', async (event) => {
      event.preventDefault()
      const button = $('[type=submit]', form)
      if (button.getAttribute('aria-busy') === 'true') return
      const value = (name) => form.elements[name].value
      const body = {
        contact: value('contact'),
        campaign: { name: value('campaign'), dailyLimit: Number(value('dailyLimit')), minAmount: price(value('minAmount')), askAmount: value('askAmount') === '1', rewardWait: value('rewardWait') === '1' },
        origin: { name: value('origin') },
        cafe: { name: value('cafe'), address: value('address'), mapUrl: value('mapUrl').trim() },
        tiers: $$('#tiers .line', root).map((line) => ({
          visits: Number($('[name=tierVisits]', line).value),
          reward: $('[name=tierReward]', line).value,
        })),
        menu: $$('#menu .line', root).map((line) => ({
          name: $('[name=itemName]', line).value,
          price: price($('[name=itemPrice]', line).value),
          category: $('[name=itemCategory]', line).value,
        })),
      }
      button.setAttribute('aria-busy', 'true')
      status.textContent = 'Enregistrement…'
      try {
        const saved = await teamApi('team/admin/settings', body)
        if (!alive) return
        dirty = false
        const scroll = window.scrollY
        layout(saved)
        window.scrollTo(0, scroll)
        toast('Réglages enregistrés. Les pass ouverts se mettent à jour.')
      } catch (error) {
        if (!alive) return
        button.removeAttribute('aria-busy')
        status.innerHTML = notice(esc(error.message))
      }
    })
  }

  const warn = (event) => {
    if (dirty) event.preventDefault()
  }
  window.addEventListener('beforeunload', warn)
  teamApi('team/admin/settings')
    .then((s) => alive && layout(s))
    .catch((error) => {
      if (alive) root.innerHTML = `<section class="section"><h1 class="section-title">Réglages</h1><div class="form">${notice(esc(error.message))}</div></section>`
    })

  return () => {
    alive = false
    window.removeEventListener('beforeunload', warn)
  }
}
