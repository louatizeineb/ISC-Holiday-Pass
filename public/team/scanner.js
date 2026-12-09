import { $, $$, api, banner, dinars, esc, frameBorders, money, notice, ordinal, pixel, plural, reducedMotion, toast } from '/shared/core.js'
import { teamApi } from '/team/api.js'
import { openRecovery } from '/team/recovery.js'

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
  let returnTimer

  function stopCamera() {
    stream?.getTracks().forEach((track) => track.stop())
    stream = null
  }

  // ── Ready: the camera is already looking ──
  function ready(message = '') {
    student = null
    clearTimeout(returnTimer)
    root.innerHTML = `<main class="scan">
      ${banner('SCANNER', 'scan-banner')}
      <div class="viewfinder">${frameBorders}
        <video playsinline muted hidden></video>
        <div class="viewfinder-corners" hidden></div>
        <div class="viewfinder-msg" id="camState">${pixel('qr', { unit: 4, still: true })}<p class="frame-note">Ouverture de la caméra…</p></div>
      </div>
      <p class="scan-caption" role="status" id="caption">${message}</p>
      <form class="scan-pad form" id="manual" hidden novalidate>
        <label class="field" for="passId">Numéro du pass
          <input id="passId" name="id" placeholder="ISC-…" autocapitalize="characters" autocomplete="off" spellcheck="false" enterkeyhint="search" />
        </label>
        <div role="alert"></div>
        <button type="submit" class="ticket ticket--wide"><span class="ticket-heading">Chercher ce pass</span></button>
      </form>
      <p class="scan-rule" id="rule"></p>
      <div class="scan-foot slab-links">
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
          : `${rules.dailyLimit === 1 ? 'Une visite comptée' : rules.dailyLimit + ' visites comptées'} par étudiant et par jour, à partir de ${money(rules.minAmount)}.`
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
    state.innerHTML = `${pixel('alert', { unit: 6, still: true })}<p class="frame-note">${message}</p><button type="button" class="link" id="retryCam"><span>Réessayer la caméra</span></button>`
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
          `<div class="handover"><span><small>À remettre</small>${esc(reward.reward)}</span><button type="button" class="chip" data-redeem="${reward.round}:${reward.visits}">Remis</button></div>`,
      )
      .join('')

  function who(p) {
    const meta = p.visits
      ? `${plural(p.visits, 'visite', 'visites')} · ${p.next.newCard ? 'carte pleine' : `prochaine récompense dans ${p.next.remaining}`}`
      : 'Première visite'
    const rule = p.campaign.closed
      ? notice('La campagne est terminée : plus de visites à enregistrer. Les récompenses restent à remettre.')
      : p.today.reached
        ? notice(
            `Déjà ${p.today.limit === 1 ? 'une visite comptée' : p.today.limit + ' visites comptées'} aujourd’hui. L’addition sera enregistrée, sans nouveau tampon.`,
          )
        : ''
    return `<div class="who"><h1 class="who-name">${esc(p.name)}</h1><p class="who-meta">${meta}</p>${rule}${handovers(p)}</div>`
  }

  function counter(error = '') {
    const p = student
    const closed = p.campaign.closed
    root.innerHTML = `<main class="scan">
      ${who(p)}
      ${
        closed
          ? ''
          : `<div class="amount"><span class="amount-label">Addition</span><output class="amount-value is-empty" id="amount" aria-live="polite">0 <small>DT</small></output></div>
      <div class="keypad" role="group" aria-label="Montant de l’addition">
        ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button type="button" class="key" data-key="${n}">${n}</button>`).join('')}
        <button type="button" class="key" data-key="," aria-label="Virgule">,</button>
        <button type="button" class="key" data-key="0">0</button>
        <button type="button" class="key" data-key="back" aria-label="Effacer">${pixel('back', { unit: 3, still: true })}</button>
      </div>
      ${
        p.menu.length
          ? `<details class="items"><summary class="link"><span>Détailler les articles</span></summary><div class="chips">${p.menu
              .map((item) => `<button type="button" class="chip" data-item="${item.id}">${esc(item.name)} · <b>${dinars(item.price)}</b><b data-qty></b></button>`)
              .join('')}</div></details>`
          : ''
      }
      <div class="scan-pad" role="alert" id="payError" style="margin-top:12px">${error ? notice(esc(error)) : ''}</div>
      <button type="button" class="ticket ticket--wide" id="validate" disabled><span class="ticket-heading">Valider la visite</span><span class="ticket-note" id="validateNote">saisissez l’addition</span></button>`
      }
      <p class="scan-rule" id="rule"></p>
      <div class="scan-foot slab-links"><button type="button" class="link" id="cancel"><span>${closed ? 'Scanner le suivant' : 'Annuler'}</span></button></div>
    </main>`
    $('#cancel', root).onclick = () => ready()
    if (!closed) paint()
  }

  function paint() {
    const value = $('#amount', root)
    const total = amount()
    const [whole, decimals] = typed.split(',')
    value.innerHTML = `${typed ? Number(whole || 0).toLocaleString('fr-FR') + (decimals !== undefined ? ',' + decimals : '') : '0'} <small>DT</small>`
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
          ? money(total) + ' · sans tampon'
          : money(total) + ' · ' + ordinal(student.visits + 1) + ' visite'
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
        amount: amount(),
        items: Object.fromEntries(items),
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
      ${pixel('check', { unit: 8 })}
      <h1 class="done-title">${counted ? 'Visite enregistrée' : 'Addition enregistrée'}</h1>
      <p class="done-meta">${esc(p.name)} · ${counted ? ordinal(p.visits) + ' visite' : 'visite du jour déjà comptée'} · ${money(paid)}</p>
      <div id="handovers">${handovers(p)}</div>
      <button type="button" class="ticket ticket--wide is-inverted" id="next"><span class="ticket-heading">Scanner le suivant</span></button>
      <div class="countdown" id="countdown" hidden></div>
    </main>`
    requestAnimationFrame(() => $('.px', root)?.classList.add('is-visible'))
    $('#next', root).onclick = () => ready()
    autoReturn()
  }

  // With a reward to hand over the screen waits for the barista.
  function autoReturn() {
    clearTimeout(returnTimer)
    const bar = $('#countdown', root)
    if (!bar || student.available.length) return
    if (!reducedMotion()) bar.hidden = false
    returnTimer = setTimeout(() => alive && $('#countdown', root) && ready(), 5000)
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
        autoReturn()
      } else counter()
    } catch (error) {
      button.disabled = false
      toast(esc(error.message))
    }
  }

  const onClick = (event) => {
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
    if (document.hidden) stopCamera()
    else if (!student && alive && !$('dialog[open]')) ready()
  }
  root.addEventListener('click', onClick)
  document.addEventListener('keydown', onKey)
  document.addEventListener('visibilitychange', onHide)
  window.addEventListener('pagehide', stopCamera)
  ready()

  return () => {
    alive = false
    clearTimeout(returnTimer)
    stopCamera()
    root.removeEventListener('click', onClick)
    document.removeEventListener('keydown', onKey)
    document.removeEventListener('visibilitychange', onHide)
    window.removeEventListener('pagehide', stopCamera)
  }
}
