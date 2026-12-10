import { $, alertSlot, esc, notice, sheet, submit, when } from '/shared/core.js'
import { teamApi } from '/team/api.js'

async function showRecoveryCode(dialog, id) {
  const issued = await teamApi('team/student/' + id + '/recovery', { origin: location.origin })
  $('.sheet-body', dialog).innerHTML = `<h2 class="section-title">Récupérer le pass</h2>
    <p class="section-note">Le client scanne ce QR avec son téléphone et touche le lien. Il peut aussi saisir le code dans « J’ai déjà un pass ».</p>
    <img class="code-qr" src="${issued.qr}" alt="QR code de récupération" />
    <p class="big-code num">${issued.code.slice(0, 3)} ${issued.code.slice(3)}</p>
    <p class="section-note">Valable ${issued.minutes} minutes, une seule fois.</p>
    <button type="button" class="btn" data-close>Terminé</button>`
}

export async function openPassLink(student) {
  const dialog = sheet('<h2 class="section-title">Ouvrir mon pass</h2><p role="status">Préparation du QR code…</p>', { label: 'Ouvrir mon pass' })
  const body = $('.sheet-body', dialog)
  try {
    const { url, qr } = await teamApi('team/pass-link', { origin: location.origin })
    body.innerHTML = `<h2 class="section-title">Ouvrir mon pass</h2>
      <p class="section-note">Avec votre téléphone, scannez ce QR et touchez le lien. Ouvrez-le dans le navigateur utilisé à l’inscription.</p>
      <img class="code-qr" src="${qr}" alt="Scanner pour ouvrir le pass sur votre téléphone" />
      <p class="section-note">Vous pouvez aussi ouvrir <b>${esc(new URL(url).host)}</b> dans ce navigateur.</p>
      <details class="items"><summary class="link">Le téléphone demande un code ?</summary>
        <p class="section-note">Équipe : vérifiez avec le client qu’il s’agit bien du pass de ${esc(student.name)} avant de lui donner accès.</p>
        <button type="button" class="btn" id="issue">Créer un code de récupération</button>
      </details><div role="alert"></div>`
    $('#issue', dialog).onclick = async (event) => {
      const button = event.currentTarget
      button.disabled = true
      try {
        await showRecoveryCode(dialog, student.id)
      } catch (error) {
        button.disabled = false
        $('[role=alert]', dialog).textContent = error.message
      }
    }
  } catch (error) {
    body.innerHTML = notice(esc(error.message))
  }
}

// A student lost their pass: find them, then hand over a one-time code.
export function openRecovery() {
  const dialog = sheet(
    `<h2 class="section-title">Pass perdu</h2>
     <p class="section-note">Cherchez l’étudiant par son prénom ou son numéro, puis donnez-lui le code.</p>
     <form class="form" id="find" novalidate>
       <label class="field" for="who">Prénom ou téléphone
         <input id="who" name="q" autocomplete="off" enterkeyhint="search" />
       </label>
       ${alertSlot}
       <button type="submit" class="btn">Chercher</button>
     </form>
     <div id="found"></div>`,
    { label: 'Pass perdu' },
  )
  const found = $('#found', dialog)
  submit($('#find', dialog), async (data) => {
    const q = data.get('q').trim()
    if (q.length < 2) throw Error('Tapez au moins deux caractères.')
    const results = await teamApi('team/search?q=' + encodeURIComponent(q))
    found.innerHTML = results.length
      ? `<ul class="rows">${results
          .slice(0, 8)
          .map(
            (s) =>
              `<li><button type="button" class="row" data-student="${s.id}"><span class="row-main">${esc(s.name)}<span class="row-sub">${s.phone ? esc(s.phone) + ', ' : ''}inscrit le ${when(s.created)}</span></span><span class="row-end">Choisir</span></button></li>`,
          )
          .join('')}</ul>${results.length > 8 ? '<p class="section-note">D’autres pass correspondent. Ajoutez des lettres ou cherchez par numéro.</p>' : ''}`
      : `<div class="form">${notice('Personne à ce nom ou ce numéro. Essayez une autre orthographe, ou créez un nouveau pass.', { quiet: true })}</div>`
  })
  found.addEventListener('click', async (event) => {
    const id = event.target.closest('[data-student]')?.dataset.student
    if (!id) return
    try {
      await showRecoveryCode(dialog, id)
    } catch (error) {
      found.insertAdjacentHTML('afterbegin', `<div class="form">${notice(esc(error.message))}</div>`)
    }
  })
  $('#who', dialog).focus()
  return dialog
}
