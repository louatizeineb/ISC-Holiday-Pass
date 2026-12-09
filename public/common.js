const $ = (s) => document.querySelector(s)
const main = $('#app'),
  dialog = $('dialog')
const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ],
  )
const money = (v) =>
  (v / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 3 }) + ' DT'
const date = (v) =>
  new Date(v.replace(' ', 'T') + 'Z').toLocaleString('fr-FR', {
    dateStyle: 'short',
    timeStyle: 'short',
  })
async function api(url, body, headers = {}) {
  const res = await fetch('/api/' + url, {
    method: body ? 'POST' : 'GET',
    headers: {
      'content-type': 'application/json',
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await res.json()
  if (!res.ok) {
    throw Object.assign(Error(data.error), { status: res.status })
  }
  return data
}
const meta = (label, closed) =>
  `<div class="meta"><span>ISC / ${label}</span><span class="status"><i></i>${closed ? 'Période de retrait' : 'Saison en cours'}</span></div>`
function modal(html) {
  $('#modal').innerHTML = html
  if (!dialog.open) dialog.showModal()
}
function action(form, fn) {
  form.onsubmit = async (e) => {
    e.preventDefault()
    const b =
      form.querySelector('[type=submit]') || form.querySelector('button')
    const values = new FormData(form, e.submitter || undefined)
    b.disabled = true
    try {
      await fn(values)
    } catch (err) {
      form.querySelector('[role=alert]').textContent = err.message
    } finally {
      b.disabled = false
    }
  }
}
const alertBox = '<div role="alert" class="notice"></div>'
const itemsLabel = (row) =>
  (row.items || []).map((x) => x.qty + ' × ' + esc(x.name)).join(', ')
const ledger = (rows) =>
  rows.length
    ? `<div class="scroll"><table><thead><tr><th>Date</th>${rows[0].name !== undefined ? '<th>Étudiant</th>' : ''}<th>Montant payé</th></tr></thead><tbody>${rows.map((r) => `<tr><td>${date(r.at)}${r.items?.length ? '<br>' + itemsLabel(r) : ''}</td>${r.name !== undefined ? `<td>${esc(r.name)}</td>` : ''}<td>${money(r.amount)}</td></tr>`).join('')}</tbody></table></div>`
    : '<p class="muted">Aucun passage enregistré.</p>'

function reward(p) {
  if (p.redeemed) return 'Article offert retiré'
  if (p.remaining && p.closed) return 'Saison terminée · objectif non atteint'
  if (p.remaining)
    return (
      'Encore ' +
      p.remaining +
      (p.remaining === 1 ? ' visite' : ' visites') +
      ' pour votre article offert'
    )
  return 'Article offert disponible au café'
}

function passNumber(id) {
  return `<span class="pass-number"><code>ISC-${esc(id)}</code><button type="button" class="copy-pass" aria-label="Copier le numéro du pass"><span aria-live="polite">Copier</span></button></span>`
}
document.addEventListener('click', async (event) => {
  const button = event.target.closest('.copy-pass')
  if (!button) return
  const code = button.previousElementSibling
  const label = button.firstElementChild
  try {
    await navigator.clipboard.writeText(code.textContent)
    label.textContent = 'Copié ✓'
  } catch {
    const range = document.createRange()
    range.selectNodeContents(code)
    const selection = window.getSelection()
    selection.removeAllRanges()
    selection.addRange(range)
    label.textContent = document.execCommand('copy') ? 'Copié ✓' : 'Texte sélectionné'
  }
  setTimeout(() => { label.textContent = 'Copier' }, 2200)
})
