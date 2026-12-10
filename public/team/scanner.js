import { $, $$, api, cardDates, cardRewards, dinars, esc, hero, money, notice, ordinal, plural, rings, strip, toast } from '/shared/core.js'
import { teamApi } from '/team/api.js'
import { openPassLink, openRecovery } from '/team/recovery.js'

const PASS = /^(?:ISC-)?([A-F0-9]{16})$/
const receiptId = () => crypto.randomUUID()

let decoder
function loadDecoder() {
  decoder ??= new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = '/vendor/jsqr.js'
    script.onload = resolve
    script.onerror = () => {
      script.remove()
      decoder = null
      reject(Error('Le lecteur ne s’est pas chargé. Saisissez le numéro du pass.'))
    }
    document.head.append(script)
  })
  return decoder
}

export function mountScanner(root, { demo = false } = {}) {
  let alive = true
  let stream
  let student
  let receipt
  let typed = ''
  let items = new Map()
  const phoneLink = '<button type="button" class="link" data-phone><span>Afficher le QR pour ouvrir le pass sur le téléphone du client</span></button>'

  let returnTimer
  function cancelReturn() {
    clearTimeout(returnTimer)
    $('.countdown', root)?.remove()
  }

  function stopCamera() {
    stream?.getTracks().forEach((track) => track.stop())
    stream = null
  }

  // ── Ready: the camera is already looking ──
  function ready(message = '') {
    cancelReturn()
    student = null
    root.innerHTML = `<main class="scan">
      <h1>Scanner un pass</h1>
      <div class="viewfinder">
        <video playsinline muted hidden></video>
        <div class="viewfinder-corners" hidden></div>
        <div class="viewfinder-msg" id="camState"><p>Ouverture de la caméra…</p></div>
      </div>
      <p class="scan-caption" role="status" id="caption">${message}</p>
      <form class="scan-pad form" id="manual" hidden novalidate>
        <label class="field" for="passId">Numéro du pass
          <input id="passId" name="id" placeholder="ISC-…" autocapitalize="characters" autocomplete="off" spellcheck="false" enterkeyhint="search" />
        </label>
        <div role="alert"></div>
        <button type="submit" class="btn">Chercher ce pass</button>
      </form>
      <p class="scan-rule" id="rule"></p>
      <div class="scan-foot">
        <button type="button" class="link" id="byNumber"><span>Saisir un numéro</span></button>
        <button type="button" class="link" id="lost"><span>Pass perdu ?</span></button>
        ${demo ? '<button type="button" class="link" id="demoScan"><span>Démo : scanner le pass de ce navigateur</span></button>' : ''}
      </div>
    </main>`
    teamApi('team/session')
      .then(({ rules }) => {
        const line = $('#rule', root)
        if (!line) return
        line.textContent = rules.closed
          ? 'Campagne terminée. Plus de nouvelles visites, les récompenses gagnées restent à remettre.'
          : `${rules.dailyLimit === 1 ? 'Une visite comptée' : rules.dailyLimit + ' visites comptées'} par étudiant et par jour${rules.askAmount ? ', à partir de ' + money(rules.minAmount) : ''}.${rules.rewardWait ? ' Récompenses remises à partir du lendemain.' : ''}`
      })
      .catch(() => {})
    $('#byNumber', root).onclick = () => {
      $('#manual', root).hidden = false
      $('#passId', root).focus()
    }
    $('#lost', root).onclick = () => {
      stopCamera()
      openRecovery().addEventListener('close', () => alive && !student && ready())
    }
    if (demo)
      $('#demoScan', root).onclick = async () => {
        try {
          await lookup((await api('me')).id)
        } catch {
          $('#caption', root).textContent = 'Créez d’abord un pass dans ce navigateur.'
        }
      }
    $('#manual', root).onsubmit = async (event) => {
      event.preventDefault()
      const slot = $('#manual [role=alert]', root)
      slot.innerHTML = ''
      try {
        await lookup($('#passId', root).value)
      } catch (error) {
        slot.innerHTML = notice(esc(error.message))
      }
    }
    camera()
  }

  function cameraOff(message) {
    stopCamera()
    const state = $('#camState', root)
    if (!state) return
    $('video', root).hidden = true
    $('.viewfinder-corners', root).hidden = true
    state.hidden = false
    state.innerHTML = `<p>${message}</p><button type="button" class="link" id="retryCam"><span>Réessayer la caméra</span></button>`
    $('#retryCam', root).onclick = () => ready()
    $('#manual', root).hidden = false
  }

  async function camera() {
    stopCamera()
    const video = $('video', root)
    try {
      if (!navigator.mediaDevices?.getUserMedia)
        throw Object.assign(Error('La caméra demande une adresse en https. Saisissez le numéro du pass.'), { name: 'NoHttps' })
      await loadDecoder()
      const media = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } },
        audio: false,
      })
      if (!alive || !video.isConnected) return media.getTracks().forEach((track) => track.stop())
      stream = media
      video.srcObject = media
      await video.play()
      video.hidden = false
      $('.viewfinder-corners', root).hidden = false
      $('#camState', root).hidden = true
      if (!$('#caption', root).textContent) $('#caption', root).textContent = 'Placez le QR code du pass dans le cadre.'
      const canvas = document.createElement('canvas')
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      let refused = ''
      const tick = async () => {
        if (stream !== media || !video.isConnected) return
        if (video.readyState >= 2 && video.videoWidth) {
          canvas.width = 480
          canvas.height = Math.round((480 * video.videoHeight) / video.videoWidth)
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
          const image = ctx.getImageData(0, 0, canvas.width, canvas.height)
          const code = window.jsQR(image.data, image.width, image.height)?.data
          if (code && code !== refused) {
            try {
              await lookup(code)
              return
            } catch (error) {
              refused = code
              setTimeout(() => (refused = ''), 2500)
              if ($('#caption', root)) $('#caption', root).textContent = error.message
            }
          }
        }
        setTimeout(tick, 140)
      }
      tick()
    } catch (error) {
      if (!alive) return
      cameraOff(
        error.name === 'NotAllowedError'
          ? 'Caméra refusée. Autorisez-la dans les réglages du navigateur, ou saisissez le numéro du pass.'
          : error.name === 'NotFoundError'
            ? 'Aucune caméra sur cet appareil. Saisissez le numéro du pass.'
            : error.name === 'NotReadableError'
              ? 'La caméra est utilisée par une autre application. Fermez-la, puis réessayez.'
              : error.name === 'NoHttps'
                ? error.message
                : 'La caméra ne démarre pas sur cet appareil. Saisissez le numéro du pass.',
      )
    }
  }

  async function lookup(value) {
    const id = String(value).trim().toUpperCase().match(PASS)?.[1]
    if (!id) throw Error('Ce QR code n’est pas un pass.')
    const found = await teamApi('team/student/' + id + '/scan', {})
    if (!alive) return
    stopCamera()
    navigator.vibrate?.(40)
    student = found
    receipt = receiptId()
    typed = ''
    items = new Map()
    counter()
  }

  // ── Student found: amount, then one tap ──
  const amount = () => Math.round(Number(typed.replace(',', '.') || 0) * 1000)
  const handovers = (p) =>
    p.available
      .map(
        (reward) =>
          `<div class="hand"><span><small>À remettre maintenant</small>${esc(reward.reward)}</span><button type="button" data-redeem="${reward.round}:${reward.visits}">Remis</button></div>`,
      )
      .join('') +
    p.pending
      .map((reward) => `<div class="hand hand--later"><span><small>Gagné aujourd’hui, à remettre à partir de demain</small>${esc(reward.reward)}</span></div>`)
      .join('')

  const card = (p, fresh = 0) =>
    p.size && p.size <= 20 ? rings({ size: p.size, done: p.position, rewards: cardRewards(p.card), dates: cardDates(p), fresh, mini: true }) : ''

  function counter(error = '') {
    const p = student
    const closed = p.campaign.closed
    const asks = p.campaign.askAmount
    // Without a bill, a second scan the same day has nothing to record.
    const nothing = closed || (!asks && p.today.reached)
    const meta = p.visits
      ? `${plural(p.visits, 'visite', 'visites')}, ${p.next.newCard ? 'carte pleine' : p.next.remaining === 1 ? 'récompense à la prochaine' : `prochaine récompense dans ${p.next.remaining}`}`
      : 'Première visite'
    const rule = closed
      ? notice('La campagne est terminée : plus de visites à enregistrer. Les récompenses restent à remettre.')
      : p.today.reached
        ? notice(
            `Déjà ${p.today.limit === 1 ? 'une visite comptée' : p.today.limit + ' visites comptées'} aujourd’hui. ${asks ? 'L’addition sera enregistrée, sans nouveau rond sur la carte.' : 'Rien à enregistrer.'}`,
          )
        : ''
    root.innerHTML = `<main class="counter">
      ${hero(`<span class="who-name">${esc(p.name)}</span>`, meta)}
      ${strip}
      <div class="counter-body">
      ${rule}${handovers(p)}
      ${card(p)}
      ${
        nothing
          ? ''
          : !asks
            ? `<div role="alert" id="payError">${error ? notice(esc(error)) : ''}</div>
      <button type="button" class="btn" id="validate">Valider la visite<small>${ordinal(p.visits + 1)} visite</small></button>`
            : `<div class="amount"><span class="amount-label">Addition</span><output class="amount-value is-empty" id="amount" aria-live="polite">0 <small>DT</small></output></div>
      <div class="keypad" role="group" aria-label="Montant de l’addition">
        ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button type="button" class="key" data-key="${n}">${n}</button>`).join('')}
        <button type="button" class="key" data-key="," aria-label="Virgule">,</button>
        <button type="button" class="key" data-key="0">0</button>
        <button type="button" class="key" data-key="back" aria-label="Effacer"><svg width="30" height="22" viewBox="0 0 30 22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 2h16a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H10L2 11l8-9Z"/><path d="m15 8 6 6m0-6-6 6"/></svg></button>
      </div>
      ${
        p.menu.length
          ? `<details class="items"><summary class="link"><span>Détailler les articles</span></summary><div class="chips">${p.menu
              .map((item) => `<button type="button" class="chip" data-item="${item.id}">${esc(item.name)} <b>${dinars(item.price)}</b><b data-qty></b></button>`)
              .join('')}</div></details>`
          : ''
      }
      <div role="alert" id="payError">${error ? notice(esc(error)) : ''}</div>
      <button type="button" class="btn" id="validate" disabled>Valider la visite<small id="validateNote">saisissez l’addition</small></button>`
      }
      ${phoneLink}
      <div class="counter-foot"><button type="button" class="link" id="cancel"><span>${nothing ? 'Scanner le suivant' : 'Annuler ce scan'}</span></button></div>
      </div>
    </main>`
    $('#cancel', root).onclick = () => ready()
    if (!nothing && asks) paint()
  }

  function paint() {
    const value = $('#amount', root)
    const total = amount()
    const [whole, decimals] = typed.split(',')
    value.innerHTML = `${typed ? Number(whole || 0).toLocaleString('fr-FR') + (decimals !== undefined ? ',' + decimals + `<i>${'0'.repeat(3 - decimals.length)}</i>` : '') : '0'} <small>DT</small>`
    value.classList.toggle('is-empty', !typed)
    for (const chip of $$('[data-item]', root)) {
      const qty = items.get(chip.dataset.item) || 0
      chip.classList.toggle('is-on', qty > 0)
      chip.querySelector('[data-qty]').textContent = qty ? ' ×' + qty : ''
    }
    const min = student.campaign.minAmount
    const ok = total >= min
    $('#validate', root).disabled = !ok
    $('#validateNote', root).textContent = !total
      ? 'saisissez l’addition'
      : !ok
        ? 'minimum ' + money(min)
        : student.today.reached
          ? money(total) + ', sans nouveau rond'
          : money(total) + ', ' + ordinal(student.visits + 1) + ' visite'
  }

  function press(key) {
    if (!student || student.campaign.closed || !$('#amount', root)) return
    if (items.size) {
      items = new Map()
      typed = ''
    }
    if (key === 'back') typed = typed.slice(0, -1)
    else if (key === ',') typed = typed.includes(',') ? typed : (typed || '0') + ','
    else {
      const [whole, decimals] = typed.split(',')
      if (decimals !== undefined ? decimals.length >= 3 : whole.length >= 4) return
      typed = typed === '0' ? key : typed + key
    }
    paint()
  }

  function addItem(id) {
    items.set(id, (items.get(id) || 0) + 1)
    const total = student.menu.reduce((sum, item) => sum + item.price * (items.get(String(item.id)) || 0), 0)
    typed = String(total / 1000).replace('.', ',')
    paint()
  }

  async function validate(button) {
    if (button.getAttribute('aria-busy') === 'true') return
    button.setAttribute('aria-busy', 'true')
    try {
      const result = await teamApi('team/student/' + student.id + '/visit', {
        receipt,
        ...(student.campaign.askAmount ? { amount: amount(), items: Object.fromEntries(items) } : {}),
      })
      if (!alive) return
      student = result
      done(result)
    } catch (error) {
      if (!alive) return
      button.removeAttribute('aria-busy')
      $('#payError', root).innerHTML = notice(esc(error.message))
    }
  }

  // ── Done: impossible to miss, then back to the camera ──
  function done(p) {
    const { counted, amount: paid } = p.recorded
    navigator.vibrate?.(counted ? [50, 40, 90] : 50)
    root.innerHTML = `<main class="scan-done" aria-live="assertive">
      <h1 class="done-title">${counted ? 'Visite enregistrée' : 'Addition enregistrée'}</h1>
      <p class="done-meta"><b>${esc(p.name)}</b>, ${counted ? ordinal(p.visits) + ' visite' : 'visite du jour déjà comptée'}${paid ? ', ' + money(paid) : ''}</p>
      ${card(p, counted ? p.position : 0)}
      <div id="handovers">${handovers(p)}</div>
      <button type="button" class="btn" id="next">Scanner le suivant</button>
      ${phoneLink}
    </main>`
    const receiptScreen = $('.scan-done', root)
    if (!p.available.length && !document.hidden) {
      receiptScreen.insertAdjacentHTML('beforeend', '<div class="countdown" aria-hidden="true"></div>')
      returnTimer = setTimeout(ready, 5000)
      for (const event of ['pointerdown', 'focusin', 'click']) {
        receiptScreen.addEventListener(event, cancelReturn, { once: true })
      }
    }
    $('#next', root).onclick = () => ready()
  }

  async function redeem(button) {
    const [round, visits] = button.dataset.redeem.split(':').map(Number)
    button.disabled = true
    try {
      const who = student
      const updated = await teamApi('team/student/' + who.id + '/redeem', { round, visits })
      if (!alive || student !== who) return
      student = { ...updated, recorded: who.recorded }
      toast('Récompense remise.')
      const slot = $('#handovers', root)
      if (slot) {
        slot.innerHTML = handovers(student)
      } else counter()
    } catch (error) {
      button.disabled = false
      toast(esc(error.message))
    }
  }

  const onClick = (event) => {
    if (student && event.target.closest('[data-phone]')) return openPassLink()
    const key = event.target.closest('[data-key]')
    if (key) return press(key.dataset.key)
    const item = event.target.closest('[data-item]')
    if (item) return addItem(item.dataset.item)
    const reward = event.target.closest('[data-redeem]')
    if (reward) return redeem(reward)
    const button = event.target.closest('#validate')
    if (button && !button.disabled) validate(button)
  }
  const onKey = (event) => {
    if (!student || event.target.closest('input, textarea, dialog') || event.metaKey || event.ctrlKey) return
    if (event.key === 'Enter' && event.target.closest('button, a') && event.target.id !== 'validate') return
    if (/^\d$/.test(event.key)) press(event.key)
    else if (event.key === ',' || event.key === '.') press(',')
    else if (event.key === 'Backspace') press('back')
    else if (event.key === 'Enter' && $('#validate', root) && !$('#validate', root).disabled) validate($('#validate', root))
    else return
    event.preventDefault()
  }
  const onHide = () => {
    if (document.hidden) {
      cancelReturn()
      stopCamera()
    }
    else if (!student && alive && !$('dialog[open]')) ready()
  }
  root.addEventListener('click', onClick)
  document.addEventListener('keydown', onKey)
  document.addEventListener('visibilitychange', onHide)
  window.addEventListener('pagehide', stopCamera)
  ready()

  return () => {
    alive = false
    cancelReturn()
    stopCamera()
    root.removeEventListener('click', onClick)
    document.removeEventListener('keydown', onKey)
    document.removeEventListener('visibilitychange', onHide)
    window.removeEventListener('pagehide', stopCamera)
  }
}
